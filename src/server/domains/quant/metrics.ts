import type { RequestContext } from "@/server/authz/authorize";
import { quantVisibilityWhere } from "@/server/authz/authorize";
import { defineMetricDomain } from "@/server/platform/metrics/domain";
import type { DimensionMap } from "@/server/platform/metrics/global-filters";
import type { MetricDefinition, UnavailableMetric } from "@/server/platform/metrics/types";
import { z } from "zod";

const POINT_IN_TIME = "Point in time, as of the last updated timestamp";

const quantFilterSchema = z.object({
  status: z.enum(["DRAFT", "SUBMITTED", "APPROVED", "RETURNED"]).optional(),
});

type QuantFilters = z.infer<typeof quantFilterSchema>;

export const QUANT_METRICS: MetricDefinition<QuantFilters>[] = [
  {
    key: "approvedAnalyses",
    label: "Approved quantitative analyses",
    kind: "actual",
    tone: "neutral",
    definition: "FAIR-aligned analyses approved and held read-only.",
    calculation: "Count where status is approved.",
    source: "Quantitative analysis register",
    period: POINT_IN_TIME,
    filters: { status: "APPROVED" },
  },
  {
    key: "submittedAnalyses",
    label: "Submitted analyses",
    kind: "actual",
    tone: "neutral",
    definition: "Quantitative analyses submitted and awaiting approval.",
    calculation: "Count where status is submitted.",
    source: "Quantitative analysis register",
    period: POINT_IN_TIME,
    filters: { status: "SUBMITTED" },
  },
];

export const QUANT_UNAVAILABLE: UnavailableMetric[] = [
  {
    key: "summedFinancialExposure",
    label: "Summed financial exposure across risks",
    reason: "Quantified exposure is shown per approved analysis only until correlation groups arrive in platform phase G34. Never sum across correlated risks.",
  },
];

export const QUANT_DIMENSIONS: DimensionMap<QuantFilters> = {
  businessUnitId: { notApplicable: "Quantitative analyses are not filtered by business unit." },
  legalEntityId: { notApplicable: "Quantitative analyses are not filtered by legal entity." },
  regionId: { notApplicable: "Quantitative analyses are not filtered by geography." },
  riskCategoryId: { notApplicable: "Quantitative analyses are not filtered by risk category." },
  severity: { notApplicable: "Quantitative analyses are not filtered by severity." },
  ownerId: { notApplicable: "Quantitative analyses are not filtered by owner on this dashboard." },
  vendorTier: { notApplicable: "Quantitative analyses are not filtered by vendor tier." },
};

function quantWhere(ctx: RequestContext, filters: QuantFilters) {
  const base = quantVisibilityWhere(ctx);
  if (!filters.status) return base;
  return { AND: [base, { status: filters.status }] };
}

export const quantMetricDomain = defineMetricDomain({
  key: "quant",
  noun: "analyses",
  registerPath: "/assessments/quantitative",
  permission: "quant.view",
  schema: quantFilterSchema,
  dimensions: QUANT_DIMENSIONS,
  metrics: QUANT_METRICS,
  unavailable: QUANT_UNAVAILABLE,
  count: (db, ctx, f, _now) => db.quantAnalysis.count({ where: quantWhere(ctx, f) }),
});