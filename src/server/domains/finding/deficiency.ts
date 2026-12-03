import type { Prisma } from "@/generated/prisma/client";
import type { DeficiencyClassification, EffectivenessState, FindingSeverity } from "@/generated/prisma/enums";
import { recordAudit } from "@/server/audit/audit";
import { can, canViewFinding, FINDING_ACCESS_SELECT, findingVisibilityWhere, requirePermission, type RequestContext } from "@/server/authz/authorize";
import { getDb, type Db, type Tx } from "@/server/db";
import { conflict, forbidden, notFound, workflow } from "@/server/errors";
import { deficiencyFilterSchema, deficiencyListQuerySchema, finalizeClassificationSchema, proposeClassificationSchema, type DeficiencyFilters } from "@/server/domains/controltest/schemas";
import { allocateIdentifier } from "@/server/domains/ids";
import { isoDay, parse, todayUtc } from "@/server/validation";

/**
 * Control deficiencies (G12): findings of kind Deficiency created when an independent reviewer
 * concludes a failing control test. The detail records what was true when the deficiency was found
 * (requirements affected through approved mappings, compensating controls), whether a retest is
 * required, and the SOX classification.
 *
 * - The tester, or anyone holding `control.test`, proposes a classification. Only holders of
 *   `control.classifyDeficiency` (internal audit and the CISO, plan decision M3) finalize it, never
 *   the tester who found the deficiency (service and trigger). A final classification never changes.
 * - A deficiency that requires a retest cannot be closed until a later reviewed test of the control
 *   passes; that test is recorded on the deficiency.
 * - Visibility is the finding's: a deficiency the caller cannot see is reported as not found.
 */

export const CLASSIFICATION_LABEL: Record<DeficiencyClassification, string> = {
  DEFICIENCY: "Deficiency",
  SIGNIFICANT_DEFICIENCY: "Significant deficiency",
  MATERIAL_WEAKNESS: "Material weakness",
};

const stale = () => conflict("This deficiency was changed by someone else while you were working on it. Reload the page and reapply your changes.");
const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

export type RequirementRef = { framework: string; frameworkKey: string; version: string; identifier: string };
export type CompensatingRef = { controlCode: string; name: string };

export interface NewDeficiency {
  control: { id: string; controlCode: string; name: string };
  test: {
    id: string;
    testNumber: string;
    severity: FindingSeverity;
    rootCause: string;
    impact: string;
    actualResult: string;
    evidenceReference: string;
    design: EffectivenessState;
    operating: EffectivenessState;
    proposedClassification: DeficiencyClassification | null;
    testerId: string;
    submittedAt: Date;
  };
  ownerId: string;
  targetDate: Date;
  retestRequired: boolean;
  affectedRequirements: RequirementRef[];
  compensatingControls: CompensatingRef[];
}

const ASPECT_LABEL: Partial<Record<EffectivenessState, string>> = { INEFFECTIVE: "ineffective", PARTIALLY_EFFECTIVE: "partially effective" };

/**
 * Creates the deficiency finding, its link to the control and its detail, inside the reviewer's
 * transaction. Authority is the caller's `control.reviewTest`, checked by the control testing
 * service; the finding is created even when the reviewer does not hold `finding.create`.
 */
