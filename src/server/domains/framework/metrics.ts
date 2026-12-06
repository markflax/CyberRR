import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { deadlineState } from "@/server/domains/framework/rules";
import { obligationFilterSchema } from "@/server/domains/framework/schemas";
import { defineMetricDomain, type MetricReader } from "@/server/platform/metrics/domain";
import type { DimensionMap } from "@/server/platform/metrics/global-filters";
import { globalFilterSchema, resolveDateRange } from "@/server/platform/metrics/global-filters";
import type { MetricDefinition, UnavailableMetric } from "@/server/platform/metrics/types";
import { parse, todayUtc } from "@/server/validation";
import type { z } from "zod";

type ObligationFilters = z.infer<typeof obligationFilterSchema>;

const SOURCE = "Compliance obligations register";
const POINT_IN_TIME = "Point in time, as of the last updated timestamp";

type ObligationMetricFilters = ObligationFilters;

export const OBLIGATION_METRICS: MetricDefinition<ObligationMetricFilters>[] = [
  {
    key: "obligationsOverdue",
    label: "Overdue obligations",
    kind: "actual",
    tone: "critical",
    definition: "Regulatory obligations with at least one overdue deadline.",
    calculation: "Count of obligations marked overdue today.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { due: "OVERDUE" },
  },
  {
    key: "obligationsDueSoon",
    label: "Due within 30 days",
    kind: "actual",
    tone: "warning",
    definition: "Obligations with a deadline due within thirty days.",
    calculation: "Count of obligations marked due soon today.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { due: "DUE_SOON" },
  },
  {
    key: "obligationsNotScheduled",
    label: "Recurring not scheduled",
    kind: "actual",
    tone: "neutral",
    definition: "Recurring obligation deadlines with no next due date set.",
    calculation: "Count of obligations marked not scheduled.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { due: "NOT_SCHEDULED" },
  },
];

export const OBLIGATION_UNAVAILABLE: UnavailableMetric[] = [
  {
    key: "auditReadiness",
    label: "Audit readiness score",
    reason: "Audit engagements and external auditor access arrive in platform phase G30.",
  },
];

export const OBLIGATION_DIMENSIONS: DimensionMap<ObligationMetricFilters> = {
  businessUnitId: { notApplicable: "Obligations are not filtered by business unit." },
  legalEntityId: { notApplicable: "Obligations are not filtered by legal entity." },
  regionId: { notApplicable: "Obligations are not filtered by geography." },
  riskCategoryId: { notApplicable: "Obligations are not filtered by risk category." },
  severity: { notApplicable: "Obligations are not filtered by severity." },
  ownerId: { notApplicable: "Obligations are not filtered by owner on this dashboard." },
  vendorTier: { notApplicable: "Obligations are not filtered by vendor tier." },
};

async function obligationStates(ctx: RequestContext, filters: ObligationMetricFilters, now: Date) {
  const db = getDb();
  const today = todayUtc(now);
  const rows = await db.obligationDetail.findMany({
    where: {
      organizationId: ctx.organizationId,
      requirement: { frameworkVersion: { status: "ACTIVE", framework: { kind: "REGULATION", ...(filters.framework ? { key: filters.framework } : {}) } } },
      ...(filters.type ? { obligationType: filters.type } : {}),
    },
    select: { id: true, deadlines: { where: { retiredAt: null }, select: { kind: true, nextDueOn: true, retiredAt: true } } },
  });
  return rows.map((o) => ({
    id: o.id,
    states: o.deadlines.map((d) => deadlineState(d, today)).filter((s): s is NonNullable<typeof s> => s !== null),
  }));
}

async function countObligations(_db: MetricReader, ctx: RequestContext, filters: ObligationMetricFilters, now: Date) {
  const due = filters.due;
  const rows = await obligationStates(ctx, filters, now);
  if (!due) return rows.length;
  return rows.filter((o) => o.states.includes(due)).length;
}

export const obligationMetricDomain = defineMetricDomain({
  key: "obligation",
  noun: "obligations",
  registerPath: "/obligations",
  permission: "framework.view",
  schema: obligationFilterSchema,
  dimensions: OBLIGATION_DIMENSIONS,
  metrics: OBLIGATION_METRICS,
  unavailable: OBLIGATION_UNAVAILABLE,
  count: countObligations,
});

export const OBLIGATION_METRIC_GROUPS = [{ title: "Deadline position", keys: ["obligationsOverdue", "obligationsDueSoon", "obligationsNotScheduled"] }] as const;

export async function getObligationReporting(ctx: RequestContext, rawGlobal: unknown, now: Date = new Date()) {
  const global = parse(globalFilterSchema, rawGlobal);
  const db = getDb();
  const domain = obligationMetricDomain;
  const today = todayUtc(now);
  const range = resolveDateRange(global, today);
  const base = domain.baseFilters(global, now);
  const metrics = await domain.evaluate(ctx, global, now, { db });

  const dueKeys = ["OVERDUE", "DUE_SOON", "NOT_SCHEDULED"] as const;
  const byDue = await Promise.all(
    dueKeys.map(async (due) => {
      const filters = { ...base.filters, due };
      return {
        label: due.replaceAll("_", " ").toLowerCase(),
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
    metrics,
    unavailable: domain.unavailable,
    charts: { byDue: byDue.filter((p) => p.value > 0) },
  };
}