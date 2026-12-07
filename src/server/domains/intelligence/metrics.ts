import { z } from "zod";
import { defineMetricDomain } from "@/server/platform/metrics/domain";
import type { DimensionMap } from "@/server/platform/metrics/global-filters";
import type { MetricDefinition, UnavailableMetric } from "@/server/platform/metrics/types";
import { listAnalyticsAlerts } from "./alerts/service";
import { ALERT_RULE_SET_VERSION } from "./alerts/constants";

const SOURCE = "Rule-based analytics alerts (G33)";
const POINT_IN_TIME = "Point in time; visibility-filtered per reader";

const filterSchema = z.object({
  severity: z.enum(["CRITICAL", "HIGH"]).optional(),
});

type IntelligenceFilters = z.infer<typeof filterSchema>;

const METRICS: MetricDefinition<IntelligenceFilters>[] = [
  {
    key: "activeRuleBasedAlerts",
    label: "Open rule-based alerts",
    kind: "actual",
    tone: "warning",
    definition: "Alerts in ACTIVE or ACKNOWLEDGED status that cite records the reader may see.",
    calculation: "Count after server-side visibility filtering on every cited source.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: {},
  },
  {
    key: "criticalAlerts",
    label: "Critical alerts",
    kind: "actual",
    tone: "critical",
    definition: "Visible open alerts with CRITICAL severity.",
    calculation: "Subset of active rule-based alerts.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { severity: "CRITICAL" },
  },
  {
    key: "highAlerts",
    label: "High alerts",
    kind: "actual",
    tone: "high",
    definition: "Visible open alerts with HIGH severity.",
    calculation: "Subset of active rule-based alerts.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { severity: "HIGH" },
  },
];

const UNAVAILABLE: UnavailableMetric[] = [];

const INTELLIGENCE_DIMENSIONS: DimensionMap<IntelligenceFilters> = {
  businessUnitId: { notApplicable: "Rule-based alerts are not filtered by business unit on this dashboard." },
  legalEntityId: { notApplicable: "Rule-based alerts are not filtered by legal entity." },
  regionId: { notApplicable: "Alert visibility follows underlying records, not a geography filter here." },
  riskCategoryId: { notApplicable: "Alerts are not filtered by risk category on this dashboard." },
  severity: "severity",
  ownerId: { notApplicable: "Alerts are not filtered by owner on this dashboard." },
  vendorTier: { notApplicable: "Alerts are not filtered by vendor tier on this dashboard." },
};

export const intelligenceMetricDomain = defineMetricDomain({
  key: "intelligence",
  noun: "alerts",
  registerPath: "/intelligence/emerging",
  permission: "intelligence.alert.view",
  schema: filterSchema,
  dimensions: INTELLIGENCE_DIMENSIONS,
  metrics: METRICS,
  unavailable: UNAVAILABLE,
  async count(_db, ctx, filters, now) {
    const alerts = await listAnalyticsAlerts(ctx, { status: "OPEN" }, now);
    if (filters.severity === "CRITICAL") return alerts.filter((a) => a.severity === "CRITICAL").length;
    if (filters.severity === "HIGH") return alerts.filter((a) => a.severity === "HIGH").length;
    return alerts.length;
  },
});

export { ALERT_RULE_SET_VERSION as intelligenceMetricsVersion };