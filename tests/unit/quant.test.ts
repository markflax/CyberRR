import { describe, expect, it } from "vitest";
import {
  computeRosiPercent,
  createRng,
  expectedTriangularMean,
  QUANT_ENGINE_VERSION,
  roundSignificant,
  runQuantSimulation,
  sampleInput,
} from "@/server/domains/quant/engine";

describe("quant engine (G19)", () => {
  const baseInputs = [
    { kind: "THREAT_EVENT_FREQUENCY" as const, minimum: 2, mostLikely: 4, maximum: 8, distribution: "TRIANGULAR" as const },
    { kind: "VULNERABILITY" as const, minimum: 0.1, mostLikely: 0.3, maximum: 0.5, distribution: "TRIANGULAR" as const },
    { kind: "PRIMARY_LOSS" as const, minimum: 1e6, mostLikely: 2e6, maximum: 4e6, distribution: "TRIANGULAR" as const },
    { kind: "SECONDARY_LOSS" as const, minimum: 0, mostLikely: 5e5, maximum: 1e6, distribution: "TRIANGULAR" as const },
  ];

  it("reproduces identical results for the same seed, inputs and engine version", () => {
    const opts = { seed: 42, iterations: 2000 };
    const a = runQuantSimulation(baseInputs, opts);
    const b = runQuantSimulation(baseInputs, opts);
    expect(a.meanAnnualLoss).toBe(b.meanAnnualLoss);
    expect(a.p90AnnualLoss).toBe(b.p90AnnualLoss);
    expect(a.lossExceedanceCurve).toEqual(b.lossExceedanceCurve);
    expect(QUANT_ENGINE_VERSION).toBe("1");
  });

  it("matches the triangular mean formula", () => {
    expect(expectedTriangularMean(1, 4, 7)).toBeCloseTo(4, 6);
  });

  it("orders percentiles and builds a loss exceedance curve", () => {
    const out = runQuantSimulation(baseInputs, { seed: 7, iterations: 5000 });
    expect(out.p90AnnualLoss).toBeGreaterThanOrEqual(out.medianAnnualLoss);
    expect(out.p95AnnualLoss).toBeGreaterThanOrEqual(out.p90AnnualLoss);
    expect(out.lossExceedanceCurve[0]!.exceedanceProbability).toBeGreaterThanOrEqual(out.lossExceedanceCurve.at(-1)!.exceedanceProbability);
  });

  it("rounds to significant figures", () => {
    expect(roundSignificant(12345)).toBe(12300);
    expect(roundSignificant(0.0012345, 2)).toBe(0.0012);
  });

  it("computes ROSI from baseline, scenario and cost", () => {
    const rosi = computeRosiPercent(1_000_000, 400_000, 100_000);
    expect(rosi).toBeCloseTo(500, 0);
    expect(computeRosiPercent(1, 1, 0)).toBeNull();
  });

  it("uses a deterministic PRNG stream", () => {
    const a = createRng(99)();
    const b = createRng(99)();
    expect(a).toBe(b);
  });

  it("clamps vulnerability samples to [0, 1]", () => {
    const rng = createRng(1);
    const v = sampleInput(rng, {
      kind: "VULNERABILITY",
      minimum: 0,
      mostLikely: 0.5,
      maximum: 2,
      distribution: "TRIANGULAR",
    });
    expect(v).toBeLessThanOrEqual(1);
    expect(v).toBeGreaterThanOrEqual(0);
  });
});