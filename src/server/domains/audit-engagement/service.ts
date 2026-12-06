import { createHash, randomBytes } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { diff, recordAudit } from "@/server/audit/audit";
import { can, requirePermission, type RequestContext } from "@/server/authz/authorize";
import { getDb, type Db, type Tx } from "@/server/db";
import { allocateIdentifier } from "@/server/domains/ids";
import { linkExistingEvidence } from "@/server/domains/evidence/service";
import { conflict, forbidden, notFound, validation } from "@/server/errors";
import { parse, todayUtc, toDate } from "@/server/validation";
import { auditRequestWhere } from "./metrics";
import { auditorAccessEnabled } from "./config";
import {
  auditFindingRecordSchema,
  auditorGrantCreateSchema,
  auditorGrantRevokeSchema,
  engagementCreateSchema,
  engagementListQuerySchema,
  engagementNumberSchema,
  engagementUpdateSchema,
  auditRequestListQuerySchema,
  managementResponseSchema,
  requestCreateSchema,
  requestFulfillSchema,
  requestNumberSchema,
  requestUpdateSchema,
} from "./schemas";

const AUDIT_ENGAGEMENT = "AuditEngagement";
const AUDIT_REQUEST = "AuditRequest";
const AUDIT_GRANT = "AuditorAccessGrant";
const stale = () => conflict("This record was changed while you were working on it. Reload and try again.");

export const AUDIT_REQUEST_EVIDENCE_SELECT = {
  id: true,
  organizationId: true,
  requestNumber: true,
  title: true,
  submissionStatus: true,
  reviewStatus: true,
  engagement: { select: { status: true } },
} as const satisfies Prisma.AuditRequestSelect;

export type AuditRequestEvidenceRecord = Prisma.AuditRequestGetPayload<{ select: typeof AUDIT_REQUEST_EVIDENCE_SELECT }>;

export function auditRequestEvidenceFrozen(request: Pick<AuditRequestEvidenceRecord, "submissionStatus" | "reviewStatus" | "engagement">): boolean {
  return (
    request.submissionStatus === "WAIVED"
    || request.reviewStatus === "ACCEPTED"
    || request.engagement.status === "CLOSED"
  );
}

function requireStaffView(ctx: RequestContext): void {
  requirePermission(ctx, "audit.engagement.view");
}

function requireStaffManage(ctx: RequestContext): void {
  requirePermission(ctx, "audit.engagement.manage");
}

function requireGrantPermission(ctx: RequestContext): void {
  requirePermission(ctx, "audit.engagement.grant");
}

function hashToken(raw: string): string {
  return createHash("sha256").update(raw, "utf8").digest("hex");
}

async function assertActiveUser(db: Db | Tx, organizationId: string, userId: string): Promise<void> {
  if ((await db.user.count({ where: { organizationId, id: userId, isActive: true } })) !== 1) {
    throw validation("Some fields need attention.", [{ path: "ownerId", message: "Choose an active person in this organization." }]);
  }
}

async function loadEngagement(db: Db | Tx, ctx: RequestContext, by: { id: string } | { engagementNumber: string }) {
  requireStaffView(ctx);
  const row = await db.auditEngagement.findFirst({
    where: { organizationId: ctx.organizationId, ...by },
  });
  if (!row) throw notFound("Audit engagement");
  return row;
}

async function lockEngagement(tx: Tx, ctx: RequestContext, id: string) {
  await tx.$queryRaw`SELECT "id" FROM "AuditEngagement" WHERE "id" = ${id} AND "organizationId" = ${ctx.organizationId} FOR UPDATE`;
  return loadEngagement(tx, ctx, { id });
}

export async function findAuditRequestForEvidence(db: Db | Tx, ctx: RequestContext, where: { id: string } | { requestNumber: string }) {
  const request = await db.auditRequest.findFirst({
    where: { organizationId: ctx.organizationId, ...where },
    select: AUDIT_REQUEST_EVIDENCE_SELECT,
  });
  if (!request) throw notFound("Audit request");
  if (!can(ctx, "audit.engagement.manage") && !can(ctx, "auditorPortal.view")) requireStaffView(ctx);
  return request;
}

