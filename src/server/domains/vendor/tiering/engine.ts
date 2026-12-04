import { VendorTier, type VendorTierFactorLevel } from "@/generated/prisma/enums";
import {
  factorPoints,
  TIER_FACTOR_KEYS,
  TIER_FACTOR_WEIGHTS,
  VENDOR_TIER_MODEL_VERSION,
  type TierFactorInputs,
  type TierFactorKey,
} from "./model";

export interface TierRecommendation {
  modelVersion: typeof VENDOR_TIER_MODEL_VERSION;
  weightedScore: number;
  maxScore: number;
  recommendedTier: VendorTier;
  complete: boolean;
  /** One line per factor that contributed points, in display order. */
  explanation: string[];
}

const FACTOR_LABELS: Record<TierFactorKey, string> = {
  businessCriticality: "Business criticality",
  dataSensitivity: "Data sensitivity",
  dataVolume: "Volume of data processed",
  privilegedAccess: "Privileged access",
  operationalDependency: "Operational dependency",
  financialExposure: "Financial exposure",
  regulatoryExposure: "Regulatory exposure",
  geographicRisk: "Geographic risk",
  supplyChainConcentration: "Supply chain concentration",
  alternativeProviders: "Availability of alternative providers",
  recoveryCapabilities: "Recovery capabilities",
};

function tierFromScore(score: number, maxScore: number): VendorTier {
  if (maxScore <= 0) return VendorTier.TIER_4_LOW;
  const ratio = score / maxScore;
  if (ratio >= 0.72) return VendorTier.TIER_1_CRITICAL;
  if (ratio >= 0.52) return VendorTier.TIER_2_HIGH;
  if (ratio >= 0.32) return VendorTier.TIER_3_MODERATE;
  return VendorTier.TIER_4_LOW;
}

export function recommendVendorTier(factors: TierFactorInputs): TierRecommendation {
  let weightedScore = 0;
  let maxScore = 0;
  let complete = true;
  const explanation: string[] = [];

  for (const key of TIER_FACTOR_KEYS) {
    const level = factors[key];
    const weight = TIER_FACTOR_WEIGHTS[key];
    maxScore += weight * 4;
    if (level === "NOT_RECORDED") {
      complete = false;
      explanation.push(`${FACTOR_LABELS[key]}: not recorded (no points).`);
      continue;
    }
    const points = factorPoints(level);
    weightedScore += weight * points;
    explanation.push(`${FACTOR_LABELS[key]}: ${labelLevel(level)} (${points} of 4) × weight ${weight}.`);
  }

  const recommendedTier = complete ? tierFromScore(weightedScore, maxScore) : VendorTier.TIER_4_LOW;

  if (!complete) {
    explanation.unshift("Some tiering factors are not recorded. The recommended tier stays conservative until every factor is recorded.");
  }
  explanation.push(`Weighted score ${weightedScore} of ${maxScore} → recommended ${tierLabel(recommendedTier)}.`);

  return {
    modelVersion: VENDOR_TIER_MODEL_VERSION,
    weightedScore,
    maxScore,
    recommendedTier,
    complete,
    explanation,
  };
}

function labelLevel(level: VendorTierFactorLevel): string {
  switch (level) {
    case "LOW":
      return "Low";
    case "MODERATE":
      return "Moderate";
    case "HIGH":
      return "High";
    case "CRITICAL":
      return "Critical";
    default:
      return "Not recorded";
  }
}

export function tierLabel(tier: VendorTier): string {
  switch (tier) {
    case VendorTier.TIER_1_CRITICAL:
      return "Tier 1: Critical";
    case VendorTier.TIER_2_HIGH:
      return "Tier 2: High";
    case VendorTier.TIER_3_MODERATE:
      return "Tier 3: Moderate";
    case VendorTier.TIER_4_LOW:
      return "Tier 4: Low";
    default:
      return tier;
  }
}

export function tiersMatch(a: VendorTier, b: VendorTier): boolean {
  return a === b;
}