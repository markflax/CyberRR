import type { AppetiteStatus, AssessmentFactorKind, Confidence, RiskRating, TreatmentPriorityLevel } from "@/generated/prisma/enums";

/**
 * Rule-based treatment priority. Pure and versioned: the same inputs and weight set always
 * produce the same score and explanation. This never changes inherent or residual risk scores.
 */

export const PRIORITIZATION_WEIGHT_KEYS = [
  "residualScore",
  "appetiteExceedance",
  "crownJewelExposure",
  "riskVelocity",
  "riskPersistence",
  "riskProximity",
  "threatCapability",
  "threatIntent",
  "vulnerabilityExposure",
  "lowConfidence",
] as const;

export type PrioritizationWeightKey = (typeof PRIORITIZATION_WEIGHT_KEYS)[number];

export interface PrioritizationWeights {
  residualScore: number;
  appetiteExceedance: number;
  crownJewelExposure: number;
  riskVelocity: number;
  riskPersistence: number;
  riskProximity: number;
  threatCapability: number;
  threatIntent: number;
  vulnerabilityExposure: number;
  lowConfidence: number;
  bandCriticalMin: number;
  bandHighMin: number;
  bandMediumMin: number;
}

export const DEFAULT_PRIORITIZATION_WEIGHTS: PrioritizationWeights = {
  residualScore: 30,
  appetiteExceedance: 25,
  crownJewelExposure: 15,
  riskVelocity: 10,
  riskPersistence: 5,
  riskProximity: 5,
  threatCapability: 5,
  threatIntent: 5,
  vulnerabilityExposure: 5,
  lowConfidence: 10,
  bandCriticalMin: 75,
  bandHighMin: 50,
  bandMediumMin: 25,
};

export interface PrioritizationInputs {
  residualScore: number | null;
  residualRating: RiskRating | null;
  maxScore: number;
  appetiteStatus: AppetiteStatus;
  crownJewelExposure: boolean;
  factorRatings: Partial<Record<AssessmentFactorKind, number>>;
  confidence: Confidence | null;
}

export interface PrioritizationLine {
  key: string;
  label: string;
  raw: string;
  normalized: number;
  weight: number;
  contribution: number;
}

export interface PrioritizationResult {
  score: number;
  level: TreatmentPriorityLevel;
  explanation: string;
  lines: PrioritizationLine[];
}

const FACTOR_TO_WEIGHT: Record<AssessmentFactorKind, PrioritizationWeightKey> = {
  RISK_VELOCITY: "riskVelocity",
  RISK_PERSISTENCE: "riskPersistence",
  RISK_PROXIMITY: "riskProximity",
  THREAT_CAPABILITY: "threatCapability",
  THREAT_INTENT: "threatIntent",
  VULNERABILITY_EXPOSURE: "vulnerabilityExposure",
};

const FACTOR_LABELS: Record<AssessmentFactorKind, string> = {
  RISK_VELOCITY: "Risk velocity",
  RISK_PERSISTENCE: "Risk persistence",
  RISK_PROXIMITY: "Risk proximity",
  THREAT_CAPABILITY: "Threat capability",
  THREAT_INTENT: "Threat intent",
  VULNERABILITY_EXPOSURE: "Vulnerability exposure",
};

function appetiteExceedanceNorm(status: AppetiteStatus): number {
  if (status === "OUTSIDE_TOLERANCE") return 1;
  if (status === "OUTSIDE_APPETITE") return 0.65;
  if (status === "WITHIN_APPETITE") return 0;
  return 0;
}

function confidenceNorm(confidence: Confidence | null): number {
  if (confidence === "LOW") return 1;
  if (confidence === "MEDIUM") return 0.5;
  return 0;
}

function normalizeFactorLevel(level: number): number {
  return Math.max(0, Math.min(1, (level - 1) / 4));
}

export function parsePrioritizationWeights(raw: unknown): PrioritizationWeights {
  const base = { ...DEFAULT_PRIORITIZATION_WEIGHTS };
  if (!raw || typeof raw !== "object") return base;
  const o = raw as Record<string, unknown>;
  for (const key of Object.keys(base) as (keyof PrioritizationWeights)[]) {
    const v = o[key];
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) base[key] = v;
  }
  return base;
}

export function validatePrioritizationWeights(weights: PrioritizationWeights): string[] {
  const problems: string[] = [];
  for (const key of PRIORITIZATION_WEIGHT_KEYS) {
    if (weights[key] < 0) problems.push(`Weight ${key} cannot be negative.`);
  }
  if (weights.bandMediumMin >= weights.bandHighMin) problems.push("Medium priority band must be below high.");
  if (weights.bandHighMin >= weights.bandCriticalMin) problems.push("High priority band must be below critical.");
  return problems;
}

function levelForScore(score: number, weights: PrioritizationWeights): TreatmentPriorityLevel {
  if (score >= weights.bandCriticalMin) return "CRITICAL";
  if (score >= weights.bandHighMin) return "HIGH";
  if (score >= weights.bandMediumMin) return "MEDIUM";
  return "LOW";
}

export function computeTreatmentPriority(inputs: PrioritizationInputs, weights: PrioritizationWeights): PrioritizationResult {
  const lines: PrioritizationLine[] = [];
  let totalWeight = 0;
  let weighted = 0;

  const add = (key: string, label: string, raw: string, normalized: number, weight: number) => {
    if (weight <= 0) return;
    const contribution = normalized * weight;
    lines.push({ key, label, raw, normalized, weight, contribution });
    totalWeight += weight;
    weighted += contribution;
  };

  const residualNorm =
    inputs.residualScore != null && inputs.maxScore > 0 ? Math.min(1, inputs.residualScore / inputs.maxScore) : 0;
  add(
    "residualScore",
    "Residual score",
    inputs.residualScore == null ? "Unassessed" : `${inputs.residualScore} (${inputs.residualRating ?? "unrated"})`,
    residualNorm,
    weights.residualScore,
  );

  const appetiteNorm = appetiteExceedanceNorm(inputs.appetiteStatus);
  add("appetiteExceedance", "Appetite exceedance", inputs.appetiteStatus, appetiteNorm, weights.appetiteExceedance);

  add(
    "crownJewelExposure",
    "Crown jewel exposure",
    inputs.crownJewelExposure ? "Linked to a crown jewel asset or process" : "No crown jewel link recorded",
    inputs.crownJewelExposure ? 1 : 0,
    weights.crownJewelExposure,
  );

  for (const kind of Object.keys(FACTOR_TO_WEIGHT) as AssessmentFactorKind[]) {
    const level = inputs.factorRatings[kind];
    if (level == null) continue;
    const weightKey = FACTOR_TO_WEIGHT[kind];
    add(weightKey, FACTOR_LABELS[kind], `Level ${level} of 5`, normalizeFactorLevel(level), weights[weightKey]);
  }

  add(
    "lowConfidence",
    "Low assessment confidence",
    inputs.confidence ? inputs.confidence : "Not recorded",
    confidenceNorm(inputs.confidence),
    weights.lowConfidence,
  );

  const score = totalWeight > 0 ? Math.round((weighted / totalWeight) * 100) : 0;
  const level = levelForScore(score, weights);
  const explanation =
    `Treatment priority score ${score} (${level}), from weighted factors. ` +
    lines.map((l) => `${l.label}: ${l.raw} → normalized ${l.normalized.toFixed(2)} × weight ${l.weight} = ${l.contribution.toFixed(1)}`).join("; ") +
    ".";

  return { score, level, explanation, lines };
}