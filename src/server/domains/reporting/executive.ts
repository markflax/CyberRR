import { can, requirePermission, type RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { getDashboard } from "@/server/domains/dashboard/metrics";
import { obligationMetricDomain } from "@/server/domains/framework/metrics";
import { quantMetricDomain } from "@/server/domains/quant/metrics";
import { combinedMetricsVersion } from "@/server/domains/reporting/rules";
import type { EvaluatedMetric } from "@/server/platform/metrics/domain";
import { globalFilterSchema, notAppliedAnywhere } from "@/server/platform/metrics/global-filters";
import { METRIC_DOMAINS, type MetricDomainKey } from "@/server/platform/metrics/registry";
import { parse } from "@/server/validation";

/** Six cross-domain headline figures on Executive Overview (UX1: detail on reporting sub-tabs). */
export const EXECUTIVE_HEADLINE_KEYS = [
  "activeRisks",
  "criticalResidual",
  "outsideTolerance",
  "activeExceptions",
  "overdue",
  "openDeficiencies",
] as const;

export const EXECUTIVE_HEADLINE_DOMAIN: Record<(typeof EXECUTIVE_HEADLINE_KEYS)[number], MetricDomainKey> = {
  activeRisks: "risk",
  criticalResidual: "risk",
  outsideTolerance: "risk",
  activeExceptions: "exception",
  overdue: "remediation",
  openDeficiencies: "deficiency",
};

export const EXECUTIVE_ATTENTION = [
  { key: "expiredUnresolved", label: "Expired exceptions", domainKey: "exception" as const },
  { key: "overdueFindings", label: "Overdue findings", domainKey: "finding" as const },
  { key: "obligationsOverdue", label: "Overdue obligations", domainKey: "obligation" as const },
  { key: "criticalTier", label: "Critical-tier vendors", domainKey: "vendor" as const },
  { key: "pendingReview", label: "Control tests pending review", domainKey: "controltest" as const },
  { key: "unfinished", label: "Open remediation items", domainKey: "remediation" as const },
] as const;

const EXECUTIVE_DOMAIN_KEYS = new Set<MetricDomainKey>([
  ...Object.values(EXECUTIVE_HEADLINE_DOMAIN),
  ...EXECUTIVE_ATTENTION.map((a) => a.domainKey),
]);

async function evaluateDomain(
  ctx: RequestContext,
  key: MetricDomainKey,
  global: ReturnType<typeof globalFilterSchema.parse>,
  now: Date,
): Promise<EvaluatedMetric[] | null> {
  const domain = METRIC_DOMAINS[key];
  if (!can(ctx, domain.permission)) return null;
  return domain.evaluate(ctx, global, now, { db: getDb() });
}

function metricByKey(metrics: EvaluatedMetric[], key: string): EvaluatedMetric | undefined {
  return metrics.find((m) => m.key === key);
}

export interface ExecutiveReporting {
  generatedAt: Date;
  global: ReturnType<typeof globalFilterSchema.parse>;
  riskPosture: Awaited<ReturnType<typeof getDashboard>> | null;
  headlines: EvaluatedMetric[];
  attention: EvaluatedMetric[];
  unavailable: { key: string; label: string; reason: string }[];
  pageNotApplied: ReturnType<typeof notAppliedAnywhere>;
  metricsVersion: string;
}

export async function getExecutiveReporting(ctx: RequestContext, rawGlobal: unknown, now: Date = new Date()): Promise<ExecutiveReporting> {
  requirePermission(ctx, "dashboard.view");
  const global = parse(globalFilterSchema, rawGlobal);
  const riskPosture = await getDashboard(ctx, now, global);

  const domainMetrics = new Map<MetricDomainKey, EvaluatedMetric[]>();
  domainMetrics.set("risk", riskPosture.metrics);

  for (const domainKey of EXECUTIVE_DOMAIN_KEYS) {
    if (domainKey === "risk" || domainMetrics.has(domainKey)) continue;
    const evaluated = await evaluateDomain(ctx, domainKey, global, now);
    if (evaluated) domainMetrics.set(domainKey, evaluated);
  }

  const headlines: EvaluatedMetric[] = [];
  for (const key of EXECUTIVE_HEADLINE_KEYS) {
    const domainKey = EXECUTIVE_HEADLINE_DOMAIN[key];
    const m = metricByKey(domainMetrics.get(domainKey) ?? [], key);
    if (m && m.measure === "count") headlines.push(m);
  }

  const attention: EvaluatedMetric[] = [];
  for (const row of EXECUTIVE_ATTENTION) {
    const m = metricByKey(domainMetrics.get(row.domainKey) ?? [], row.key);
    if (m && m.measure === "count" && m.value > 0) attention.push(m);
  }

  const allNotApplied = [
    riskPosture.base.notApplied,
    ...riskPosture.metrics.map((m) => m.notApplied),
    ...[...domainMetrics.values()].flatMap((ms) => ms.map((m) => m.notApplied)),
  ];

  const executiveUnavailable = [
    ...METRIC_DOMAINS.risk.unavailable.filter((u) => u.key === "kriBreaches" || u.key === "failedControls"),
    ...obligationMetricDomain.unavailable,
    ...quantMetricDomain.unavailable,
    {
      key: "overallTrend",
      label: "Risk exposure trend",
      reason: "Compare reporting snapshots on Reporting Snapshots.",
    },
  ];

  return {
    generatedAt: now,
    global,
    riskPosture,
    headlines,
    attention,
    unavailable: executiveUnavailable,
    pageNotApplied: notAppliedAnywhere(allNotApplied),
    metricsVersion: combinedMetricsVersion(),
  };
}