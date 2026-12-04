import type { VendorTierFactorLevel } from "@/generated/prisma/enums";

/** Built-in tiering model version. Stored on each assessment for reproducibility. */
export const VENDOR_TIER_MODEL_VERSION = "g21-tier-v1";

export const TIER_FACTOR_KEYS = [
  "businessCriticality",
  "dataSensitivity",
  "dataVolume",
  "privilegedAccess",
  "operationalDependency",
  "financialExposure",
  "regulatoryExposure",
  "geographicRisk",
  "supplyChainConcentration",
  "alternativeProviders",
  "recoveryCapabilities",
] as const;

export type TierFactorKey = (typeof TIER_FACTOR_KEYS)[number];

export type TierFactorInputs = Record<TierFactorKey, VendorTierFactorLevel>;

/** Points per factor level for the built-in weights. NOT_RECORDED contributes nothing and flags incompleteness. */
const LEVEL_POINTS: Record<VendorTierFactorLevel, number> = {
  NOT_RECORDED: 0,
  LOW: 1,
  MODERATE: 2,
  HIGH: 3,
  CRITICAL: 4,
};

/** Higher weight means the factor moves the tier more. Sum maps to tier bands. */
export const TIER_FACTOR_WEIGHTS: Record<TierFactorKey, number> = {
  businessCriticality: 12,
  dataSensitivity: 14,
  dataVolume: 8,
  privilegedAccess: 12,
  operationalDependency: 11,
  financialExposure: 7,
  regulatoryExposure: 10,
  geographicRisk: 6,
  supplyChainConcentration: 9,
  alternativeProviders: 8,
  recoveryCapabilities: 9,
};

export function factorPoints(level: VendorTierFactorLevel): number {
  return LEVEL_POINTS[level];
}