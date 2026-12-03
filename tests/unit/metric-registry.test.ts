import { describe, expect, it } from "vitest";
import { NAVIGATION } from "@/lib/navigation";
import { bands, labelEvery, niceStep, scale, shorten, stack, valueAxis } from "@/lib/charts";
import { METRICS, METRICS_VERSION, UNAVAILABLE_METRICS } from "@/server/domains/dashboard/metrics";
import { exceptionFilterWhere } from "@/server/domains/exception/filters";
import { EXCEPTION_DIMENSIONS, EXCEPTION_METRIC_GROUPS, EXCEPTION_METRICS } from "@/server/domains/exception/metrics";
import { exceptionFilterSchema, type ExceptionFilters } from "@/server/domains/exception/schemas";
import { RISK_DIMENSIONS } from "@/server/domains/risk/metrics";
import { riskFilterSchema, type RiskFilters } from "@/server/domains/risk/schemas";
import { AGE_BANDS, ageBuckets, MAX_MONTHS, monthBuckets } from "@/server/platform/metrics/buckets";
import {
  activeDimensions,
  applyGlobalFilters,
  asQuery,
  globalFilterSchema,
  globalParams,
  notAppliedAnywhere,
  POINT_IN_TIME_REASON,
  resolveDateRange,
} from "@/server/platform/metrics/global-filters";
import { METRIC_DOMAINS } from "@/server/platform/metrics/registry";
import { metricsVersion } from "@/server/platform/metrics/types";

const today = new Date("2026-12-03T00:00:00Z");
const g = (raw: Record<string, string>) => globalFilterSchema.parse(raw);
const ID = "3f6c1d8e-2b1a-4c5d-9e7f-0a1b2c3d4e5f";

describe("the risk metrics moved into the registry unchanged", () => {
  it("keeps the 15 keys, in order, and the metrics version", () => {
    expect(METRICS.map((m) => m.key)).toEqual([
      "activeRisks",
      "criticalResidual",
      "highResidual",
      "outsideAppetite",
      "outsideTolerance",
      "unassessed",
      "newlyIdentified",
      "noOwner",
      "pendingApproval",
      "reviewOverdue",
      "treatmentOverdue",
      "treatmentAwaitingValidation",
      "breachWithoutTreatment",
      "acceptStrategy",
      "closedRisks",
    ]);
    // Snapshots compare figures only when this matches, so a change here must be deliberate.
    expect(METRICS_VERSION).toBe("1fdc3e248840");
    expect(METRIC_DOMAINS.risk.version).toBe(METRICS_VERSION);
    expect(UNAVAILABLE_METRICS).toHaveLength(5);
  });

  it("versions a domain by its count definitions, and also by measures and periods when present", () => {
    const base = { key: "a", label: "A", kind: "actual", tone: "neutral", definition: "d", calculation: "c", source: "s", period: "p", filters: {} } as const;
    const v = metricsVersion([base]);
    expect(metricsVersion([{ ...base, label: "Renamed", definition: "Reworded" }])).toBe(v);
    expect(metricsVersion([{ ...base, calculation: "c2" }])).not.toBe(v);
    expect(metricsVersion([{ ...base, filters: { x: 1 } }])).not.toBe(v);
    expect(metricsVersion([{ ...base, dateRange: { from: "f", to: "t", event: "e" } }])).not.toBe(v);
    expect(metricsVersion([{ ...base, measure: { type: "ratio", numerator: { y: 1 }, numeratorLabel: "n", denominatorLabel: "d" } }])).not.toBe(v);
  });
});

