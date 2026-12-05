import { can, requirePermission, type RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { getDashboard } from "@/server/domains/dashboard/metrics";
import { obligationMetricDomain } from "@/server/domains/framework/metrics";
import { quantMetricDomain } from "@/server/domains/quant/metrics";
import { combinedMetricsVersion } from "@/server/domains/reporting/rules";
import { readMetricValues } from "@/server/domains/snapshot/rules";
import type { EvaluatedMetric } from "@/server/platform/metrics/domain";
import { globalFilterSchema, notAppliedAnywhere } from "@/server/platform/metrics/global-filters";
import { METRIC_DOMAINS, type MetricDomainKey } from "@/server/platform/metrics/registry";
import { parse } from "@/server/validation";

/** Headline figures on the executive reporting page (GRC spec executive dashboard). */
export const EXECUTIVE_HEADLINE_KEYS = [
  "activeRisks",
  "criticalResidual",
  "highResidual",
  "outsideTolerance",
  "outsideAppetite",
  "activeExceptions",
  "expiredUnresolved",
  "overdue",
  "openDeficiencies",
  "obligationsOverdue",
  "approvedAnalyses",
  "criticalTier",
] as const;

const DOMAIN_LABELS: Partial<Record<MetricDomainKey, { title: string; keys: string[] }>> = {
  risk: { title: "Cyber risk posture", keys: ["activeRisks", "criticalResidual", "highResidual", "outsideTolerance", "outsideAppetite", "unassessed", "breachWithoutTreatment"] },
  exception: { title: "Policy exceptions", keys: ["activeExceptions", "outsideTolerance", "expiredUnresolved", "expiringSoon", "outsideAppetite"] },
  remediation: { title: "Remediation", keys: ["unfinished", "overdue", "awaitingValidation"] },
  finding: { title: "Findings", keys: ["openFindings", "overdueFindings", "vendorFindings"] },
  deficiency: { title: "Control deficiencies", keys: ["openDeficiencies", "retestPending"] },
  controltest: { title: "Control testing", keys: ["pendingReview", "failedReviewed"] },
  vendor: { title: "Third-party exposure", keys: ["activeVendors", "criticalTier", "highTier"] },
  obligation: { title: "Regulatory obligations", keys: ["obligationsOverdue", "obligationsDueSoon", "obligationsNotScheduled"] },
  quant: { title: "Quantified exposure", keys: ["approvedAnalyses", "submittedAnalyses"] },
};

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

export interface ExecutiveReporting {
  generatedAt: Date;
  global: ReturnType<typeof globalFilterSchema.parse>;
  riskPosture: Awaited<ReturnType<typeof getDashboard>> | null;
  sections: { domainKey: MetricDomainKey; title: string; metrics: EvaluatedMetric[]; unavailable: { key: string; label: string; reason: string }[] }[];
  unavailable: { key: string; label: string; reason: string }[];
  periodChanges: { label: string; fromLabel: string; toLabel: string; changes: { key: string; label: string; from: number | null; to: number | null; delta: number | null }[] } | null;
  pageNotApplied: ReturnType<typeof notAppliedAnywhere>;
  metricsVersion: string;
}

export async function getExecutiveReporting(ctx: RequestContext, rawGlobal: unknown, now: Date = new Date()): Promise<ExecutiveReporting> {
  requirePermission(ctx, "dashboard.view");
  const global = parse(globalFilterSchema, rawGlobal);
  const riskPosture = await getDashboard(ctx, now, global);

  const sections: ExecutiveReporting["sections"] = [];
  const allMetrics: EvaluatedMetric[] = [...riskPosture.metrics];
  const allNotApplied = [riskPosture.base.notApplied, ...riskPosture.metrics.map((m) => m.notApplied)];

  for (const [domainKey, meta] of Object.entries(DOMAIN_LABELS) as [MetricDomainKey, (typeof DOMAIN_LABELS)[MetricDomainKey]][]) {
    if (!meta || domainKey === "risk") continue;
    const evaluated = await evaluateDomain(ctx, domainKey, global, now);
    if (!evaluated) continue;
    const domain = METRIC_DOMAINS[domainKey];
    const keys = new Set(meta.keys);
    const metrics = evaluated.filter((m) => keys.has(m.key));
    if (metrics.length === 0) continue;
    sections.push({ domainKey, title: meta.title, metrics, unavailable: [...domain.unavailable] });
    allMetrics.push(...metrics);
    allNotApplied.push(...metrics.map((m) => m.notApplied));
  }

  const executiveUnavailable = [
    ...METRIC_DOMAINS.risk.unavailable.filter((u) => u.key === "kriBreaches" || u.key === "failedControls"),
    ...obligationMetricDomain.unavailable,
    ...quantMetricDomain.unavailable,
    {
      key: "overallTrend",
      label: "Risk exposure trend",
      reason: "Capture reporting snapshots monthly or quarterly, then compare periods on this page or Reporting Snapshots.",
    },
  ];

  const periodChanges = await loadPeriodChanges(ctx, EXECUTIVE_HEADLINE_KEYS as unknown as string[]);

  return {
    generatedAt: now,
    global,
    riskPosture,
    sections,
    unavailable: executiveUnavailable,
    periodChanges,
    pageNotApplied: notAppliedAnywhere(allNotApplied),
    metricsVersion: combinedMetricsVersion(),
  };
}

async function loadPeriodChanges(ctx: RequestContext, keys: string[]) {
  if (!can(ctx, "reporting.snapshot.view")) return null;
  const db = getDb();
  const currentVersion = combinedMetricsVersion();
  const snapshots = await db.reportSnapshot.findMany({
    where: { organizationId: ctx.organizationId, metricsVersion: currentVersion, period: { in: ["MONTHLY", "QUARTERLY"] } },
    orderBy: { periodEnd: "desc" },
    take: 2,
    include: { sections: true },
  });
  if (snapshots.length < 2) return null;
  const [to, from] = snapshots;
  const labels: Record<string, string> = {};
  for (const section of [...from!.sections, ...to!.sections]) {
    const defs = section.definitions as { metrics?: { key: string; label: string }[] } | null;
    for (const m of defs?.metrics ?? []) labels[m.key] = m.label;
  }
  const changes: ExecutiveReporting["periodChanges"] extends null ? never : NonNullable<ExecutiveReporting["periodChanges"]>["changes"] = [];
  const snapVals = (sections: { metrics: unknown }[]) => {
    const out: Record<string, number | null> = {};
    for (const section of sections) Object.assign(out, readMetricValues(section.metrics));
    return out;
  };
  const fromVals = snapVals(from!.sections);
  const toVals = snapVals(to!.sections);
  for (const key of keys) {
    const fromVal = key in fromVals ? fromVals[key]! : null;
    const toVal = key in toVals ? toVals[key]! : null;
    if (fromVal === null && toVal === null) continue;
    changes.push({
      key,
      label: labels[key] ?? key,
      from: fromVal,
      to: toVal,
      delta: fromVal !== null && toVal !== null ? toVal - fromVal : null,
    });
  }
  const significant = changes.filter((c) => c.delta !== null && c.delta !== 0);
  if (significant.length === 0) return null;
  return {
    label: "Since the previous reporting period",
    fromLabel: from!.label,
    toLabel: to!.label,
    changes: significant,
  };
}