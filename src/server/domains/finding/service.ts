import { z } from "zod";
import type { FindingLinkTarget } from "@/generated/prisma/enums";
import { Prisma } from "@/generated/prisma/client";
import { diff, recordAudit } from "@/server/audit/audit";
import {
  ASSESSMENT_ACCESS_SELECT,
  ASSET_ACCESS_SELECT,
  can,
  canViewAssessment,
  canOnFinding,
  canViewAsset,
  canViewException,
  canViewFinding,
  canViewRisk,
  EXCEPTION_ACCESS_SELECT,
  FINDING_ACCESS_SELECT,
  findingVisibilityWhere,
  requireOnFinding,
  requirePermission,
  RISK_ACCESS_SELECT,
  type RequestContext,
} from "@/server/authz/authorize";
import { scopeWriteBlocker } from "@/server/authz/scope";
import { getDb, type Db, type Tx } from "@/server/db";
import { conflict, forbidden, notFound, validation, workflow, type FieldIssue } from "@/server/errors";
import { findControlForEvidence } from "@/server/domains/control/service";
import { findExceptionForEvidence } from "@/server/domains/exception/service";
import { allocateIdentifier } from "@/server/domains/ids";
import { findVisibleAssetByNumber } from "@/server/domains/inventory/service";
import { findVisibleRiskByNumber } from "@/server/domains/risk/service";
import { parse, todayUtc, toDate } from "@/server/validation";
import { isControlDeficiency, retestPending } from "./deficiency";
import { ACTIVE_FINDING_STATUSES, findingCloseBlocker, identifiedOnBlocker, statusOnReopen, targetDateBlocker, triageBlocker, untriagedBlocker } from "./rules";
import {
  findingCloseSchema,
  findingFilterSchema,
  findingInputSchema,
  findingLinkSchema,
  findingListQuerySchema,
  findingNumberSchema,
  findingReopenSchema,
  findingUnlinkSchema,
  findingUpdateSchema,
  type FindingFilters,
  type FindingInput,
} from "./schemas";

/**
 * The findings register (G11, plan section 5.5): one register for findings from every source.
 *
 * - Visibility follows the risk rules: `finding.view`, then named party (owner or creator), or
 *   clearance for the classification and the caller's business unit, legal entity and region scope.
 *   A finding the caller cannot see is reported as not found.
 * - `finding.create` records one; `finding.manage` ("any", or "party" for findings the person owns
 *   or created) edits, links, closes and reopens it. Every change is audited in its transaction and
 *   carries `rowVersion`; a stale one is refused.
 * - Linking needs access to both sides: `finding.manage` on the finding and sight of the risk,
 *   control, exception or asset. Linked records the caller cannot see are counted, never described.
 * - Closing a finding never closes, accepts or rescores a linked risk.
 * - A finding an assessment's rules proposed (G16) is triaged first, in `triage.ts`; until it is
 *   accepted it cannot be edited, linked, closed or remediated.
 */

const PERSON = { select: { id: true, name: true, title: true } } as const;
const ID_FORMAT = z.string().min(1).max(64);
const stale = () => conflict("This finding was changed by someone else while you were working on it. Reload the page and reapply your changes.");

// ───────────────────────────── Register ─────────────────────────────

const FINDING_LIST_SELECT = {
  ...FINDING_ACCESS_SELECT,
  id: true,
  findingNumber: true,
  title: true,
  severity: true,
  status: true,
  kind: true,
  source: true,
  sourceReference: true,
  identifiedOn: true,
  targetDate: true,
  rowVersion: true,
  owner: { select: { id: true, name: true } },
  _count: { select: { remediation: true, links: { where: { targetType: "RISK" } } } },
} satisfies Prisma.FindingSelect;

export type FindingListRow = Prisma.FindingGetPayload<{ select: typeof FINDING_LIST_SELECT }>;

