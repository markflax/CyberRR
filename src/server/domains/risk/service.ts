import type { Prisma } from "@/generated/prisma/client";
import type { RoleKey } from "@/generated/prisma/enums";
import { diff, recordAudit } from "@/server/audit/audit";
import {
  RISK_ACCESS_SELECT,
  can,
  canViewRisk,
  requireOnRisk,
  requirePermission,
  riskVisibilityWhere,
  type RequestContext,
} from "@/server/authz/authorize";
import { scopeWriteBlocker } from "@/server/authz/scope";
import { getDb, type Db, type Tx } from "@/server/db";
import { conflict, forbidden, notFound, validation, workflow } from "@/server/errors";
import { allocateIdentifier } from "@/server/domains/ids";
import { WORKFLOW_VERSION, transitionBlocker } from "@/server/domains/workflow/lifecycle";
import { parse, toDate, todayUtc } from "@/server/validation";
import {
  assignOwnerSchema,
  buildRiskStatement,
  lifecycleDecisionSchema,
  riskFilterSchema,
  riskInputSchema,
  riskListQuerySchema,
  riskUpdateSchema,
  type RiskFilters,
  type RiskInput,
} from "./schemas";

/** Roles that may be held accountable for a risk. The CISO is eligible but is never assigned by default. */
export const OWNER_ELIGIBLE_ROLES: RoleKey[] = ["BUSINESS_RISK_OWNER", "EXECUTIVE", "CISO"];

// ───────────────────────────── Reference checks ─────────────────────────────

async function assertReferences(
  db: Db | Tx,
  organizationId: string,
  refs: {
    categoryId?: string;
    legalEntityId?: string | null;
    regionId?: string | null;
    businessUnitId?: string | null;
    userIds?: (string | null | undefined)[];
  },
): Promise<void> {
  if (refs.categoryId) {
    const category = await db.riskCategory.findFirst({ where: { id: refs.categoryId, organizationId } });
    if (!category) throw validation("Some fields need attention.", [{ path: "categoryId", message: "Select a valid category." }]);
    if (category.status !== "ACTIVE") {
      throw validation("Some fields need attention.", [{ path: "categoryId", message: "This category has been retired." }]);
    }
  }
  const checks: [string, string | null | undefined, Promise<number>][] = [];
  if (refs.legalEntityId) checks.push(["legalEntityId", refs.legalEntityId, db.legalEntity.count({ where: { id: refs.legalEntityId, organizationId } })]);
  if (refs.regionId) checks.push(["regionId", refs.regionId, db.region.count({ where: { id: refs.regionId, organizationId } })]);
  if (refs.businessUnitId) checks.push(["businessUnitId", refs.businessUnitId, db.businessUnit.count({ where: { id: refs.businessUnitId, organizationId } })]);
  for (const [path, , promise] of checks) {
    if ((await promise) !== 1) throw validation("Some fields need attention.", [{ path, message: "Select a valid value." }]);
  }
  const userIds = [...new Set((refs.userIds ?? []).filter((id): id is string => !!id))];
  if (userIds.length > 0) {
    const found = await db.user.count({ where: { id: { in: userIds }, organizationId, isActive: true } });
    if (found !== userIds.length) throw validation("One of the selected people is not an active user in this organization.");
  }
}

async function assertOwnerEligible(db: Db | Tx, organizationId: string, ownerId: string): Promise<void> {
  const owner = await db.user.findFirst({
    where: { id: ownerId, organizationId, isActive: true },
    include: { roles: true },
  });
  if (!owner) throw validation("Some fields need attention.", [{ path: "ownerId", message: "Select an active user." }]);
  if (!owner.roles.some((r) => OWNER_ELIGIBLE_ROLES.includes(r.role))) {
    throw validation("Some fields need attention.", [
      { path: "ownerId", message: "The accountable owner must hold a Business Risk Owner or Executive role." },
    ]);
  }
}

// ───────────────────────────── Create and update ─────────────────────────────

export async function createRisk(ctx: RequestContext, raw: unknown) {
  const input = await prepareNewRisk(ctx, raw);
  return getDb().$transaction((tx) => insertNewRisk(tx, ctx, input));
}

/**
 * Authorizes and validates a new risk and its references, without writing anything. Shared by
 * risk creation and by proposing a risk from a finding or an exception, which then write it with
 * `insertNewRisk` in their own transaction.
 */
