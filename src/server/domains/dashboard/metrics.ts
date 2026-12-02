import { createHash } from "node:crypto";
import type { RiskRating } from "@/generated/prisma/enums";
import { requirePermission, type RequestContext } from "@/server/authz/authorize";
import { getDb, type Tx } from "@/server/db";
import { riskScopeWhere } from "@/server/domains/risk/service";
import type { RiskFilters } from "@/server/domains/risk/schemas";

/**
 * Executive dashboard metrics.
 *
 * Every metric is a count over persisted Risk rows using the same filter definition as the
 * risk register. The drill-down link carries that filter, so the number on the dashboard and
 * the number of rows in the register are produced by one query definition and always reconcile.
 */

export type MetricKind = "actual" | "estimate" | "target" | "unavailable";
export type MetricTone = "neutral" | "critical" | "high" | "warning" | "good";

export interface MetricDefinition {
  key: string;
  label: string;
  kind: MetricKind;
  tone: MetricTone;
  definition: string;
  calculation: string;
  source: string;
  period: string;
  filters: Partial<RiskFilters>;
}

const SOURCE = "Risk register (approved assessment snapshot on each risk record)";
const POINT_IN_TIME = "Point in time, as of the last updated timestamp";

export const METRICS: MetricDefinition[] = [
  {
    key: "activeRisks",
    label: "Total open risks",
    kind: "actual",
    tone: "neutral",
    definition: "Risks that are not archived and not closed, in any other lifecycle state including Draft. Every other count on this page is a subset of these, except Closed risks.",
    calculation: "Count of risk records where archived = false and lifecycle is not Closed.",
    source: "Risk register",
    period: POINT_IN_TIME,
    filters: {},
  },
  {
    key: "criticalResidual",
    label: "Critical residual",
    kind: "actual",
    tone: "critical",
    definition: "Risks whose current approved residual rating is Critical.",
    calculation: "Count of risks where residual rating = Critical in the latest approved assessment.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { residualRating: "CRITICAL" },
  },
  {
    key: "highResidual",
    label: "High residual",
    kind: "actual",
    tone: "high",
    definition: "Risks whose current approved residual rating is High.",
    calculation: "Count of risks where residual rating = High in the latest approved assessment.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { residualRating: "HIGH" },
  },
  {
    key: "outsideAppetite",
    label: "Outside appetite",
    kind: "actual",
    tone: "warning",
    definition: "Risks whose residual score exceeds approved appetite but remains within tolerance. Accepted risks are included.",
    calculation: "Count of risks where appetite status = Outside appetite.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { appetiteStatus: "OUTSIDE_APPETITE" },
  },
  {
    key: "outsideTolerance",
    label: "Outside tolerance",
    kind: "actual",
    tone: "critical",
    definition: "Risks whose residual score exceeds approved tolerance. Accepted risks are included.",
    calculation: "Count of risks where appetite status = Outside tolerance.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { appetiteStatus: "OUTSIDE_TOLERANCE" },
  },
  {
    key: "unassessed",
    label: "No approved assessment",
    kind: "actual",
    tone: "warning",
    definition: "Risks with no approved assessment. Their exposure is unknown; they are not counted as low risk.",
    calculation: "Count of risks where residual rating is empty.",
    source: "Risk register",
    period: POINT_IN_TIME,
    filters: { residualRating: "UNASSESSED" },
  },
  {
    key: "newlyIdentified",
    label: "Identified in last 30 days",
    kind: "actual",
    tone: "neutral",
    definition: "Risks with a date identified within the last 30 days.",
    calculation: "Count of risks where date identified >= today minus 30 days.",
    source: "Risk register",
    period: "Rolling 30 days",
    filters: { identifiedWithinDays: 30 },
  },
  {
    key: "noOwner",
    label: "Without an owner",
    kind: "actual",
    tone: "warning",
    definition: "Risks with no accountable business risk owner. Only drafts can be unowned.",
    calculation: "Count of risks where owner is empty.",
    source: "Risk register",
    period: POINT_IN_TIME,
    filters: { noOwner: true },
  },
  {
    key: "pendingApproval",
    label: "Awaiting approval",
    kind: "actual",
    tone: "neutral",
    definition: "Risks with a submitted assessment that has not yet been approved or returned.",
    calculation: "Count of risks where assessment state = Pending approval.",
    source: "Risk register",
    period: POINT_IN_TIME,
    filters: { assessmentState: "PENDING_APPROVAL" },
  },
  {
    key: "reviewOverdue",
    label: "Overdue assessments",
    kind: "actual",
    tone: "high",
    definition: "Open risks whose next review date has passed.",
    calculation: "Count of open risks where next review date < today.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { reviewOverdue: true },
  },
  {
    key: "treatmentOverdue",
    label: "Overdue treatments",
    kind: "actual",
    tone: "high",
    definition:
      "Risks with at least one planned or in-progress treatment past its current due date. A due date can be moved only by someone other than the treatment owner, with a reason; each treatment shows its original date and every change.",
    calculation: "Count of risks having a treatment with status Planned or In progress and current due date < today.",
    source: "Treatment records",
    period: POINT_IN_TIME,
    filters: { treatmentOverdue: true },
  },
  {
    key: "treatmentAwaitingValidation",
    label: "Treatments awaiting validation",
    kind: "actual",
    tone: "warning",
    definition: "Risks with at least one treatment reported complete by the person doing the work and not yet validated by someone else. Reported completion is not evidence that risk has reduced.",
    calculation: "Count of risks having a treatment with status Completed (self-reported).",
    source: "Treatment records",
    period: POINT_IN_TIME,
    filters: { treatmentAwaitingValidation: true },
  },
  {
    key: "breachWithoutTreatment",
    label: "Breach without treatment",
    kind: "actual",
    tone: "critical",
    definition: "Risks outside appetite or tolerance that have no open treatment plan. Includes accepted risks.",
    calculation: "Count of risks where appetite status is Outside appetite or Outside tolerance and no treatment is Planned or In progress.",
    source: "Risk register and treatment records",
    period: POINT_IN_TIME,
    filters: { breachWithoutTreatment: true },
  },
  {
    key: "acceptStrategy",
    label: "Accept strategy selected",
    kind: "actual",
    tone: "neutral",
    definition:
      "Risks whose approved treatment strategy is Accept. These remain active exposure. Formal acceptance records with approver and expiry are not implemented yet.",
    calculation: "Count of risks where treatment strategy = Accept.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { treatmentStrategy: "ACCEPT" },
  },
  {
    key: "closedRisks",
    label: "Closed risks",
    kind: "actual",
    tone: "neutral",
    definition: "Risks closed because the exposure no longer exists. They are kept with their history and are excluded from every other count on this page.",
    calculation: "Count of risk records where archived = false and lifecycle = Closed.",
    source: "Risk register",
    period: POINT_IN_TIME,
    filters: { lifecycleStatus: "CLOSED" },
  },
];

