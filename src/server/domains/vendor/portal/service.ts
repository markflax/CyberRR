import { createHash, randomBytes } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { RoleKey } from "@/generated/prisma/enums";
import { recordAudit } from "@/server/audit/audit";
import { can, requireOnVendor, requirePermission, VENDOR_ACCESS_SELECT, type RequestContext } from "@/server/authz/authorize";
import { EXTERNAL_ROLES } from "@/server/authz/permissions";
import { getDb } from "@/server/db";
import { createEvidence } from "@/server/domains/evidence/service";
import { parseTemplateContent } from "@/server/domains/template/rules";
import { conflict, forbidden, notFound, validation, workflow } from "@/server/errors";
import type { UploadedFile } from "@/server/files/upload";
import { parse } from "@/server/validation";
import { vendorPortalEnabled } from "./config";
import { assertPortalRateLimit } from "./rate-limit";
import {
  portalAcceptSchema,
  portalFollowUpAnswerSchema,
  portalFollowUpSchema,
  portalInvitationCreateSchema,
  portalResponseSchema,
  portalRevokeSchema,
  portalSubmitSchema,
} from "./schemas";

const AUDIT_INVITATION = "VendorPortalInvitation";
const AUDIT_ASSESSMENT = "EngagementAssessment";
const FROZEN_ASSESSMENT = new Set(["UNDER_REVIEW", "APPROVED", "CLOSED"]);
const stale = () => conflict("This record was changed while you were working on it. Reload and try again.");

function requirePortalFlag(): void {
  if (!vendorPortalEnabled()) throw forbidden("The vendor respondent portal is not enabled.");
}

function requireRespondent(ctx: RequestContext): void {
  if (!ctx.roles.includes("VENDOR_RESPONDENT")) throw forbidden();
  requirePortalFlag();
}

function hashToken(raw: string): string {
  return createHash("sha256").update(raw, "utf8").digest("hex");
}

function assertNoInternalRoles(roles: RoleKey[]): void {
  if (roles.some((r) => !EXTERNAL_ROLES.includes(r))) {
    throw validation("This email is already signed up as an internal user. Use a different address for the vendor portal.");
  }
}

async function loadActiveInvitationForUser(ctx: RequestContext, now: Date) {
  requireRespondent(ctx);
  const row = await getDb().vendorPortalInvitation.findFirst({
    where: {
      organizationId: ctx.organizationId,
      respondentUserId: ctx.userId,
      status: { in: ["PENDING", "ACTIVE", "SUBMITTED"] },
      revokedAt: null,
    },
    orderBy: { createdAt: "desc" },
    include: {
      vendor: { select: { vendorNumber: true, legalName: true } },
      engagementAssessment: {
        select: {
          id: true,
          assessmentNumber: true,
          title: true,
          status: true,
          templatePublicationId: true,
          vendorId: true,
          rowVersion: true,
        },
      },
    },
  });
  if (!row) throw notFound("Portal invitation");
  if (row.expiresAt <= now) {
    if (row.status !== "EXPIRED") {
      await getDb().vendorPortalInvitation.updateMany({
        where: { id: row.id, organizationId: ctx.organizationId, status: { not: "REVOKED" } },
        data: { status: "EXPIRED", rowVersion: { increment: 1 } },
      });
    }
    throw forbidden("This invitation has expired.");
  }
  return row;
}

export async function peekInvitationForAccept(invitationId: string, rawToken: string, now: Date = new Date()) {
  requirePortalFlag();
  const input = parse(portalAcceptSchema.pick({ invitationId: true, token: true }), { invitationId, token: rawToken });
  const tokenHash = hashToken(input.token);
  const row = await getDb().vendorPortalInvitation.findFirst({
    where: { id: input.invitationId, tokenHash, revokedAt: null },
    select: {
      id: true,
      inviteeEmail: true,
      inviteeName: true,
      expiresAt: true,
      status: true,
      acceptedAt: true,
      organization: { select: { name: true, slug: true } },
      vendor: { select: { legalName: true } },
      engagementAssessment: { select: { title: true, assessmentNumber: true } },
    },
  });
  if (!row) throw notFound("Invitation");
  if (row.expiresAt <= now) throw forbidden("This invitation has expired.");
  if (row.status === "REVOKED") throw forbidden("This invitation is no longer valid.");
  return row;
}