describe("registered metric definitions", () => {
  it("has unique keys, and every metric filter parses with its domain's register schema", () => {
    for (const domain of Object.values(METRIC_DOMAINS)) expect(new Set(domain.metricKeys).size).toBe(domain.metricKeys.length);
    for (const m of METRICS) expect(() => riskFilterSchema.parse(asQuery(m.filters))).not.toThrow();
    for (const m of EXCEPTION_METRICS) {
      expect(() => exceptionFilterSchema.parse(asQuery(m.filters))).not.toThrow();
      const measure = m.measure;
      if (measure?.type === "ratio") expect(() => exceptionFilterSchema.parse(asQuery({ ...m.filters, ...measure.numerator }))).not.toThrow();
      if (m.dateRange) expect(Object.keys(exceptionFilterSchema.parse({ [m.dateRange.from]: "2026-01-01", [m.dateRange.to]: "2026-02-01" }))).toEqual(expect.arrayContaining([m.dateRange.from, m.dateRange.to]));
    }
  });

  it("covers the exception dashboard specification with counts, ratios and averages", () => {
    const kinds = EXCEPTION_METRICS.map((m) => m.measure?.type ?? "count");
    expect(kinds.filter((k) => k === "ratio")).toHaveLength(3);
    expect(kinds.filter((k) => k === "average")).toHaveLength(2);
    expect(METRIC_DOMAINS.exception.unavailable.map((u) => u.key)).toEqual(["compensatingControlFailures", "remediationCompletion", "asOfDate", "byPolicy"]);
    expect(METRIC_DOMAINS.exception.metricKeys).toEqual(expect.arrayContaining(["activeExceptions", "pendingRequests", "expiredUnresolved", "onTimeClosureRate", "approvalTurnaround", "crownJewel", "soxRelevant"]));
  });

  it("groups every exception metric exactly once on the overview", () => {
    const grouped = EXCEPTION_METRIC_GROUPS.flatMap((grp) => grp.keys);
    expect([...grouped].sort()).toEqual([...METRIC_DOMAINS.exception.metricKeys].sort());
  });

  it("offers each domain the filter bar controls its figures can use", () => {
    expect(METRIC_DOMAINS.risk.barDimensions).toEqual(["businessUnitId", "legalEntityId", "regionId", "riskCategoryId", "severity", "ownerId"]);
    expect(METRIC_DOMAINS.exception.barDimensions).toEqual(["dateRange", "businessUnitId", "legalEntityId", "regionId", "severity", "ownerId"]);
  });

  it("enables the exception overview for exception viewers only", () => {
    const children = NAVIGATION.flatMap((s) => s.items).flatMap((i) => i.children ?? []);
    expect(children.find((i) => i.href === "/exceptions/overview")).toMatchObject({ enabled: true, permission: "exception.view" });
  });
});

describe("global filters", () => {
  it("resolves preset periods and explicit dates as inclusive UTC days", () => {
    expect(resolveDateRange(g({}), today)).toBeNull();
    expect(resolveDateRange(g({ period: "last30" }), today)).toEqual({ from: "2026-11-04", to: "2026-12-03", label: "Last 30 days" });
    expect(resolveDateRange(g({ period: "quarter" }), today)).toMatchObject({ from: "2026-10-01", to: "2026-12-03" });
    expect(resolveDateRange(g({ period: "year" }), today)).toMatchObject({ from: "2026-01-01" });
    expect(resolveDateRange(g({ period: "last30", from: "2026-05-01", to: "2026-05-31" }), today)).toEqual({ from: "2026-05-01", to: "2026-05-31", label: "2026-05-01 to 2026-05-31" });
    expect(resolveDateRange(g({ to: "2026-06-30" }), today)).toEqual({ from: null, to: "2026-06-30", label: "up to 2026-06-30" });
  });

  it("refuses an inverted range, unknown values and malformed ids", () => {
    expect(() => g({ from: "2026-06-01", to: "2026-05-01" })).toThrow();
    expect(() => g({ period: "decade" })).toThrow();
    expect(() => g({ severity: "SEVERE" })).toThrow();
    expect(() => g({ businessUnitId: "x".repeat(65) })).toThrow();
    expect(g({ period: "", businessUnitId: "" })).toEqual({});
  });

  it("lists the dimensions set, in bar order, and picks only global parameters from an address", () => {
    expect(activeDimensions(g({ ownerId: ID, period: "year", severity: "HIGH" }))).toEqual(["dateRange", "severity", "ownerId"]);
    expect(globalParams({ status: "ACTIVE", severity: "HIGH", q: "x", from: "" })).toEqual({ severity: "HIGH" });
  });

  it("maps each dimension to the risk register's filters", () => {
    const r = applyGlobalFilters<RiskFilters>({}, RISK_DIMENSIONS, undefined, g({ businessUnitId: ID, legalEntityId: ID, regionId: ID, riskCategoryId: ID, severity: "HIGH", ownerId: ID }), today);
    expect(r.filters).toEqual({ businessUnitId: ID, legalEntityId: ID, regionId: ID, categoryId: ID, residualRating: "HIGH", ownerId: ID });
    expect(r.notApplied).toEqual([]);
    expect(() => riskFilterSchema.parse(asQuery(r.filters))).not.toThrow();
  });

  it("maps each dimension to the exception register's filters, and says risk category does not apply", () => {
    const r = applyGlobalFilters<ExceptionFilters>({ validity: "valid" }, EXCEPTION_DIMENSIONS, undefined, g({ businessUnitId: ID, riskCategoryId: ID, severity: "UNASSESSED", regionId: ID }), today);
    expect(r.filters).toEqual({ validity: "valid", businessUnitId: ID, regionId: ID, residualRating: "UNASSESSED" });
    expect(r.applied).toEqual(["businessUnitId", "regionId", "severity"]);
    expect(r.notApplied).toEqual([{ dimension: "riskCategoryId", reason: "Exceptions use their own categories, not risk categories." }]);
  });

  it("does not apply a dimension a figure fixes to another value, and applies it when the values agree", () => {
    const own = applyGlobalFilters<RiskFilters>({ residualRating: "CRITICAL" }, RISK_DIMENSIONS, undefined, g({ severity: "HIGH" }), today);
    expect(own.filters).toEqual({ residualRating: "CRITICAL" });
    expect(own.notApplied).toEqual([{ dimension: "severity", reason: "This figure is defined by its own severity." }]);
    const same = applyGlobalFilters<RiskFilters>({ residualRating: "HIGH" }, RISK_DIMENSIONS, undefined, g({ severity: "HIGH" }), today);
    expect(same.applied).toEqual(["severity"]);
  });

  it("applies a date range only to figures about events in a period", () => {
    const keys = { from: "closedFrom", to: "closedTo", event: "closed" } as const;
    const period = applyGlobalFilters<ExceptionFilters>({ closure: "validated" }, EXCEPTION_DIMENSIONS, keys, g({ period: "last90" }), today);
    expect(period.filters).toEqual({ closure: "validated", closedFrom: "2026-09-05", closedTo: "2026-12-03" });
    const open = applyGlobalFilters<ExceptionFilters>({}, EXCEPTION_DIMENSIONS, keys, g({ to: "2026-06-30" }), today);
    expect(open.filters).toEqual({ closedTo: "2026-06-30" });
    const point = applyGlobalFilters<ExceptionFilters>({ validity: "valid" }, EXCEPTION_DIMENSIONS, undefined, g({ period: "last90" }), today);
    expect(point.notApplied).toEqual([{ dimension: "dateRange", reason: POINT_IN_TIME_REASON }]);
    const ownPeriod = applyGlobalFilters<ExceptionFilters>({ closedFrom: "2026-01-01" }, EXCEPTION_DIMENSIONS, keys, g({ period: "year" }), today);
    expect(ownPeriod.notApplied).toEqual([{ dimension: "dateRange", reason: "This figure has its own period." }]);
  });

  it("reports at page level only what no figure applies", () => {
    const a = [{ dimension: "dateRange" as const, reason: "x" }, { dimension: "riskCategoryId" as const, reason: "y" }];
    const b = [{ dimension: "riskCategoryId" as const, reason: "z" }];
    expect(notAppliedAnywhere([a, b])).toEqual([{ dimension: "riskCategoryId", reason: "y" }]);
    expect(notAppliedAnywhere([])).toEqual([]);
  });

  it("writes filters as address values", () => {
    expect(asQuery({ a: "x", b: 3, c: true, d: undefined, e: false })).toEqual({ a: "x", b: 3, c: true });
  });
});

