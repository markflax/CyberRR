import type { AssessmentType, FindingSeverity, QuestionType, TemplateStatus, TemplateVersionStatus } from "@/generated/prisma/enums";

/** Labels and options for assessment templates (G14), usable on client and server. */

export const STARTER_LABEL = "Starter template, review before use";

export const ASSESSMENT_TYPE_LABEL: Record<AssessmentType, string> = {
  ENTERPRISE_CYBERSECURITY: "Enterprise cybersecurity risk",
  BUSINESS_APPLICATION: "Business application risk",
  CLOUD_SECURITY: "Cloud security risk",
  INFRASTRUCTURE: "Infrastructure risk",
  DATA_PRIVACY: "Data privacy risk",
  AI_ML: "AI and machine learning risk",
  THIRD_PARTY: "Third-party risk",
  BUSINESS_CONTINUITY: "Business continuity and disaster recovery",
  RANSOMWARE_READINESS: "Ransomware readiness",
  IDENTITY_ACCESS: "Identity and access management",
  DATA_PROTECTION: "Data protection",
  MERGERS_ACQUISITIONS: "Mergers and acquisitions",
  REGULATORY_COMPLIANCE: "Regulatory compliance",
  SECURITY_ARCHITECTURE: "Security architecture review",
  NEW_TECHNOLOGY: "New technology deployment",
  VULNERABILITY: "Vulnerability risk",
  CROWN_JEWEL: "Crown jewel assessment",
  PROJECT_SECURITY: "Project security assessment",
  THREAT_SCENARIO: "Threat scenario assessment",
  CONTROL_EFFECTIVENESS: "Control effectiveness assessment",
  OTHER: "Other",
};

export const ASSESSMENT_TYPE_OPTIONS = (Object.keys(ASSESSMENT_TYPE_LABEL) as AssessmentType[]).map((value) => ({ value, label: ASSESSMENT_TYPE_LABEL[value] }));

export const QUESTION_TYPE_LABEL: Record<QuestionType, string> = {
  YES_NO: "Yes or no",
  SINGLE_CHOICE: "Single choice",
  MULTIPLE_CHOICE: "Multiple choice",
  FREE_TEXT: "Free text",
  NUMERIC: "Number",
  PERCENTAGE: "Percentage",
  DATE: "Date",
  FILE_ATTACHMENT: "File attachment",
  EVIDENCE_REQUIREMENT: "Evidence requirement",
};

export const QUESTION_TYPE_OPTIONS = (Object.keys(QUESTION_TYPE_LABEL) as QuestionType[]).map((value) => ({ value, label: QUESTION_TYPE_LABEL[value] }));

export const TEMPLATE_STATUS_LABEL: Record<TemplateStatus, string> = { ACTIVE: "Active", ARCHIVED: "Archived" };

export const TEMPLATE_VERSION_STATUS_LABEL: Record<TemplateVersionStatus, string> = {
  DRAFT: "Draft",
  IN_REVIEW: "In review",
  PUBLISHED: "Published",
  SUPERSEDED: "Superseded",
};

export const SEVERITY_LABEL: Record<FindingSeverity, string> = { LOW: "Low", MODERATE: "Moderate", HIGH: "High", CRITICAL: "Critical" };

export const SCORING_RULE_NOTE =
  "Each scored answer scores from 0 to 100; the template score is the weighted average of the visible, answered, scored questions. With none, the template is not scored.";

/** Question types whose answers can be scored, and how. */
export const SCORING_KIND_FOR: Partial<Record<QuestionType, "yesNo" | "choice" | "bands">> = {
  YES_NO: "yesNo",
  SINGLE_CHOICE: "choice",
  MULTIPLE_CHOICE: "choice",
  NUMERIC: "bands",
  PERCENTAGE: "bands",
};