/** Accepts an invitation: provisions a respondent user and binds the invitation. No session required before accept. */
export async function acceptVendorPortalInvitation(raw: unknown, now: Date = new Date()) {
  requirePortalFlag();
  const input = parse(portalAcceptSchema, raw);
  const tokenHash = hashToken(input.token);
  return getDb().$transaction(async (tx) => {
    const invite = await tx.vendorPortalInvitation.findFirst({
      where: { id: input.invitationId, tokenHash, revokedAt: null },
    });
    if (!invite) throw notFound("Invitation");
    if (invite.expiresAt <= now) throw forbidden("This invitation has expired.");
    if (invite.status === "REVOKED") throw forbidden("This invitation is no longer valid.");
    if (invite.status === "SUBMITTED") throw workflow("This questionnaire was already submitted to the organization.");

    const existingByEmail = await tx.user.findUnique({
      where: { email: invite.inviteeEmail.toLowerCase() },
      include: { roles: { select: { role: true } } },
    });
    let userId: string;
    if (existingByEmail) {
      assertNoInternalRoles(existingByEmail.roles.map((r) => r.role));
      userId = existingByEmail.id;
      if (existingByEmail.organizationId !== invite.organizationId) {
        throw validation("This email is registered to another organization.");
      }
      const hasRespondent = existingByEmail.roles.some((r) => r.role === "VENDOR_RESPONDENT");
      if (!hasRespondent) {
        await tx.roleAssignment.create({
          data: { organizationId: invite.organizationId, userId, role: RoleKey.VENDOR_RESPONDENT },
        });
      }
      await tx.user.update({
        where: { id: userId },
        data: { name: input.inviteeName, isActive: true },
      });
    } else {
      const created = await tx.user.create({
        data: {
          organizationId: invite.organizationId,
          email: invite.inviteeEmail.toLowerCase(),
          name: input.inviteeName,
          isActive: true,
          roles: { create: { organizationId: invite.organizationId, role: RoleKey.VENDOR_RESPONDENT } },
        },
      });
      userId = created.id;
    }

    const otherActive = await tx.vendorPortalInvitation.count({
      where: {
        organizationId: invite.organizationId,
        respondentUserId: userId,
        id: { not: invite.id },
        status: { in: ["ACTIVE", "SUBMITTED"] },
        revokedAt: null,
        expiresAt: { gt: now },
      },
    });
    if (otherActive > 0) throw workflow("You already have an active vendor portal invitation for another vendor.");

    const updated = await tx.vendorPortalInvitation.update({
      where: { id: invite.id },
      data: {
        respondentUserId: userId,
        inviteeName: input.inviteeName,
        acceptedAt: invite.acceptedAt ?? now,
        status: invite.status === "PENDING" ? "ACTIVE" : invite.status,
        rowVersion: { increment: 1 },
      },
    });

    await recordAudit(tx, { userId, organizationId: invite.organizationId, roles: ["VENDOR_RESPONDENT"], scope: null, name: input.inviteeName, email: invite.inviteeEmail, correlationId: "portal-accept" }, {
      action: "vendor.portal_invitation_accepted",
      recordType: AUDIT_INVITATION,
      recordId: invite.id,
      recordLabel: invite.inviteeEmail,
      newValues: { assessmentId: invite.engagementAssessmentId, vendorId: invite.vendorId },
    });

    return { userId, organizationId: invite.organizationId, email: invite.inviteeEmail, invitationStatus: updated.status };
  });
}

