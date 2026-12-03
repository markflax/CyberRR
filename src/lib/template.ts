/** User-facing labels for assessment template enums (G14). */
export const TEMPLATE_STATUS_LABEL = {
  DRAFT: "Draft",
  IN_REVIEW: "In review",
  ARCHIVED: "Archived",
} as const;

export const ASSESSMENT_TYPE_LABEL: Record<string, string> = {
  ENTERPRISE_CYBER: "Enterprise cybersecurity risk",
  BUSINESS_APPLICATION: "Business application risk",
  CLOUD_SECURITY: "Cloud security risk",
  INFRASTRUCTURE: "Infrastructure risk",
  DATA_PRIVACY: "Data privacy risk",
  AI_ML: "AI and machine learning risk",
  THIRD_PARTY: "Third-party risk",
  BCDR: "Business continuity and disaster recovery",
  RANSOMWARE_READINESS: "Ransomware readiness",
  IAM: "Identity and access management",
  DATA_PROTECTION: "Data protection",
  MERGERS_ACQUISITIONS: "Mergers and acquisitions",
  REGULATORY_COMPLIANCE: "Regulatory compliance",
  SECURITY_ARCHITECTURE: "Security architecture review",
  NEW_TECHNOLOGY: "New technology deployment",
  VULNERABILITY: "Vulnerability risk",
  CROWN_JEWEL: "Crown jewel assessment",
  PROJECT_SECURITY: "Project security assessment",
};

export const QUESTION_TYPE_LABEL: Record<string, string> = {
  YES_NO: "Yes / no",
  SINGLE_CHOICE: "Single choice",
  MULTIPLE_CHOICE: "Multiple choice",
  FREE_TEXT: "Free text",
  NUMERIC: "Numeric",
  PERCENTAGE: "Percentage",
  DATE: "Date",
  FILE_ATTACHMENT: "File attachment",
  EVIDENCE_REQUIREMENT: "Evidence requirement",
};

export const TEMPLATE_STARTER_NOTE =
  "Starter template: review and adapt before publishing. These questionnaires are original content and do not copy licensed industry questionnaires.";

export const assessmentTypeOptions = () => Object.entries(ASSESSMENT_TYPE_LABEL).map(([value, label]) => ({ value, label }));