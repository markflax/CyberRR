import { describe, expect, it } from "vitest";
import { periodCovers } from "@/server/domains/exception/lifecycle";
import { combinedMetricsVersion, compareSections, periodLabel, previousMonthEnd, previousQuarterEnd } from "@/server/domains/reporting/rules";
import { METRIC_DOMAINS } from "@/server/platform/metrics/registry";

describe("reporting snapshot rules", () => {
  it("combines domain metric versions into one fingerprint", () => {
    const v = combinedMetricsVersion();
    expect(v).toHaveLength(12);
    expect(v).toBe(combinedMetricsVersion());
  });

  it("refuses metric deltas when section versions differ", () => {
    const labels = { activeRisks: "Active risks" };
    const result = compareSections({ metricsVersion: "aaa", metrics: { activeRisks: 5 } }, { metricsVersion: "bbb", metrics: { activeRisks: 7 } }, labels);
    expect(result.metricsComparable).toBe(false);
    expect(result.metrics[0]?.delta).toBeNull();
  });

  it("subtracts metrics when section versions match", () => {
    const labels = { activeRisks: "Active risks" };
    const result = compareSections({ metricsVersion: "aaa", metrics: { activeRisks: 5 } }, { metricsVersion: "aaa", metrics: { activeRisks: 7 } }, labels);
    expect(result.metricsComparable).toBe(true);
    expect(result.metrics[0]?.delta).toBe(2);
  });

  it("labels monthly and quarterly periods", () => {
    expect(periodLabel("MONTHLY", new Date(Date.UTC(2026, 0, 31)))).toBe("2026-01 monthly");
    expect(periodLabel("QUARTERLY", new Date(Date.UTC(2026, 2, 31)))).toBe("2026 Q1");
  });

  it("finds previous month and quarter end dates", () => {
    const today = new Date(Date.UTC(2026, 2, 15));
    expect(previousMonthEnd(today).toISOString().slice(0, 10)).toBe("2026-02-28");
    expect(previousQuarterEnd(today).toISOString().slice(0, 10)).toBe("2025-12-31");
  });

  it("matches registered domain keys", () => {
    expect(Object.keys(METRIC_DOMAINS).sort()).toEqual(
      ["auditEngagement", "controltest", "deficiency", "engagement", "exception", "finding", "frameworkCompliance", "intelligence", "obligation", "quant", "remediation", "risk", "vendor"].sort(),
    );
  });
});

describe("authorization period as-of boundaries", () => {
  const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

  it("covers inclusive effective and expiry days", () => {
    const period = { effectiveFrom: day("2026-01-01"), expiresOn: day("2026-01-31"), termination: null };
    expect(periodCovers(period, day("2026-01-01"))).toBe(true);
    expect(periodCovers(period, day("2026-01-31"))).toBe(true);
    expect(periodCovers(period, day("2025-12-31"))).toBe(false);
    expect(periodCovers(period, day("2026-02-01"))).toBe(false);
  });

  it("stops covering after termination", () => {
    const period = {
      effectiveFrom: day("2026-01-01"),
      expiresOn: day("2026-12-31"),
      termination: { terminatedOn: day("2026-03-01") },
    };
    expect(periodCovers(period, day("2026-02-28"))).toBe(true);
    expect(periodCovers(period, day("2026-03-01"))).toBe(false);
  });
});