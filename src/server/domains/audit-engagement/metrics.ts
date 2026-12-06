import type { Prisma } from "@/generated/prisma/client";
import type { RequestContext } from "@/server/authz/authorize";
import { qs } from "@/lib/format";
import { getDb } from "@/server/db";
import { findingScopeWhere } from "@/server/domains/finding/service";
import { defineMetricDomain, type EvaluatedMetric, type MetricReader } from "@/server/platform/metrics/domain";
import { globalFilterSchema, POINT_IN_TIME_REASON, resolveDateRange, type DimensionMap } from "@/server/platform/metrics/global-filters";
import type { MetricDefinition } from "@/server/platform/metrics/types";
import { parse, todayUtc } from "@/server/validation";
import { z } from "zod";

const SOURCE = "Audit engagements and provided-by-client requests";
const POINT_IN_TIME = "Point in time, as of the last updated timestamp";
const flag = z.preprocess((v) => (v === "1" || v === "true" || v === true ? true : undefined), z.literal(true).optional());

export const auditEngagementFilterSchema = z.object({
  openRequests: flag,
  overdueRequests: flag,
  pendingReview: flag,
  openAuditFindings: flag,
  pendingManagementResponses: flag,
});

export type AuditEngagementFilters = z.infer<typeof auditEngagementFilterSchema>;

export const AUDIT_ENGAGEMENT_METRICS: MetricDefinition<AuditEngagementFilters>[] = [
  {
    key: "openRequests",
    label: "Open audit requests",
    kind: "actual",
    tone: "neutral",
    definition: "Provided-by-client requests not waived and not yet fully accepted in review.",
    calculation: "Count where submission is not waived and review is not accepted.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { openRequests: true },
  },
  {
    key: "overdueRequests",
    label: "Overdue audit requests",
    kind: "actual",
    tone: "warning",
    definition: "Requests past due that are not waived or submitted.",
    calculation: "Count where due date is before today and submission is not waived or submitted.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { overdueRequests: true },
  },
  {
    key: "pendingReview",
    label: "Pending auditor review",
    kind: "actual",
    tone: "neutral",
    definition: "Submitted requests awaiting review decision.",
    calculation: "Count where submission is submitted and review is pending or in review.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { pendingReview: true },
  },
  {
    key: "openAuditFindings",
    label: "Open audit findings",
    kind: "actual",
    tone: "high",
    definition: "Findings recorded from audits that are not closed or dismissed.",
    calculation: "Count of audit-sourced findings in an open status.",
    source: "Findings register (audit source)",
    period: POINT_IN_TIME,
    filters: { openAuditFindings: true },
  },
  {
    key: "pendingManagementResponses",
    label: "Pending management responses",
    kind: "actual",
    tone: "warning",
    definition: "Audit findings without a recorded management response.",
    calculation: "Count of open audit findings with no management response row.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { pendingManagementResponses: true },
  },
];

export const AUDIT_ENGAGEMENT_DIMENSIONS: DimensionMap<AuditEngagementFilters> = {
  businessUnitId: { notApplicable: "Audit engagements are not filtered by business unit on this dashboard." },
  legalEntityId: { notApplicable: "Audit engagements are not filtered by legal entity." },
  regionId: { notApplicable: "Audit engagements are not filtered by geography." },
  riskCategoryId: { notApplicable: "Audit engagements are not filtered by risk category." },
  severity: { notApplicable: "Severity applies to findings, not the engagement register." },
  ownerId: { notApplicable: "Owner filters are not applied on this dashboard." },
  vendorTier: { notApplicable: "Vendor tier does not apply to audit engagements." },
};

export function auditRequestWhere(ctx: RequestContext, filters: AuditEngagementFilters, now: Date): Prisma.AuditRequestWhereInput {
  const today = todayUtc(now);
  if (filters.openRequests) {
    return {
      organizationId: ctx.organizationId,
      submissionStatus: { not: "WAIVED" },
      reviewStatus: { not: "ACCEPTED" },
    };
  }
  if (filters.overdueRequests) {
    return {
      organizationId: ctx.organizationId,
      dueOn: { lt: today },
      submissionStatus: { notIn: ["WAIVED", "SUBMITTED"] },
    };
  }
  if (filters.pendingReview) {
    return {
      organizationId: ctx.organizationId,
      submissionStatus: "SUBMITTED",
      reviewStatus: { in: ["PENDING", "IN_REVIEW"] },
    };
  }
  return { organizationId: ctx.organizationId };
}

async function countAuditMetrics(db: MetricReader, ctx: RequestContext, filters: AuditEngagementFilters, now: Date) {
  if (filters.openAuditFindings) {
    return db.finding.count({ where: findingScopeWhere(ctx, { source: "AUDIT", notClosed: true }) });
  }
  if (filters.pendingManagementResponses) {
    return db.finding.count({
      where: findingScopeWhere(ctx, { source: "AUDIT", notClosed: true, pendingManagementResponse: true }),
    });
  }
  return db.auditRequest.count({ where: auditRequestWhere(ctx, filters, now) });
}

export const auditEngagementMetricDomain = defineMetricDomain({
  key: "auditEngagement",
  noun: "audit readiness",
  registerPath: "/audits",
  permission: "audit.engagement.view",
  schema: auditEngagementFilterSchema,
  dimensions: AUDIT_ENGAGEMENT_DIMENSIONS,
  metrics: AUDIT_ENGAGEMENT_METRICS,
  unavailable: [],
  count: countAuditMetrics,
});

export const AUDIT_ENGAGEMENT_METRIC_GROUPS = [
  { title: "Requests and review", keys: ["openRequests", "overdueRequests", "pendingReview"] },
  { title: "Findings and responses", keys: ["openAuditFindings", "pendingManagementResponses"] },
] as const;

const FINDING_DRILL_HREFS: Partial<Record<keyof AuditEngagementFilters, string>> = {
  openAuditFindings: qs({ source: "AUDIT", notClosed: true }),
  pendingManagementResponses: qs({ source: "AUDIT", notClosed: true, pendingManagementResponse: true }),
};

function withFindingDrillDowns(metrics: EvaluatedMetric[]): EvaluatedMetric[] {
  return metrics.map((m) => {
    const suffix = FINDING_DRILL_HREFS[m.key as keyof AuditEngagementFilters];
    if (!suffix) return m;
    const href = `/findings${suffix}`;
    if (m.measure === "count") return { ...m, href };
    if (m.measure === "ratio") return { ...m, numerator: { ...m.numerator, href }, denominator: { ...m.denominator, href } };
    return { ...m, population: { ...m.population, href } };
  });
}

export async function getAuditEngagementOverview(ctx: RequestContext, rawGlobal: unknown, now: Date = new Date()) {
  const global = parse(globalFilterSchema, rawGlobal);
  const db = getDb();
  const domain = auditEngagementMetricDomain;
  const base = domain.baseFilters(global, now);
  const metrics = withFindingDrillDowns(await domain.evaluate(ctx, global, now, { db }));
  const today = todayUtc(now);
  const range = resolveDateRange(global, today);

  return {
    generatedAt: now,
    global,
    range,
    version: domain.version,
    base,
    pointInTimeReason: POINT_IN_TIME_REASON,
    metrics,
    unavailable: domain.unavailable,
  };
}

export { POINT_IN_TIME_REASON as AUDIT_POINT_IN_TIME_REASON };