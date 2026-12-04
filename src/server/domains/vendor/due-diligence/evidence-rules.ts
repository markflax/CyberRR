import type { VendorDueDiligenceKind } from "@/generated/prisma/enums";

/** Roles for evidence linked to a vendor (due-diligence document types). */
export const VENDOR_DUE_DILIGENCE_ROLES = [
  "SOC2_TYPE_I",
  "SOC2_TYPE_II",
  "ISO_27001_CERTIFICATE",
  "PENETRATION_TEST_SUMMARY",
  "VULNERABILITY_MANAGEMENT",
  "SECURITY_POLICY",
  "INCIDENT_RESPONSE_PLAN",
  "BUSINESS_CONTINUITY_PLAN",
  "DISASTER_RECOVERY_TEST",
  "CYBER_INSURANCE_CERTIFICATE",
  "DATA_PROCESSING_AGREEMENT",
  "PRIVACY_POLICY",
  "SUBPROCESSOR_INVENTORY",
  "SECURITY_ARCHITECTURE_DIAGRAM",
  "AI_GOVERNANCE",
  "REGULATORY_ATTESTATION",
  "OTHER_DUE_DILIGENCE",
] as const satisfies readonly VendorDueDiligenceKind[];

export const MAX_EVIDENCE_PER_VENDOR = 200;

export const VENDOR_EVIDENCE_FROZEN_MESSAGE = "This vendor is retired or archived, so due-diligence evidence can no longer be added or superseded.";

/** Kinds that typically carry attestation metadata (issue date, scope, limitations). */
export const ATTESTATION_DOCUMENT_KINDS: readonly VendorDueDiligenceKind[] = [
  "SOC2_TYPE_I",
  "SOC2_TYPE_II",
  "ISO_27001_CERTIFICATE",
  "CYBER_INSURANCE_CERTIFICATE",
  "REGULATORY_ATTESTATION",
];

export function attestationExpectedForRole(role: string): boolean {
  return (ATTESTATION_DOCUMENT_KINDS as readonly string[]).includes(role);
}