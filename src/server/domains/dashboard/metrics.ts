import type { RiskRating } from "@/generated/prisma/enums";
import { requirePermission, type RequestContext } from "@/server/authz/authorize";
import { getDb, type Tx } from "@/server/db";
import { RISK_METRICS, RISK_UNAVAILABLE_METRICS, riskMetricDomain } from "@/server/domains/risk/metrics";
import { riskFilterSchema } from "@/server/domains/risk/schemas";
import { riskScopeWhere } from "@/server/domains/risk/service";
import type { EvaluatedMetric } from "@/server/platform/metrics/domain";
import { globalFilterSchema, type GlobalFilters } from "@/server/platform/metrics/global-filters";
import { parse } from "@/server/validation";

/**
 * Executive dashboard. Its figures are the risk domain's registered metrics (ADR-029,
 * `domains/risk/metrics.ts`); this module adds the heat maps, the category breakdown and the
 * hidden-by-access disclosure, all through the risk register's own filter definition.
 */

export type { MetricKind, MetricTone } from "@/server/platform/metrics/types";
export type { MetricDefinition } from "@/server/platform/metrics/types";

/** The executive dashboard's metric definitions, unchanged by the move into the registry. */
export const METRICS = RISK_METRICS;

/**
 * Identifies the metric definitions in force. A snapshot records it so that two snapshots are
 * subtracted only when their values were computed the same way.
 */
export const METRICS_VERSION = riskMetricDomain.version;

/** Metrics the specification calls for that have no data source yet. Shown as unavailable, never as zero. */
export const UNAVAILABLE_METRICS = RISK_UNAVAILABLE_METRICS;

export type HeatStage = "inherent" | "residual" | "target";

export interface HeatMap {
  stage: HeatStage;
  /** cells[likelihood][impact] = count */
  cells: Record<number, Record<number, number>>;
  assessed: number;
}

/** The part of a database client the dashboard reads through. A pooled client and a transaction client both satisfy it. */
export type DashboardReader = Pick<
  Tx,
  | "risk"
  | "riskCategory"
  | "exception"
  | "engagementAssessment"
  | "finding"
  | "businessUnit"
  | "region"
  | "remediationAction"
  | "vendor"
  | "controlTest"
  | "obligationDetail"
  | "quantAnalysis"
  | "auditRequest"
  | "auditFindingDetail"
>;

export type DashboardMetric = Extract<EvaluatedMetric, { measure: "count" }>;

export type DashboardResult = Awaited<ReturnType<typeof computeDashboard>>;

/** Runs the queries one after another, as one transaction connection allows only one at a time. */
async function inSequence<T extends readonly (() => Promise<unknown>)[]>(
  tasks: T,
): Promise<{ [K in keyof T]: Awaited<ReturnType<T[K]>> }> {
  const results: unknown[] = [];
  for (const task of tasks) results.push(await task());
  return results as { [K in keyof T]: Awaited<ReturnType<T[K]>> };
}

export async function getDashboard(ctx: RequestContext, now: Date = new Date(), rawGlobal: unknown = {}) {
  return computeDashboard(ctx, getDb(), now, { global: rawGlobal });
}

/**
 * Computes the dashboard through the given client. Pass a transaction client to read the
 * dashboard and other records from one consistent view of the database; the queries then run
 * one at a time.
 */
export async function computeDashboard(
  ctx: RequestContext,
  db: DashboardReader,
  now: Date = new Date(),
  options: { sequential?: boolean; global?: unknown } = {},
) {
  requirePermission(ctx, "dashboard.view");
  const global: GlobalFilters = parse(globalFilterSchema, options.global ?? {});
  const base = riskMetricDomain.baseFilters(global, now);
  const visible = riskScopeWhere(ctx, parse(riskFilterSchema, base.filters), now);
  const filtered = Object.keys(base.filters).length > 0;
  const all = options.sequential
    ? inSequence
    : async <T extends readonly (() => Promise<unknown>)[]>(tasks: T) =>
        (await Promise.all(tasks.map((t) => t()))) as { [K in keyof T]: Awaited<ReturnType<T[K]>> };

  const evaluated = await riskMetricDomain.evaluate(ctx, global, now, { db, sequential: options.sequential });
  const [heatRows, categoryRows, categories, orgTotal, visibleOpen] = await all([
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
    // With global filters applied the open-risk figure is a subset, so the hidden count is taken unfiltered.
    () => (filtered ? db.risk.count({ where: riskScopeWhere(ctx, {}, now) }) : Promise.resolve(null)),
  ] as const);

  const metrics = evaluated.filter((m): m is DashboardMetric => m.measure === "count");
  if (metrics.length !== evaluated.length) throw new Error("Every executive dashboard metric is a count.");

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

  const visibleTotal = visibleOpen ?? metrics.find((m) => m.key === "activeRisks")?.value ?? 0;
  return {
    generatedAt: now,
    global,
    /** The register filters every figure on the page starts from, and the global filters that do not apply to risks. */
    base,
    metrics,
    heatMaps,
    categoryDistribution,
    /** Risks the caller's clearance hides. Disclosed so that totals are not mistaken for the whole enterprise. */
    hiddenByAccess: Math.max(0, orgTotal - visibleTotal),
  };
}