export async function prepareNewRisk(ctx: RequestContext, raw: unknown): Promise<RiskInput> {
  requirePermission(ctx, "risk.create");
  const input = parse(riskInputSchema, raw);
  const db = getDb();

  if (toDate(input.dateIdentified) > todayUtc()) {
    throw validation("Some fields need attention.", [{ path: "dateIdentified", message: "The date identified cannot be in the future." }]);
  }
  if (input.ownerId && !can(ctx, "risk.assignOwner") && input.ownerId !== ctx.userId) {
    throw forbidden("You can propose yourself as owner, but assigning another owner requires risk management authority.");
  }
  await assertReferences(db, ctx.organizationId, {
    categoryId: input.categoryId,
    legalEntityId: input.legalEntityId,
    regionId: input.regionId,
    businessUnitId: input.businessUnitId,
    userIds: [input.executiveSponsorId, input.securityRiskManagerId],
  });
  if (input.ownerId) await assertOwnerEligible(db, ctx.organizationId, input.ownerId);
  return input;
}

/**
 * Writes a new Draft risk and its audit event. The caller has already authorized the action and
 * validated the input and its references, and must run this inside its transaction.
 */
export async function insertNewRisk(
  tx: Tx,
  ctx: RequestContext,
  input: RiskInput,
  options: { sourceSystem?: string; importBatchId?: string } = {},
) {
  const blocker = scopeWriteBlocker(ctx.scope, {
    businessUnitId: input.businessUnitId ?? null,
    legalEntityId: input.legalEntityId ?? null,
    regionId: input.regionId ?? null,
  });
  if (blocker) throw forbidden(blocker);
  const riskNumber = await allocateIdentifier(tx, ctx.organizationId, "RISK");
  const risk = await tx.risk.create({
    data: {
      organizationId: ctx.organizationId,
      riskNumber,
      title: input.title,
      executiveSummary: input.executiveSummary,
      description: input.description,
      threatOrCondition: input.threatOrCondition,
      riskEvent: input.riskEvent,
      affectedAssetOrProcess: input.affectedAssetOrProcess,
      businessConsequence: input.businessConsequence,
      riskStatement: buildRiskStatement(input),
      categoryId: input.categoryId,
      riskSource: input.riskSource,
      threatSource: input.threatSource,
      vulnerability: input.vulnerability,
      rootCause: input.rootCause,
      dateIdentified: toDate(input.dateIdentified),
      identifiedById: ctx.userId,
      classification: input.classification,
      legalEntityId: input.legalEntityId,
      regionId: input.regionId,
      businessUnitId: input.businessUnitId,
      ownerId: input.ownerId,
      executiveSponsorId: input.executiveSponsorId,
      securityRiskManagerId: input.securityRiskManagerId,
      createdById: ctx.userId,
    },
  });
  await recordAudit(tx, ctx, {
    action: "risk.created",
    recordType: "Risk",
    recordId: risk.id,
    recordLabel: risk.riskNumber,
    newValues: {
      title: risk.title,
      riskStatement: risk.riskStatement,
      categoryId: risk.categoryId,
      classification: risk.classification,
      ownerId: risk.ownerId,
      lifecycleStatus: risk.lifecycleStatus,
      ...(options.importBatchId ? { importBatchId: options.importBatchId } : {}),
    },
    sourceSystem: options.sourceSystem,
  });
  return risk;
}

const IDENTIFICATION_FIELDS = [
  "title",
  "threatOrCondition",
  "riskEvent",
  "affectedAssetOrProcess",
  "businessConsequence",
  "categoryId",
] as const;