describe("exception register filters behind the overview", () => {
  const where = (raw: Record<string, string>) => JSON.parse(JSON.stringify(exceptionFilterWhere(exceptionFilterSchema.parse(raw), today))) as { AND: unknown[] };

  it("selects undecided requests, crown jewel and SOX scope, and residual cells", () => {
    expect(where({ pending: "1" }).AND).toEqual([{ status: { in: ["SUBMITTED", "UNDER_REVIEW", "INFORMATION_REQUIRED", "PENDING_APPROVAL"] } }]);
    expect(where({ crownJewel: "true", sox: "1" }).AND).toEqual([{ crownJewel: true }, { soxRelevant: true }]);
    expect(where({ likelihood: "4", impact: "2" }).AND).toEqual([{ assessment: { residualLikelihood: 4 } }, { assessment: { residualImpact: 2 } }]);
  });

  it("treats timestamp ranges as whole UTC days and date ranges inclusively", () => {
    expect(where({ createdFrom: "2026-11-01", createdTo: "2026-11-30" }).AND).toEqual([{ createdAt: { gte: "2026-11-01T00:00:00.000Z", lt: "2026-12-01T00:00:00.000Z" } }]);
    expect(where({ effectiveTo: "2026-06-30" }).AND).toEqual([{ approvedEffectiveDate: { lte: "2026-06-30T00:00:00.000Z" } }]);
    expect(where({ closedFrom: "2026-01-01" }).AND).toEqual([{ closedAt: { gte: "2026-01-01T00:00:00.000Z" } }]);
  });

  it("separates closure through validation from withdrawal, and on-time from late", () => {
    expect(where({ closure: "validated" }).AND).toEqual([{ status: "CLOSED", statusBeforeClosure: { not: null } }]);
    expect(where({ closure: "on_time" }).AND).toEqual([{ status: "CLOSED", statusBeforeClosure: { not: null } }, { statusBeforeClosure: { not: "EXPIRED" } }]);
    expect(where({ closure: "late" }).AND).toEqual([{ status: "CLOSED", statusBeforeClosure: { not: null } }, { statusBeforeClosure: "EXPIRED" }]);
    expect(() => exceptionFilterSchema.parse({ closure: "sometime" })).toThrow();
  });

  it("selects approvals, authorizations and renewals", () => {
    expect(where({ approved: "1" }).AND).toEqual([{ approvedAt: { not: null }, approvedVersionId: { not: null } }]);
    expect(where({ everAuthorized: "1" }).AND).toEqual([{ firstAuthorizedAt: { not: null } }]);
    expect(where({ minRenewals: "2" }).AND).toEqual([{ renewalCount: { gte: 2 } }]);
    expect(() => exceptionFilterSchema.parse({ minRenewals: "0" })).toThrow();
    expect(() => exceptionFilterSchema.parse({ likelihood: "11" })).toThrow();
    expect(() => exceptionFilterSchema.parse({ createdFrom: "yesterday" })).toThrow();
  });
});

