import { z } from "zod";
import { RiskRating, VendorTier } from "@/generated/prisma/enums";
import { isoDate, isoDay, optionalId } from "@/server/validation";
import type { DateRangeKeys, FilterValue } from "./types";

/**
 * Global filters (GRC platform plan, section 5.9; ADR-029). One schema for the filter bar of every
 * dashboard, mapped to each domain's own register filters. A dimension a figure cannot use is
 * reported as not applied, with the reason, rather than silently ignored. Pure.
 */

export const GLOBAL_PERIODS = ["last30", "last90", "last365", "quarter", "year"] as const;
export type GlobalPeriod = (typeof GLOBAL_PERIODS)[number];

export const PERIOD_LABELS: Record<GlobalPeriod, string> = {
  last30: "Last 30 days",
  last90: "Last 90 days",
  last365: "Last 12 months",
  quarter: "This quarter",
  year: "This year",
};

export const SEVERITY_FILTERS = [...Object.values(RiskRating), "UNASSESSED"] as const;

const vendorTierValues = [...Object.values(VendorTier)] as [VendorTier, ...VendorTier[]];

/** Every dimension of the filter bar. Framework, control domain, assessment type and remediation status join when their modules exist. */
export const GLOBAL_DIMENSIONS = [
  "dateRange",
  "businessUnitId",
  "legalEntityId",
  "regionId",
  "riskCategoryId",
  "severity",
  "ownerId",
  "vendorTier",
] as const;
export type GlobalDimension = (typeof GLOBAL_DIMENSIONS)[number];
export type RecordDimension = Exclude<GlobalDimension, "dateRange">;

export const DIMENSION_LABELS: Record<GlobalDimension, string> = {
  dateRange: "Date range",
  businessUnitId: "Business unit",
  legalEntityId: "Legal entity",
  regionId: "Geography",
  riskCategoryId: "Risk category",
  severity: "Severity",
  ownerId: "Owner",
  vendorTier: "Vendor tier",
};

const blank = (v: unknown) => (v === "" || v == null ? undefined : v);

export const globalFilterSchema = z
  .object({
    period: z.preprocess(blank, z.enum(GLOBAL_PERIODS).optional()),
    from: z.preprocess(blank, isoDate.optional()),
    to: z.preprocess(blank, isoDate.optional()),
    businessUnitId: optionalId,
    legalEntityId: optionalId,
    regionId: optionalId,
    riskCategoryId: optionalId,
    severity: z.preprocess(blank, z.enum(SEVERITY_FILTERS).optional()),
    ownerId: optionalId,
    vendorTier: z.preprocess(blank, z.enum(vendorTierValues).optional()),
  })
  .refine((g) => !g.from || !g.to || g.from <= g.to, { path: ["to"], message: "The end date must not be before the start date." });
export type GlobalFilters = z.infer<typeof globalFilterSchema>;

export const GLOBAL_FILTER_KEYS = [
  "period",
  "from",
  "to",
  "businessUnitId",
  "legalEntityId",
  "regionId",
  "riskCategoryId",
  "severity",
  "ownerId",
  "vendorTier",
] as const satisfies readonly (keyof GlobalFilters)[];

/** Inclusive calendar days in UTC. `from` is null for a range with no start. */
export interface DateRange {
  from: string | null;
  to: string;
  label: string;
}

const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);

/** The date range the filters select, or null for none. Explicit dates take precedence over a preset period. */
export function resolveDateRange(g: GlobalFilters, today: Date): DateRange | null {
  if (g.from || g.to) {
    const to = g.to ?? isoDay(today);
    return { from: g.from ?? null, to, label: g.from ? `${g.from} to ${to}` : `up to ${to}` };
  }
  if (!g.period) return null;
  const year = today.getUTCFullYear();
  const start: Record<GlobalPeriod, Date> = {
    last30: addDays(today, -29),
    last90: addDays(today, -89),
    last365: addDays(today, -364),
    quarter: new Date(Date.UTC(year, Math.floor(today.getUTCMonth() / 3) * 3, 1)),
    year: new Date(Date.UTC(year, 0, 1)),
  };
  return { from: isoDay(start[g.period]), to: isoDay(today), label: PERIOD_LABELS[g.period] };
}

