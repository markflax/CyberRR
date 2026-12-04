import type { VendorOffboardingItemKind } from "@/generated/prisma/enums";

const LABELS: Record<VendorOffboardingItemKind, string> = {
  ACCESS_REVOCATION: "Access revocation",
  ACCOUNT_TERMINATION: "Account termination",
  DATA_RETURN: "Data return",
  DATA_DELETION_CERTIFICATION: "Data deletion certification",
  API_CREDENTIAL_REVOCATION: "API credential revocation",
  INTEGRATION_REMOVAL: "Integration removal",
  ASSET_RETURN: "Asset return",
  CONTRACT_TERMINATION: "Contract termination",
  FINAL_SECURITY_REVIEW: "Final security review",
  REMAINING_OBLIGATIONS: "Remaining contractual obligations",
};

export function offboardingItemLabel(kind: VendorOffboardingItemKind): string {
  return LABELS[kind];
}