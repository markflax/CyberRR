import {
  DEFAULT_BANDS,
  DEFAULT_IMPACT_LEVELS,
  DEFAULT_LIKELIHOOD_LEVELS,
  type RatingBandDef,
  type ScoringLevelDef,
} from "./engine";

/** Labels shared across matrix sizes; smaller matrices use the first N levels. */
const LIKELIHOOD_3: ScoringLevelDef[] = DEFAULT_LIKELIHOOD_LEVELS.slice(0, 3);
const IMPACT_3: ScoringLevelDef[] = DEFAULT_IMPACT_LEVELS.slice(0, 3);
const LIKELIHOOD_4: ScoringLevelDef[] = DEFAULT_LIKELIHOOD_LEVELS.slice(0, 4);
const IMPACT_4: ScoringLevelDef[] = DEFAULT_IMPACT_LEVELS.slice(0, 4);

export const MATRIX_3X3_BANDS: RatingBandDef[] = [
  { rating: "LOW", minScore: 1, maxScore: 2 },
  { rating: "MODERATE", minScore: 3, maxScore: 4 },
  { rating: "HIGH", minScore: 5, maxScore: 6 },
  { rating: "CRITICAL", minScore: 7, maxScore: 9 },
];

export const MATRIX_4X4_BANDS: RatingBandDef[] = [
  { rating: "LOW", minScore: 1, maxScore: 3 },
  { rating: "MODERATE", minScore: 4, maxScore: 6 },
  { rating: "HIGH", minScore: 7, maxScore: 10 },
  { rating: "CRITICAL", minScore: 11, maxScore: 16 },
];

export function levelsForMatrixSize(size: "THREE" | "FOUR" | "FIVE"): {
  likelihood: ScoringLevelDef[];
  impact: ScoringLevelDef[];
  bands: RatingBandDef[];
} {
  if (size === "THREE") return { likelihood: LIKELIHOOD_3, impact: IMPACT_3, bands: MATRIX_3X3_BANDS };
  if (size === "FOUR") return { likelihood: LIKELIHOOD_4, impact: IMPACT_4, bands: MATRIX_4X4_BANDS };
  return { likelihood: DEFAULT_LIKELIHOOD_LEVELS, impact: DEFAULT_IMPACT_LEVELS, bands: DEFAULT_BANDS };
}

export const MATRIX_CATALOG: { size: "THREE" | "FOUR" | "FIVE"; name: string; description: string }[] = [
  {
    size: "THREE",
    name: "Qualitative 3×3",
    description: "Three-point likelihood and impact scales; ratings are comparable only within this model.",
  },
  {
    size: "FOUR",
    name: "Qualitative 4×4",
    description: "Four-point likelihood and impact scales; ratings are comparable only within this model.",
  },
  {
    size: "FIVE",
    name: "Qualitative 5×5",
    description: "Five-point likelihood and impact scales; overall impact is the highest rated dimension.",
  },
];