/**
 * Identifies the metric definitions in force. A snapshot records it so that two snapshots are
 * subtracted only when their values were computed the same way.
 */
export const METRICS_VERSION = createHash("sha256")
  .update(JSON.stringify(METRICS.map((m) => [m.key, m.calculation, m.filters])))
  .digest("hex")
  .slice(0, 12);

/** Metrics the specification calls for that have no data source yet. Shown as unavailable, never as zero. */
export const UNAVAILABLE_METRICS: { label: string; reason: string }[] = [
  { label: "Expiring acceptances", reason: "Formal acceptance records arrive in Phase 2." },
  { label: "Failed controls and control assessment coverage", reason: "Control testing arrives in Phase 2." },
  { label: "KRI breaches", reason: "Indicators arrive in Phase 3." },
  { label: "Estimated annual loss exposure and projected reduction", reason: "Quantification arrives in Phase 4." },
  { label: "Period-over-period comparison", reason: "The dashboard shows no trend. Compare two captured position snapshots on the Position Snapshots page." },
];

export type HeatStage = "inherent" | "residual" | "target";

export interface HeatMap {
  stage: HeatStage;
  /** cells[likelihood][impact] = count */
  cells: Record<number, Record<number, number>>;
  assessed: number;
}

/** The part of a database client the dashboard reads through. A pooled client and a transaction client both satisfy it. */
export type DashboardReader = Pick<Tx, "risk" | "riskCategory">;

export type DashboardResult = Awaited<ReturnType<typeof computeDashboard>>;