export function findingFilterWhere(ctx: RequestContext, f: FindingFilters, today: Date = todayUtc()): Prisma.FindingWhereInput {
  const and: Prisma.FindingWhereInput[] = [];
  if (f.q) {
    and.push({
      OR: [
        { findingNumber: { contains: f.q, mode: "insensitive" } },
        { title: { contains: f.q, mode: "insensitive" } },
        { description: { contains: f.q, mode: "insensitive" } },
        { sourceReference: { contains: f.q, mode: "insensitive" } },
      ],
    });
  }
  if (f.status) and.push({ status: f.status });
  if (f.notClosed) and.push({ status: { in: [...ACTIVE_FINDING_STATUSES] } });
  if (f.severity) and.push({ severity: f.severity });
  if (f.source) and.push({ source: f.source });
  if (f.kind) and.push({ kind: f.kind });
  if (f.ownerId) and.push({ ownerId: f.ownerId });
  if (f.mine) and.push({ ownerId: ctx.userId });
  if (f.overdue) and.push({ status: { in: [...ACTIVE_FINDING_STATUSES] }, targetDate: { lt: today } });
  if (f.businessUnitId) and.push({ businessUnitId: f.businessUnitId });
  if (f.assessment) and.push({ assessment: { assessmentNumber: f.assessment } });
  return { AND: and };
}

/** The caller's visibility combined with register filters. Lists, exports and counts all use this. */
export function findingScopeWhere(ctx: RequestContext, filters: FindingFilters): Prisma.FindingWhereInput {
  return { AND: [findingVisibilityWhere(ctx), findingFilterWhere(ctx, filters)] };
}

function findingOrderBy(sort: string, dir: "asc" | "desc"): Prisma.FindingOrderByWithRelationInput[] {
  const primary = sort === "targetDate" ? { targetDate: { sort: dir, nulls: "last" as const } } : ({ [sort]: dir } as Prisma.FindingOrderByWithRelationInput);
  return sort === "findingNumber" ? [primary] : [primary, { findingNumber: "desc" }];
}

export async function listFindings(ctx: RequestContext, rawQuery: unknown = {}) {
  requirePermission(ctx, "finding.view");
  const query = parse(findingListQuerySchema, rawQuery);
  const where = findingScopeWhere(ctx, query);
  const db = getDb();
  const [total, rows] = await Promise.all([
    db.finding.count({ where }),
    db.finding.findMany({ where, select: FINDING_LIST_SELECT, orderBy: findingOrderBy(query.sort, query.dir), skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
  ]);
  return { rows, total, page: query.page, pageSize: query.pageSize, sort: query.sort, dir: query.dir };
}

/** All matching rows for export, capped, through the same filter as the register. Audited. */
export async function exportFindings(ctx: RequestContext, rawFilters: unknown, limit = 10_000) {
  requirePermission(ctx, "finding.view");
  requirePermission(ctx, "finding.export");
  const filters = parse(findingFilterSchema, rawFilters);
  const db = getDb();
  const rows = await db.finding.findMany({
    where: findingScopeWhere(ctx, filters),
    select: { ...FINDING_LIST_SELECT, description: true, rootCause: true, businessImpact: true, recommendation: true, classification: true },
    orderBy: { findingNumber: "asc" },
    take: limit,
  });
  await db.$transaction((tx) =>
    recordAudit(tx, ctx, { action: "finding.exported", recordType: "FindingRegister", recordId: ctx.organizationId, newValues: { format: "csv", rowCount: rows.length, filters } }),
  );
  return rows;
}

/** The people and organization structure the finding forms offer. */
export async function getFindingFormOptions(ctx: RequestContext) {
  requirePermission(ctx, "finding.view");
  const db = getDb();
  const org = { organizationId: ctx.organizationId };
  const named = { orderBy: { name: "asc" as const }, select: { id: true, name: true } };
  const [people, businessUnits, legalEntities, regions] = await Promise.all([
    db.user.findMany({ where: { ...org, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, title: true } }),
    db.businessUnit.findMany({ where: org, ...named }),
    db.legalEntity.findMany({ where: org, ...named }),
    db.region.findMany({ where: org, ...named }),
  ]);
  return { people, businessUnits, legalEntities, regions };
}

// ───────────────────────────── Create and edit ─────────────────────────────

async function assertReferences(db: Db | Tx, organizationId: string, input: FindingInput): Promise<void> {
  const issues: FieldIssue[] = [];
  const org = { organizationId };
  if (input.ownerId && (await db.user.count({ where: { ...org, id: input.ownerId, isActive: true } })) !== 1) issues.push({ path: "ownerId", message: "Choose an active person in this organization." });
  if (input.businessUnitId && (await db.businessUnit.count({ where: { ...org, id: input.businessUnitId } })) !== 1) issues.push({ path: "businessUnitId", message: "Choose a business unit of this organization." });
  if (input.legalEntityId && (await db.legalEntity.count({ where: { ...org, id: input.legalEntityId } })) !== 1) issues.push({ path: "legalEntityId", message: "Choose a legal entity of this organization." });
  if (input.regionId && (await db.region.count({ where: { ...org, id: input.regionId } })) !== 1) issues.push({ path: "regionId", message: "Choose a region of this organization." });
  if (issues.length > 0) throw validation("Some fields need attention.", issues);
}

function assertDates(input: FindingInput, now: Date): { identifiedOn: Date; targetDate: Date | null } {
  const identifiedOn = toDate(input.identifiedOn);
  const targetDate = input.targetDate ? toDate(input.targetDate) : null;
  const issues: FieldIssue[] = [];
  const future = identifiedOnBlocker(identifiedOn, todayUtc(now));
  if (future) issues.push({ path: "identifiedOn", message: future });
  const target = targetDateBlocker(targetDate, identifiedOn);
  if (target) issues.push({ path: "targetDate", message: target });
  if (issues.length > 0) throw validation("Some fields need attention.", issues);
  return { identifiedOn, targetDate };
}

function fieldsOf(input: FindingInput, dates: { identifiedOn: Date; targetDate: Date | null }) {
  return {
    title: input.title,
    description: input.description,
    source: input.source,
    sourceReference: input.sourceReference ?? null,
    kind: input.kind,
    severity: input.severity,
    rootCause: input.rootCause ?? null,
    businessImpact: input.businessImpact ?? null,
    recommendation: input.recommendation ?? null,
    evidenceReference: input.evidenceReference ?? null,
    classification: input.classification,
    businessUnitId: input.businessUnitId ?? null,
    legalEntityId: input.legalEntityId ?? null,
    regionId: input.regionId ?? null,
    ownerId: input.ownerId ?? null,
    identifiedOn: dates.identifiedOn,
    targetDate: dates.targetDate,
  };
}

const auditValues = (fields: Record<string, unknown>) => Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== null));

