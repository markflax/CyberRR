import type { VendorDueDiligenceKind } from "@/generated/prisma/enums";
import { label } from "@/lib/format";

export const VENDOR_DUE_DILIGENCE_LABEL: Record<VendorDueDiligenceKind, string> = {
  SOC2_TYPE_I: "SOC 2 Type I report",
  SOC2_TYPE_II: "SOC 2 Type II report",
  ISO_27001_CERTIFICATE: "ISO 27001 certificate",
  PENETRATION_TEST_SUMMARY: "Penetration test summary",
  VULNERABILITY_MANAGEMENT: "Vulnerability management documentation",
  SECURITY_POLICY: "Security policy",
  INCIDENT_RESPONSE_PLAN: "Incident response plan",
  BUSINESS_CONTINUITY_PLAN: "Business continuity plan",
  DISASTER_RECOVERY_TEST: "Disaster recovery test results",
  CYBER_INSURANCE_CERTIFICATE: "Cyber insurance certificate",
  DATA_PROCESSING_AGREEMENT: "Data processing agreement",
  PRIVACY_POLICY: "Privacy policy",
  SUBPROCESSOR_INVENTORY: "Subprocessor inventory",
  SECURITY_ARCHITECTURE_DIAGRAM: "Security architecture diagram",
  AI_GOVERNANCE: "AI governance documentation",
  REGULATORY_ATTESTATION: "Regulatory attestation",
  OTHER_DUE_DILIGENCE: "Other due-diligence document",
};

export function dueDiligenceKindLabel(kind: string): string {
  return VENDOR_DUE_DILIGENCE_LABEL[kind as VendorDueDiligenceKind] ?? label(kind);
}

export const VENDOR_DUE_DILIGENCE_OPTIONS = Object.entries(VENDOR_DUE_DILIGENCE_LABEL).map(([id, name]) => ({ id, name }));