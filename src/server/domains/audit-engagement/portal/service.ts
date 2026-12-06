import { createHash } from "node:crypto";
import type { Classification } from "@/generated/prisma/client";
import type { AuditorScopedRecordType } from "@/generated/prisma/enums";
import { RoleKey } from "@/generated/prisma/enums";
import { recordAudit } from "@/server/audit/audit";
import { requirePermission, type RequestContext } from "@/server/authz/authorize";
import { EXTERNAL_ROLES } from "@/server/authz/permissions";
import { getDb, type Tx } from "@/server/db";
import { forbidden, notFound, validation, workflow } from "@/server/errors";
import { parse, todayUtc } from "@/server/validation";
import { auditorAccessEnabled } from "../config";
import { auditorGrantAcceptSchema } from "../schemas";

const AUDIT_GRANT = "AuditorAccessGrant";

const LINK_COLUMN: Partial<Record<AuditorScopedRecordType, keyof import("@/server/domains/evidence/subjects").EvidenceLinkTarget>> = {
  CONTROL: "controlId",
  VENDOR: "vendorId",
  EXCEPTION: "exceptionId",
};

function hashToken(raw: string): string {
  return createHash("sha256").update(raw, "utf8").digest("hex");
}

function requirePortalFlag(): void {
  if (!auditorAccessEnabled()) throw forbidden("External auditor access is not enabled.");
}

export function assertAuditorPortal(ctx: RequestContext): void {
  if (!ctx.roles.includes("EXTERNAL_AUDITOR")) throw forbidden();
  requirePortalFlag();
  requirePermission(ctx, "auditorPortal.view");
}

function assertNoInternalRoles(roles: RoleKey[]): void {
  if (roles.some((r) => !EXTERNAL_ROLES.includes(r))) {
    throw validation("This email is already signed up as an internal user. Use a different address for the auditor portal.");
  }
}

async function recordAuditorRead(
  tx: Tx,
  ctx: RequestContext,
  detail: { recordType: string; recordId: string; recordLabel?: string; newValues?: Record<string, unknown> },
) {
  await recordAudit(tx, ctx, {
    action: "auditor.read",
    recordType: detail.recordType,
    recordId: detail.recordId,
    recordLabel: detail.recordLabel,
    newValues: detail.newValues,
  });
}

async function loadActiveGrantForUser(ctx: RequestContext, now: Date) {
  assertAuditorPortal(ctx);
  const row = await getDb().auditorAccessGrant.findFirst({
    where: {
      organizationId: ctx.organizationId,
      granteeUserId: ctx.userId,
      status: { in: ["PENDING", "ACTIVE"] },
      revokedAt: null,
      validFrom: { lte: now },
    },
    orderBy: { createdAt: "desc" },
    include: {
      engagement: { select: { id: true, engagementNumber: true, name: true, status: true, auditorFirm: true } },
      scopeEntries: { select: { recordType: true, recordId: true } },
    },
  });
  if (!row) throw notFound("Auditor access grant");
  if (row.validUntil <= now) {
    if (row.status !== "EXPIRED") {
      await getDb().auditorAccessGrant.updateMany({
        where: { id: row.id, organizationId: ctx.organizationId, status: { not: "REVOKED" } },
        data: { status: "EXPIRED", rowVersion: { increment: 1 } },
      });
    }
    throw forbidden("This auditor access grant has expired.");
  }
  if (row.status === "PENDING") throw forbidden("Accept your access invitation before viewing the engagement.");
  return row;
}

export async function peekGrantForAccept(grantId: string, rawToken: string, now: Date = new Date()) {
  requirePortalFlag();
  const input = parse(auditorGrantAcceptSchema.pick({ grantId: true, token: true }), { grantId, token: rawToken });
  const tokenHash = hashToken(input.token);
  const row = await getDb().auditorAccessGrant.findFirst({
    where: { id: input.grantId, tokenHash, revokedAt: null },
    select: {
      id: true,
      inviteeEmail: true,
      validFrom: true,
      validUntil: true,
      status: true,
      acceptedAt: true,
      organization: { select: { name: true, slug: true } },
      engagement: { select: { name: true, engagementNumber: true } },
    },
  });
  if (!row) throw notFound("Access grant");
  if (row.validUntil <= now) throw forbidden("This access grant has expired.");
  if (row.status === "REVOKED") throw forbidden("This access grant is no longer valid.");
  return row;
}

