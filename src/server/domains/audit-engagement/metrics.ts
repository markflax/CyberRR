import type { Prisma } from "@/generated/prisma/client";
import type { RequestContext } from "@/server/authz/authorize";
import { defineMetricDomain, type MetricReader } from "@/server/platform/metrics/domain";
import { POINT_IN_TIME_REASON, type DimensionMap } from "@/server/platform/metrics/global-filters";
import type { MetricDefinition } from "@/server/platform/metrics/types";
import { todayUtc } from "@/server/validation";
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

function auditRequestWhere(ctx: RequestContext, filters: AuditEngagementFilters, now: Date): Prisma.AuditRequestWhereInput {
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
    return db.finding.count({
      where: { organizationId: ctx.organizationId, source: "AUDIT", status: { notIn: ["CLOSED", "DISMISSED"] } },
    });
  }
  if (filters.pendingManagementResponses) {
    return db.auditFindingDetail.count({
      where: {
        organizationId: ctx.organizationId,
        finding: { status: { notIn: ["CLOSED", "DISMISSED"] }, managementResponse: null },
      },
    });
  }
  return db.auditRequest.count({ where: auditRequestWhere(ctx, filters, now) });
}

export const auditEngagementMetricDomain = defineMetricDomain({
  key: "auditEngagement",
  noun: "audit readiness",
  registerPath: "/reporting/audits",
  permission: "audit.engagement.view",
  schema: auditEngagementFilterSchema,
  dimensions: AUDIT_ENGAGEMENT_DIMENSIONS,
  metrics: AUDIT_ENGAGEMENT_METRICS,
  unavailable: [],
  count: countAuditMetrics,
});

export { POINT_IN_TIME_REASON as AUDIT_POINT_IN_TIME_REASON };