export async function updateRisk(ctx: RequestContext, riskId: string, raw: unknown) {
  const input = parse(riskUpdateSchema, raw);
  const db = getDb();
  const existing = await db.risk.findFirst({ where: { id: riskId, organizationId: ctx.organizationId } });
  requireOnRisk(ctx, "risk.edit", existing);
  const risk = existing!;
  if (risk.isArchived || risk.lifecycleStatus === "CLOSED") throw workflow("Closed or archived risks cannot be edited.");

  await assertReferences(db, ctx.organizationId, {
    categoryId: input.categoryId !== risk.categoryId ? input.categoryId : undefined,
    legalEntityId: input.legalEntityId,
    regionId: input.regionId,
    businessUnitId: input.businessUnitId,
    userIds: [input.executiveSponsorId, input.securityRiskManagerId],
  });

  const next = {
    title: input.title,
    executiveSummary: input.executiveSummary ?? null,
    description: input.description ?? null,
    threatOrCondition: input.threatOrCondition,
    riskEvent: input.riskEvent,
    affectedAssetOrProcess: input.affectedAssetOrProcess,
    businessConsequence: input.businessConsequence,
    riskStatement: buildRiskStatement(input),
    categoryId: input.categoryId,
    riskSource: input.riskSource ?? null,
    threatSource: input.threatSource ?? null,
    vulnerability: input.vulnerability ?? null,
    rootCause: input.rootCause ?? null,
    dateIdentified: toDate(input.dateIdentified),
    classification: input.classification,
    legalEntityId: input.legalEntityId ?? null,
    regionId: input.regionId ?? null,
    businessUnitId: input.businessUnitId ?? null,
    executiveSponsorId: input.executiveSponsorId ?? null,
    securityRiskManagerId: input.securityRiskManagerId ?? null,
  };
  const change = diff(risk as unknown as Record<string, unknown>, next);
  if (!change.changed) return risk;
  const moved =
    next.businessUnitId !== risk.businessUnitId || next.legalEntityId !== risk.legalEntityId || next.regionId !== risk.regionId;
  const placementBlocker = moved ? scopeWriteBlocker(ctx.scope, next) : null;
  if (placementBlocker) throw forbidden(placementBlocker);

  // A material change to what is being assessed would invalidate an approval in flight.
  const material = IDENTIFICATION_FIELDS.some((f) => f in change.next);
  if (material && risk.approvalStatus === "PENDING") {
    throw workflow("This risk has an assessment awaiting approval. Decide or return the approval before changing the risk definition.");
  }

  return db.$transaction(async (tx) => {
    const updated = await tx.risk.updateMany({
      where: { id: risk.id, organizationId: ctx.organizationId, rowVersion: input.rowVersion },
      data: { ...next, rowVersion: { increment: 1 } },
    });
    if (updated.count !== 1) {
      throw conflict("This risk was changed by someone else while you were editing. Reload the page and reapply your changes.");
    }
    await recordAudit(tx, ctx, {
      action: "risk.updated",
      recordType: "Risk",
      recordId: risk.id,
      recordLabel: risk.riskNumber,
      previousValues: change.previous,
      newValues: change.next,
    });
    return tx.risk.findUniqueOrThrow({ where: { id: risk.id } });
  });
}

export async function assignOwner(ctx: RequestContext, riskId: string, raw: unknown) {
  const input = parse(assignOwnerSchema, raw);
  const db = getDb();
  const risk = await db.risk.findFirst({ where: { id: riskId, organizationId: ctx.organizationId } });
  requireOnRisk(ctx, "risk.assignOwner", risk);
  if (risk!.isArchived || risk!.lifecycleStatus === "CLOSED") throw workflow("Closed or archived risks cannot be reassigned.");
  if (risk!.ownerId === input.ownerId) return risk!;
  await assertOwnerEligible(db, ctx.organizationId, input.ownerId);

  return db.$transaction(async (tx) => {
    const updated = await tx.risk.update({
      where: { id: risk!.id },
      data: { ownerId: input.ownerId, rowVersion: { increment: 1 } },
    });
    await recordAudit(tx, ctx, {
      action: "risk.owner_assigned",
      recordType: "Risk",
      recordId: risk!.id,
      recordLabel: risk!.riskNumber,
      previousValues: { ownerId: risk!.ownerId },
      newValues: { ownerId: input.ownerId },
      rationale: input.rationale,
    });
    return updated;
  });
}

/** Draft to Identified: the risk becomes active exposure and must have an accountable owner. */
export async function identifyRisk(ctx: RequestContext, riskId: string) {
  const db = getDb();
  const risk = await db.risk.findFirst({ where: { id: riskId, organizationId: ctx.organizationId } });
  requireOnRisk(ctx, "risk.edit", risk);
  const blocker = transitionBlocker(risk!.lifecycleStatus, "IDENTIFIED", { hasOwner: !!risk!.ownerId });
  if (blocker) throw workflow(blocker);

  return db.$transaction(async (tx) => {
    const updated = await tx.risk.updateMany({
      where: { id: risk!.id, lifecycleStatus: "DRAFT" },
      data: { lifecycleStatus: "IDENTIFIED", rowVersion: { increment: 1 } },
    });
    if (updated.count !== 1) throw conflict("This risk has already moved on. Reload the page.");
    await recordAudit(tx, ctx, {
      action: "risk.lifecycle_changed",
      recordType: "Risk",
      recordId: risk!.id,
      recordLabel: risk!.riskNumber,
      previousValues: { lifecycleStatus: "DRAFT" },
      newValues: { lifecycleStatus: "IDENTIFIED", workflowVersion: WORKFLOW_VERSION },
    });
    return tx.risk.findUniqueOrThrow({ where: { id: risk!.id } });
  });
}

