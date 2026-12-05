import type { RequestContext } from "@/server/authz/authorize";
import { findingFilterSchema, type FindingFilters } from "@/server/domains/finding/schemas";
import { findingScopeWhere } from "@/server/domains/finding/service";
import { defineMetricDomain, type MetricReader } from "@/server/platform/metrics/domain";
import type { DimensionMap } from "@/server/platform/metrics/global-filters";
import type { MetricDefinition, UnavailableMetric } from "@/server/platform/metrics/types";

const SOURCE = "Findings register";
const POINT_IN_TIME = "Point in time, as of the last updated timestamp";

export const FINDING_METRICS: MetricDefinition<FindingFilters>[] = [
  {
    key: "openFindings",
    label: "Open findings",
    kind: "actual",
    tone: "warning",
    definition: "Findings not closed or dismissed.",
    calculation: "Count where status is open or in remediation.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { notClosed: true },
  },
  {
    key: "overdueFindings",
    label: "Overdue findings",
    kind: "actual",
    tone: "critical",
    definition: "Open findings past their target date.",
    calculation: "Count where not closed and target date is before today.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { notClosed: true, overdue: true },
  },
  {
    key: "vendorFindings",
    label: "Open vendor findings",
    kind: "actual",
    tone: "warning",
    definition: "Open findings linked to at least one vendor.",
    calculation: "Count where vendor linked and not closed.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { notClosed: true, vendorLinked: true },
  },
];

export const FINDING_UNAVAILABLE: UnavailableMetric[] = [];

export const FINDING_DIMENSIONS: DimensionMap<FindingFilters> = {
  businessUnitId: "businessUnitId",
  legalEntityId: { notApplicable: "Findings are not filtered by legal entity on the register." },
  regionId: { notApplicable: "Findings are not filtered by geography on the register." },
  riskCategoryId: { notApplicable: "Findings are not filtered by risk category." },
  severity: "severity",
  ownerId: "ownerId",
  vendorTier: { notApplicable: "Findings are not filtered by vendor tier." },
};

async function countFindings(db: MetricReader, ctx: RequestContext, filters: FindingFilters, _now: Date) {
  return db.finding.count({ where: findingScopeWhere(ctx, filters) });
}

export const findingMetricDomain = defineMetricDomain({
  key: "finding",
  noun: "findings",
  registerPath: "/findings",
  permission: "finding.view",
  schema: findingFilterSchema,
  dimensions: FINDING_DIMENSIONS,
  metrics: FINDING_METRICS,
  unavailable: FINDING_UNAVAILABLE,
  count: countFindings,
});