import type { ImpactDimension, RiskRating } from "@/generated/prisma/enums";

/**
 * Risk calculation engine. Pure functions over an explicit, versioned definition.
 *
 * - A score is always computed against a specific ScoringDefinition version.
 * - Results carry an explanation so every score is reproducible by a reader.
 * - Nothing here derives residual from inherent: residual and target are assessed
 *   independently and scored with the same rule.
 * - Unassessed is represented by the absence of a result, never by a low score.
 */

export interface ScoringLevelDef {
  value: number;
  label: string;
  definition: string;
}

export interface RatingBandDef {
  rating: RiskRating;
  minScore: number;
  maxScore: number;
}

export interface ScoringDefinition {
  versionId: string;
  modelName: string;
  version: number;
  calculationRule: string;
  impactAggregation: string;
  likelihoodLevels: ScoringLevelDef[];
  impactLevels: ScoringLevelDef[];
  bands: RatingBandDef[];
}

export interface ImpactRatingInput {
  dimension: ImpactDimension;
  level: number;
}

export interface ScoreResult {
  likelihood: number;
  impact: number;
  score: number;
  rating: RiskRating;
  explanation: string;
}

export class ScoringError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScoringError";
  }
}

export const RATING_ORDER: RiskRating[] = ["LOW", "MODERATE", "HIGH", "CRITICAL"];

/**
 * Default qualitative 5x5 methodology. These labels and thresholds are configurable
 * project defaults. They are not thresholds mandated by NIST or any other framework.
 */
export const DEFAULT_LIKELIHOOD_LEVELS: ScoringLevelDef[] = [
  { value: 1, label: "Rare", definition: "Not expected to occur; may happen only in exceptional circumstances." },
  { value: 2, label: "Unlikely", definition: "Could occur at some time, but is not expected in the planning period." },
  { value: 3, label: "Possible", definition: "Might occur at some time in the planning period." },
  { value: 4, label: "Likely", definition: "Will probably occur in the planning period." },
  { value: 5, label: "Almost Certain", definition: "Expected to occur, possibly more than once, in the planning period." },
];

export const DEFAULT_IMPACT_LEVELS: ScoringLevelDef[] = [
  { value: 1, label: "Negligible", definition: "No measurable effect on objectives, services, customers or obligations." },
  { value: 2, label: "Minor", definition: "Limited, short-lived effect absorbed within normal operations." },
  { value: 3, label: "Moderate", definition: "Noticeable disruption or loss requiring management attention." },
  { value: 4, label: "Major", definition: "Serious disruption or loss affecting a business objective or critical service." },
  { value: 5, label: "Severe", definition: "Enterprise-threatening disruption or loss with lasting consequences." },
];

export const DEFAULT_BANDS: RatingBandDef[] = [
  { rating: "LOW", minScore: 1, maxScore: 4 },
  { rating: "MODERATE", minScore: 5, maxScore: 11 },
  { rating: "HIGH", minScore: 12, maxScore: 19 },
  { rating: "CRITICAL", minScore: 20, maxScore: 25 },
];

function contiguousFromOne(levels: ScoringLevelDef[]): boolean {
  const values = [...levels].map((l) => l.value).sort((a, b) => a - b);
  return values.length > 0 && values.every((v, i) => v === i + 1);
}

export function maxScore(def: ScoringDefinition): number {
  return def.likelihoodLevels.length * def.impactLevels.length;
}