const RECORD_DIMENSIONS = GLOBAL_DIMENSIONS.filter((d): d is RecordDimension => d !== "dateRange");

/** The dimensions the filters set, in bar order. */
export function activeDimensions(g: GlobalFilters): GlobalDimension[] {
  const active: GlobalDimension[] = [];
  if (g.period || g.from || g.to) active.push("dateRange");
  for (const d of RECORD_DIMENSIONS) if (g[d]) active.push(d);
  return active;
}

/**
 * How a domain answers each record dimension: the register filter it maps to, or why it does not
 * apply. Every dimension must be answered, so a new dimension is a decision for every domain.
 */
export type DimensionMap<F> = Record<RecordDimension, (keyof F & string) | { notApplicable: string }>;

export interface NotApplied {
  dimension: GlobalDimension;
  reason: string;
}

export interface Applied<F> {
  filters: Partial<F>;
  applied: GlobalDimension[];
  notApplied: NotApplied[];
}

export const POINT_IN_TIME_REASON = "This figure is a position today, not a count over a period.";

/**
 * Applies the global filters to one figure's own register filter. A dimension is applied when the
 * domain maps it and the figure does not already fix that register filter to another value (a
 * "critical residual" count cannot also be filtered to High). A date range is applied only to a
 * figure about events in a period.
 */
export function applyGlobalFilters<F>(base: Partial<F>, map: DimensionMap<F>, dateRange: DateRangeKeys<F> | undefined, g: GlobalFilters, today: Date): Applied<F> {
  const filters: Record<string, unknown> = { ...base };
  const applied: GlobalDimension[] = [];
  const notApplied: NotApplied[] = [];
  for (const dimension of activeDimensions(g)) {
    if (dimension === "dateRange") {
      const range = resolveDateRange(g, today);
      if (!range) continue;
      if (!dateRange) notApplied.push({ dimension, reason: POINT_IN_TIME_REASON });
      else if (filters[dateRange.from] !== undefined || filters[dateRange.to] !== undefined) notApplied.push({ dimension, reason: "This figure has its own period." });
      else {
        if (range.from) filters[dateRange.from] = range.from;
        filters[dateRange.to] = range.to;
        applied.push(dimension);
      }
      continue;
    }
    const target = map[dimension];
    const value = g[dimension];
    if (!value) continue;
    if (typeof target !== "string") {
      notApplied.push({ dimension, reason: target.notApplicable });
      continue;
    }
    const own = filters[target];
    if (own !== undefined && own !== value) {
      notApplied.push({ dimension, reason: `This figure is defined by its own ${DIMENSION_LABELS[dimension].toLowerCase()}.` });
      continue;
    }
    filters[target] = value;
    applied.push(dimension);
  }
  return { filters: filters as Partial<F>, applied, notApplied };
}

/** The dimensions not applied by any of the figures given, with the first figure's reason: what the filter bar reports for the whole page. */
export function notAppliedAnywhere(perFigure: readonly (readonly NotApplied[])[]): NotApplied[] {
  if (perFigure.length === 0) return [];
  const [first, ...rest] = perFigure;
  return (first ?? []).filter((n) => rest.every((list) => list.some((m) => m.dimension === n.dimension)));
}

/** Picks the global filter parameters out of an address. */
export function globalParams(params: Record<string, string | undefined>): Partial<Record<(typeof GLOBAL_FILTER_KEYS)[number], string>> {
  const out: Partial<Record<(typeof GLOBAL_FILTER_KEYS)[number], string>> = {};
  for (const k of GLOBAL_FILTER_KEYS) if (params[k]) out[k] = params[k];
  return out;
}

/** The filters as they appear in an address, for links and for comparing. */
export function asQuery<F>(filters: Partial<F>): Record<string, FilterValue> {
  const out: Record<string, FilterValue> = {};
  for (const [k, v] of Object.entries(filters as Record<string, unknown>)) {
    if (typeof v === "string" || typeof v === "number") out[k] = v;
    else if (v === true) out[k] = true;
  }
  return out;
}
