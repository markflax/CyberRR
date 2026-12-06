import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { snapshotMetricTrend } from "@/server/domains/reporting/snapshot-trends";
import { defineMetricDomain, type EvaluatedMetric } from "@/server/platform/metrics/domain";
import { globalFilterSchema, resolveDateRange, type DimensionMap } from "@/server/platform/metrics/global-filters";
import type { MetricDefinition, UnavailableMetric } from "@/server/platform/metrics/types";
import { parse, todayUtc } from "@/server/validation";
import { getFrameworkComplianceReporting, listComplianceRequirements } from "./compliance-service";
import { COMPLIANCE_POSTURES, COMPLIANCE_POSTURE_LABEL, type CompliancePosture } from "./compliance";
import { countComplianceRequirements } from "./compliance-service";
import { complianceFilterSchema, type ComplianceFilters } from "./schemas";

const SOURCE = "Framework requirements on active versions";
const POINT_IN_TIME = "Point in time, as of the last updated timestamp";

const POSTURE_METRICS: MetricDefinition<ComplianceFilters>[] = COMPLIANCE_POSTURES.map((posture) => ({
  key: posture,
  label: COMPLIANCE_POSTURE_LABEL[posture],
  kind: "actual" as const,
  tone: posture === "gap" || posture === "deficiency" || posture === "insufficientEvidence" ? ("critical" as const) : posture === "notAssessed" ? ("warning" as const) : ("neutral" as const),
  definition: `Requirements counted in the ${COMPLIANCE_POSTURE_LABEL[posture].toLowerCase()} figure for the chosen framework.`,
  calculation: `Count where the ${posture} posture applies; postures are independent and may overlap.`,
  source: SOURCE,
  period: POINT_IN_TIME,
  filters: { posture },
}));

export const FRAMEWORK_COMPLIANCE_UNAVAILABLE: UnavailableMetric[] = [
  {
    key: "certificationPercent",
    label: "Compliance certification percentage",
    reason: "The product never shows a single compliance percentage; coverage is not certification.",
  },
];

export const FRAMEWORK_COMPLIANCE_DIMENSIONS: DimensionMap<ComplianceFilters> = {
  businessUnitId: { notApplicable: "Framework requirements are not filtered by business unit." },
  legalEntityId: { notApplicable: "Framework requirements are not filtered by legal entity." },
  regionId: { notApplicable: "Framework requirements are not filtered by geography." },
  riskCategoryId: { notApplicable: "Framework requirements are not filtered by risk category." },
  severity: { notApplicable: "Severity applies to risks and findings, not framework requirements." },
  ownerId: { notApplicable: "Framework requirements are not filtered by owner on this dashboard." },
  vendorTier: { notApplicable: "Framework requirements are not filtered by vendor tier." },
};

export const frameworkComplianceMetricDomain = defineMetricDomain({
  key: "frameworkCompliance",
  noun: "requirements",
  registerPath: "/reporting/frameworks",
  permission: "framework.view",
  schema: complianceFilterSchema,
  dimensions: FRAMEWORK_COMPLIANCE_DIMENSIONS,
  metrics: POSTURE_METRICS,
  unavailable: FRAMEWORK_COMPLIANCE_UNAVAILABLE,
  count: async (_db, ctx, filters, now) => countComplianceRequirements(ctx, filters, now),
});

export const FRAMEWORK_COMPLIANCE_GROUPS = [
  { title: "Applicability and coverage", keys: ["applicable", "notApplicable", "mapped", "validatedCoverage", "gap"] as const },
  { title: "Control evidence and testing", keys: ["effectiveControl", "insufficientEvidence", "deficiency", "notAssessed"] as const },
] as const;

export type FrameworkComplianceMetricKey = CompliancePosture;

async function metricsForScope(
  ctx: RequestContext,
  global: ReturnType<typeof globalFilterSchema.parse>,
  frameworkKey: string | undefined,
  now: Date,
): Promise<EvaluatedMetric[]> {
  const db = getDb();
  const domain = frameworkComplianceMetricDomain;
  const base = await domain.evaluate(ctx, global, now, { db });
  if (!frameworkKey) return base;
  return Promise.all(
    base.map(async (m) => {
      if (m.measure !== "count") return m;
      const filters = { ...m.filters, framework: frameworkKey };
      const value = await domain.countWhere(ctx, filters, now, db);
      return { ...m, value, href: domain.href(filters), filters };
    }),
  );
}

export async function getFrameworkComplianceDashboard(ctx: RequestContext, rawGlobal: unknown, rawFilters: unknown, now: Date = new Date()) {
  const global = parse(globalFilterSchema, rawGlobal);
  const filters = parse(complianceFilterSchema, rawFilters);
  const today = todayUtc(now);
  const range = resolveDateRange(global, today);
  const [summary, metrics, list, gapTrend, deficiencyTrend] = await Promise.all([
    getFrameworkComplianceReporting(ctx, now),
    metricsForScope(ctx, global, filters.framework, now),
    filters.posture ? listComplianceRequirements(ctx, filters, now) : null,
    snapshotMetricTrend(ctx, "frameworkCompliance", "gap"),
    snapshotMetricTrend(ctx, "frameworkCompliance", "deficiency"),
  ]);
  return {
    generatedAt: now,
    global,
    range,
    filters,
    version: frameworkComplianceMetricDomain.version,
    summary,
    metrics,
    list,
    charts: { gapTrend, deficiencyTrend },
    unavailable: frameworkComplianceMetricDomain.unavailable,
  };
}