describe("chart buckets", () => {
  it("covers the twelve months to today without a range, clipping the current month", () => {
    const months = monthBuckets(null, today);
    expect(months).toHaveLength(12);
    expect(months[0]).toEqual({ label: "Jan 2026", from: "2026-01-01", to: "2026-01-31" });
    expect(months.at(-1)).toEqual({ label: "Dec 2026", from: "2026-12-01", to: "2026-12-03" });
  });

  it("clips months to a range and caps long ranges", () => {
    const months = monthBuckets({ from: "2026-02-15", to: "2026-04-10", label: "" }, today);
    expect(months).toEqual([
      { label: "Feb 2026", from: "2026-02-15", to: "2026-02-28" },
      { label: "Mar 2026", from: "2026-03-01", to: "2026-03-31" },
      { label: "Apr 2026", from: "2026-04-01", to: "2026-04-10" },
    ]);
    expect(monthBuckets({ from: "2010-01-01", to: "2026-12-03", label: "" }, today)).toHaveLength(MAX_MONTHS);
    expect(monthBuckets({ from: null, to: "2026-06-30", label: "" }, today)).toHaveLength(12);
  });

  it("turns age bands into start-date ranges that do not overlap", () => {
    const b = ageBuckets(today);
    expect(b).toHaveLength(AGE_BANDS.length);
    expect(b[0]).toEqual({ label: "0–30 days", from: "2026-11-03", to: "2026-12-03" });
    expect(b[1]).toEqual({ label: "31–90 days", from: "2026-09-04", to: "2026-11-02" });
    expect(b.at(-1)).toEqual({ label: "Over a year", from: null, to: "2025-12-02" });
    for (let i = 1; i < b.length; i++) expect(b[i]!.to! < b[i - 1]!.from!).toBe(true);
  });
});

describe("chart scales", () => {
  it("picks steps of 1, 2 or 5 and never below 1", () => {
    expect(niceStep(0)).toBe(1);
    expect(niceStep(0.3)).toBe(1);
    expect(niceStep(1.5)).toBe(2);
    expect(niceStep(3)).toBe(5);
    expect(niceStep(7)).toBe(10);
    expect(niceStep(23)).toBe(50);
  });

  it("builds an axis from zero that covers the maximum", () => {
    expect(valueAxis(0)).toEqual({ max: 1, step: 1, ticks: [0, 1] });
    expect(valueAxis(7)).toEqual({ max: 8, step: 2, ticks: [0, 2, 4, 6, 8] });
    expect(valueAxis(37)).toEqual({ max: 40, step: 10, ticks: [0, 10, 20, 30, 40] });
  });

  it("scales and clamps values to the axis length", () => {
    expect(scale(5, 10, 200)).toBe(100);
    expect(scale(15, 10, 200)).toBe(200);
    expect(scale(-1, 10, 200)).toBe(0);
    expect(scale(3, 0, 200)).toBe(0);
  });

  it("lays out bands and stacks", () => {
    expect(bands(0, 100)).toEqual({ size: 0, offsets: [] });
    expect(bands(2, 100, 0.5)).toEqual({ size: 25, offsets: [12.5, 62.5] });
    expect(stack([1, 0, 3], 4, 100)).toEqual([
      { start: 0, length: 25 },
      { start: 25, length: 0 },
      { start: 25, length: 75 },
    ]);
  });

  it("thins labels that would collide and shortens long ones", () => {
    expect(labelEvery(12, 600, 50)).toBe(1);
    expect(labelEvery(24, 600, 60)).toBe(3);
    expect(shorten("Business continuity", 10)).toBe("Business …");
    expect(shorten("Short", 10)).toBe("Short");
  });
});