export async function createFinding(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  requirePermission(ctx, "finding.create");
  const input = parse(findingInputSchema, raw);
  const dates = assertDates(input, now);
  const db = getDb();
  await assertReferences(db, ctx.organizationId, input);
  const fields = fieldsOf(input, dates);
  const blocker = scopeWriteBlocker(ctx.scope, fields);
  if (blocker) throw forbidden(blocker);
  return db.$transaction(async (tx) => {
    const findingNumber = await allocateIdentifier(tx, ctx.organizationId, "FINDING", now);
    const finding = await tx.finding.create({ data: { organizationId: ctx.organizationId, findingNumber, createdById: ctx.userId, ...fields } });
    await recordAudit(tx, ctx, { action: "finding.created", recordType: "Finding", recordId: finding.id, recordLabel: findingNumber, newValues: auditValues(fields) });
    return finding;
  });
}

async function loadFinding(db: Db | Tx, ctx: RequestContext, findingId: string) {
  if (!ID_FORMAT.safeParse(findingId).success) throw notFound("Finding");
  return db.finding.findFirst({ where: { id: findingId, organizationId: ctx.organizationId } });
}

/** Locks the finding row for the rest of the transaction and re-reads it. */
async function lockFinding(tx: Tx, ctx: RequestContext, findingId: string) {
  await tx.$queryRaw`SELECT "id" FROM "Finding" WHERE "id" = ${findingId} AND "organizationId" = ${ctx.organizationId} FOR UPDATE`;
  return loadFinding(tx, ctx, findingId);
}

export async function updateFinding(ctx: RequestContext, findingId: string, raw: unknown, now: Date = new Date()) {
  const db = getDb();
  const current = await loadFinding(db, ctx, findingId);
  requireOnFinding(ctx, "finding.manage", current);
  const untriaged = untriagedBlocker(current.status);
  if (untriaged) throw workflow(untriaged);
  if (current.status === "CLOSED") throw workflow("A closed finding cannot be edited. Reopen it first.");
  const input = parse(findingUpdateSchema, raw);
  if (current.kind === "DEFICIENCY" && (await isControlDeficiency(db, current.id))) {
    if (input.kind !== "DEFICIENCY" || input.source !== "CONTROL_TEST" || (input.sourceReference ?? null) !== current.sourceReference) {
      throw validation("A control deficiency keeps its kind, source and test reference.", [{ path: "kind", message: "A control deficiency stays a control-test deficiency." }]);
    }
  }
  const dates = assertDates(input, now);
  const next = fieldsOf(input, dates);
  const change = diff(current as unknown as Record<string, unknown>, next);
  if (!change.changed) return current;
  await assertReferences(db, ctx.organizationId, { ...input, ownerId: "ownerId" in change.next ? input.ownerId : undefined });
  const blocker = scopeWriteBlocker(ctx.scope, next);
  if (blocker) throw forbidden(blocker);
  return db.$transaction(async (tx) => {
    const updated = await tx.finding.updateMany({
      where: { id: current.id, organizationId: ctx.organizationId, rowVersion: input.rowVersion },
      data: { ...next, rowVersion: { increment: 1 } },
    });
    if (updated.count !== 1) throw stale();
    await recordAudit(tx, ctx, { action: "finding.updated", recordType: "Finding", recordId: current.id, recordLabel: current.findingNumber, previousValues: change.previous, newValues: change.next });
    return tx.finding.findUniqueOrThrow({ where: { id: current.id } });
  });
}