/**
 * Monitoring to Closed. Closing states that the exposure no longer exists (for example the
 * system was retired). It is not a way to stop reporting a risk that is still there, so:
 * the risk must be in Monitoring, nothing may be unfinished, a reason is required, and the
 * accountable owner cannot close their own risk. Closed risks are kept, never deleted.
 */
export async function closeRisk(ctx: RequestContext, riskId: string, raw: unknown) {
  const input = parse(lifecycleDecisionSchema, raw);
  const db = getDb();
  const risk = await db.risk.findFirst({
    where: { id: riskId, organizationId: ctx.organizationId },
    include: { treatments: { select: { treatmentNumber: true, status: true } } },
  });
  requireOnRisk(ctx, "risk.close", risk);
  const r = risk!;
  if (r.isArchived) throw workflow("Archived risks cannot be closed.");
  if (r.ownerId === ctx.userId) throw forbidden("Segregation of duties: the accountable owner cannot close their own risk.");
  const blocker = transitionBlocker(r.lifecycleStatus, "CLOSED", { hasOwner: !!r.ownerId });
  if (blocker) throw workflow(blocker);
  const unfinished = r.treatments.filter((t) => ["PLANNED", "IN_PROGRESS", "COMPLETED_SELF_REPORTED"].includes(t.status));
  if (unfinished.length > 0) {
    throw workflow(`Finish, validate or cancel the open treatments first: ${unfinished.map((t) => t.treatmentNumber).join(", ")}.`);
  }

  return db.$transaction(async (tx) => {
    const updated = await tx.risk.updateMany({
      where: { id: r.id, lifecycleStatus: "MONITORING" },
      data: { lifecycleStatus: "CLOSED", monitoringStatus: "NOT_STARTED", rowVersion: { increment: 1 } },
    });
    if (updated.count !== 1) throw conflict("This risk has already moved on. Reload the page.");
    await recordAudit(tx, ctx, {
      action: "risk.closed",
      recordType: "Risk",
      recordId: r.id,
      recordLabel: r.riskNumber,
      previousValues: { lifecycleStatus: r.lifecycleStatus },
      // The position at closure is recorded so the decision can be judged later.
      newValues: {
        lifecycleStatus: "CLOSED",
        workflowVersion: WORKFLOW_VERSION,
        residualScoreAtClosure: r.residualScore,
        residualRatingAtClosure: r.residualRating,
        appetiteStatusAtClosure: r.appetiteStatus,
      },
      rationale: input.rationale,
    });
    return { id: r.id, riskNumber: r.riskNumber };
  });
}

/**
 * Closed to Assessment. A reopened risk keeps its last approved position, which is by then
 * out of date, so it returns to Assessment and counts as open exposure again immediately.
 */
export async function reopenRisk(ctx: RequestContext, riskId: string, raw: unknown) {
  const input = parse(lifecycleDecisionSchema, raw);
  const db = getDb();
  const risk = await db.risk.findFirst({ where: { id: riskId, organizationId: ctx.organizationId } });
  requireOnRisk(ctx, "risk.reopen", risk);
  const r = risk!;
  if (r.isArchived) throw workflow("Archived risks cannot be reopened.");
  if (r.lifecycleStatus !== "CLOSED") throw workflow("Only a closed risk can be reopened.");

  return db.$transaction(async (tx) => {
    const updated = await tx.risk.updateMany({
      where: { id: r.id, lifecycleStatus: "CLOSED" },
      data: { lifecycleStatus: "ASSESSMENT", rowVersion: { increment: 1 } },
    });
    if (updated.count !== 1) throw conflict("This risk has already been reopened. Reload the page.");
    await recordAudit(tx, ctx, {
      action: "risk.reopened",
      recordType: "Risk",
      recordId: r.id,
      recordLabel: r.riskNumber,
      previousValues: { lifecycleStatus: "CLOSED" },
      newValues: { lifecycleStatus: "ASSESSMENT", workflowVersion: WORKFLOW_VERSION },
      rationale: input.rationale,
    });
    return { id: r.id, riskNumber: r.riskNumber };
  });
}