export async function lockAuditRequestForEvidence(tx: Tx, ctx: RequestContext, requestId: string) {
  await tx.$queryRaw`SELECT "id" FROM "AuditRequest" WHERE "id" = ${requestId} AND "organizationId" = ${ctx.organizationId} FOR UPDATE`;
  return findAuditRequestForEvidence(tx, ctx, { id: requestId });
}

export async function createAuditEngagement(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  requireStaffManage(ctx);
  const input = parse(engagementCreateSchema, raw);
  const periodStart = toDate(input.periodStart);
  const periodEnd = toDate(input.periodEnd);
  if (periodEnd < periodStart) {
    throw validation("Some fields need attention.", [{ path: "periodEnd", message: "The period end must be on or after the start." }]);
  }
  const db = getDb();
  await assertActiveUser(db, ctx.organizationId, input.ownerId);
  return db.$transaction(async (tx) => {
    const engagementNumber = await allocateIdentifier(tx, ctx.organizationId, "AUDIT_ENGAGEMENT", now);
    const engagement = await tx.auditEngagement.create({
      data: {
        organizationId: ctx.organizationId,
        engagementNumber,
        name: input.name,
        auditType: input.auditType,
        scopeDescription: input.scopeDescription,
        auditorFirm: input.auditorFirm,
        auditorLeadName: input.auditorLeadName ?? null,
        ownerId: input.ownerId,
        periodStart,
        periodEnd,
        startOn: input.startOn ? toDate(input.startOn) : null,
        completedOn: input.completedOn ? toDate(input.completedOn) : null,
        status: input.status,
        createdById: ctx.userId,
      },
    });
    await recordAudit(tx, ctx, {
      action: "audit_engagement.created",
      recordType: AUDIT_ENGAGEMENT,
      recordId: engagement.id,
      recordLabel: engagementNumber,
      newValues: { name: input.name, auditType: input.auditType, status: input.status },
    });
    return engagement;
  });
}

export async function updateAuditEngagement(ctx: RequestContext, engagementNumber: string, raw: unknown) {
  requireStaffManage(ctx);
  parse(engagementNumberSchema, engagementNumber);
  const input = parse(engagementUpdateSchema, raw);
  const periodStart = toDate(input.periodStart);
  const periodEnd = toDate(input.periodEnd);
  if (periodEnd < periodStart) {
    throw validation("Some fields need attention.", [{ path: "periodEnd", message: "The period end must be on or after the start." }]);
  }
  const db = getDb();
  await assertActiveUser(db, ctx.organizationId, input.ownerId);
  return db.$transaction(async (tx) => {
    const existing = await tx.auditEngagement.findFirst({
      where: { organizationId: ctx.organizationId, engagementNumber },
    });
    if (!existing) throw notFound("Audit engagement");
    const current = await lockEngagement(tx, ctx, existing.id);
    if (current.rowVersion !== input.rowVersion) throw stale();
    const next = {
      name: input.name,
      auditType: input.auditType,
      scopeDescription: input.scopeDescription,
      auditorFirm: input.auditorFirm,
      auditorLeadName: input.auditorLeadName ?? null,
      ownerId: input.ownerId,
      periodStart,
      periodEnd,
      startOn: input.startOn ? toDate(input.startOn) : null,
      completedOn: input.completedOn ? toDate(input.completedOn) : null,
      status: input.status,
    };
    const change = diff(current as unknown as Record<string, unknown>, next);
    if (!change.changed) return current;
    const updated = await tx.auditEngagement.update({
      where: { id: current.id },
      data: { ...next, rowVersion: { increment: 1 } },
    });
    await recordAudit(tx, ctx, {
      action: "audit_engagement.updated",
      recordType: AUDIT_ENGAGEMENT,
      recordId: current.id,
      recordLabel: current.engagementNumber,
      previousValues: change.previous,
      newValues: change.next,
    });
    return updated;
  });
}