export async function createVendorPortalInvitation(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  requirePortalFlag();
  requirePermission(ctx, "vendor.manage");
  const input = parse(portalInvitationCreateSchema, raw);
  const rawToken = randomBytes(32).toString("base64url");
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(now.getTime() + input.expiresInDays * 86_400_000);

  return getDb().$transaction(async (tx) => {
    const e = await tx.engagementAssessment.findFirst({
      where: { organizationId: ctx.organizationId, assessmentNumber: input.assessmentNumber, vendorId: { not: null } },
      select: {
        id: true,
        assessmentNumber: true,
        title: true,
        status: true,
        vendorId: true,
        vendor: { select: { ...VENDOR_ACCESS_SELECT, id: true, vendorNumber: true, legalName: true } },
      },
    });
    if (!e?.vendor || !e.vendorId) throw notFound("Assessment");
    requireOnVendor(ctx, "vendor.manage", e.vendor);
    if (FROZEN_ASSESSMENT.has(e.status)) throw workflow("This assessment is under review or closed.");

    const openInvite = await tx.vendorPortalInvitation.findFirst({
      where: {
        organizationId: ctx.organizationId,
        engagementAssessmentId: e.id,
        status: { in: ["PENDING", "ACTIVE"] },
        revokedAt: null,
        expiresAt: { gt: now },
      },
    });
    if (openInvite) throw workflow("An open portal invitation already exists for this assessment. Revoke it before sending another.");

    const invite = await tx.vendorPortalInvitation.create({
      data: {
        organizationId: ctx.organizationId,
        vendorId: e.vendorId,
        engagementAssessmentId: e.id,
        inviteeEmail: input.inviteeEmail,
        inviteeName: input.inviteeName ?? null,
        tokenHash,
        expiresAt,
        status: "PENDING",
        createdById: ctx.userId,
      },
    });

    await recordAudit(tx, ctx, {
      action: "vendor.portal_invitation_created",
      recordType: AUDIT_INVITATION,
      recordId: invite.id,
      recordLabel: input.inviteeEmail,
      newValues: { assessmentNumber: e.assessmentNumber, vendorNumber: e.vendor.vendorNumber, expiresAt: expiresAt.toISOString() },
    });

    const base = process.env.APP_BASE_URL || process.env.NEXTAUTH_URL || "http://localhost:3000";
    const acceptUrl = `${base.replace(/\/$/, "")}/vendor-portal/accept?invitation=${invite.id}&token=${encodeURIComponent(rawToken)}`;

    return {
      invitationId: invite.id,
      acceptUrl,
      expiresAt: expiresAt.toISOString(),
      assessmentNumber: e.assessmentNumber,
      vendorNumber: e.vendor.vendorNumber,
    };
  });
}

export async function revokeVendorPortalInvitation(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  requirePortalFlag();
  requirePermission(ctx, "vendor.manage");
  const input = parse(portalRevokeSchema, raw);
  return getDb().$transaction(async (tx) => {
    const invite = await tx.vendorPortalInvitation.findFirst({
      where: { id: input.invitationId, organizationId: ctx.organizationId },
      include: { vendor: { select: { ...VENDOR_ACCESS_SELECT, id: true, vendorNumber: true, legalName: true } } },
    });
    if (!invite) throw notFound("Invitation");
    requireOnVendor(ctx, "vendor.manage", invite.vendor);
    if (invite.rowVersion !== input.rowVersion) throw stale();
    if (invite.status === "REVOKED") return { id: invite.id };
    const updated = await tx.vendorPortalInvitation.update({
      where: { id: invite.id },
      data: { status: "REVOKED", revokedAt: now, revokedById: ctx.userId, rowVersion: { increment: 1 } },
    });
    await recordAudit(tx, ctx, {
      action: "vendor.portal_invitation_revoked",
      recordType: AUDIT_INVITATION,
      recordId: invite.id,
      recordLabel: invite.inviteeEmail,
    });
    return { id: updated.id };
  });
}