/** Accepts a grant: provisions an external auditor user and binds the grant. No session required before accept. */
export async function acceptAuditorAccessGrant(raw: unknown, now: Date = new Date()) {
  requirePortalFlag();
  const input = parse(auditorGrantAcceptSchema, raw);
  const tokenHash = hashToken(input.token);
  return getDb().$transaction(async (tx) => {
    const grant = await tx.auditorAccessGrant.findFirst({
      where: { id: input.grantId, tokenHash, revokedAt: null },
      include: { engagement: { select: { id: true } } },
    });
    if (!grant) throw notFound("Access grant");
    if (grant.validUntil <= now) throw forbidden("This access grant has expired.");
    if (grant.status === "REVOKED") throw forbidden("This access grant is no longer valid.");

    const existingByEmail = await tx.user.findUnique({
      where: { email: grant.inviteeEmail.toLowerCase() },
      include: { roles: { select: { role: true } } },
    });
    let userId: string;
    if (existingByEmail) {
      assertNoInternalRoles(existingByEmail.roles.map((r) => r.role));
      userId = existingByEmail.id;
      if (existingByEmail.organizationId !== grant.organizationId) {
        throw validation("This email is registered to another organization.");
      }
      const hasAuditor = existingByEmail.roles.some((r) => r.role === "EXTERNAL_AUDITOR");
      if (!hasAuditor) {
        await tx.roleAssignment.create({
          data: { organizationId: grant.organizationId, userId, role: RoleKey.EXTERNAL_AUDITOR },
        });
      }
      await tx.user.update({
        where: { id: userId },
        data: { name: input.inviteeName, isActive: true },
      });
    } else {
      const created = await tx.user.create({
        data: {
          organizationId: grant.organizationId,
          email: grant.inviteeEmail.toLowerCase(),
          name: input.inviteeName,
          isActive: true,
          roles: { create: { organizationId: grant.organizationId, role: RoleKey.EXTERNAL_AUDITOR } },
        },
      });
      userId = created.id;
    }

    const otherActive = await tx.auditorAccessGrant.count({
      where: {
        organizationId: grant.organizationId,
        granteeUserId: userId,
        id: { not: grant.id },
        status: "ACTIVE",
        revokedAt: null,
        validUntil: { gt: now },
      },
    });
    if (otherActive > 0) throw workflow("You already have active auditor access for another engagement.");

    const updated = await tx.auditorAccessGrant.update({
      where: { id: grant.id },
      data: {
        granteeUserId: userId,
        acceptedAt: grant.acceptedAt ?? now,
        status: grant.status === "PENDING" ? "ACTIVE" : grant.status,
        rowVersion: { increment: 1 },
      },
    });

    await recordAudit(tx, { userId, organizationId: grant.organizationId, roles: ["EXTERNAL_AUDITOR"], scope: null, name: input.inviteeName, email: grant.inviteeEmail, correlationId: "auditor-portal-accept" }, {
      action: "audit_engagement.auditor_grant_accepted",
      recordType: AUDIT_GRANT,
      recordId: grant.id,
      recordLabel: grant.inviteeEmail,
      newValues: { engagementId: grant.engagementId },
    });

    return { userId, organizationId: grant.organizationId, email: grant.inviteeEmail, grantStatus: updated.status };
  });
}

