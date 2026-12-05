import { deficiencyScopeWhere } from "@/server/domains/finding/deficiency";
import { defineMetricDomain } from "@/server/platform/metrics/domain";
import type { DimensionMap } from "@/server/platform/metrics/global-filters";
import type { MetricDefinition, UnavailableMetric } from "@/server/platform/metrics/types";
import { deficiencyFilterSchema, testFilterSchema, type DeficiencyFilters, type TestFilters } from "./schemas";
import { testScopeWhere } from "./service";

const POINT_IN_TIME = "Point in time, as of the last updated timestamp";

export const CONTROL_TEST_METRICS: MetricDefinition<TestFilters>[] = [
  {
    key: "pendingReview",
    label: "Tests awaiting review",
    kind: "actual",
    tone: "warning",
    definition: "Control tests submitted and waiting for independent review.",
    calculation: "Count where status is pending review.",
    source: "Control testing register",
    period: POINT_IN_TIME,
    filters: { status: "PENDING_REVIEW" },
  },
  {
    key: "failedReviewed",
    label: "Failed reviewed tests",
    kind: "actual",
    tone: "critical",
    definition: "Independently reviewed tests with a failing design or operating conclusion.",
    calculation: "Count where reviewed and failed filter is set.",
    source: "Control testing register",
    period: POINT_IN_TIME,
    filters: { failed: true },
  },
];

export const CONTROL_TEST_UNAVAILABLE: UnavailableMetric[] = [
  {
    key: "effectivenessTrend",
    label: "Control effectiveness trend",
    reason: "Compare reporting snapshots for period-over-period control test figures.",
  },
];

export const CONTROL_TEST_DIMENSIONS: DimensionMap<TestFilters> = {
  businessUnitId: { notApplicable: "Control tests are not filtered by business unit." },
  legalEntityId: { notApplicable: "Control tests are not filtered by legal entity." },
  regionId: { notApplicable: "Control tests are not filtered by geography." },
  riskCategoryId: { notApplicable: "Control tests are not filtered by risk category." },
  severity: { notApplicable: "Severity applies to findings, not control tests." },
  ownerId: "testerId",
  vendorTier: { notApplicable: "Control tests are not filtered by vendor tier." },
};

export const controlTestMetricDomain = defineMetricDomain({
  key: "controltest",
  noun: "control tests",
  registerPath: "/controls/tests",
  permission: "control.view",
  schema: testFilterSchema,
  dimensions: CONTROL_TEST_DIMENSIONS,
  metrics: CONTROL_TEST_METRICS,
  unavailable: CONTROL_TEST_UNAVAILABLE,
  count: (db, ctx, f, _now) => db.controlTest.count({ where: testScopeWhere(ctx, f) }),
});

export const DEFICIENCY_METRICS: MetricDefinition<DeficiencyFilters>[] = [
  {
    key: "openDeficiencies",
    label: "Open deficiencies",
    kind: "actual",
    tone: "critical",
    definition: "Control deficiencies not yet closed.",
    calculation: "Count where not closed.",
    source: "Control deficiencies register",
    period: POINT_IN_TIME,
    filters: { notClosed: true },
  },
  {
    key: "retestPending",
    label: "Retest pending",
    kind: "actual",
    tone: "warning",
    definition: "Open deficiencies that require a successful retest before closure.",
    calculation: "Count where retest pending.",
    source: "Control deficiencies register",
    period: POINT_IN_TIME,
    filters: { notClosed: true, retestPending: true },
  },
];

export const DEFICIENCY_DIMENSIONS: DimensionMap<DeficiencyFilters> = {
  businessUnitId: { notApplicable: "Deficiencies are not filtered by business unit." },
  legalEntityId: { notApplicable: "Deficiencies are not filtered by legal entity." },
  regionId: { notApplicable: "Deficiencies are not filtered by geography." },
  riskCategoryId: { notApplicable: "Deficiencies are not filtered by risk category." },
  severity: "severity",
  ownerId: { notApplicable: "Deficiencies are filtered by owner on the finding register link, not here." },
  vendorTier: { notApplicable: "Deficiencies are not filtered by vendor tier." },
};

export const deficiencyMetricDomain = defineMetricDomain({
  key: "deficiency",
  noun: "deficiencies",
  registerPath: "/controls/deficiencies",
  permission: "control.view",
  schema: deficiencyFilterSchema,
  dimensions: DEFICIENCY_DIMENSIONS,
  metrics: DEFICIENCY_METRICS,
  unavailable: [],
  count: (db, ctx, f, _now) => db.finding.count({ where: deficiencyScopeWhere(ctx, f) }),
});