// ───────────────────────────── Queries ─────────────────────────────

const OPEN_TREATMENT = { status: { in: ["PLANNED", "IN_PROGRESS"] as ("PLANNED" | "IN_PROGRESS")[] } };

/** Translates register filters into a query. Does not include visibility; see riskScopeWhere. */
export function riskFilterWhere(f: RiskFilters, now: Date = new Date()): Prisma.RiskWhereInput {
  const today = todayUtc(now);
  const and: Prisma.RiskWhereInput[] = [{ isArchived: f.archived ? true : false }];
  // Closed risks are kept but are not current exposure. They appear only when asked for,
  // so that every count of open risk excludes them by the same rule.
  if (f.lifecycleStatus !== "CLOSED" && !f.archived) and.push({ lifecycleStatus: { not: "CLOSED" } });

  if (f.q) {
    and.push({
      OR: [
        { riskNumber: { contains: f.q, mode: "insensitive" } },
        { title: { contains: f.q, mode: "insensitive" } },
        { riskStatement: { contains: f.q, mode: "insensitive" } },
      ],
    });
  }
  if (f.categoryId) and.push({ categoryId: f.categoryId });
  if (f.ownerId) and.push({ ownerId: f.ownerId });
  if (f.businessUnitId) and.push({ businessUnitId: f.businessUnitId });
  if (f.legalEntityId) and.push({ legalEntityId: f.legalEntityId });
  if (f.regionId) and.push({ regionId: f.regionId });
  if (f.lifecycleStatus) and.push({ lifecycleStatus: f.lifecycleStatus });
  if (f.assessmentState) and.push({ assessmentState: f.assessmentState });
  if (f.appetiteStatus) and.push({ appetiteStatus: f.appetiteStatus });
  if (f.treatmentStrategy) and.push({ treatmentStrategy: f.treatmentStrategy });
  if (f.residualRating === "UNASSESSED") and.push({ residualRating: null });
  else if (f.residualRating) and.push({ residualRating: f.residualRating });
  if (f.inherentRating) and.push({ inherentRating: f.inherentRating });
  if (f.targetRating) and.push({ targetRating: f.targetRating });
  if (f.stage && f.likelihood && f.impact) {
    and.push({ [`${f.stage}Likelihood`]: f.likelihood, [`${f.stage}Impact`]: f.impact } as Prisma.RiskWhereInput);
  }
  if (f.noOwner) and.push({ ownerId: null });
  if (f.reviewOverdue) and.push({ nextReviewDate: { lt: today } });
  if (f.treatmentOverdue) and.push({ treatments: { some: { ...OPEN_TREATMENT, currentDueDate: { lt: today } } } });
  if (f.treatmentAwaitingValidation) and.push({ treatments: { some: { status: "COMPLETED_SELF_REPORTED" } } });
  if (f.breachWithoutTreatment) {
    and.push({
      appetiteStatus: { in: ["OUTSIDE_APPETITE", "OUTSIDE_TOLERANCE"] },
      treatments: { none: OPEN_TREATMENT },
    });
  }
  if (f.identifiedWithinDays) {
    and.push({ dateIdentified: { gte: new Date(today.getTime() - f.identifiedWithinDays * 86_400_000) } });
  }
  return { AND: and };
}

/** Visibility plus filters: the single query definition behind lists, exports, the API and dashboard counts. */
export function riskScopeWhere(ctx: RequestContext, filters: RiskFilters, now?: Date): Prisma.RiskWhereInput {
  return { AND: [riskVisibilityWhere(ctx), riskFilterWhere(filters, now)] };
}

const LIST_SELECT = {
  id: true,
  riskNumber: true,
  title: true,
  classification: true,
  lifecycleStatus: true,
  assessmentState: true,
  approvalStatus: true,
  treatmentStrategy: true,
  appetiteStatus: true,
  inherentScore: true,
  inherentRating: true,
  residualLikelihood: true,
  residualImpact: true,
  residualScore: true,
  residualRating: true,
  targetScore: true,
  targetRating: true,
  nextReviewDate: true,
  dateIdentified: true,
  updatedAt: true,
  category: { select: { id: true, name: true } },
  owner: { select: { id: true, name: true } },
  businessUnit: { select: { id: true, name: true } },
  region: { select: { id: true, name: true } },
} satisfies Prisma.RiskSelect;