export async function createVendorPortalFollowUp(ctx: RequestContext, raw: unknown) {
  requirePortalFlag();
  requirePermission(ctx, "vendor.manage");
  const input = parse(portalFollowUpSchema, raw);
  return getDb().$transaction(async (tx) => {
    const invite = await tx.vendorPortalInvitation.findFirst({
      where: { id: input.invitationId, organizationId: ctx.organizationId },
      include: { vendor: { select: { ...VENDOR_ACCESS_SELECT, id: true, vendorNumber: true, legalName: true } } },
    });
    if (!invite) throw notFound("Invitation");
    requireOnVendor(ctx, "vendor.manage", invite.vendor);
    if (!["ACTIVE", "SUBMITTED"].includes(invite.status)) throw workflow("Follow-ups can only be sent on active portal invitations.");

    const row = await tx.vendorPortalFollowUp.create({
      data: {
        organizationId: ctx.organizationId,
        invitationId: invite.id,
        message: input.message,
        createdById: ctx.userId,
      },
    });
    await recordAudit(tx, ctx, {
      action: "vendor.portal_follow_up_created",
      recordType: AUDIT_INVITATION,
      recordId: invite.id,
      recordLabel: invite.inviteeEmail,
      newValues: { followUpId: row.id },
    });
    return { id: row.id };
  });
}

export async function listPortalInvitationsForAssessment(ctx: RequestContext, assessmentNumber: string) {
  requirePermission(ctx, "vendor.view");
  const e = await getDb().engagementAssessment.findFirst({
    where: { organizationId: ctx.organizationId, assessmentNumber, vendorId: { not: null } },
    select: { id: true, vendor: { select: { ...VENDOR_ACCESS_SELECT, id: true, vendorNumber: true, legalName: true } } },
  });
  if (!e?.vendor) throw notFound("Assessment");
  requireOnVendor(ctx, "vendor.view", e.vendor);
  return getDb().vendorPortalInvitation.findMany({
    where: { organizationId: ctx.organizationId, engagementAssessmentId: e.id },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      inviteeEmail: true,
      inviteeName: true,
      status: true,
      expiresAt: true,
      acceptedAt: true,
      submittedAt: true,
      revokedAt: true,
      createdAt: true,
      rowVersion: true,
      followUps: { orderBy: { createdAt: "desc" }, select: { id: true, message: true, status: true, responseNote: true, respondedAt: true, rowVersion: true } },
    },
  });
}

export async function getVendorPortalHome(ctx: RequestContext, now: Date = new Date()) {
  const invite = await loadActiveInvitationForUser(ctx, now);
  const responses = await getDb().engagementAssessmentResponse.findMany({
    where: { assessmentId: invite.engagementAssessmentId },
    select: { questionKey: true, responseSource: true, updatedAt: true },
  });
  const followUps = await getDb().vendorPortalFollowUp.findMany({
    where: { invitationId: invite.id },
    orderBy: { createdAt: "desc" },
    select: { id: true, message: true, status: true, responseNote: true, respondedAt: true, rowVersion: true },
  });
  return {
    invitation: {
      id: invite.id,
      status: invite.status,
      expiresAt: invite.expiresAt.toISOString(),
      submittedAt: invite.submittedAt?.toISOString() ?? null,
      rowVersion: invite.rowVersion,
    },
    vendor: invite.vendor,
    assessment: {
      assessmentNumber: invite.engagementAssessment.assessmentNumber,
      title: invite.engagementAssessment.title,
      status: invite.engagementAssessment.status,
    },
    vendorProvidedCount: responses.filter((r) => r.responseSource === "VENDOR_PORTAL").length,
    followUps,
  };
}

async function loadPortalTemplate(assessmentId: string, templatePublicationId: string | null) {
  if (!templatePublicationId) return null;
  const pub = await getDb().templatePublication.findFirst({
    where: { id: templatePublicationId },
    select: { recordVersion: { select: { content: true } } },
  });
  if (!pub?.recordVersion?.content) return null;
  return parseTemplateContent(pub.recordVersion.content);
}

