import type { RiskRating } from "@/generated/prisma/enums";
import { requirePermission, type RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { ageBuckets, monthBuckets } from "@/server/platform/metrics/buckets";
import { defineMetricDomain, type MetricReader } from "@/server/platform/metrics/domain";
import { globalFilterSchema, POINT_IN_TIME_REASON, resolveDateRange, type DimensionMap } from "@/server/platform/metrics/global-filters";
import type { FilterValue, MetricDefinition, UnavailableMetric } from "@/server/platform/metrics/types";
import { parse, todayUtc } from "@/server/validation";
import { exceptionFilterWhere } from "./filters";
import { daysBetween } from "./lifecycle";
import { exceptionFilterSchema, type ExceptionFilters } from "./schemas";
import { exceptionScopeWhere } from "./service";

/**
 * The exception domain's metrics and the exception overview (`/exceptions/overview`; plan G8,
 * folding exception phase E6; ADR-029). Every figure is a count, ratio or average over a register
 * filter, applied through the register's own query and visibility, and links to that register view.
 * Status and authorization are worked out from today's date, as in the register.
 */

const SOURCE = "Exception register (status and authorization worked out from today's date)";
const ASSESSMENT_SOURCE = "Exception register and each exception's risk assessment";
const POINT_IN_TIME = "Point in time, as of the last updated timestamp";
const VALID = { validity: "valid" } as const;

export const EXCEPTION_METRICS: MetricDefinition<ExceptionFilters>[] = [
  {
    key: "activeExceptions",
    label: "Active exceptions",
    kind: "actual",
    tone: "neutral",
    definition:
      "Exceptions whose authorization is valid today: approved, effective date reached and expiry not passed, including those with a renewal or closure under review. Requests, expired, closed and rejected exceptions are not active.",
    calculation: "Count of exceptions with a valid authorization today.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: VALID,
  },
  {
    key: "pendingRequests",
    label: "Requests awaiting a decision",
    kind: "actual",
    tone: "neutral",
    definition: "Requests submitted and not yet decided: submitted, under review, information required or pending approval. They are not authorized.",
    calculation: "Count of exceptions with status Submitted, Under review, Information required or Pending approval.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { pending: true },
  },
  {
    key: "renewalsPending",
    label: "Renewals awaiting a decision",
    kind: "actual",
    tone: "neutral",
    definition: "Active exceptions with a renewal request under review. The current authorization stays valid until its expiry; a pending renewal does not extend it.",
    calculation: "Count of exceptions with status Renewal pending and an expiry date not passed.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { status: "RENEWAL_PENDING" },
  },
  {
    key: "criticalResidual",
    label: "Active with critical residual",
    kind: "actual",
    tone: "critical",
    definition: "Active exceptions whose current residual risk is rated Critical.",
    calculation: "Count of active exceptions where current residual rating = Critical.",
    source: ASSESSMENT_SOURCE,
    period: POINT_IN_TIME,
    filters: { ...VALID, residualRating: "CRITICAL" },
  },
  {
    key: "highResidual",
    label: "Active with high residual",
    kind: "actual",
    tone: "high",
    definition: "Active exceptions whose current residual risk is rated High.",
    calculation: "Count of active exceptions where current residual rating = High.",
    source: ASSESSMENT_SOURCE,
    period: POINT_IN_TIME,
    filters: { ...VALID, residualRating: "HIGH" },
  },
  {
    key: "outsideAppetite",
    label: "Active outside appetite",
    kind: "actual",
    tone: "warning",
    definition: "Active exceptions whose current residual exceeded appetite but not tolerance when submitted. Approving an exception does not change its appetite status.",
    calculation: "Count of active exceptions where appetite status = Outside appetite.",
    source: ASSESSMENT_SOURCE,
    period: POINT_IN_TIME,
    filters: { ...VALID, appetiteStatus: "OUTSIDE_APPETITE" },
  },
  {
    key: "outsideTolerance",
    label: "Active outside tolerance",
    kind: "actual",
    tone: "critical",
    definition: "Active exceptions whose current residual exceeded tolerance when submitted. Approving an exception does not change its appetite status.",
    calculation: "Count of active exceptions where appetite status = Outside tolerance.",
    source: ASSESSMENT_SOURCE,
    period: POINT_IN_TIME,
    filters: { ...VALID, appetiteStatus: "OUTSIDE_TOLERANCE" },
  },
  {
    key: "expiredUnresolved",
    label: "Expired, not resolved",
    kind: "actual",
    tone: "high",
    definition: "Exceptions past their expiry date that have not been closed, renewed or revoked. Their authorization is no longer valid, whatever status is stored.",
    calculation: "Count of exceptions whose effective status is Expired.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { status: "EXPIRED" },
  },
  {
    key: "expiringSoon",
    label: "Expiring in 30 days",
    kind: "actual",
    tone: "warning",
    definition: "Active exceptions whose expiry date is today or within the next 30 days.",
    calculation: "Count of active exceptions with expiry date between today and today plus 30 days.",
    source: SOURCE,
    period: "Next 30 days",
    filters: { expiringWithinDays: 30 },
  },
  {
    key: "reviewOverdue",
    label: "Periodic review overdue",
    kind: "actual",
    tone: "high",
    definition: "Authorized exceptions whose next periodic review date has passed.",
    calculation: "Count of exceptions with an authorization in force or suspended and next review date < today.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { reviewOverdue: true },
  },
  {
    key: "emergencyActive",
    label: "Emergency exceptions in force",
    kind: "actual",
    tone: "high",
    definition: "Active exceptions authorized through the emergency path, which needs a retrospective review.",
    calculation: "Count of active exceptions where emergency = yes.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { ...VALID, emergency: true },
  },
  {
    key: "crownJewel",
    label: "Active on crown jewel scope",
    kind: "actual",
    tone: "warning",
    definition: "Active exceptions whose requester marked the scope as including crown jewel assets.",
    calculation: "Count of active exceptions where crown jewel scope = yes.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { ...VALID, crownJewel: true },
  },
  {
    key: "soxRelevant",
    label: "Active and SOX relevant",
    kind: "actual",
    tone: "neutral",
    definition: "Active exceptions marked as relevant to Sarbanes-Oxley financial reporting controls.",
    calculation: "Count of active exceptions where SOX relevant = yes.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { ...VALID, sox: true },
  },
  {
    key: "reassessmentRequired",
    label: "Linked risk needs reassessment",
    kind: "actual",
    tone: "warning",
    definition: "Exceptions with at least one linked risk flagged for reassessment because the exception carries more risk than the risk's approved assessment.",
    calculation: "Count of exceptions having a risk link with reassessment required = yes.",
    source: "Exception risk links",
    period: POINT_IN_TIME,
    filters: { reassessment: true },
  },
  {
    key: "onTimeClosureRate",
    label: "Closed on time",
    kind: "actual",
    tone: "good",
    definition:
      "Share of exceptions closed through independent validation whose closure was requested before they expired. Withdrawn, rejected and revoked exceptions are not closures and are not counted.",
    calculation: "Closed exceptions whose status before the closure request was not Expired, divided by all closed exceptions. With a date range, both counts are of exceptions closed in that range.",
    source: SOURCE,
    period: "All time, or the selected date range by closure date",
    filters: { closure: "validated" },
    measure: { type: "ratio", numerator: { closure: "on_time" }, numeratorLabel: "closed on time", denominatorLabel: "closed after validation" },
    dateRange: { from: "closedFrom", to: "closedTo", event: "closed" },
  },
  {
    key: "renewalRate",
    label: "Renewed at least once",
    kind: "actual",
    tone: "neutral",
    definition: "Share of exceptions ever authorized that have been renewed at least once.",
    calculation: "Exceptions with a renewal count of 1 or more, divided by exceptions authorized at least once.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { everAuthorized: true },
    measure: { type: "ratio", numerator: { minRenewals: 1 }, numeratorLabel: "renewed at least once", denominatorLabel: "ever authorized" },
  },
  {
    key: "repeatRenewalRate",
    label: "Renewed more than once",
    kind: "actual",
    tone: "warning",
    definition: "Share of exceptions ever authorized that have been renewed two or more times. From the third renewal the CISO must approve.",
    calculation: "Exceptions with a renewal count of 2 or more, divided by exceptions authorized at least once.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { everAuthorized: true },
    measure: { type: "ratio", numerator: { minRenewals: 2 }, numeratorLabel: "renewed two or more times", denominatorLabel: "ever authorized" },
  },
  {
    key: "averageAge",
    label: "Average age of active exceptions",
    kind: "actual",
    tone: "neutral",
    definition: "Mean number of days since each active exception's authorization started. A renewal keeps the original start, so the age is cumulative.",
    calculation: "Sum over active exceptions of (today − authorization start date) in days, divided by the number of active exceptions.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: VALID,
    measure: { type: "average", unit: "days", quantity: "ageDays", populationLabel: "active exceptions" },
  },
  {
    key: "approvalTurnaround",
    label: "Average approval turnaround",
    kind: "actual",
    tone: "neutral",
    definition:
      "Mean time from the submission of the version that was approved to its approval, for each exception's latest approval (a renewal's approval replaces the first). Requests still awaiting a decision are not included.",
    calculation: "Sum over approved exceptions of (approval time − submission time of the approved version) in days, divided by their number. With a date range, exceptions approved in that range.",
    source: "Exception register and exception versions",
    period: "All time, or the selected date range by approval date",
    filters: { approved: true },
    measure: { type: "average", unit: "days", quantity: "approvalDays", populationLabel: "approved exceptions" },
    dateRange: { from: "approvedFrom", to: "approvedTo", event: "approved" },
  },
];

/** How the overview groups the metrics. Every metric appears in exactly one group (unit tested). */
export const EXCEPTION_METRIC_GROUPS: readonly { title: string; keys: readonly string[] }[] = [
  { title: "Authorization position", keys: ["activeExceptions", "pendingRequests", "renewalsPending", "expiredUnresolved", "expiringSoon", "reviewOverdue"] },
  {
    title: "Exposure of active exceptions",
    keys: ["criticalResidual", "highResidual", "outsideAppetite", "outsideTolerance", "emergencyActive", "crownJewel", "soxRelevant", "reassessmentRequired"],
  },
  { title: "Rates and timing", keys: ["onTimeClosureRate", "renewalRate", "repeatRenewalRate", "averageAge", "approvalTurnaround"] },
];

export const EXCEPTION_UNAVAILABLE_METRICS: UnavailableMetric[] = [
  { key: "compensatingControlFailures", label: "Compensating control failures", reason: "Control testing arrives in platform phase G12; until then no compensating control can be recorded as failed." },
  { key: "remediationCompletion", label: "Remediation completion rate", reason: "Remediation completion figures are on the Remediation dashboard under Governance and Reporting." },
  { key: "byPolicy", label: "Exceptions by policy", reason: "Most exceptions name the policy they deviate from as text; a breakdown needs each exception linked to a Policy Library document." },
];

/** Global filter dimensions as exception register filters. */
export const EXCEPTION_DIMENSIONS: DimensionMap<ExceptionFilters> = {
  businessUnitId: "businessUnitId",
  legalEntityId: "legalEntityId",
  regionId: "regionId",
  riskCategoryId: { notApplicable: "Exceptions use their own categories, not risk categories." },
  severity: "residualRating",
  ownerId: "ownerId",
  vendorTier: { notApplicable: "Exceptions are not filtered by vendor tier." },
};

const DAY = 86_400_000;

async function average(db: MetricReader, ctx: RequestContext, quantity: string, filters: ExceptionFilters, now: Date) {
  const today = todayUtc(now);
  const where = exceptionScopeWhere(ctx, filters, today);
  if (quantity === "ageDays") {
    const rows = await db.exception.findMany({ where, select: { exceptionNumber: true, approvedEffectiveDate: true } });
    let sum = 0;
    for (const r of rows) {
      if (!r.approvedEffectiveDate) throw new Error(`${r.exceptionNumber} is active without an authorization start date.`);
      sum += daysBetween(r.approvedEffectiveDate, today);
    }
    return { sum, count: rows.length };
  }
  if (quantity === "approvalDays") {
    const rows = await db.exception.findMany({ where, select: { exceptionNumber: true, approvedAt: true, approvedVersion: { select: { createdAt: true } } } });
    let sum = 0;
    for (const r of rows) {
      if (!r.approvedAt || !r.approvedVersion) throw new Error(`${r.exceptionNumber} is approved without an approval time or version.`);
      sum += (r.approvedAt.getTime() - r.approvedVersion.createdAt.getTime()) / DAY;
    }
    return { sum, count: rows.length };
  }
  throw new Error(`Unknown exception metric quantity "${quantity}".`);
}

export const exceptionMetricDomain = defineMetricDomain<ExceptionFilters>({
  key: "exception",
  noun: "exceptions",
  registerPath: "/exceptions/register",
  permission: "exception.view",
  schema: exceptionFilterSchema,
  dimensions: EXCEPTION_DIMENSIONS,
  metrics: EXCEPTION_METRICS,
  unavailable: EXCEPTION_UNAVAILABLE_METRICS,
  count: (db, ctx, filters, now) => db.exception.count({ where: exceptionScopeWhere(ctx, filters, todayUtc(now)) }),
  average,
});

// ───────────────────────────── Overview charts ─────────────────────────────

/** Effective statuses in the order a reader follows an exception's life. */
export const OVERVIEW_STATUSES = [
  "DRAFT",
  "SUBMITTED",
  "UNDER_REVIEW",
  "INFORMATION_REQUIRED",
  "PENDING_APPROVAL",
  "APPROVED",
  "ACTIVE",
  "RENEWAL_PENDING",
  "SUSPENDED",
  "PENDING_CLOSURE_VALIDATION",
  "EXPIRED",
  "REVOKED",
  "CLOSED",
  "REJECTED",
  "WITHDRAWN",
] as const;

export interface ChartPoint {
  label: string;
  value: number;
  /** Register view of exactly these records; absent when no register filter can express them. */
  href?: string;
  filters?: Record<string, FilterValue>;
}

export interface StackedRow {
  label: string;
  segments: Record<RiskRating | "UNASSESSED", ChartPoint>;
  total: number;
}

const RATINGS = ["CRITICAL", "HIGH", "MODERATE", "LOW", "UNASSESSED"] as const;

/**
 * The exception overview: registered metrics plus charts. Every chart value with a link counts the
 * same records as the register view it links to (the reconciliation test checks each one).
 */
export async function getExceptionOverview(ctx: RequestContext, rawGlobal: unknown, now: Date = new Date()) {
  requirePermission(ctx, "exception.view");
  const db = getDb();
  const global = parse(globalFilterSchema, rawGlobal);
  const today = todayUtc(now);
  const range = resolveDateRange(global, today);
  const domain = exceptionMetricDomain;
  const base = domain.baseFilters(global, now);
  const valid = { ...base.filters, ...VALID };
  const point = async (label: string, filters: Record<string, FilterValue>): Promise<ChartPoint> => ({
    label,
    value: await domain.countWhere(ctx, filters, now, db),
    href: domain.href(filters),
    filters,
  });
  const validWhere = exceptionScopeWhere(ctx, parse(exceptionFilterSchema, valid), today);

  const [metrics, byStatus, trend, aging, validRows, units, regions, categories] = await Promise.all([
    domain.evaluate(ctx, global, now, { db }),
    Promise.all(OVERVIEW_STATUSES.map((status) => point(status, { ...base.filters, status }))),
    Promise.all(
      monthBuckets(range, today).map((b) => point(b.label, { ...base.filters, ...(b.from ? { createdFrom: b.from } : {}), ...(b.to ? { createdTo: b.to } : {}) })),
    ),
    Promise.all(ageBuckets(today).map((b) => point(b.label, { ...valid, ...(b.from ? { effectiveFrom: b.from } : {}), ...(b.to ? { effectiveTo: b.to } : {}) }))),
    db.exception.findMany({
      where: validWhere,
      select: { businessUnitId: true, regionId: true, categoryId: true, assessment: { select: { residualRating: true, residualLikelihood: true, residualImpact: true } } },
    }),
    db.businessUnit.findMany({ where: { organizationId: ctx.organizationId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.region.findMany({ where: { organizationId: ctx.organizationId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.exceptionCategory.findMany({ where: { organizationId: ctx.organizationId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const orgActive = await db.exception.count({
    where: { organizationId: ctx.organizationId, AND: [exceptionFilterWhere(parse(exceptionFilterSchema, VALID), today)] },
  });

  // A link that would replace a global filter's value would show other records than those counted, so it is left out.
  const link = (filters: Record<string, FilterValue>) =>
    Object.entries(base.filters).every(([k, v]) => filters[k] === v) ? { href: domain.href(filters), filters } : {};
  const group = (key: "businessUnitId" | "regionId" | "categoryId", names: { id: string; name: string }[], none: string): ChartPoint[] => {
    const counts = new Map<string | null, number>();
    for (const r of validRows) counts.set(r[key], (counts.get(r[key]) ?? 0) + 1);
    const points: ChartPoint[] = names.filter((n) => counts.has(n.id)).map((n) => ({ label: n.name, value: counts.get(n.id) ?? 0, ...link({ ...valid, [key]: n.id }) }));
    const unset = counts.get(null);
    if (unset) points.push({ label: none, value: unset });
    return points.sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
  };

  const severityByUnit: StackedRow[] = [];
  const unitRows = new Map<string | null, StackedRow>();
  for (const r of validRows) {
    const rating = r.assessment?.residualRating ?? "UNASSESSED";
    let row = unitRows.get(r.businessUnitId);
    if (!row) {
      const name = r.businessUnitId ? (units.find((u) => u.id === r.businessUnitId)?.name ?? "Unknown") : "No business unit";
      row = {
        label: name,
        total: 0,
        segments: Object.fromEntries(
          RATINGS.map((k) => [k, { label: k, value: 0, ...(r.businessUnitId ? link({ ...valid, businessUnitId: r.businessUnitId, residualRating: k }) : {}) }]),
        ) as StackedRow["segments"],
      };
      unitRows.set(r.businessUnitId, row);
      severityByUnit.push(row);
    }
    row.segments[rating].value += 1;
    row.total += 1;
  }
  severityByUnit.sort((a, b) => b.total - a.total || a.label.localeCompare(b.label));

  const matrix: Record<number, Record<number, ChartPoint>> = {};
  let unassessed = 0;
  for (const r of validRows) {
    const l = r.assessment?.residualLikelihood;
    const i = r.assessment?.residualImpact;
    if (!l || !i) {
      unassessed += 1;
      continue;
    }
    const cell = ((matrix[l] ??= {})[i] ??= { label: `${l}×${i}`, value: 0, ...link({ ...valid, likelihood: l, impact: i }) });
    cell.value += 1;
  }

  return {
    generatedAt: now,
    global,
    range,
    version: domain.version,
    base,
    pointInTimeReason: POINT_IN_TIME_REASON,
    metrics,
    unavailable: domain.unavailable,
    charts: {
      byStatus,
      trend,
      aging,
      severityByUnit,
      byRegion: group("regionId", regions, "No region"),
      byCategory: group("categoryId", categories, "No category"),
      matrix,
      matrixUnassessed: unassessed,
      activeTotal: validRows.length,
    },
    hiddenByAccess: Math.max(0, orgActive - (metrics.find((m) => m.key === "activeExceptions" && m.measure === "count")?.value ?? validRows.length)),
  };
}

export type ExceptionOverview = Awaited<ReturnType<typeof getExceptionOverview>>;
