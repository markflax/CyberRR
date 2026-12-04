import { describe, expect, it } from "vitest";
import { computeTreatmentPriority, DEFAULT_PRIORITIZATION_WEIGHTS } from "@/server/domains/prioritization/engine";
import { computeRiskTrend } from "@/server/domains/prioritization/trend";
import { validateDefinition, type ScoringDefinition } from "@/server/domains/scoring/engine";
import { levelsForMatrixSize, MATRIX_3X3_BANDS, MATRIX_4X4_BANDS } from "@/server/domains/scoring/matrices";

describe("3×3 and 4×4 band validation", () => {
  const mk = (size: "THREE" | "FOUR"): ScoringDefinition => {
    const { likelihood, impact, bands } = levelsForMatrixSize(size);
    return {
      versionId: "test",
      modelName: size,
      version: 1,
      calculationRule: "LIKELIHOOD_X_IMPACT",
      impactAggregation: "MAX",
      likelihoodLevels: likelihood,
      impactLevels: impact,
      bands,
    };
  };

  it("validates 3×3 and 4×4 definitions", () => {
    expect(validateDefinition(mk("THREE"))).toEqual([]);
    expect(validateDefinition(mk("FOUR"))).toEqual([]);
    expect(MATRIX_3X3_BANDS.at(-1)?.maxScore).toBe(9);
    expect(MATRIX_4X4_BANDS.at(-1)?.maxScore).toBe(16);
  });
});

describe("prioritization reproducibility and explanations", () => {
  const inputs = {
    residualScore: 16,
    residualRating: "CRITICAL" as const,
    maxScore: 25,
    appetiteStatus: "OUTSIDE_APPETITE" as const,
    crownJewelExposure: true,
    factorRatings: { RISK_VELOCITY: 4 } as const,
    confidence: "LOW" as const,
  };

  it("returns the same output for the same inputs and weights", () => {
    const a = computeTreatmentPriority(inputs, DEFAULT_PRIORITIZATION_WEIGHTS);
    const b = computeTreatmentPriority(inputs, DEFAULT_PRIORITIZATION_WEIGHTS);
    expect(a).toEqual(b);
  });

  it("lists every weighted input in the explanation", () => {
    const result = computeTreatmentPriority(inputs, DEFAULT_PRIORITIZATION_WEIGHTS);
    expect(result.lines.length).toBeGreaterThan(3);
    for (const line of result.lines) {
      expect(result.explanation).toContain(line.label);
    }
    expect(result.explanation).toContain("Residual score");
    expect(result.explanation).toContain("Risk velocity");
  });

  it("changes priority when velocity changes but not residual score input", () => {
    const low = computeTreatmentPriority({ ...inputs, factorRatings: { RISK_VELOCITY: 1 } }, DEFAULT_PRIORITIZATION_WEIGHTS);
    const high = computeTreatmentPriority({ ...inputs, factorRatings: { RISK_VELOCITY: 5 } }, DEFAULT_PRIORITIZATION_WEIGHTS);
    expect(high.score).toBeGreaterThan(low.score);
    expect(inputs.residualScore).toBe(16);
  });
});

describe("risk trend", () => {
  it("needs at least two approved residual scores", () => {
    expect(computeRiskTrend([12])).toBe("INSUFFICIENT_HISTORY");
    expect(computeRiskTrend([12, 10])).toBe("IMPROVING");
    expect(computeRiskTrend([8, 12])).toBe("WORSENING");
    expect(computeRiskTrend([9, 9])).toBe("STABLE");
  });
});