export async function getAuditorHome(ctx: RequestContext, now: Date = new Date()) {
  const grant = await loadActiveGrantForUser(ctx, now);
  const db = getDb();
  const today = todayUtc(now);
  const [openRequests, overdueRequests] = await Promise.all([
    db.auditRequest.count({
      where: { organizationId: ctx.organizationId, engagementId: grant.engagement.id, submissionStatus: { not: "WAIVED" } },
    }),
    db.auditRequest.count({
      where: {
        organizationId: ctx.organizationId,
        engagementId: grant.engagement.id,
        submissionStatus: { notIn: ["WAIVED", "SUBMITTED"] },
        dueOn: { lt: today },
      },
    }),
  ]);

  await db.$transaction((tx) =>
    recordAuditorRead(tx, ctx, {
      recordType: "AuditEngagement",
      recordId: grant.engagement.id,
      recordLabel: grant.engagement.engagementNumber,
      newValues: { surface: "home" },
    }),
  );

  return {
    grant: {
      id: grant.id,
      status: grant.status,
      validUntil: grant.validUntil.toISOString(),
    },
    engagement: grant.engagement,
    counts: { openRequests, overdueRequests },
    scopeCount: grant.scopeEntries.length,
  };
}

export async function listEngagementRequestsForAuditor(ctx: RequestContext, now: Date = new Date()) {
  const grant = await loadActiveGrantForUser(ctx, now);
  const rows = await getDb().auditRequest.findMany({
    where: { organizationId: ctx.organizationId, engagementId: grant.engagement.id },
    orderBy: { dueOn: "asc" },
    select: {
      id: true,
      requestNumber: true,
      title: true,
      description: true,
      submissionStatus: true,
      reviewStatus: true,
      dueOn: true,
      submittedAt: true,
      _count: { select: { evidenceLinks: true } },
    },
  });
  await getDb().$transaction((tx) =>
    recordAuditorRead(tx, ctx, {
      recordType: "AuditEngagement",
      recordId: grant.engagement.id,
      recordLabel: grant.engagement.engagementNumber,
      newValues: { surface: "requests", count: rows.length },
    }),
  );
  return rows;
}

export async function viewRequestWithEvidence(ctx: RequestContext, requestNumber: string, now: Date = new Date()) {
  const grant = await loadActiveGrantForUser(ctx, now);
  const request = await getDb().auditRequest.findFirst({
    where: { organizationId: ctx.organizationId, requestNumber, engagementId: grant.engagement.id },
    select: {
      id: true,
      requestNumber: true,
      title: true,
      description: true,
      submissionStatus: true,
      reviewStatus: true,
      dueOn: true,
      submittedAt: true,
    },
  });
  if (!request) throw notFound("Audit request");
  const evidenceRows = await getDb().evidenceLink.findMany({
    where: { organizationId: ctx.organizationId, auditRequestId: request.id },
    orderBy: { createdAt: "desc" },
    select: {
      role: true,
      required: true,
      createdAt: true,
      evidence: {
        select: {
          id: true,
          evidenceNumber: true,
          title: true,
          versions: { orderBy: { version: "desc" }, take: 1, select: { classification: true, version: true } },
        },
      },
    },
  });
  await getDb().$transaction((tx) =>
    recordAuditorRead(tx, ctx, {
      recordType: "AuditRequest",
      recordId: request.id,
      recordLabel: request.requestNumber,
      newValues: { evidenceCount: evidenceRows.length },
    }),
  );
  return {
    request,
    evidence: evidenceRows.map((row) => ({
      evidenceNumber: row.evidence.evidenceNumber,
      title: row.evidence.title,
      role: row.role,
      required: row.required,
      classification: row.evidence.versions[0]?.classification ?? "INTERNAL",
      version: row.evidence.versions[0]?.version ?? 1,
      linkedAt: row.createdAt.toISOString(),
    })),
  };
}

async function evidenceLinkedToScopedRecord(engagementId: string, recordType: AuditorScopedRecordType, recordId: string): Promise<boolean> {
  const column = LINK_COLUMN[recordType];
  if (!column) return false;
  const requestIds = (
    await getDb().auditRequest.findMany({ where: { engagementId }, select: { id: true } })
  ).map((r) => r.id);
  if (requestIds.length === 0) return false;
  const evidenceOnEngagement = await getDb().evidenceLink.findMany({
    where: { auditRequestId: { in: requestIds } },
    select: { evidenceId: true },
    distinct: ["evidenceId"],
  });
  if (evidenceOnEngagement.length === 0) return false;
  const evidenceIds = evidenceOnEngagement.map((l) => l.evidenceId);
  const where = { evidenceId: { in: evidenceIds }, [column]: recordId } as const;
  return (await getDb().evidenceLink.count({ where })) > 0;
}