export async function getVendorPortalQuestionnaire(ctx: RequestContext, now: Date = new Date()) {
  const invite = await loadActiveInvitationForUser(ctx, now);
  if (invite.status === "SUBMITTED") throw workflow("You already submitted this questionnaire. Contact the organization if you need to change an answer.");
  const template = await loadPortalTemplate(invite.engagementAssessment.id, invite.engagementAssessment.templatePublicationId);
  const responses = await getDb().engagementAssessmentResponse.findMany({
    where: { assessmentId: invite.engagementAssessment.id },
    select: { questionKey: true, value: true, responseSource: true, rowVersion: true, updatedAt: true },
  });
  const byKey = new Map(responses.map((r) => [r.questionKey, r]));
  const sections =
    template?.sections.map((s) => ({
      title: s.title,
      questions: s.questions.map((q) => {
        const saved = byKey.get(q.questionKey);
        return {
          questionKey: q.questionKey,
          prompt: q.prompt,
          questionType: q.questionType,
          required: q.isMandatory,
          value: saved?.value ?? null,
          rowVersion: saved?.rowVersion,
          responseSource: saved?.responseSource ?? null,
          providedByVendorNotVerified: saved?.responseSource === "VENDOR_PORTAL",
        };
      }),
    })) ?? [];
  return {
    assessmentNumber: invite.engagementAssessment.assessmentNumber,
    sections,
    readOnly: false,
  };
}

export async function saveVendorPortalResponse(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  requireRespondent(ctx);
  assertPortalRateLimit(ctx.userId, "respond");
  const input = parse(portalResponseSchema, raw);
  const invite = await loadActiveInvitationForUser(ctx, now);
  if (invite.status === "SUBMITTED") throw workflow("This questionnaire was already submitted.");
  if (invite.engagementAssessment.status === "UNDER_REVIEW" || invite.engagementAssessment.status === "APPROVED" || invite.engagementAssessment.status === "CLOSED") {
    throw workflow("This assessment is no longer open for vendor responses.");
  }

  return getDb().$transaction(async (tx) => {
    const existing = await tx.engagementAssessmentResponse.findFirst({
      where: { assessmentId: invite.engagementAssessmentId, questionKey: input.questionKey },
      select: { id: true, rowVersion: true },
    });
    if (existing && input.rowVersion !== undefined && existing.rowVersion !== input.rowVersion) throw stale();

    const data = {
      value: input.value as Prisma.InputJsonValue,
      updatedById: ctx.userId,
      responseSource: "VENDOR_PORTAL" as const,
      rowVersion: existing ? { increment: 1 } : undefined,
    };

    if (existing) {
      await tx.engagementAssessmentResponse.update({ where: { id: existing.id }, data });
    } else {
      await tx.engagementAssessmentResponse.create({
        data: {
          organizationId: ctx.organizationId,
          assessmentId: invite.engagementAssessmentId,
          questionKey: input.questionKey,
          updatedById: ctx.userId,
          responseSource: "VENDOR_PORTAL",
          value: input.value as Prisma.InputJsonValue,
        },
      });
    }

    if (invite.status === "PENDING") {
      await tx.vendorPortalInvitation.update({
        where: { id: invite.id },
        data: { status: "ACTIVE", acceptedAt: invite.acceptedAt ?? now, rowVersion: { increment: 1 } },
      });
    }

    await recordAudit(tx, ctx, {
      action: "vendor.portal_response_saved",
      recordType: AUDIT_ASSESSMENT,
      recordId: invite.engagementAssessmentId,
      recordLabel: invite.engagementAssessment.assessmentNumber,
      newValues: { questionKey: input.questionKey, responseSource: "VENDOR_PORTAL" },
    });
    return { questionKey: input.questionKey };
  });
}

