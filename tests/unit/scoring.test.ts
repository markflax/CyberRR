import { describe, expect, it } from "vitest";
import {
  DEFAULT_BANDS,
  DEFAULT_IMPACT_LEVELS,
  DEFAULT_LIKELIHOOD_LEVELS,
  ScoringError,
  aggregateImpact,
  ratingForScore,
  scoreIfComplete,
  scoreRisk,
  validateDefinition,
  type ScoringDefinition,
} from "@/server/domains/scoring/engine";

const def: ScoringDefinition = {
  versionId: "v1",
  modelName: "Qualitative 5x5",
  version: 1,
  calculationRule: "LIKELIHOOD_X_IMPACT",
  impactAggregation: "MAX",
  likelihoodLevels: DEFAULT_LIKELIHOOD_LEVELS,
  impactLevels: DEFAULT_IMPACT_LEVELS,
  bands: DEFAULT_BANDS,
};

describe("default rating bands", () => {
  it.each([
    [1, "LOW"],
    [4, "LOW"],
    [5, "MODERATE"],
    [11, "MODERATE"],
    [12, "HIGH"],
    [19, "HIGH"],
    [20, "CRITICAL"],
    [25, "CRITICAL"],
  ])("score %i is rated %s", (score, rating) => {
    expect(ratingForScore(def, score)).toBe(rating);
  });

  it("rejects scores outside the bands", () => {
    expect(() => ratingForScore(def, 0)).toThrow(ScoringError);
    expect(() => ratingForScore(def, 26)).toThrow(ScoringError);
  });

  it("rates every cell of the 5x5 matrix", () => {
    for (let l = 1; l <= 5; l++) {
      for (let i = 1; i <= 5; i++) {
        const result = scoreRisk(def, l, i);
        expect(result.score).toBe(l * i);
        expect(["LOW", "MODERATE", "HIGH", "CRITICAL"]).toContain(result.rating);
      }
    }
  });
});

describe("scoreRisk", () => {
  it("multiplies likelihood by impact and explains the result", () => {
    const result = scoreRisk(def, 4, 5);
    expect(result).toMatchObject({ score: 20, rating: "CRITICAL" });
    expect(result.explanation).toContain("Likelihood 4 (Likely) × Impact 5 (Severe) = 20");
    expect(result.explanation).toContain("Qualitative 5x5 v1");
  });

  it.each([0, 6, 2.5, Number.NaN])("rejects likelihood %s", (value) => {
    expect(() => scoreRisk(def, value, 3)).toThrow(ScoringError);
  });

  it.each([0, 6, -1])("rejects impact %s", (value) => {
    expect(() => scoreRisk(def, 3, value)).toThrow(ScoringError);
  });

  it("treats a missing input as unassessed rather than scoring it low", () => {
    expect(scoreIfComplete(def, null, 5)).toBeNull();
    expect(scoreIfComplete(def, 5, undefined)).toBeNull();
    expect(scoreIfComplete(def, 1, 1)?.rating).toBe("LOW");
  });
});

describe("aggregateImpact", () => {
  it("uses the highest rated dimension and reports which dimensions drive it", () => {
    const result = aggregateImpact(def, [
      { dimension: "FINANCIAL", level: 3 },
      { dimension: "OPERATIONAL", level: 5 },
      { dimension: "REGULATORY", level: 5 },
    ]);
    expect(result).toEqual({ impact: 5, drivers: ["OPERATIONAL", "REGULATORY"] });
  });

  it("requires at least one rated dimension", () => {
    expect(() => aggregateImpact(def, [])).toThrow(ScoringError);
  });

  it("rejects out-of-range dimension levels", () => {
    expect(() => aggregateImpact(def, [{ dimension: "FINANCIAL", level: 7 }])).toThrow(ScoringError);
  });
});

describe("validateDefinition", () => {
  it("accepts the default methodology", () => {
    expect(validateDefinition(def)).toEqual([]);
  });

  it("detects a gap between bands", () => {
    const bands = DEFAULT_BANDS.map((b) => (b.rating === "MODERATE" ? { ...b, maxScore: 10 } : b));
    expect(validateDefinition({ ...def, bands }).join(" ")).toMatch(/contiguous/);
  });

  it("detects overlapping bands", () => {
    const bands = DEFAULT_BANDS.map((b) => (b.rating === "HIGH" ? { ...b, minScore: 11 } : b));
    expect(validateDefinition({ ...def, bands }).join(" ")).toMatch(/contiguous/);
  });

  it("detects bands that stop short of the maximum score", () => {
    const bands = DEFAULT_BANDS.map((b) => (b.rating === "CRITICAL" ? { ...b, maxScore: 24 } : b));
    expect(validateDefinition({ ...def, bands }).join(" ")).toMatch(/maximum score 25/);
  });

  it("rejects unsupported calculation rules instead of guessing", () => {
    expect(validateDefinition({ ...def, calculationRule: "WEIGHTED" })).not.toEqual([]);
    expect(() => scoreRisk({ ...def, calculationRule: "WEIGHTED" }, 3, 3)).toThrow(ScoringError);
  });

  it("supports organization-specific thresholds", () => {
    const custom: ScoringDefinition = {
      ...def,
      version: 2,
      bands: [
        { rating: "LOW", minScore: 1, maxScore: 5 },
        { rating: "MODERATE", minScore: 6, maxScore: 9 },
        { rating: "HIGH", minScore: 10, maxScore: 15 },
        { rating: "CRITICAL", minScore: 16, maxScore: 25 },
      ],
    };
    expect(validateDefinition(custom)).toEqual([]);
    expect(scoreRisk(custom, 4, 4).rating).toBe("CRITICAL");
    expect(scoreRisk(def, 4, 4).rating).toBe("HIGH");
  });
});