// ───────────────────────────── Close and reopen ─────────────────────────────

export async function closeFinding(ctx: RequestContext, findingId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(findingCloseSchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    const finding = await lockFinding(tx, ctx, findingId);
    requireOnFinding(ctx, "finding.manage", finding);
    if (finding.rowVersion !== input.rowVersion) throw stale();
    const statuses = (await tx.remediationAction.findMany({ where: { findingId: finding.id }, select: { status: true } })).map((a) => a.status);
    const blocker = findingCloseBlocker(finding.status, statuses, await retestPending(tx, finding.id));
    if (blocker) throw workflow(blocker);
    await tx.finding.update({
      where: { id: finding.id },
      data: { status: "CLOSED", closedAt: now, closedById: ctx.userId, closureReason: input.rationale, rowVersion: { increment: 1 } },
    });
    await recordAudit(tx, ctx, {
      action: "finding.closed",
      recordType: "Finding",
      recordId: finding.id,
      recordLabel: finding.findingNumber,
      previousValues: { status: finding.status },
      newValues: { status: "CLOSED", actions: statuses.length },
      rationale: input.rationale,
    });
    return { findingNumber: finding.findingNumber };
  });
}

export async function reopenFinding(ctx: RequestContext, findingId: string, raw: unknown) {
  const input = parse(findingReopenSchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    const finding = await lockFinding(tx, ctx, findingId);
    requireOnFinding(ctx, "finding.manage", finding);
    if (finding.rowVersion !== input.rowVersion) throw stale();
    if (finding.status !== "CLOSED") throw workflow("Only a closed finding can be reopened.");
    const statuses = (await tx.remediationAction.findMany({ where: { findingId: finding.id }, select: { status: true } })).map((a) => a.status);
    const status = statusOnReopen(statuses);
    await tx.finding.update({ where: { id: finding.id }, data: { status, closedAt: null, closedById: null, closureReason: null, rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, {
      action: "finding.reopened",
      recordType: "Finding",
      recordId: finding.id,
      recordLabel: finding.findingNumber,
      previousValues: { status: "CLOSED", closedById: finding.closedById, closureReason: finding.closureReason },
      newValues: { status },
      rationale: input.rationale,
    });
    return { findingNumber: finding.findingNumber };
  });
}

// ───────────────────────────── Links ─────────────────────────────

type LinkTarget = { column: "riskId" | "controlId" | "exceptionId" | "assetId"; id: string; label: string };

/** The record to link, if the caller can see it; otherwise not found, naming the kind of record. */
async function findLinkTarget(db: Db | Tx, ctx: RequestContext, type: FindingLinkTarget, reference: string): Promise<LinkTarget> {
  switch (type) {
    case "RISK": {
      const risk = await findVisibleRiskByNumber(db, ctx, reference);
      return { column: "riskId", id: risk.id, label: risk.riskNumber };
    }
    case "CONTROL": {
      const control = await findControlForEvidence(db, ctx, { controlCode: reference });
      return { column: "controlId", id: control.id, label: control.controlCode };
    }
    case "EXCEPTION": {
      const ex = await findExceptionForEvidence(db, ctx, { exceptionNumber: reference });
      return { column: "exceptionId", id: ex.id, label: reference };
    }
    case "ASSET": {
      const asset = await findVisibleAssetByNumber(db, ctx, reference);
      return { column: "assetId", id: asset.id, label: asset.assetNumber };
    }
  }
}

export async function linkFinding(ctx: RequestContext, findingId: string, raw: unknown) {
  const input = parse(findingLinkSchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    const finding = await lockFinding(tx, ctx, findingId);
    requireOnFinding(ctx, "finding.manage", finding);
    const untriaged = untriagedBlocker(finding.status);
    if (untriaged) throw workflow(untriaged);
    if (finding.status === "CLOSED") throw workflow("Records cannot be linked to a closed finding.");
    const target = await findLinkTarget(tx, ctx, input.targetType, input.reference);
    const existing = await tx.findingLink.count({ where: { findingId: finding.id, [target.column]: target.id } });
    if (existing > 0) throw validation(`${target.label} is already linked to this finding.`, [{ path: "reference", message: "Already linked." }]);
    const link = await tx.findingLink.create({
      data: { organizationId: ctx.organizationId, findingId: finding.id, targetType: input.targetType, [target.column]: target.id, rationale: input.rationale ?? null, createdById: ctx.userId },
    });
    await tx.finding.update({ where: { id: finding.id }, data: { rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, {
      action: "finding.linked",
      recordType: "Finding",
      recordId: finding.id,
      recordLabel: finding.findingNumber,
      newValues: { linkId: link.id, targetType: input.targetType, targetId: target.id, target: target.label },
      rationale: input.rationale ?? null,
    });
    return { findingNumber: finding.findingNumber };
  });
}

export async function unlinkFinding(ctx: RequestContext, findingId: string, raw: unknown) {
  const input = parse(findingUnlinkSchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    const finding = await lockFinding(tx, ctx, findingId);
    requireOnFinding(ctx, "finding.manage", finding);
    const untriaged = untriagedBlocker(finding.status);
    if (untriaged) throw workflow(untriaged);
    const link = await tx.findingLink.findFirst({ where: { id: input.linkId, findingId: finding.id } });
    if (!link) throw notFound("Link");
    if (link.relation === "PROPOSED_RISK") throw workflow("The link to the risk proposed from this finding is kept.");
    if (link.controlId && (await isControlDeficiency(tx, finding.id))?.controlId === link.controlId) throw workflow("A control deficiency keeps its link to the deficient control.");
    await tx.findingLink.delete({ where: { id: link.id } });
    await tx.finding.update({ where: { id: finding.id }, data: { rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, {
      action: "finding.unlinked",
      recordType: "Finding",
      recordId: finding.id,
      recordLabel: finding.findingNumber,
      previousValues: { linkId: link.id, targetType: link.targetType, targetId: link.riskId ?? link.controlId ?? link.exceptionId ?? link.assetId },
      rationale: input.rationale,
    });
    return { findingNumber: finding.findingNumber };
  });
}

// ───────────────────────────── Detail ─────────────────────────────

const FINDING_DETAIL_INCLUDE = {
  owner: PERSON,
  createdBy: { select: { id: true, name: true } },
  closedBy: { select: { id: true, name: true } },
  triagedBy: { select: { id: true, name: true } },
  mergedInto: { select: { ...FINDING_ACCESS_SELECT, id: true, findingNumber: true, title: true, status: true } },
  mergedFrom: { select: { ...FINDING_ACCESS_SELECT, id: true, findingNumber: true, title: true, assessmentRuleKey: true, triagedAt: true }, orderBy: { findingNumber: "asc" } },
  assessment: { select: { ...ASSESSMENT_ACCESS_SELECT, id: true, assessmentNumber: true, title: true } },
  businessUnit: { select: { id: true, name: true } },
  legalEntity: { select: { id: true, name: true } },
  region: { select: { id: true, name: true } },
  links: {
    include: {
      risk: { select: { ...RISK_ACCESS_SELECT, id: true, riskNumber: true, title: true, lifecycleStatus: true } },
      control: { select: { id: true, controlCode: true, name: true, implementationStatus: true } },
      exception: { select: { ...EXCEPTION_ACCESS_SELECT, id: true, exceptionNumber: true, title: true, status: true } },
      asset: { select: { ...ASSET_ACCESS_SELECT, id: true, assetNumber: true, name: true, status: true } },
      createdBy: { select: { name: true } },
    },
    orderBy: { createdAt: "asc" },
  },
} satisfies Prisma.FindingInclude;

type DetailLink = Prisma.FindingLinkGetPayload<{ include: typeof FINDING_DETAIL_INCLUDE.links.include }>;

function linkVisible(ctx: RequestContext, l: DetailLink): boolean {
  if (l.risk) return canViewRisk(ctx, l.risk);
  if (l.control) return can(ctx, "control.view");
  if (l.exception) return canViewException(ctx, l.exception);
  if (l.asset) return canViewAsset(ctx, l.asset);
  return false;
}

/** A finding the caller can see, by number, with its links. Links the caller cannot see are counted, never described. */
export async function getFindingDetail(ctx: RequestContext, findingNumber: string) {
  if (!findingNumberSchema.safeParse(findingNumber).success) throw notFound("Finding");
  const db = getDb();
  const finding = await db.finding.findFirst({ where: { organizationId: ctx.organizationId, findingNumber }, include: FINDING_DETAIL_INCLUDE });
  if (!finding || !canViewFinding(ctx, finding)) throw notFound("Finding");
  const { links: allLinks, mergedInto, mergedFrom: allMergedFrom, assessment, ...rest } = finding;
  const links = allLinks.filter((l) => linkVisible(ctx, l));
  const mergedFrom = allMergedFrom.filter((m) => canViewFinding(ctx, m));
  const accepted = untriagedBlocker(finding.status) === null;
  const triageable = can(ctx, "finding.triage") && finding.status === "PROPOSED";
  return {
    finding: rest,
    links: { rows: links, hidden: allLinks.length - links.length },
    mergedInto: mergedInto && canViewFinding(ctx, mergedInto) ? { visible: true as const, findingNumber: mergedInto.findingNumber, title: mergedInto.title, status: mergedInto.status } : mergedInto ? { visible: false as const } : null,
    mergedFrom: { rows: mergedFrom, hidden: allMergedFrom.length - mergedFrom.length },
    assessment: assessment ? { assessmentNumber: assessment.assessmentNumber, title: assessment.title, visible: canViewAssessment(ctx, assessment) } : null,
    can: {
      manage: accepted && canOnFinding(ctx, "finding.manage", finding),
      proposeRisk: accepted && can(ctx, "risk.create") && canOnFinding(ctx, "finding.manage", finding) && finding.status !== "CLOSED",
      addRemediation: accepted && can(ctx, "remediation.manage") && finding.status !== "CLOSED",
      triage: triageable,
      triageBlocker: triageable ? triageBlocker(finding, ctx.userId) : null,
    },
  };
}

export type FindingDetail = Awaited<ReturnType<typeof getFindingDetail>>;

/** The id and access fields of a visible finding, for other domains that act on it. Not found otherwise. */
export async function findVisibleFinding(db: Db | Tx, ctx: RequestContext, where: { id: string } | { findingNumber: string }) {
  if ("id" in where && !ID_FORMAT.safeParse(where.id).success) throw notFound("Finding");
  if ("findingNumber" in where && !findingNumberSchema.safeParse(where.findingNumber).success) throw notFound("Finding");
  const finding = await db.finding.findFirst({
    where: { organizationId: ctx.organizationId, ...where },
    select: { ...FINDING_ACCESS_SELECT, id: true, findingNumber: true, title: true, status: true, rowVersion: true },
  });
  if (!finding || !canViewFinding(ctx, finding)) throw notFound("Finding");
  return finding;
}

/** Locks a visible finding for the rest of the transaction, so a new action and a closure are serialized. */
export async function lockVisibleFinding(tx: Tx, ctx: RequestContext, findingId: string) {
  await tx.$queryRaw`SELECT "id" FROM "Finding" WHERE "id" = ${findingId} AND "organizationId" = ${ctx.organizationId} FOR UPDATE`;
  return findVisibleFinding(tx, ctx, { id: findingId });
}

export async function listFindingActivity(ctx: RequestContext, findingId: string, take = 200) {
  const db = getDb();
  await findVisibleFinding(db, ctx, { id: findingId });
  return db.auditEvent.findMany({
    where: { organizationId: ctx.organizationId, recordType: "Finding", recordId: findingId },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    take,
  });
}

/** For My Work: findings the caller owns that are not closed, oldest target first. */
export async function listMyFindings(ctx: RequestContext, limit: number) {
  if (!can(ctx, "finding.view")) return { total: 0, overdue: 0, rows: [] };
  const db = getDb();
  const where = findingScopeWhere(ctx, { mine: true, notClosed: true });
  const [total, overdue, rows] = await Promise.all([
    db.finding.count({ where }),
    db.finding.count({ where: findingScopeWhere(ctx, { mine: true, overdue: true }) }),
    db.finding.findMany({ where, select: FINDING_LIST_SELECT, orderBy: [{ targetDate: { sort: "asc", nulls: "last" } }, { findingNumber: "asc" }], take: limit }),
  ]);
  return { total, overdue, rows };
}