async function loadScopedSummary(
  organizationId: string,
  recordType: AuditorScopedRecordType,
  recordId: string,
): Promise<{ label: string; title: string; classification: Classification; recordType: string }> {
  const db = getDb();
  switch (recordType) {
    case "RISK": {
      const row = await db.risk.findFirst({ where: { id: recordId, organizationId }, select: { riskNumber: true, title: true, classification: true } });
      if (!row) throw notFound("Record");
      return { label: row.riskNumber, title: row.title, classification: row.classification, recordType: "Risk" };
    }
    case "CONTROL": {
      const row = await db.control.findFirst({ where: { id: recordId, organizationId }, select: { controlCode: true, name: true } });
      if (!row) throw notFound("Record");
      return { label: row.controlCode, title: row.name, classification: "INTERNAL", recordType: "Control" };
    }
    case "FINDING": {
      const row = await db.finding.findFirst({ where: { id: recordId, organizationId }, select: { findingNumber: true, title: true, classification: true } });
      if (!row) throw notFound("Record");
      return { label: row.findingNumber, title: row.title, classification: row.classification, recordType: "Finding" };
    }
    case "VENDOR": {
      const row = await db.vendor.findFirst({ where: { id: recordId, organizationId }, select: { vendorNumber: true, legalName: true, classification: true } });
      if (!row) throw notFound("Record");
      return { label: row.vendorNumber, title: row.legalName, classification: row.classification, recordType: "Vendor" };
    }
    case "POLICY_DOCUMENT": {
      const row = await db.policyDocument.findFirst({ where: { id: recordId, organizationId }, select: { policyNumber: true, title: true, classification: true } });
      if (!row) throw notFound("Record");
      return { label: row.policyNumber, title: row.title, classification: row.classification, recordType: "PolicyDocument" };
    }
    case "EXCEPTION": {
      const row = await db.exception.findFirst({ where: { id: recordId, organizationId }, select: { exceptionNumber: true, title: true, classification: true } });
      if (!row) throw notFound("Record");
      return { label: row.exceptionNumber, title: row.title, classification: row.classification, recordType: "Exception" };
    }
    case "ASSET": {
      const row = await db.asset.findFirst({ where: { id: recordId, organizationId }, select: { assetNumber: true, name: true, classification: true } });
      if (!row) throw notFound("Record");
      return { label: row.assetNumber, title: row.name, classification: row.classification, recordType: "Asset" };
    }
    default:
      throw notFound("Record");
  }
}

export async function viewScopedRecord(ctx: RequestContext, recordType: AuditorScopedRecordType, recordId: string, now: Date = new Date()) {
  const grant = await loadActiveGrantForUser(ctx, now);
  const inScope = grant.scopeEntries.some((e) => e.recordType === recordType && e.recordId === recordId);
  let allowed = inScope;
  if (!allowed && recordType === "FINDING") {
    const detail = await getDb().auditFindingDetail.findFirst({
      where: { organizationId: ctx.organizationId, findingId: recordId, engagementId: grant.engagement.id },
    });
    allowed = !!detail;
  }
  if (!allowed) {
    allowed = await evidenceLinkedToScopedRecord(grant.engagement.id, recordType, recordId);
  }
  if (!allowed) throw notFound("Record");

  const summary = await loadScopedSummary(ctx.organizationId, recordType, recordId);
  await getDb().$transaction((tx) =>
    recordAuditorRead(tx, ctx, {
      recordType: summary.recordType,
      recordId,
      recordLabel: summary.label,
      newValues: { scoped: inScope, auditorRecordType: recordType },
    }),
  );
  return {
    recordType,
    label: summary.label,
    title: summary.title,
    classification: summary.classification,
  };
}