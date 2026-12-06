import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { defineMetricDomain, type MetricReader } from "@/server/platform/metrics/domain";
import { globalFilterSchema, POINT_IN_TIME_REASON, resolveDateRange, type DimensionMap } from "@/server/platform/metrics/global-filters";
import type { MetricDefinition, UnavailableMetric } from "@/server/platform/metrics/types";
import { parse, todayUtc } from "@/server/validation";
import { vendorFilterSchema, type VendorFilters } from "./schemas";
import { getVendorOverviewCounts } from "./monitoring/service";
import { vendorScopeWhere } from "./service";

const SOURCE = "Vendor inventory register";
const POINT_IN_TIME = "Point in time, as of the last updated timestamp";

export const VENDOR_METRICS: MetricDefinition<VendorFilters>[] = [
  {
    key: "activeVendors",
    label: "Active vendors",
    kind: "actual",
    tone: "neutral",
    definition: "Vendors in an onboarding or in-service lifecycle state that you may view.",
    calculation: "Count where lifecycle is onboarding or active, excluding retired.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { lifecycleStatus: "ACTIVE" },
  },
  {
    key: "criticalTier",
    label: "Critical-tier vendors",
    kind: "actual",
    tone: "critical",
    definition: "Active vendors whose confirmed or recommended tier is Critical.",
    calculation: "Count where effective tier is Critical.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { tier: "TIER_1_CRITICAL" },
  },
  {
    key: "highTier",
    label: "High-tier vendors",
    kind: "actual",
    tone: "high",
    definition: "Active vendors whose confirmed or recommended tier is High.",
    calculation: "Count where effective tier is High.",
    source: SOURCE,
    period: POINT_IN_TIME,
    filters: { tier: "TIER_2_HIGH" },
  },
];

export const VENDOR_UNAVAILABLE: UnavailableMetric[] = [
  {
    key: "commercialRatings",
    label: "Commercial security ratings",
    reason: "External rating platforms are catalogued under Integrations and arrive in platform phase G40.",
  },
];

export const VENDOR_DIMENSIONS: DimensionMap<VendorFilters> = {
  businessUnitId: "businessUnitId",
  legalEntityId: { notApplicable: "Vendors are scoped by business unit, not legal entity on the register." },
  regionId: { notApplicable: "Vendors are not filtered by geography on the register." },
  riskCategoryId: { notApplicable: "Vendors are not filtered by risk category." },
  severity: { notApplicable: "Severity applies to risks and findings, not vendors." },
  ownerId: "ownerId",
  vendorTier: "tier",
};

async function countVendors(db: MetricReader, ctx: RequestContext, filters: VendorFilters, _now: Date) {
  return db.vendor.count({ where: await vendorScopeWhere(ctx, filters) });
}

export const vendorMetricDomain = defineMetricDomain({
  key: "vendor",
  noun: "vendors",
  registerPath: "/vendors/inventory",
  permission: "vendor.view",
  schema: vendorFilterSchema,
  dimensions: VENDOR_DIMENSIONS,
  metrics: VENDOR_METRICS,
  unavailable: VENDOR_UNAVAILABLE,
  count: countVendors,
});

export const VENDOR_METRIC_GROUPS = [{ title: "Inventory position", keys: ["activeVendors", "criticalTier", "highTier"] }] as const;

export async function getVendorReporting(ctx: RequestContext, rawGlobal: unknown, now: Date = new Date()) {
  const global = parse(globalFilterSchema, rawGlobal);
  const db = getDb();
  const domain = vendorMetricDomain;
  const today = todayUtc(now);
  const range = resolveDateRange(global, today);
  const base = domain.baseFilters(global, now);
  const metrics = await domain.evaluate(ctx, global, now, { db });

  const tiers = ["TIER_1_CRITICAL", "TIER_2_HIGH", "TIER_3_MODERATE", "TIER_4_LOW"] as const;
  const byTier = await Promise.all(
    tiers.map(async (tier) => {
      const filters = { ...base.filters, tier, lifecycleStatus: "ACTIVE" as const };
      return {
        label: tier.replace("TIER_", "Tier ").replaceAll("_", " "),
        value: await domain.countWhere(ctx, filters, now, db),
        href: domain.href(filters),
        filters,
      };
    }),
  );

  const units = await db.businessUnit.findMany({
    where: { organizationId: ctx.organizationId },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  const byBusinessUnit = await Promise.all(
    units.map(async (u) => {
      const filters = { ...base.filters, businessUnitId: u.id };
      return {
        label: u.name,
        value: await domain.countWhere(ctx, filters, now, db),
        href: domain.href(filters),
        filters,
      };
    }),
  );

  const overview = await getVendorOverviewCounts(ctx);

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
      byTier: byTier.filter((p) => p.value > 0),
      byBusinessUnit: byBusinessUnit.filter((p) => p.value > 0),
      concentrationFlags: overview.concentrationFlags,
    },
  };
}