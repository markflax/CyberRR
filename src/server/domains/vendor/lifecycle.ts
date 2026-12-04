import type { VendorLifecycleStatus } from "@/generated/prisma/enums";

/** Vendor onboarding lifecycle, version vendor-lifecycle-v1 (G22). */
export const VENDOR_LIFECYCLE_VERSION = "vendor-lifecycle-v1";

export interface VendorIntakeRoutingFlags {
  requiresSecurityAssessment: boolean;
  requiresPrivacyImpactAssessment: boolean;
  requiresLegalReview: boolean;
}

const BASE_TRANSITIONS: Record<VendorLifecycleStatus, VendorLifecycleStatus[]> = {
  DRAFT: ["REQUESTED"],
  REQUESTED: ["INTAKE_REVIEW"],
  INTAKE_REVIEW: ["DUE_DILIGENCE"],
  DUE_DILIGENCE: ["SECURITY_ASSESSMENT", "CONTRACT_REVIEW"],
  SECURITY_ASSESSMENT: ["CONTRACT_REVIEW"],
  CONTRACT_REVIEW: ["PENDING_APPROVAL"],
  PENDING_APPROVAL: ["ACTIVE"],
  ACTIVE: ["CONTINUOUS_MONITORING", "OFFBOARDING"],
  CONTINUOUS_MONITORING: ["REASSESSMENT", "RENEWAL", "OFFBOARDING"],
  REASSESSMENT: ["CONTINUOUS_MONITORING", "PENDING_APPROVAL"],
  RENEWAL: ["CONTINUOUS_MONITORING", "PENDING_APPROVAL"],
  SUSPENDED: ["ACTIVE", "OFFBOARDING"],
  OFFBOARDING: ["ARCHIVED"],
  ARCHIVED: [],
};

export function allowedVendorTransitions(from: VendorLifecycleStatus): VendorLifecycleStatus[] {
  return BASE_TRANSITIONS[from] ?? [];
}

export function canTransitionVendor(from: VendorLifecycleStatus, to: VendorLifecycleStatus): boolean {
  return allowedVendorTransitions(from).includes(to);
}

/** Next lifecycle status after completing the current stage, skipping optional reviews. */
export function nextOnboardingStatus(
  from: VendorLifecycleStatus,
  routing: VendorIntakeRoutingFlags,
): VendorLifecycleStatus | null {
  switch (from) {
    case "REQUESTED":
      return "INTAKE_REVIEW";
    case "INTAKE_REVIEW":
      return "DUE_DILIGENCE";
    case "DUE_DILIGENCE":
      return routing.requiresSecurityAssessment ? "SECURITY_ASSESSMENT" : "CONTRACT_REVIEW";
    case "SECURITY_ASSESSMENT":
      return "CONTRACT_REVIEW";
    case "CONTRACT_REVIEW":
      return "PENDING_APPROVAL";
    case "PENDING_APPROVAL":
      return "ACTIVE";
    default:
      return null;
  }
}

export function onboardingStatuses(): readonly VendorLifecycleStatus[] {
  return [
    "REQUESTED",
    "INTAKE_REVIEW",
    "DUE_DILIGENCE",
    "SECURITY_ASSESSMENT",
    "CONTRACT_REVIEW",
    "PENDING_APPROVAL",
  ] as const;
}

export function isOnboardingStatus(status: VendorLifecycleStatus): boolean {
  return (onboardingStatuses() as readonly string[]).includes(status);
}

export function lifecycleLabel(status: VendorLifecycleStatus): string {
  return status
    .toLowerCase()
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}