/** Structural problems that would make a definition unusable. An empty list means valid. */
export function validateDefinition(def: ScoringDefinition): string[] {
  const problems: string[] = [];
  if (def.calculationRule !== "LIKELIHOOD_X_IMPACT") {
    problems.push(`Unsupported calculation rule "${def.calculationRule}".`);
  }
  if (def.impactAggregation !== "MAX") {
    problems.push(`Unsupported impact aggregation "${def.impactAggregation}".`);
  }
  if (!contiguousFromOne(def.likelihoodLevels)) problems.push("Likelihood levels must be consecutive integers starting at 1.");
  if (!contiguousFromOne(def.impactLevels)) problems.push("Impact levels must be consecutive integers starting at 1.");

  const bands = [...def.bands].sort((a, b) => a.minScore - b.minScore);
  if (bands.length === 0) {
    problems.push("At least one rating band is required.");
    return problems;
  }
  if (bands[0]!.minScore !== 1) problems.push("Rating bands must start at score 1.");
  for (let i = 0; i < bands.length; i++) {
    const band = bands[i]!;
    if (band.minScore > band.maxScore) problems.push(`Band ${band.rating} has minScore above maxScore.`);
    const next = bands[i + 1];
    if (next && next.minScore !== band.maxScore + 1) {
      problems.push(`Bands ${band.rating} and ${next.rating} must be contiguous without gaps or overlap.`);
    }
    if (next && RATING_ORDER.indexOf(next.rating) <= RATING_ORDER.indexOf(band.rating)) {
      problems.push("Rating bands must increase in severity with score.");
    }
  }
  if (problems.length === 0 && bands[bands.length - 1]!.maxScore !== maxScore(def)) {
    problems.push(`Rating bands must end at the maximum score ${maxScore(def)}.`);
  }
  return problems;
}

function assertLevel(levels: ScoringLevelDef[], value: number, name: string): ScoringLevelDef {
  const level = Number.isInteger(value) ? levels.find((l) => l.value === value) : undefined;
  if (!level) throw new ScoringError(`${name} must be a whole number from 1 to ${levels.length}; received ${value}.`);
  return level;
}

export function ratingForScore(def: ScoringDefinition, score: number): RiskRating {
  const band = def.bands.find((b) => score >= b.minScore && score <= b.maxScore);
  if (!band) throw new ScoringError(`Score ${score} is outside the rating bands of ${def.modelName} v${def.version}.`);
  return band.rating;
}

/**
 * Overall impact from per-dimension ratings. The default aggregation is the highest
 * applicable dimension; dimensions that are not rated are treated as not applicable.
 */
export function aggregateImpact(
  def: ScoringDefinition,
  ratings: ImpactRatingInput[],
): { impact: number; drivers: ImpactDimension[] } {
  if (ratings.length === 0) throw new ScoringError("At least one impact dimension must be rated.");
  if (def.impactAggregation !== "MAX") throw new ScoringError(`Unsupported impact aggregation "${def.impactAggregation}".`);
  for (const r of ratings) assertLevel(def.impactLevels, r.level, `Impact (${r.dimension})`);
  const impact = Math.max(...ratings.map((r) => r.level));
  return { impact, drivers: ratings.filter((r) => r.level === impact).map((r) => r.dimension) };
}

export function scoreRisk(def: ScoringDefinition, likelihood: number, impact: number): ScoreResult {
  if (def.calculationRule !== "LIKELIHOOD_X_IMPACT") {
    throw new ScoringError(`Unsupported calculation rule "${def.calculationRule}".`);
  }
  const l = assertLevel(def.likelihoodLevels, likelihood, "Likelihood");
  const i = assertLevel(def.impactLevels, impact, "Impact");
  const score = likelihood * impact;
  const rating = ratingForScore(def, score);
  const band = def.bands.find((b) => b.rating === rating)!;
  return {
    likelihood,
    impact,
    score,
    rating,
    explanation:
      `Likelihood ${likelihood} (${l.label}) × Impact ${impact} (${i.label}) = ${score}. ` +
      `Scores ${band.minScore} to ${band.maxScore} are rated ${rating} under ${def.modelName} v${def.version}.`,
  };
}

/** Scores a stage only when both inputs are present; otherwise the stage is unassessed. */
export function scoreIfComplete(
  def: ScoringDefinition,
  likelihood: number | null | undefined,
  impact: number | null | undefined,
): ScoreResult | null {
  if (likelihood == null || impact == null) return null;
  return scoreRisk(def, likelihood, impact);
}
