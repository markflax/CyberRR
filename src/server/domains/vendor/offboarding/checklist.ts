import type { VendorOffboardingItemKind } from "@/generated/prisma/enums";

export const VENDOR_OFFBOARDING_CHECKLIST_VERSION = "g24-offboarding-v1";

/** Platform spec vendor offboarding checklist (G24). */
export const VENDOR_OFFBOARDING_ITEM_KINDS: readonly VendorOffboardingItemKind[] = [
  "ACCESS_REVOCATION",
  "ACCOUNT_TERMINATION",
  "DATA_RETURN",
  "DATA_DELETION_CERTIFICATION",
  "API_CREDENTIAL_REVOCATION",
  "INTEGRATION_REMOVAL",
  "ASSET_RETURN",
  "CONTRACT_TERMINATION",
  "FINAL_SECURITY_REVIEW",
  "REMAINING_OBLIGATIONS",
] as const;