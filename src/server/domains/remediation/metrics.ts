import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { remediationFilterSchema, type RemediationFilters } from "@/server/domains/finding/schemas";
import { defineMetricDomain, type MetricReader } from "@/server/platform/metrics/domain";
import { globalFilterSchema, POINT_IN_TIME_REASON, resolveDateRange, type DimensionMap } from "@/server/platform/metrics/global-filters";
import type { MetricDefinition, UnavailableMetric } from "@/server/platform/metrics/types";
import { parse, todayUtc } from "@/server/validation";
import { remediationScopeWhere } from "./service";

const SOURCE = "Remediation action register (findings and exception plans)";
const POINT_IN_TIME = "Point in time, as of the last updated timestamp";

export const REMEDIATION_METRICS: MetricDefinition<RemediationFilters>[] = [
  {
    key: "unfinished",
    label: "Unfinished remediation",
    kind: "actual",
    tone: "warning",
    definition: "Remediation actions not yet validated or cancelled.",
    calculation: "Count where status is planned, in progress or reported complete awaiting validation.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { unfinished: true },
  },
  {
    key: "overdue",
    label: "Overdue remediation",
    kind: "actual",
    tone: "critical",
    definition: "Unfinished actions past their current due date.",
    calculation: "Count where unfinished = true and current due date is before today.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { unfinished: true, overdue: true },
  },
  {
    key: "awaitingValidation",
    label: "Awaiting validation",
    kind: "actual",
    tone: "neutral",
    definition: "Actions reported complete by the owner, waiting for independent validation.",
    calculation: "Count where status is completed self-reported.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { awaitingValidation: true },
  },
  {
    key: "validated",
    label: "Validated actions",
    kind: "actual",
    tone: "neutral",
    definition: "Remediation actions validated by someone other than the owner and reporter.",
    calculation: "Count where status is validated.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { status: "VALIDATED" },
  },
  {
    key: "averageCycleDays",
    label: "Average days to validate",
    kind: "actual",
    tone: "neutral",
    definition: "Validated actions only: calendar days from creation to validation.",
    calculation: "Average of validation date minus creation date.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { status: "VALIDATED" },
    measure: { type: "average", quantity: "cycleDays", unit: "days", populationLabel: "validated actions" },
  },
];

export const REMEDIATION_UNAVAILABLE: UnavailableMetric[] = [
  {
    key: "velocityTrend",
    label: "Remediation velocity trend",
    reason: "Compare reporting snapshots by month or quarter under Governance and Reporting for period-over-period remediation figures.",
  },
];

export const REMEDIATION_DIMENSIONS: DimensionMap<RemediationFilters> = {
  businessUnitId: { notApplicable: "Remediation actions are not filtered by business unit on the register." },
  legalEntityId: { notApplicable: "Remediation actions are not filtered by legal entity." },
  regionId: { notApplicable: "Remediation actions are not filtered by geography." },
  riskCategoryId: { notApplicable: "Remediation actions are not filtered by risk category." },
  severity: { notApplicable: "Severity applies to findings, not to remediation actions." },
  ownerId: "ownerId",
  vendorTier: { notApplicable: "Remediation actions are not filtered by vendor tier." },
};

const DAY = 86_400_000;

async function countRemediation(db: MetricReader, ctx: RequestContext, filters: RemediationFilters, _now: Date) {
  return db.remediationAction.count({ where: remediationScopeWhere(ctx, filters) });
}

async function average(db: MetricReader, ctx: RequestContext, quantity: string, filters: RemediationFilters, _now: Date) {
  if (quantity !== "cycleDays") throw new Error(`Unknown remediation quantity ${quantity}.`);
  const rows = await db.remediationAction.findMany({
    where: remediationScopeWhere(ctx, filters),
    select: { createdAt: true, validatedAt: true },
  });
  let sum = 0;
  let count = 0;
  for (const r of rows) {
    if (!r.validatedAt) continue;
    sum += (r.validatedAt.getTime() - r.createdAt.getTime()) / DAY;
    count += 1;
  }
  return { sum, count };
}

export const remediationMetricDomain = defineMetricDomain({
  key: "remediation",
  noun: "remediation actions",
  registerPath: "/remediation",
  permission: "finding.view",
  schema: remediationFilterSchema,
  dimensions: REMEDIATION_DIMENSIONS,
  metrics: REMEDIATION_METRICS,
  unavailable: REMEDIATION_UNAVAILABLE,
  count: countRemediation,
  average,
});

export const REMEDIATION_METRIC_GROUPS = [
  { title: "Position", keys: ["unfinished", "overdue", "awaitingValidation", "validated"] },
  { title: "Rates and timing", keys: ["averageCycleDays"] },
] as const;

export async function getRemediationOverview(ctx: RequestContext, rawGlobal: unknown, now: Date = new Date()) {
  const global = parse(globalFilterSchema, rawGlobal);
  const db = getDb();
  const domain = remediationMetricDomain;
  const base = domain.baseFilters(global, now);
  const metrics = await domain.evaluate(ctx, global, now, { db });
  const today = todayUtc(now);
  const range = resolveDateRange(global, today);

  const statusKeys = ["PLANNED", "IN_PROGRESS", "COMPLETED_SELF_REPORTED", "VALIDATED"] as const;
  const byStatus = await Promise.all(
    statusKeys.map(async (status) => {
      const filters = { ...base.filters, status };
      return {
        label: status.replaceAll("_", " ").toLowerCase(),
        value: await domain.countWhere(ctx, filters, now, db),
        href: domain.href(filters),
        filters,
      };
    }),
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
    charts: { byStatus: byStatus.filter((p) => p.value > 0) },
  };
}