export async function listAuditRequests(ctx: RequestContext, rawQuery: unknown = {}, now: Date = new Date()) {
  requireStaffView(ctx);
  const query = parse(auditRequestListQuerySchema, rawQuery);
  const engagementFilter = query.engagementNumber
    ? { engagement: { organizationId: ctx.organizationId, engagementNumber: query.engagementNumber } }
    : {};
  const metricWhere = auditRequestWhere(ctx, query, now);
  const where: Prisma.AuditRequestWhereInput = {
    AND: [
      metricWhere,
      engagementFilter,
      ...(query.q
        ? [
            {
              OR: [
                { requestNumber: { contains: query.q, mode: "insensitive" as const } },
                { title: { contains: query.q, mode: "insensitive" as const } },
              ],
            },
          ]
        : []),
    ],
  };
  const orderBy =
    query.sort === "submissionStatus"
      ? { submissionStatus: query.dir }
      : ({ [query.sort]: query.dir } as Prisma.AuditRequestOrderByWithRelationInput);
  const db = getDb();
  const [total, rows] = await Promise.all([
    db.auditRequest.count({ where }),
    db.auditRequest.findMany({
      where,
      orderBy: [orderBy, { requestNumber: "desc" }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
      include: {
        owner: { select: { id: true, name: true } },
        engagement: { select: { engagementNumber: true, name: true } },
        _count: { select: { evidenceLinks: true } },
      },
    }),
  ]);
  return { rows, total, page: query.page, pageSize: query.pageSize };
}

export async function listAuditEngagements(ctx: RequestContext, rawQuery: unknown = {}) {
  requireStaffView(ctx);
  const query = parse(engagementListQuerySchema, rawQuery);
  const where: Prisma.AuditEngagementWhereInput = {
    organizationId: ctx.organizationId,
    ...(query.status ? { status: query.status } : {}),
    ...(query.q
      ? {
          OR: [
            { engagementNumber: { contains: query.q, mode: "insensitive" } },
            { name: { contains: query.q, mode: "insensitive" } },
            { auditorFirm: { contains: query.q, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const db = getDb();
  const [total, rows] = await Promise.all([
    db.auditEngagement.count({ where }),
    db.auditEngagement.findMany({
      where,
      orderBy: { engagementNumber: "desc" },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
      include: { owner: { select: { id: true, name: true } }, _count: { select: { requests: true } } },
    }),
  ]);
  return { rows, total, page: query.page, pageSize: query.pageSize };
}

export async function getAuditEngagement(ctx: RequestContext, engagementNumber: string) {
  parse(engagementNumberSchema, engagementNumber);
  const engagement = await loadEngagement(getDb(), ctx, { engagementNumber });
  const requests = await getDb().auditRequest.count({ where: { engagementId: engagement.id } });
  return { ...engagement, requestCount: requests };
}

export async function createAuditRequest(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  requireStaffManage(ctx);
  const input = parse(requestCreateSchema, raw);
  const db = getDb();
  await assertActiveUser(db, ctx.organizationId, input.ownerId);
  return db.$transaction(async (tx) => {
    const engagement = await tx.auditEngagement.findFirst({
      where: { organizationId: ctx.organizationId, engagementNumber: input.engagementNumber },
    });
    if (!engagement) throw notFound("Audit engagement");
    const requestNumber = await allocateIdentifier(tx, ctx.organizationId, "AUDIT_REQUEST", now);
    const dueOn = toDate(input.dueOn);
    const request = await tx.auditRequest.create({
      data: {
        organizationId: ctx.organizationId,
        engagementId: engagement.id,
        requestNumber,
        title: input.title,
        description: input.description,
        ownerId: input.ownerId,
        dueOn,
        createdById: ctx.userId,
      },
    });
    await recordAudit(tx, ctx, {
      action: "audit_engagement.request_created",
      recordType: AUDIT_REQUEST,
      recordId: request.id,
      recordLabel: requestNumber,
      newValues: { engagementNumber: input.engagementNumber, title: input.title, dueOn: input.dueOn },
    });
    return request;
  });
}

export async function updateAuditRequest(ctx: RequestContext, requestNumber: string, raw: unknown, now: Date = new Date()) {
  requireStaffManage(ctx);
  parse(requestNumberSchema, requestNumber);
  const input = parse(requestUpdateSchema, raw);
  const db = getDb();
  if (input.ownerId) await assertActiveUser(db, ctx.organizationId, input.ownerId);
  if (input.reviewerId) await assertActiveUser(db, ctx.organizationId, input.reviewerId);
  return db.$transaction(async (tx) => {
    const current = await tx.auditRequest.findFirst({
      where: { organizationId: ctx.organizationId, requestNumber },
      include: { engagement: { select: { engagementNumber: true, status: true } } },
    });
    if (!current) throw notFound("Audit request");
    if (current.rowVersion !== input.rowVersion) throw stale();
    const data: Prisma.AuditRequestUpdateInput = { rowVersion: { increment: 1 } };
    if (input.title !== undefined) data.title = input.title;
    if (input.description !== undefined) data.description = input.description;
    if (input.ownerId !== undefined) data.owner = { connect: { id: input.ownerId } };
    if (input.dueOn !== undefined) data.dueOn = toDate(input.dueOn);
    if (input.submissionStatus !== undefined) {
      data.submissionStatus = input.submissionStatus;
      if (input.submissionStatus === "SUBMITTED") data.submittedAt = now;
      if (input.submissionStatus === "WAIVED") {
        if (!input.waivedReason?.trim()) {
          throw validation("Some fields need attention.", [{ path: "waivedReason", message: "Record why this request was waived." }]);
        }
        data.waivedReason = input.waivedReason;
      }
    }
    if (input.reviewStatus !== undefined) {
      data.reviewStatus = input.reviewStatus;
      data.reviewedAt = now;
      if (input.reviewerId) data.reviewer = { connect: { id: input.reviewerId } };
      if (input.reviewNotes !== undefined) data.reviewNotes = input.reviewNotes ?? null;
    }
    const updated = await tx.auditRequest.update({ where: { id: current.id }, data });
    await recordAudit(tx, ctx, {
      action: "audit_engagement.request_updated",
      recordType: AUDIT_REQUEST,
      recordId: current.id,
      recordLabel: current.requestNumber,
      newValues: { submissionStatus: updated.submissionStatus, reviewStatus: updated.reviewStatus },
    });
    return updated;
  });
}

export async function listEngagementRequests(ctx: RequestContext, engagementNumber: string) {
  parse(engagementNumberSchema, engagementNumber);
  const engagement = await loadEngagement(getDb(), ctx, { engagementNumber });
  return getDb().auditRequest.findMany({
    where: { organizationId: ctx.organizationId, engagementId: engagement.id },
    orderBy: { dueOn: "asc" },
    include: { owner: { select: { id: true, name: true } }, _count: { select: { evidenceLinks: true } } },
  });
}

export async function getAuditRequest(ctx: RequestContext, requestNumber: string) {
  parse(requestNumberSchema, requestNumber);
  requireStaffView(ctx);
  const request = await getDb().auditRequest.findFirst({
    where: { organizationId: ctx.organizationId, requestNumber },
    include: {
      engagement: { select: { engagementNumber: true, name: true } },
      owner: { select: { id: true, name: true } },
      reviewer: { select: { id: true, name: true } },
    },
  });
  if (!request) throw notFound("Audit request");
  return request;
}

export async function fulfillRequestWithEvidence(ctx: RequestContext, raw: unknown) {
  requireStaffManage(ctx);
  const input = parse(requestFulfillSchema, raw);
  const request = await getAuditRequest(ctx, input.requestNumber);
  const evidence = await getDb().evidence.findFirst({
    where: { organizationId: ctx.organizationId, evidenceNumber: input.evidenceNumber },
    select: { id: true },
  });
  if (!evidence) throw notFound("Document");
  const link = await linkExistingEvidence(ctx, evidence.id, {
    subjectType: "AUDIT_REQUEST",
    subjectId: request.id,
    role: input.role,
    required: input.required ?? false,
  });
  await getDb().$transaction(async (tx) => {
    const current = await tx.auditRequest.findFirstOrThrow({ where: { id: request.id } });
    if (current.submissionStatus === "NOT_STARTED") {
      await tx.auditRequest.update({
        where: { id: request.id },
        data: { submissionStatus: "IN_PROGRESS", rowVersion: { increment: 1 } },
      });
    }
    await recordAudit(tx, ctx, {
      action: "audit_engagement.request_fulfilled",
      recordType: AUDIT_REQUEST,
      recordId: request.id,
      recordLabel: request.requestNumber,
      newValues: { evidenceNumber: input.evidenceNumber, role: input.role },
    });
  });
  return link;
}

export async function recordAuditFinding(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  requireStaffManage(ctx);
  const input = parse(auditFindingRecordSchema, raw);
  const db = getDb();
  const engagement = await db.auditEngagement.findFirst({
    where: { organizationId: ctx.organizationId, engagementNumber: input.engagementNumber },
  });
  if (!engagement) throw notFound("Audit engagement");
  let auditRequestId: string | null = null;
  if (input.requestNumber) {
    const req = await db.auditRequest.findFirst({
      where: { organizationId: ctx.organizationId, requestNumber: input.requestNumber, engagementId: engagement.id },
    });
    if (!req) throw notFound("Audit request");
    auditRequestId = req.id;
  }
  const ownerId = input.ownerId ?? ctx.userId;
  await assertActiveUser(db, ctx.organizationId, ownerId);
  const identifiedOn = toDate(input.identifiedOn);
  const targetDate = input.targetDate ? toDate(input.targetDate) : null;
  return db.$transaction(async (tx) => {
    const findingNumber = await allocateIdentifier(tx, ctx.organizationId, "FINDING", now);
    const finding = await tx.finding.create({
      data: {
        organizationId: ctx.organizationId,
        findingNumber,
        title: input.title,
        description: input.description,
        source: "AUDIT",
        kind: "FINDING",
        severity: input.severity,
        status: "OPEN",
        ownerId,
        identifiedOn,
        targetDate,
        sourceReference: input.sourceReference ?? engagement.engagementNumber,
        classification: "INTERNAL",
        createdById: ctx.userId,
      },
    });
    await tx.auditFindingDetail.create({
      data: {
        organizationId: ctx.organizationId,
        findingId: finding.id,
        engagementId: engagement.id,
        auditRequestId,
      },
    });
    await recordAudit(tx, ctx, {
      action: "audit_engagement.finding_recorded",
      recordType: AUDIT_ENGAGEMENT,
      recordId: engagement.id,
      recordLabel: engagement.engagementNumber,
      newValues: { findingNumber, requestNumber: input.requestNumber ?? null },
    });
    await recordAudit(tx, ctx, {
      action: "finding.created",
      recordType: "Finding",
      recordId: finding.id,
      recordLabel: findingNumber,
      newValues: { source: "AUDIT", severity: input.severity },
    });
    return finding;
  });
}

export async function recordManagementResponse(ctx: RequestContext, raw: unknown, _now: Date = new Date()) {
  requireStaffManage(ctx);
  const input = parse(managementResponseSchema, raw);
  const db = getDb();
  await assertActiveUser(db, ctx.organizationId, input.managementOwnerId);
  const finding = await db.finding.findFirst({
    where: { organizationId: ctx.organizationId, findingNumber: input.findingNumber },
    include: { auditDetail: true },
  });
  if (!finding?.auditDetail) throw notFound("Audit finding");
  const respondedOn = toDate(input.respondedOn);
  return db.$transaction(async (tx) => {
    const existing = await tx.managementResponse.findUnique({ where: { findingId: finding.id } });
    if (existing) {
      if (input.rowVersion != null && existing.rowVersion !== input.rowVersion) throw stale();
      const next = {
        disposition: input.disposition,
        responseText: input.responseText,
        managementOwnerId: input.managementOwnerId,
        respondedOn,
        remediationCommitment: input.remediationCommitment ?? null,
      };
      const change = diff(existing as unknown as Record<string, unknown>, next);
      const updated = await tx.managementResponse.update({
        where: { id: existing.id },
        data: { ...next, rowVersion: { increment: 1 } },
      });
      if (change.changed) {
        await recordAudit(tx, ctx, {
          action: "audit_engagement.management_response_updated",
          recordType: "ManagementResponse",
          recordId: updated.id,
          recordLabel: finding.findingNumber,
          previousValues: change.previous,
          newValues: change.next,
        });
      }
      return updated;
    }
    const created = await tx.managementResponse.create({
      data: {
        organizationId: ctx.organizationId,
        findingId: finding.id,
        disposition: input.disposition,
        responseText: input.responseText,
        managementOwnerId: input.managementOwnerId,
        respondedOn,
        remediationCommitment: input.remediationCommitment ?? null,
        createdById: ctx.userId,
      },
    });
    await recordAudit(tx, ctx, {
      action: "audit_engagement.management_response_recorded",
      recordType: "ManagementResponse",
      recordId: created.id,
      recordLabel: finding.findingNumber,
      newValues: { disposition: input.disposition },
    });
    return created;
  });
}

export async function createRemediationCommitment(ctx: RequestContext, requestNumber: string, raw: unknown, now: Date = new Date()) {
  requireStaffManage(ctx);
  parse(requestNumberSchema, requestNumber);
  const { remediationInputSchema } = await import("@/server/domains/remediation/schemas");
  const input = parse(remediationInputSchema, raw);
  const dueDate = toDate(input.dueDate);
  const today = todayUtc(now);
  if (dueDate < today) {
    throw validation("Some fields need attention.", [{ path: "dueDate", message: "The due date must be today or later." }]);
  }
  const db = getDb();
  await assertActiveUser(db, ctx.organizationId, input.ownerId);
  return db.$transaction(async (tx) => {
    const request = await tx.auditRequest.findFirst({
      where: { organizationId: ctx.organizationId, requestNumber },
      include: { engagement: { select: { engagementNumber: true } } },
    });
    if (!request) throw notFound("Audit request");
    const actionNumber = await allocateIdentifier(tx, ctx.organizationId, "REMEDIATION", now);
    const estimatedCost = input.estimatedCost === undefined ? null : input.estimatedCost.toFixed(2);
    const action = await tx.remediationAction.create({
      data: {
        organizationId: ctx.organizationId,
        actionNumber,
        auditRequestId: request.id,
        title: input.title,
        description: input.description ?? null,
        ownerId: input.ownerId,
        originalDueDate: dueDate,
        currentDueDate: dueDate,
        estimatedCost,
        estimatedRiskReduction: input.estimatedRiskReduction ?? null,
        createdById: ctx.userId,
      },
    });
    await recordAudit(tx, ctx, {
      action: "remediation.created",
      recordType: "RemediationAction",
      recordId: action.id,
      recordLabel: actionNumber,
      newValues: { title: input.title, parent: request.requestNumber },
    });
    await recordAudit(tx, ctx, {
      action: "audit_engagement.remediation_commitment_created",
      recordType: AUDIT_REQUEST,
      recordId: request.id,
      recordLabel: request.requestNumber,
      newValues: { actionNumber },
    });
    return action;
  });
}

export async function createAuditorAccessGrant(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  if (!auditorAccessEnabled()) throw forbidden("External auditor access is not enabled.");
  requireGrantPermission(ctx);
  const input = parse(auditorGrantCreateSchema, raw);
  if (input.validUntil <= (input.validFrom ?? now)) {
    throw validation("Some fields need attention.", [{ path: "validUntil", message: "Access must end after it begins." }]);
  }
  const rawToken = randomBytes(32).toString("base64url");
  const tokenHash = hashToken(rawToken);
  const validFrom = input.validFrom ?? now;

  return getDb().$transaction(async (tx) => {
    const engagement = await tx.auditEngagement.findFirst({
      where: { organizationId: ctx.organizationId, engagementNumber: input.engagementNumber },
    });
    if (!engagement) throw notFound("Audit engagement");

    const grant = await tx.auditorAccessGrant.create({
      data: {
        organizationId: ctx.organizationId,
        engagementId: engagement.id,
        inviteeEmail: input.inviteeEmail,
        tokenHash,
        status: "PENDING",
        validFrom,
        validUntil: input.validUntil,
        createdById: ctx.userId,
      },
    });

    if (input.scope.length > 0) {
      await tx.auditorAccessScopeEntry.createMany({
        data: input.scope.map((s) => ({
          organizationId: ctx.organizationId,
          grantId: grant.id,
          recordType: s.recordType,
          recordId: s.recordId,
        })),
      });
    }

    await recordAudit(tx, ctx, {
      action: "audit_engagement.auditor_grant_created",
      recordType: AUDIT_GRANT,
      recordId: grant.id,
      recordLabel: input.inviteeEmail,
      newValues: { engagementNumber: input.engagementNumber, validUntil: input.validUntil.toISOString(), scopeCount: input.scope.length },
    });

    const base = process.env.APP_BASE_URL || process.env.NEXTAUTH_URL || "http://localhost:3000";
    const acceptUrl = `${base.replace(/\/$/, "")}/auditor-portal/accept?grant=${grant.id}&token=${encodeURIComponent(rawToken)}`;

    return {
      grantId: grant.id,
      acceptUrl,
      validFrom: validFrom.toISOString(),
      validUntil: input.validUntil.toISOString(),
    };
  });
}

export async function revokeAuditorAccessGrant(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  if (!auditorAccessEnabled()) throw forbidden("External auditor access is not enabled.");
  requireGrantPermission(ctx);
  const input = parse(auditorGrantRevokeSchema, raw);
  return getDb().$transaction(async (tx) => {
    const grant = await tx.auditorAccessGrant.findFirst({
      where: { id: input.grantId, organizationId: ctx.organizationId },
    });
    if (!grant) throw notFound("Auditor access grant");
    if (grant.rowVersion !== input.rowVersion) throw stale();
    if (grant.status === "REVOKED") return { id: grant.id };
    const updated = await tx.auditorAccessGrant.update({
      where: { id: grant.id },
      data: { status: "REVOKED", revokedAt: now, revokedById: ctx.userId, rowVersion: { increment: 1 } },
    });
    await recordAudit(tx, ctx, {
      action: "audit_engagement.auditor_grant_revoked",
      recordType: AUDIT_GRANT,
      recordId: grant.id,
      recordLabel: grant.inviteeEmail,
    });
    return { id: updated.id };
  });
}

export async function listAuditorAccessGrants(ctx: RequestContext, engagementNumber: string) {
  requireGrantPermission(ctx);
  parse(engagementNumberSchema, engagementNumber);
  const engagement = await loadEngagement(getDb(), ctx, { engagementNumber });
  return getDb().auditorAccessGrant.findMany({
    where: { organizationId: ctx.organizationId, engagementId: engagement.id },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      inviteeEmail: true,
      status: true,
      validFrom: true,
      validUntil: true,
      acceptedAt: true,
      revokedAt: true,
      createdAt: true,
      rowVersion: true,
      _count: { select: { scopeEntries: true } },
    },
  });
}