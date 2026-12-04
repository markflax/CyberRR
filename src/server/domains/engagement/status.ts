import type { EngagementAssessmentStatus } from "@/generated/prisma/enums";
import { todayUtc } from "@/server/validation";

export const IN_PROGRESS_STATUSES: readonly EngagementAssessmentStatus[] = [
  "DRAFT",
  "ASSIGNED",
  "IN_PROGRESS",
  "SUBMITTED",
  "UNDER_REVIEW",
  "REMEDIATION_REQUIRED",
  "REASSESSMENT_DUE",
];

export const COMPLETED_STATUSES: readonly EngagementAssessmentStatus[] = ["APPROVED", "CLOSED"];

export const OVERDUE_ELIGIBLE: readonly EngagementAssessmentStatus[] = [
  "ASSIGNED",
  "IN_PROGRESS",
  "SUBMITTED",
  "UNDER_REVIEW",
  "REMEDIATION_REQUIRED",
  "REASSESSMENT_DUE",
];

export const REASSESSMENT_SOON_DAYS = 30;

export function isEngagementOverdue(dueOn: Date | null, status: EngagementAssessmentStatus, today: Date): boolean {
  if (!dueOn || !OVERDUE_ELIGIBLE.includes(status)) return false;
  return todayUtc(dueOn) < todayUtc(today);
}

export function isUpcomingReassessment(
  nextReassessmentOn: Date | null,
  status: EngagementAssessmentStatus,
  today: Date,
): boolean {
  if (status === "REASSESSMENT_DUE") return true;
  if (!nextReassessmentOn || !COMPLETED_STATUSES.includes(status)) return false;
  const due = todayUtc(nextReassessmentOn);
  const t = todayUtc(today);
  if (due < t) return true;
  const soon = new Date(t);
  soon.setUTCDate(soon.getUTCDate() + REASSESSMENT_SOON_DAYS);
  return due <= soon;
}