export type RiskListRow = Prisma.RiskGetPayload<{ select: typeof LIST_SELECT }>;

function orderBy(sort: string, dir: "asc" | "desc"): Prisma.RiskOrderByWithRelationInput[] {
  const nullable = ["residualScore", "inherentScore", "targetScore", "nextReviewDate"];
  const primary = nullable.includes(sort)
    ? ({ [sort]: { sort: dir, nulls: "last" } } as Prisma.RiskOrderByWithRelationInput)
    : ({ [sort]: dir } as Prisma.RiskOrderByWithRelationInput);
  return sort === "riskNumber" ? [primary] : [primary, { riskNumber: "asc" }];
}

export async function listRisks(ctx: RequestContext, rawQuery: unknown) {
  requirePermission(ctx, "risk.view");
  const query = parse(riskListQuerySchema, rawQuery);
  const where = riskScopeWhere(ctx, query);
  const db = getDb();
  const [total, rows] = await Promise.all([
    db.risk.count({ where }),
    db.risk.findMany({
      where,
      select: LIST_SELECT,
      orderBy: orderBy(query.sort, query.dir),
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);
  return { rows, total, page: query.page, pageSize: query.pageSize, sort: query.sort, dir: query.dir, query };
}

const MY_RISK_SELECT = {
  id: true,
  riskNumber: true,
  title: true,
  lifecycleStatus: true,
  assessmentState: true,
  residualScore: true,
  residualRating: true,
  appetiteStatus: true,
  nextReviewDate: true,
  ownerId: true,
  executiveSponsorId: true,
  securityRiskManagerId: true,
} satisfies Prisma.RiskSelect;

export type MyRiskRow = Prisma.RiskGetPayload<{ select: typeof MY_RISK_SELECT }>;

/**
 * Open risks on which the caller is the accountable owner, executive sponsor or risk manager.
 * Closed and archived risks are left out, as in the register. The caller's own visibility rules
 * still apply. Unassessed risks are counted separately and never as low; every risk outside
 * appetite is counted, whatever its treatment strategy.
 */
export async function listMyRisks(ctx: RequestContext, limit: number) {
  requirePermission(ctx, "risk.view");
  const db = getDb();
  const where: Prisma.RiskWhereInput = {
    AND: [
      riskScopeWhere(ctx, {}),
      { OR: [{ ownerId: ctx.userId }, { executiveSponsorId: ctx.userId }, { securityRiskManagerId: ctx.userId }] },
    ],
  };
  const [total, unassessed, outsideAppetite, rows] = await Promise.all([
    db.risk.count({ where }),
    db.risk.count({ where: { AND: [where, { residualRating: null }] } }),
    db.risk.count({ where: { AND: [where, { appetiteStatus: { in: ["OUTSIDE_APPETITE", "OUTSIDE_TOLERANCE"] } }] } }),
    db.risk.findMany({
      where,
      select: MY_RISK_SELECT,
      orderBy: [{ residualScore: { sort: "desc", nulls: "last" } }, { riskNumber: "asc" }],
      take: limit,
    }),
  ]);
  return { rows, total, unassessed, outsideAppetite };
}

/** All matching rows for export, capped. Requires export permission in addition to view. */
export async function exportRisks(ctx: RequestContext, rawFilters: unknown, limit = 10_000) {
  requirePermission(ctx, "risk.export");
  const filters = parse(riskFilterSchema, rawFilters);
  const db = getDb();
  const rows = await db.risk.findMany({
    where: riskScopeWhere(ctx, filters),
    select: { ...LIST_SELECT, riskStatement: true, inherentLikelihood: true, inherentImpact: true, targetLikelihood: true, targetImpact: true, lastAssessedAt: true },
    orderBy: { riskNumber: "asc" },
    take: limit,
  });
  await db.$transaction((tx) =>
    recordAudit(tx, ctx, {
      action: "risk.exported",
      recordType: "RiskRegister",
      recordId: ctx.organizationId,
      newValues: { format: "csv", rowCount: rows.length, filters },
    }),
  );
  return rows;
}

const DETAIL_INCLUDE = {
  category: true,
  owner: { select: { id: true, name: true, title: true } },
  executiveSponsor: { select: { id: true, name: true, title: true } },
  securityRiskManager: { select: { id: true, name: true, title: true } },
  assessor: { select: { id: true, name: true, title: true } },
  identifiedBy: { select: { id: true, name: true } },
  legalEntity: true,
  region: true,
  businessUnit: true,
  controls: { include: { control: { include: { owner: { select: { name: true } } } } }, orderBy: { createdAt: "asc" } },
  treatments: {
    include: {
      owner: { select: { id: true, name: true } },
      completedBy: { select: { id: true, name: true } },
      validatedBy: { select: { id: true, name: true } },
      dueDateChanges: { orderBy: { changedAt: "asc" }, include: { changedBy: { select: { name: true } } } },
    },
    orderBy: { createdAt: "desc" },
  },
  assessments: {
    orderBy: { version: "desc" },
    include: {
      assessor: { select: { id: true, name: true } },
      submittedBy: { select: { id: true, name: true } },
      approvedBy: { select: { id: true, name: true } },
      treatmentOwner: { select: { id: true, name: true } },
      scoringModelVersion: { include: { scoringModel: true } },
      impactRatings: true,
      factorRatings: true,
      controls: { include: { control: true, evidence: { select: { evidenceNumber: true } } } },
      approvals: {
        orderBy: { requestedAt: "desc" },
        include: { requestedBy: { select: { name: true } }, decidedBy: { select: { name: true } } },
      },
    },
  },
} satisfies Prisma.RiskInclude;

export type RiskDetail = Prisma.RiskGetPayload<{ include: typeof DETAIL_INCLUDE }>;

/** Loads a risk by its permanent identifier, or throws not found when it is outside the caller's view. */
export async function getRiskByNumber(ctx: RequestContext, riskNumber: string): Promise<RiskDetail> {
  const risk = await getDb().risk.findFirst({
    where: { organizationId: ctx.organizationId, riskNumber },
    include: DETAIL_INCLUDE,
  });
  requireOnRisk(ctx, "risk.view", risk);
  return risk!;
}

/** Access fields and edit state only, for services that need to authorize before doing work. */
export async function loadRiskAccess(db: Db | Tx, ctx: RequestContext, riskId: string) {
  const risk = await db.risk.findFirst({
    where: { id: riskId, organizationId: ctx.organizationId },
    select: { ...RISK_ACCESS_SELECT, id: true, riskNumber: true, isArchived: true, lifecycleStatus: true },
  });
  if (!risk) throw notFound("Risk");
  return risk;
}

/**
 * A risk the caller can see, by its permanent identifier, for other domains that link to risks.
 * A risk outside the caller's organization or clearance is reported as not found.
 */
export async function findVisibleRiskByNumber(db: Db | Tx, ctx: RequestContext, riskNumber: string) {
  const risk = await db.risk.findFirst({
    where: { organizationId: ctx.organizationId, riskNumber },
    select: { ...RISK_ACCESS_SELECT, id: true, riskNumber: true, title: true, businessUnitId: true, regionId: true, legalEntityId: true },
  });
  if (!risk || !canViewRisk(ctx, risk)) throw notFound("Risk");
  return risk;
}

/** Lookups for forms and filters, scoped to the caller's organization. */
export async function getRiskFormOptions(ctx: RequestContext) {
  requirePermission(ctx, "risk.view");
  const db = getDb();
  const org = { organizationId: ctx.organizationId };
  const [categories, legalEntities, regions, businessUnits, users] = await Promise.all([
    db.riskCategory.findMany({ where: { ...org, status: "ACTIVE" }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.legalEntity.findMany({ where: org, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.region.findMany({ where: org, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.businessUnit.findMany({ where: org, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.user.findMany({
      where: { ...org, isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, title: true, roles: { select: { role: true } } },
    }),
  ]);
  const people = users.map((u) => ({ id: u.id, name: u.name, title: u.title, roles: u.roles.map((r) => r.role) }));
  return {
    categories,
    legalEntities,
    regions,
    businessUnits,
    people,
    ownerCandidates: people.filter((p) => p.roles.some((r) => OWNER_ELIGIBLE_ROLES.includes(r))),
  };
}