export async function submitVendorPortalQuestionnaire(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  requireRespondent(ctx);
  assertPortalRateLimit(ctx.userId, "submit", 10);
  const input = parse(portalSubmitSchema, raw);
  const invite = await loadActiveInvitationForUser(ctx, now);
  if (invite.rowVersion !== input.rowVersion) throw stale();
  if (invite.status === "SUBMITTED") return { submittedAt: invite.submittedAt?.toISOString() ?? now.toISOString() };

  return getDb().$transaction(async (tx) => {
    const openFollowUps = await tx.vendorPortalFollowUp.count({ where: { invitationId: invite.id, status: "OPEN" } });
    if (openFollowUps > 0) throw workflow("Answer every follow-up request from the organization before submitting.");

    const updated = await tx.vendorPortalInvitation.update({
      where: { id: invite.id },
      data: { status: "SUBMITTED", submittedAt: now, rowVersion: { increment: 1 } },
    });
    await recordAudit(tx, ctx, {
      action: "vendor.portal_questionnaire_submitted",
      recordType: AUDIT_INVITATION,
      recordId: invite.id,
      recordLabel: invite.inviteeEmail,
      newValues: { assessmentNumber: invite.engagementAssessment.assessmentNumber },
    });
    return { submittedAt: updated.submittedAt!.toISOString() };
  });
}

export async function answerVendorPortalFollowUp(ctx: RequestContext, raw: unknown) {
  requireRespondent(ctx);
  assertPortalRateLimit(ctx.userId, "follow_up");
  const input = parse(portalFollowUpAnswerSchema, raw);
  return getDb().$transaction(async (tx) => {
    const followUp = await tx.vendorPortalFollowUp.findFirst({
      where: { id: input.followUpId, organizationId: ctx.organizationId },
      include: { invitation: true },
    });
    if (!followUp) throw notFound("Follow-up");
    if (followUp.invitation.respondentUserId !== ctx.userId) throw notFound("Follow-up");
    if (followUp.rowVersion !== input.rowVersion) throw stale();
    if (followUp.status === "ANSWERED") return { id: followUp.id };

    const now = new Date();
    await tx.vendorPortalFollowUp.update({
      where: { id: followUp.id },
      data: { status: "ANSWERED", responseNote: input.responseNote, respondedAt: now, rowVersion: { increment: 1 } },
    });
    await recordAudit(tx, ctx, {
      action: "vendor.portal_follow_up_answered",
      recordType: AUDIT_INVITATION,
      recordId: followUp.invitationId,
      recordLabel: followUp.invitation.inviteeEmail,
      newValues: { followUpId: followUp.id },
    });
    return { id: followUp.id };
  });
}

export async function uploadVendorPortalEvidence(ctx: RequestContext, file: UploadedFile | undefined, fields: Record<string, string>, now: Date = new Date()) {
  requireRespondent(ctx);
  if (!can(ctx, "vendorPortal.upload")) throw forbidden();
  assertPortalRateLimit(ctx.userId, "upload", 20);
  const invite = await loadActiveInvitationForUser(ctx, now);
  if (invite.status === "SUBMITTED") throw workflow("This questionnaire was already submitted.");

  const created = await createEvidence(
    ctx,
    { type: "VENDOR", id: invite.vendorId },
    {
      title: fields.title ?? "Vendor portal upload",
      description: fields.description,
      contentKind: "FILE",
      classification: "INTERNAL",
      role: "OTHER_DUE_DILIGENCE",
    },
    file,
    { portalAttach: true },
  );
  await getDb().$transaction(async (tx) => {
    await recordAudit(tx, ctx, {
      action: "vendor.portal_evidence_uploaded",
      recordType: AUDIT_INVITATION,
      recordId: invite.id,
      recordLabel: invite.inviteeEmail,
      newValues: { evidenceId: created.evidenceId, providedByVendorNotVerified: true },
    });
  });
  return created;
}

/** Refused if an authenticated user with only external roles hits an internal API. */
export function assertNotExternalPortalUser(ctx: RequestContext): void {
  if (ctx.roles.length > 0 && ctx.roles.every((r) => EXTERNAL_ROLES.includes(r))) {
    throw forbidden();
  }
}