export async function createDeficiencyFinding(tx: Tx, ctx: RequestContext, d: NewDeficiency, now: Date) {
  const findings = [d.test.design, d.test.operating].map((c, i) => (ASPECT_LABEL[c] ? `${i === 0 ? "design" : "operation"} ${ASPECT_LABEL[c]}` : null)).filter(Boolean);
  const description = clip(`Reviewed test ${d.test.testNumber} of ${d.control.controlCode} found the control's ${findings.join(" and ")}. Actual result: ${d.test.actualResult}`, 4000);
  const findingNumber = await allocateIdentifier(tx, ctx.organizationId, "FINDING", now);
  const fields = {
    title: clip(`Control deficiency: ${d.control.name}`, 200),
    description,
    source: "CONTROL_TEST" as const,
    sourceReference: d.test.testNumber,
    kind: "DEFICIENCY" as const,
    severity: d.test.severity,
    rootCause: clip(d.test.rootCause, 2000),
    businessImpact: clip(d.test.impact, 2000),
    evidenceReference: clip(d.test.evidenceReference, 500),
    classification: "INTERNAL" as const,
    ownerId: d.ownerId,
    identifiedOn: todayUtc(now),
    targetDate: d.targetDate,
  };
  const finding = await tx.finding.create({ data: { organizationId: ctx.organizationId, findingNumber, createdById: ctx.userId, ...fields } });
  await recordAudit(tx, ctx, {
    action: "finding.created",
    recordType: "Finding",
    recordId: finding.id,
    recordLabel: findingNumber,
    newValues: { ...fields, identifiedOn: isoDay(fields.identifiedOn), targetDate: isoDay(fields.targetDate), cause: `reviewed control test ${d.test.testNumber}` },
  });
  const link = await tx.findingLink.create({
    data: { organizationId: ctx.organizationId, findingId: finding.id, targetType: "CONTROL", controlId: d.control.id, rationale: `Deficient control found by ${d.test.testNumber}.`, createdById: ctx.userId },
  });
  await recordAudit(tx, ctx, {
    action: "finding.linked",
    recordType: "Finding",
    recordId: finding.id,
    recordLabel: findingNumber,
    newValues: { linkId: link.id, targetType: "CONTROL", targetId: d.control.id, target: d.control.controlCode },
  });
  const proposal = d.test.proposedClassification ? { proposedClassification: d.test.proposedClassification, proposedById: d.test.testerId, proposedAt: d.test.submittedAt } : {};
  await tx.controlDeficiencyDetail.create({
    data: {
      organizationId: ctx.organizationId,
      findingId: finding.id,
      controlId: d.control.id,
      testId: d.test.id,
      affectedRequirements: d.affectedRequirements,
      compensatingControls: d.compensatingControls,
      retestRequired: d.retestRequired,
      ...proposal,
    },
  });
  await recordAudit(tx, ctx, {
    action: "finding.deficiency_recorded",
    recordType: "Finding",
    recordId: finding.id,
    recordLabel: findingNumber,
    newValues: {
      controlCode: d.control.controlCode,
      testNumber: d.test.testNumber,
      affectedRequirements: d.affectedRequirements.map((r) => `${r.framework} ${r.version} ${r.identifier}`),
      compensatingControls: d.compensatingControls.map((c) => c.controlCode),
      retestRequired: d.retestRequired,
      proposedClassification: d.test.proposedClassification,
    },
  });
  return finding;
}

/**
 * A later reviewed test found the control effective: open deficiencies of the control that wait
 * for a retest record it. Returns the finding numbers whose retest is now satisfied.
 */
