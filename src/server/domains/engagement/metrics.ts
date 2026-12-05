import { requirePermission, type RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { defineMetricDomain, type MetricReader } from "@/server/platform/metrics/domain";
import { globalFilterSchema, POINT_IN_TIME_REASON, resolveDateRange, type DimensionMap } from "@/server/platform/metrics/global-filters";
import type { MetricDefinition, UnavailableMetric } from "@/server/platform/metrics/types";
import { parse, todayUtc } from "@/server/validation";
import type { FindingFilters } from "@/server/domains/finding/schemas";
import { findingScopeWhere } from "@/server/domains/finding/service";
import { engagementFilterSchema, type EngagementFilters } from "./schemas";
import { engagementScopeWhere } from "./service";

const SOURCE = "Engagement assessment register (status and due dates from today's date)";
const FINDING_SOURCE = "Findings linked to engagement assessments";
const POINT_IN_TIME = "Point in time, as of the last updated timestamp";
const DAY = 86_400_000;

const IN_PROGRESS = { inProgress: true } as const;
const COMPLETED = { completed: true } as const;
const OVERDUE = { overdue: true } as const;
const AWAITING = { awaitingApproval: true } as const;
const REASSESS = { upcomingReassessment: true } as const;

export const ENGAGEMENT_METRICS: MetricDefinition<EngagementFilters>[] = [
  {
    key: "totalAssessments",
    label: "Total assessments",
    kind: "actual",
    tone: "neutral",
    definition: "Every engagement assessment you can see, whatever its status.",
    calculation: "Count of engagement assessments matching your access.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: {},
  },
  {
    key: "inProgress",
    label: "Assessments in progress",
    kind: "actual",
    tone: "neutral",
    definition: "Assessments not yet approved or closed, including reassessment due.",
    calculation: "Count where status is draft, assigned, in progress, submitted, under review, remediation required or reassessment due.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: IN_PROGRESS,
  },
  {
    key: "completed",
    label: "Completed assessments",
    kind: "actual",
    tone: "neutral",
    definition: "Assessments approved or closed.",
    calculation: "Count where status is approved or closed.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: COMPLETED,
  },
  {
    key: "overdue",
    label: "Overdue assessments",
    kind: "actual",
    tone: "warning",
    definition: "Assessments past their due date that are not yet approved or closed.",
    calculation: "Count where due date is before today and status is still open work.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: OVERDUE,
  },
  {
    key: "awaitingApproval",
    label: "Awaiting approval",
    kind: "actual",
    tone: "neutral",
    definition: "Assessments submitted and currently in workflow review.",
    calculation: "Count where status is under review.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: AWAITING,
  },
  {
    key: "upcomingReassessments",
    label: "Upcoming reassessments",
    kind: "actual",
    tone: "neutral",
    definition: "Approved or closed assessments whose next reassessment is due within 30 days or overdue, and those already marked reassessment due.",
    calculation: "Count where status is reassessment due, or next reassessment date is within 30 days.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: REASSESS,
  },
  {
    key: "criticalFindings",
    label: "Critical findings from assessments",
    kind: "actual",
    tone: "critical",
    definition: "Open or proposed findings sourced from assessments with critical severity. Severity is not a risk rating.",
    calculation: "Count of assessment-sourced findings with critical severity that are not closed or dismissed.",
    source: FINDING_SOURCE,
    period: POINT_IN_TIME,
    filters: { assessmentFindingSeverity: "CRITICAL", assessmentFindingsOpen: true },
  },
  {
    key: "highFindings",
    label: "High findings from assessments",
    kind: "actual",
    tone: "high",
    definition: "Open or proposed findings sourced from assessments with high severity.",
    calculation: "Count of assessment-sourced findings with high severity that are not closed or dismissed.",
    source: FINDING_SOURCE,
    period: POINT_IN_TIME,
    filters: { assessmentFindingSeverity: "HIGH", assessmentFindingsOpen: true },
  },
  {
    key: "exposureIdentified",
    label: "Exposure identified",
    kind: "actual",
    tone: "warning",
    definition: "Assessment-sourced findings that are not closed or dismissed: accepted exposure recorded through the assessment programme.",
    calculation: "Count of findings with source assessment and status other than closed or dismissed.",
    source: FINDING_SOURCE,
    period: POINT_IN_TIME,
    filters: { assessmentFindingsOpen: true },
  },
  {
    key: "averageCompletionDays",
    label: "Average completion time",
    kind: "actual",
    tone: "neutral",
    definition: "Mean calendar days from record creation to completion for approved assessments.",
    calculation: "Sum of (completion date − created date) in days over approved assessments, divided by that population.",
    source: SOURCE,
    period: "All approved assessments visible to you",
    filters: { status: "APPROVED" },
    measure: { type: "average", unit: "days", quantity: "completionDays", populationLabel: "approved assessments" },
  },
  {
    key: "businessUnitCoverage",
    label: "Coverage by business unit",
    kind: "actual",
    tone: "neutral",
    definition: "Share of business units that have at least one assessment in progress or completed.",
    calculation: "Business units with at least one in-progress or completed assessment, divided by all business units in the organization.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { businessUnitDenominator: true },
    measure: {
      type: "ratio",
      numerator: { coveredBusinessUnit: true },
      numeratorLabel: "business units with an assessment",
      denominatorLabel: "business units in the organization",
    },
  },
  {
    key: "geographyCoverage",
    label: "Coverage by geography",
    kind: "actual",
    tone: "neutral",
    definition: "Share of regions that have at least one assessment in progress or completed.",
    calculation: "Regions with at least one in-progress or completed assessment, divided by all regions.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { regionDenominator: true },
    measure: {
      type: "ratio",
      numerator: { coveredRegion: true },
      numeratorLabel: "regions with an assessment",
      denominatorLabel: "regions in the organization",
    },
  },
];

export const ENGAGEMENT_UNAVAILABLE: UnavailableMetric[] = [
  {
    key: "assessmentTrends",
    label: "Assessment trends over time",
    reason: "Compare reporting snapshots by month or quarter under Governance and Reporting to see assessment trends across periods.",
  },
];

export const ENGAGEMENT_DIMENSIONS: DimensionMap<EngagementFilters> = {
  businessUnitId: "businessUnitId",
  legalEntityId: "legalEntityId",
  regionId: "regionId",
  riskCategoryId: { notApplicable: "Engagement assessments are not filtered by risk category." },
  severity: { notApplicable: "Severity applies to findings, not to the engagement register." },
  ownerId: "ownerId",
  vendorTier: { notApplicable: "Engagement assessments are not filtered by vendor tier." },
};

async function countEngagements(db: MetricReader, ctx: RequestContext, filters: EngagementFilters, _now: Date) {
  if (filters.businessUnitDenominator) return db.businessUnit.count({ where: { organizationId: ctx.organizationId } });
  if (filters.regionDenominator) return db.region.count({ where: { organizationId: ctx.organizationId } });
  if (filters.assessmentFindingSeverity || filters.assessmentFindingsOpen) {
    const f: FindingFilters = {
      source: "ASSESSMENT",
      notClosed: true,
      ...(filters.assessmentFindingSeverity ? { severity: filters.assessmentFindingSeverity } : {}),
    };
    return db.finding.count({ where: findingScopeWhere(ctx, f) });
  }
  if (filters.coveredBusinessUnit) {
    const rows = await db.engagementAssessment.findMany({
      where: engagementScopeWhere(ctx, { inProgress: true }),
      select: { businessUnitId: true },
      distinct: ["businessUnitId"],
    });
    return rows.filter((r) => r.businessUnitId).length;
  }
  if (filters.coveredRegion) {
    const rows = await db.engagementAssessment.findMany({
      where: engagementScopeWhere(ctx, { inProgress: true }),
      select: { regionId: true },
      distinct: ["regionId"],
    });
    return rows.filter((r) => r.regionId).length;
  }
  return db.engagementAssessment.count({ where: engagementScopeWhere(ctx, filters) });
}

async function average(db: MetricReader, ctx: RequestContext, quantity: string, filters: EngagementFilters, _now: Date) {
  if (quantity !== "completionDays") throw new Error(`Unknown engagement quantity ${quantity}.`);
  const rows = await db.engagementAssessment.findMany({
    where: engagementScopeWhere(ctx, { ...filters, status: "APPROVED" }),
    select: { completedOn: true, createdAt: true },
  });
  let sum = 0;
  for (const r of rows) {
    if (!r.completedOn) continue;
    sum += (r.completedOn.getTime() - r.createdAt.getTime()) / DAY;
  }
  return { sum, count: rows.filter((r) => r.completedOn).length };
}

export const engagementMetricDomain = defineMetricDomain({
  key: "engagement",
  noun: "assessments",
  registerPath: "/assessments/all",
  permission: "engagement.view",
  schema: engagementFilterSchema,
  dimensions: ENGAGEMENT_DIMENSIONS,
  metrics: ENGAGEMENT_METRICS,
  unavailable: ENGAGEMENT_UNAVAILABLE,
  count: countEngagements,
  average,
});

export async function getEngagementOverview(ctx: RequestContext, rawGlobal: unknown, now: Date = new Date()) {
  requirePermission(ctx, "engagement.view");
  const db = getDb();
  const global = parse(globalFilterSchema, rawGlobal);
  const today = todayUtc(now);
  const range = resolveDateRange(global, today);
  const domain = engagementMetricDomain;
  const base = domain.baseFilters(global, now);

  const metrics = await domain.evaluate(ctx, global, now, { db });

  const [units, regions] = await Promise.all([
    db.businessUnit.findMany({ where: { organizationId: ctx.organizationId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.region.findMany({ where: { organizationId: ctx.organizationId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);

  const byUnit = await Promise.all(
    units.map(async (u) => ({
      label: u.name,
      value: await domain.countWhere(ctx, { ...base.filters, businessUnitId: u.id }, now, db),
      href: domain.href({ ...base.filters, businessUnitId: u.id }),
      filters: { ...base.filters, businessUnitId: u.id },
    })),
  );

  return {
    generatedAt: now,
    global,
    range,
    version: domain.version,
    base,
    pointInTimeReason: POINT_IN_TIME_REASON,
    metrics,
    unavailable: domain.unavailable,
    charts: { byBusinessUnit: byUnit.filter((p) => p.value > 0), regions: regions.length },
  };
}