/** Labels for vendor inventory enums. Shared by server and client components. */

import type { VendorCategory, VendorLifecycleStatus, VendorTier, VendorTierFactorLevel } from "@/generated/prisma/enums";
import { label } from "@/lib/format";
import type { NamedOption } from "@/lib/inventory";
import { CLASSIFICATION_OPTIONS } from "@/lib/inventory";

export const VENDOR_CATEGORY_OPTIONS: NamedOption[] = [
  { id: "CLOUD_SAAS", name: "Cloud / SaaS" },
  { id: "INFRASTRUCTURE", name: "Infrastructure" },
  { id: "PROFESSIONAL_SERVICES", name: "Professional services" },
  { id: "SOFTWARE_PRODUCT", name: "Software product" },
  { id: "DATA_PROCESSOR", name: "Data processor" },
  { id: "FACILITIES", name: "Facilities" },
  { id: "OTHER", name: "Other" },
];

export const VENDOR_LIFECYCLE_OPTIONS: NamedOption[] = [
  { id: "DRAFT", name: "Draft" },
  { id: "REQUESTED", name: "Requested" },
  { id: "INTAKE_REVIEW", name: "Intake review" },
  { id: "DUE_DILIGENCE", name: "Due diligence" },
  { id: "SECURITY_ASSESSMENT", name: "Security assessment" },
  { id: "CONTRACT_REVIEW", name: "Contract review" },
  { id: "PENDING_APPROVAL", name: "Pending approval" },
  { id: "ACTIVE", name: "Active" },
  { id: "CONTINUOUS_MONITORING", name: "Continuous monitoring" },
  { id: "REASSESSMENT", name: "Reassessment" },
  { id: "RENEWAL", name: "Renewal" },
  { id: "SUSPENDED", name: "Suspended" },
  { id: "OFFBOARDING", name: "Offboarding" },
  { id: "ARCHIVED", name: "Archived" },
];

export const VENDOR_TIER_OPTIONS: NamedOption[] = [
  { id: "TIER_1_CRITICAL", name: "Tier 1: Critical" },
  { id: "TIER_2_HIGH", name: "Tier 2: High" },
  { id: "TIER_3_MODERATE", name: "Tier 3: Moderate" },
  { id: "TIER_4_LOW", name: "Tier 4: Low" },
];

export const TIER_FACTOR_OPTIONS: NamedOption[] = [
  { id: "NOT_RECORDED", name: "Not recorded" },
  { id: "LOW", name: "Low" },
  { id: "MODERATE", name: "Moderate" },
  { id: "HIGH", name: "High" },
  { id: "CRITICAL", name: "Critical" },
];

export { CLASSIFICATION_OPTIONS as VENDOR_CLASSIFICATION_OPTIONS };

export function vendorCategoryLabel(value: VendorCategory | null | undefined): string {
  return value ? (VENDOR_CATEGORY_OPTIONS.find((o) => o.id === value)?.name ?? label(value)) : "Not recorded";
}

export function vendorLifecycleLabel(value: VendorLifecycleStatus): string {
  return VENDOR_LIFECYCLE_OPTIONS.find((o) => o.id === value)?.name ?? label(value);
}

export function vendorTierLabel(value: VendorTier | null | undefined): string {
  if (!value) return "Not recorded";
  return VENDOR_TIER_OPTIONS.find((o) => o.id === value)?.name ?? label(value);
}

export function tierFactorLabel(value: VendorTierFactorLevel): string {
  return TIER_FACTOR_OPTIONS.find((o) => o.id === value)?.name ?? label(value);
}

/** Schema keys for tiering factors (form `name` for privileged access is privilegedAccessFactor). */
export const TIER_FACTOR_FIELDS = [
  { key: "businessCriticality", label: "Business criticality" },
  { key: "dataSensitivity", label: "Data sensitivity" },
  { key: "dataVolume", label: "Volume of data processed" },
  { key: "privilegedAccessFactor", label: "Privileged access" },
  { key: "operationalDependency", label: "Operational dependency" },
  { key: "financialExposure", label: "Financial exposure" },
  { key: "regulatoryExposure", label: "Regulatory exposure" },
  { key: "geographicRisk", label: "Geographic risk" },
  { key: "supplyChainConcentration", label: "Supply chain concentration" },
  { key: "alternativeProviders", label: "Availability of alternative providers" },
  { key: "recoveryCapabilities", label: "Recovery capabilities" },
] as const;