/** Runs the queries one after another, as one transaction connection allows only one at a time. */
async function inSequence<T extends readonly (() => Promise<unknown>)[]>(
  tasks: T,
): Promise<{ [K in keyof T]: Awaited<ReturnType<T[K]>> }> {
  const results: unknown[] = [];
  for (const task of tasks) results.push(await task());
  return results as { [K in keyof T]: Awaited<ReturnType<T[K]>> };
}

export async function getDashboard(ctx: RequestContext, now: Date = new Date()) {
  return computeDashboard(ctx, getDb(), now);
}

/**
 * Computes the dashboard through the given client. Pass a transaction client to read the
 * dashboard and other records from one consistent view of the database; the queries then run
 * one at a time.
 */
export async function computeDashboard(ctx: RequestContext, db: DashboardReader, now: Date = new Date(), options: { sequential?: boolean } = {}) {
  requirePermission(ctx, "dashboard.view");
  const visible = riskScopeWhere(ctx, {}, now);
  const all = options.sequential
    ? inSequence
    : async <T extends readonly (() => Promise<unknown>)[]>(tasks: T) =>
        (await Promise.all(tasks.map((t) => t()))) as { [K in keyof T]: Awaited<ReturnType<T[K]>> };

  const [counts, heatRows, categoryRows, categories, orgTotal] = await all([
    () => all(METRICS.map((m) => () => db.risk.count({ where: riskScopeWhere(ctx, m.filters as RiskFilters, now) }))),
    () =>
      all(
        (["inherent", "residual", "target"] as const).map((stage) => () =>
          db.risk.groupBy({
            by: [`${stage}Likelihood`, `${stage}Impact`] as ["residualLikelihood", "residualImpact"],
            where: { AND: [visible, { [`${stage}Score`]: { not: null } }] },
            _count: { _all: true },
          }),
        ),
      ),
    () => db.risk.groupBy({ by: ["categoryId", "residualRating"], where: visible, _count: { _all: true } }),
    () => db.riskCategory.findMany({ where: { organizationId: ctx.organizationId }, select: { id: true, name: true } }),
    () => db.risk.count({ where: { organizationId: ctx.organizationId, isArchived: false, lifecycleStatus: { not: "CLOSED" } } }),
  ] as const);

  const metrics = METRICS.map((m, i) => ({ ...m, value: counts[i]! }));

  const heatMaps: HeatMap[] = (["inherent", "residual", "target"] as const).map((stage, i) => {
    const cells: HeatMap["cells"] = {};
    let assessed = 0;
    for (const row of heatRows[i]!) {
      const r = row as unknown as Record<string, number | null> & { _count: { _all: number } };
      const l = r[`${stage}Likelihood`];
      const im = r[`${stage}Impact`];
      if (l == null || im == null) continue;
      (cells[l] ??= {})[im] = r._count._all;
      assessed += r._count._all;
    }
    return { stage, cells, assessed };
  });

  const names = new Map(categories.map((c) => [c.id, c.name]));
  const byCategory = new Map<string, { categoryId: string; name: string; total: number; ratings: Record<RiskRating | "UNASSESSED", number> }>();
  for (const row of categoryRows) {
    const entry =
      byCategory.get(row.categoryId) ??
      { categoryId: row.categoryId, name: names.get(row.categoryId) ?? "Unknown", total: 0, ratings: { LOW: 0, MODERATE: 0, HIGH: 0, CRITICAL: 0, UNASSESSED: 0 } };
    entry.ratings[row.residualRating ?? "UNASSESSED"] += row._count._all;
    entry.total += row._count._all;
    byCategory.set(row.categoryId, entry);
  }
  const weight = (e: { ratings: Record<string, number> }) => e.ratings.CRITICAL! * 1000 + e.ratings.HIGH! * 10 + e.ratings.MODERATE!;
  const categoryDistribution = [...byCategory.values()].sort((a, b) => weight(b) - weight(a) || b.total - a.total);

  const visibleTotal = metrics.find((m) => m.key === "activeRisks")!.value;
  return {
    generatedAt: now,
    metrics,
    heatMaps,
    categoryDistribution,
    /** Risks the caller's clearance hides. Disclosed so that totals are not mistaken for the whole enterprise. */
    hiddenByAccess: Math.max(0, orgTotal - visibleTotal),
  };
}
