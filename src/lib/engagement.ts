import type { AssessmentType, EngagementAssessmentStatus } from "@/generated/prisma/enums";
import { ASSESSMENT_TYPE_LABEL } from "@/lib/template";

export const ENGAGEMENT_STATUS_LABEL: Record<EngagementAssessmentStatus, string> = {
  DRAFT: "Draft",
  ASSIGNED: "Assigned",
  IN_PROGRESS: "In progress",
  SUBMITTED: "Submitted",
  UNDER_REVIEW: "Under review",
  APPROVED: "Approved",
  REMEDIATION_REQUIRED: "Remediation required",
  CLOSED: "Closed",
  REASSESSMENT_DUE: "Reassessment due",
};

/** Control Assessments blade preset: security-architecture starter templates (control traceability). */
export const CONTROL_ASSESSMENT_TYPE: AssessmentType = "SECURITY_ARCHITECTURE";

export const ENGAGEMENT_PRESETS = {
  all: {} as const,
  history: { history: true as const },
  controlAssessments: { assessmentType: CONTROL_ASSESSMENT_TYPE },
  mine: { mine: true as const },
  assignee: { assignee: true as const },
} as const;

export function assessmentTypeLabel(type: AssessmentType): string {
  return ASSESSMENT_TYPE_LABEL[type] ?? type;
}