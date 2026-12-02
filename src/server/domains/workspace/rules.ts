import type { AssessmentStatus } from "@/generated/prisma/enums";

/**
 * My Workspace rules. Pure, so they are unit tested without a database.
 * The workspace only groups and labels what the domain services return; it adds no access.
 */

/** A treatment due within this many days (and not yet past due) is shown as due soon. */
export const DUE_SOON_DAYS = 14;

export type DueState = "OVERDUE" | "DUE_SOON" | "LATER";

const DAY_MS = 86_400_000;

/** Both dates are calendar days at midnight UTC. A treatment is overdue the day after its due date, matching the register's overdue filter. */
export function dueState(dueDate: Date, today: Date): DueState {
  const days = Math.round((dueDate.getTime() - today.getTime()) / DAY_MS);
  if (days < 0) return "OVERDUE";
  return days <= DUE_SOON_DAYS ? "DUE_SOON" : "LATER";
}

export function daysUntil(dueDate: Date, today: Date): number {
  return Math.round((dueDate.getTime() - today.getTime()) / DAY_MS);
}

export type PartyRole = "Accountable owner" | "Executive sponsor" | "Risk manager";

/** How the person is named on a risk, in the order the register lists accountability. */
export function partyRolesOn(
  userId: string,
  risk: { ownerId: string | null; executiveSponsorId: string | null; securityRiskManagerId: string | null },
): PartyRole[] {
  const roles: PartyRole[] = [];
  if (risk.ownerId === userId) roles.push("Accountable owner");
  if (risk.executiveSponsorId === userId) roles.push("Executive sponsor");
  if (risk.securityRiskManagerId === userId) roles.push("Risk manager");
  return roles;
}

export type AssessmentGroup = "IN_PROGRESS" | "AWAITING_APPROVAL" | "RETURNED";

/** Where an assessment of mine stands. Approved and superseded assessments are history, not work. */
export function assessmentGroup(status: AssessmentStatus): AssessmentGroup | null {
  switch (status) {
    case "DRAFT":
      return "IN_PROGRESS";
    case "SUBMITTED":
      return "AWAITING_APPROVAL";
    case "REJECTED":
      return "RETURNED";
    default:
      return null;
  }
}
