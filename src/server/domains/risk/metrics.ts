import type { RequestContext } from "@/server/authz/authorize";
import { defineMetricDomain, type MetricReader } from "@/server/platform/metrics/domain";
import type { DimensionMap } from "@/server/platform/metrics/global-filters";
import type { MetricDefinition, UnavailableMetric } from "@/server/platform/metrics/types";
import { riskFilterSchema, type RiskFilters } from "./schemas";
import { riskScopeWhere } from "./service";

/**
 * The risk domain's metrics: the executive dashboard's figures (ADR-029; formerly in
 * `dashboard/metrics.ts`). Every metric is a count over persisted Risk rows using the same filter
 * definition as the risk register. The drill-down link carries that filter, so the number on the
 * dashboard and the number of rows in the register are produced by one query definition and always
 * reconcile. Keys, calculations and filters are unchanged from before the registry, so
 * `METRICS_VERSION` and every position snapshot still compare.
 */

const SOURCE = "Risk register (approved assessment snapshot on each risk record)";
const POINT_IN_TIME = "Point in time, as of the last updated timestamp";

export const RISK_METRICS: MetricDefinition<RiskFilters>[] = [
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
    definition: "Risks whose approved treatment strategy is Accept. These remain active exposure. Exception risk acceptance records cover exceptions; formal risk acceptance records for the register are not implemented yet.",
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

/** Metrics the specification calls for that have no data source yet. Shown as unavailable, never as zero. */
export const RISK_UNAVAILABLE_METRICS: UnavailableMetric[] = [
  {
    key: "expiringAcceptances",
    label: "Expiring acceptances",
    reason: "No dashboard metric yet. Exception acceptance records are on the Exceptions register; expiring acceptances for risk treatments are not tracked as a figure here.",
  },
  {
    key: "failedControls",
    label: "Failed controls and control assessment coverage",
    reason: "No aggregate dashboard metric yet. Control test results and deficiencies are in Control Testing and Control Deficiencies.",
  },
  { key: "kriBreaches", label: "KRI breaches", reason: "Key risk indicators are not implemented yet." },
  {
    key: "lossExposure",
    label: "Estimated annual loss exposure and projected reduction",
    reason: "Approved analyses are listed individually on Executive Reporting. Financial exposure is not summed across risks until correlation groups arrive in G34.",
  },
  { key: "periodComparison", label: "Period-over-period comparison", reason: "Use Executive Reporting or Reporting Snapshots to compare month, quarter or year figures when definitions match." },
];

/** Global filter dimensions as risk register filters. */
export const RISK_DIMENSIONS: DimensionMap<RiskFilters> = {
  businessUnitId: "businessUnitId",
  legalEntityId: "legalEntityId",
  regionId: "regionId",
  riskCategoryId: "categoryId",
  severity: "residualRating",
  ownerId: "ownerId",
  vendorTier: { notApplicable: "Risks are not filtered by vendor tier." },
};

export const riskMetricDomain = defineMetricDomain<RiskFilters>({
  key: "risk",
  noun: "risks",
  registerPath: "/risks",
  permission: "risk.view",
  schema: riskFilterSchema,
  dimensions: RISK_DIMENSIONS,
  metrics: RISK_METRICS,
  unavailable: RISK_UNAVAILABLE_METRICS,
  count: (db: MetricReader, ctx: RequestContext, filters: RiskFilters, now: Date) => db.risk.count({ where: riskScopeWhere(ctx, filters, now) }),
});