export async function satisfyDeficiencyRetests(tx: Tx, ctx: RequestContext, test: { controlId: string; testId: string; testNumber: string }, now: Date): Promise<string[]> {
  const pending = await tx.controlDeficiencyDetail.findMany({
    where: { organizationId: ctx.organizationId, controlId: test.controlId, retestRequired: true, retestTestId: null, testId: { not: test.testId }, finding: { status: { not: "CLOSED" } } },
    select: { id: true, finding: { select: { id: true, findingNumber: true } } },
  });
  for (const p of pending) {
    await tx.controlDeficiencyDetail.update({ where: { id: p.id }, data: { retestTestId: test.testId, retestSatisfiedAt: now, rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, {
      action: "finding.retest_satisfied",
      recordType: "Finding",
      recordId: p.finding.id,
      recordLabel: p.finding.findingNumber,
      newValues: { retestTestNumber: test.testNumber },
    });
  }
  return pending.map((p) => p.finding.findingNumber);
}

/** True when the finding is a deficiency whose required retest has not yet passed. */
export async function retestPending(db: Db | Tx, findingId: string): Promise<boolean> {
  return (await db.controlDeficiencyDetail.count({ where: { findingId, retestRequired: true, retestTestId: null } })) > 0;
}

/** True when the finding has control deficiency detail. */
export async function isControlDeficiency(db: Db | Tx, findingId: string): Promise<{ controlId: string } | null> {
  return db.controlDeficiencyDetail.findUnique({ where: { findingId }, select: { controlId: true } });
}

// ───────────────────────────── Classification ─────────────────────────────

async function lockDeficiency(tx: Tx, ctx: RequestContext, findingId: string) {
  await tx.$queryRaw`SELECT "id" FROM "ControlDeficiencyDetail" WHERE "findingId" = ${findingId} AND "organizationId" = ${ctx.organizationId} FOR UPDATE`;
  const detail = await tx.controlDeficiencyDetail.findFirst({
    where: { findingId, organizationId: ctx.organizationId },
    include: { finding: { select: { ...FINDING_ACCESS_SELECT, id: true, findingNumber: true, status: true } }, test: { select: { testerId: true, testNumber: true } } },
  });
  if (!detail || !canViewFinding(ctx, detail.finding)) throw notFound("Deficiency");
  return detail;
}

export async function proposeDeficiencyClassification(ctx: RequestContext, findingId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(proposeClassificationSchema, raw);
  return getDb().$transaction(async (tx) => {
    const d = await lockDeficiency(tx, ctx, findingId);
    requirePermission(ctx, "control.test");
    if (d.rowVersion !== input.rowVersion) throw stale();
    if (d.finalClassification) throw workflow("The classification has been finalized; it can no longer be proposed.");
    if (d.finding.status === "CLOSED") throw workflow("The deficiency is closed.");
    await tx.controlDeficiencyDetail.update({
      where: { id: d.id },
      data: { proposedClassification: input.classification, proposedById: ctx.userId, proposedAt: now, rowVersion: { increment: 1 } },
    });
    await recordAudit(tx, ctx, {
      action: "finding.classification_proposed",
      recordType: "Finding",
      recordId: d.finding.id,
      recordLabel: d.finding.findingNumber,
      previousValues: { proposedClassification: d.proposedClassification },
      newValues: { proposedClassification: input.classification },
    });
    return { findingNumber: d.finding.findingNumber };
  });
}

export async function finalizeDeficiencyClassification(ctx: RequestContext, findingId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(finalizeClassificationSchema, raw);
  return getDb().$transaction(async (tx) => {
    const d = await lockDeficiency(tx, ctx, findingId);
    requirePermission(ctx, "control.classifyDeficiency");
    if (d.rowVersion !== input.rowVersion) throw stale();
    if (d.finalClassification) throw workflow("The classification has already been finalized. A final classification never changes.");
    if (d.test.testerId === ctx.userId) throw forbidden("The tester cannot finalize the classification of a deficiency they found.");
    await tx.controlDeficiencyDetail.update({
      where: { id: d.id },
      data: { finalClassification: input.classification, finalizedById: ctx.userId, finalizedAt: now, finalRationale: input.rationale, rowVersion: { increment: 1 } },
    });
    await recordAudit(tx, ctx, {
      action: "finding.classification_finalized",
      recordType: "Finding",
      recordId: d.finding.id,
      recordLabel: d.finding.findingNumber,
      previousValues: { proposedClassification: d.proposedClassification },
      newValues: { finalClassification: input.classification, testNumber: d.test.testNumber },
      rationale: input.rationale,
    });
    return { findingNumber: d.finding.findingNumber };
  });
}

// ───────────────────────────── Detail and register ─────────────────────────────

/** The deficiency detail of a finding the caller can already see, or null when it is not a control deficiency. */
export async function getDeficiencyPanel(ctx: RequestContext, finding: { id: string; status: string }) {
  const d = await getDb().controlDeficiencyDetail.findUnique({
    where: { findingId: finding.id },
    include: {
      control: { select: { controlCode: true, name: true } },
      test: { select: { testNumber: true, testerId: true, designConclusion: true, operatingConclusion: true, reviewedAt: true } },
      retestTest: { select: { testNumber: true } },
      proposedBy: { select: { name: true } },
      finalizedBy: { select: { name: true } },
    },
  });
  if (!d || d.organizationId !== ctx.organizationId) return null;
  const open = !d.finalClassification && finding.status !== "CLOSED";
  return {
    detail: { ...d, affectedRequirements: d.affectedRequirements as RequirementRef[], compensatingControls: d.compensatingControls as CompensatingRef[] },
    can: {
      seeControl: can(ctx, "control.view"),
      propose: open && can(ctx, "control.test"),
      finalize: open && can(ctx, "control.classifyDeficiency") && d.test.testerId !== ctx.userId,
    },
  };
}
export type DeficiencyPanel = NonNullable<Awaited<ReturnType<typeof getDeficiencyPanel>>>;

const DEFICIENCY_LIST_SELECT = {
  ...FINDING_ACCESS_SELECT,
  id: true,
  findingNumber: true,
  title: true,
  severity: true,
  status: true,
  identifiedOn: true,
  targetDate: true,
  owner: { select: { id: true, name: true } },
  deficiency: {
    select: {
      proposedClassification: true,
      finalClassification: true,
      retestRequired: true,
      retestTestId: true,
      control: { select: { controlCode: true, name: true } },
      test: { select: { testNumber: true } },
      retestTest: { select: { testNumber: true } },
    },
  },
} satisfies Prisma.FindingSelect;
export type DeficiencyListRow = Prisma.FindingGetPayload<{ select: typeof DEFICIENCY_LIST_SELECT }>;

export function deficiencyScopeWhere(ctx: RequestContext, f: DeficiencyFilters): Prisma.FindingWhereInput {
  const and: Prisma.FindingWhereInput[] = [findingVisibilityWhere(ctx), { deficiency: { isNot: null } }];
  if (f.q) {
    and.push({
      OR: [
        { findingNumber: { contains: f.q, mode: "insensitive" } },
        { title: { contains: f.q, mode: "insensitive" } },
        { sourceReference: { contains: f.q, mode: "insensitive" } },
      ],
    });
  }
  if (f.status) and.push({ status: f.status });
  if (f.notClosed) and.push({ status: { not: "CLOSED" } });
  if (f.severity) and.push({ severity: f.severity });
  if (f.classification) and.push({ deficiency: { is: { finalClassification: f.classification } } });
  if (f.unclassified) and.push({ deficiency: { is: { finalClassification: null } } });
  if (f.retestPending) and.push({ status: { not: "CLOSED" }, deficiency: { is: { retestRequired: true, retestTestId: null } } });
  if (f.controlCode) and.push({ deficiency: { is: { control: { controlCode: f.controlCode } } } });
  return { AND: and };
}

function deficiencyOrderBy(sort: string, dir: "asc" | "desc"): Prisma.FindingOrderByWithRelationInput[] {
  const primary = { [sort]: dir } as Prisma.FindingOrderByWithRelationInput;
  return sort === "findingNumber" ? [primary] : [primary, { findingNumber: "desc" }];
}

export async function listDeficiencies(ctx: RequestContext, rawQuery: unknown = {}) {
  requirePermission(ctx, "finding.view");
  const query = parse(deficiencyListQuerySchema, rawQuery);
  const where = deficiencyScopeWhere(ctx, query);
  const db = getDb();
  const [total, rows] = await Promise.all([
    db.finding.count({ where }),
    db.finding.findMany({ where, select: DEFICIENCY_LIST_SELECT, orderBy: deficiencyOrderBy(query.sort, query.dir), skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
  ]);
  return { rows, total, page: query.page, pageSize: query.pageSize, sort: query.sort, dir: query.dir };
}

/** All matching deficiencies for export, capped, through the same filter as the register. Audited. */
export async function exportDeficiencies(ctx: RequestContext, rawFilters: unknown, limit = 10_000) {
  requirePermission(ctx, "finding.view");
  requirePermission(ctx, "finding.export");
  const filters = parse(deficiencyFilterSchema, rawFilters);
  const db = getDb();
  const rows = await db.finding.findMany({
    where: deficiencyScopeWhere(ctx, filters),
    select: { ...DEFICIENCY_LIST_SELECT, rootCause: true, businessImpact: true },
    orderBy: { findingNumber: "asc" },
    take: limit,
  });
  await db.$transaction((tx) =>
    recordAudit(tx, ctx, { action: "finding.deficiencies_exported", recordType: "FindingRegister", recordId: ctx.organizationId, newValues: { format: "csv", rowCount: rows.length, filters } }),
  );
  return rows;
}

/** Counts for the control testing overview: open deficiencies by final classification, and unclassified. */
export async function deficiencyCounts(ctx: RequestContext) {
  if (!can(ctx, "finding.view")) return null;
  const db = getDb();
  const open = deficiencyScopeWhere(ctx, { notClosed: true });
  const [total, unclassified, retestPending, byClass] = await Promise.all([
    db.finding.count({ where: open }),
    db.finding.count({ where: deficiencyScopeWhere(ctx, { notClosed: true, unclassified: true }) }),
    db.finding.count({ where: deficiencyScopeWhere(ctx, { retestPending: true }) }),
    Promise.all(
      (["DEFICIENCY", "SIGNIFICANT_DEFICIENCY", "MATERIAL_WEAKNESS"] as const).map(async (c) => [c, await db.finding.count({ where: deficiencyScopeWhere(ctx, { notClosed: true, classification: c }) })] as const),
    ),
  ]);
  return { total, unclassified, retestPending, byClass: Object.fromEntries(byClass) as Record<DeficiencyClassification, number> };
}
