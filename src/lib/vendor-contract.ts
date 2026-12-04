import type { VendorContractClauseRequirement, VendorContractClauseStatus } from "@/generated/prisma/enums";

export const CONTRACT_DISCLAIMER =
  "This security checklist supports review. It is not legal approval of the contract. Legal sign-off is recorded separately by a Legal Reviewer.";

const CLAUSE_LABELS: Record<VendorContractClauseRequirement, string> = {
  SECURITY_OBLIGATIONS: "Security obligations",
  DATA_OWNERSHIP: "Data ownership",
  DATA_RESIDENCY: "Data residency",
  DATA_RETENTION: "Data retention",
  DATA_DELETION: "Data deletion",
  INCIDENT_NOTIFICATION: "Incident notification requirements",
  RIGHT_TO_AUDIT: "Right to audit",
  VULNERABILITY_MANAGEMENT: "Vulnerability management",
  ENCRYPTION: "Encryption",
  ACCESS_CONTROLS: "Access controls",
  SUBPROCESSOR_APPROVAL: "Subprocessor approval",
  BUSINESS_CONTINUITY: "Business continuity",
  DISASTER_RECOVERY: "Disaster recovery",
  RTO_RPO_COMMITMENTS: "RTO and RPO commitments",
  CYBER_INSURANCE: "Cyber insurance",
  INDEMNIFICATION: "Indemnification",
  LIABILITY_LIMITATIONS: "Liability limitations",
  REGULATORY_COOPERATION: "Regulatory cooperation",
  AI_MODEL_TRAINING_RESTRICTIONS: "AI model training restrictions",
  TERMINATION_ASSISTANCE: "Termination assistance",
  POST_TERMINATION_SECURITY: "Security obligations following termination",
};

const STATUS_LABELS: Record<VendorContractClauseStatus, string> = {
  PRESENT: "Present",
  ABSENT: "Absent",
  INSUFFICIENT: "Insufficient",
  NOT_APPLICABLE: "Not applicable",
  PENDING_LEGAL: "Pending legal review",
};

export function contractClauseLabel(requirement: VendorContractClauseRequirement): string {
  return CLAUSE_LABELS[requirement];
}

export function contractClauseStatusLabel(status: VendorContractClauseStatus): string {
  return STATUS_LABELS[status];
}