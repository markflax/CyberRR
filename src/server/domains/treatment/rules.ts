import type { LifecycleStatus, TreatmentStatus } from "@/generated/prisma/enums";

/**
 * Treatment progress rules. Pure, so they are unit tested and so the interface offers
 * exactly the actions the server will accept.
 *
 * Principles:
 * - Completion is self-reported and is not trusted until someone else validates it.
 * - The person doing the work cannot move their own deadline, cancel the work or validate it.
 * - Completing or validating a treatment never changes the risk rating. Only a new approved
 *   assessment does.
 */

export const TREATMENT_ACTIONS = ["START", "COMPLETE", "VALIDATE", "REJECT_COMPLETION", "CANCEL", "CHANGE_DUE_DATE"] as const;
export type TreatmentAction = (typeof TREATMENT_ACTIONS)[number];

const FROM: Record<TreatmentAction, TreatmentStatus[]> = {
  START: ["PLANNED"],
  COMPLETE: ["PLANNED", "IN_PROGRESS"],
  VALIDATE: ["COMPLETED_SELF_REPORTED"],
  REJECT_COMPLETION: ["COMPLETED_SELF_REPORTED"],
  CANCEL: ["PLANNED", "IN_PROGRESS"],
  CHANGE_DUE_DATE: ["PLANNED", "IN_PROGRESS"],
};

const TO: Record<Exclude<TreatmentAction, "CHANGE_DUE_DATE">, TreatmentStatus> = {
  START: "IN_PROGRESS",
  COMPLETE: "COMPLETED_SELF_REPORTED",
  VALIDATE: "VALIDATED",
  REJECT_COMPLETION: "IN_PROGRESS",
  CANCEL: "CANCELLED",
};

export function nextStatus(action: TreatmentAction, current: TreatmentStatus): TreatmentStatus {
  return action === "CHANGE_DUE_DATE" ? current : TO[action];
}

export const OPEN_TREATMENT_STATUSES: TreatmentStatus[] = ["PLANNED", "IN_PROGRESS"];

export interface TreatmentActionFacts {
  status: TreatmentStatus;
  /** The risk is closed or archived. */
  riskLocked: boolean;
  isTreatmentOwner: boolean;
  /** The caller reported this treatment complete. */
  isCompleter: boolean;
  /** The caller may edit the risk (risk management authority, or a named party with edit rights). */
  canEditRisk: boolean;
  /** The caller holds review authority over the risk. */
  canReviewRisk: boolean;
}

/** Why the caller may not take this action now, or null when they may. */
export function treatmentActionBlocker(action: TreatmentAction, f: TreatmentActionFacts): string | null {
  if (f.riskLocked) return "This risk is closed or archived; its treatments can no longer be changed.";
  if (!FROM[action].includes(f.status)) return "This action is not available in the treatment's current status.";
  switch (action) {
    case "START":
    case "COMPLETE":
      return f.isTreatmentOwner || f.canEditRisk ? null : "Only the treatment owner or someone who can edit the risk can update progress.";
    case "CHANGE_DUE_DATE":
    case "CANCEL":
      if (!f.canEditRisk) return "Changing the due date or cancelling a treatment requires authority to edit the risk.";
      if (f.isTreatmentOwner) return "Segregation of duties: the treatment owner cannot move their own deadline or cancel their own treatment.";
      return null;
    case "VALIDATE":
    case "REJECT_COMPLETION":
      if (!f.canReviewRisk) return "Validating a completed treatment requires review authority.";
      if (f.isTreatmentOwner) return "Segregation of duties: the treatment owner cannot validate their own work.";
      if (f.isCompleter) return "Segregation of duties: you reported this treatment complete.";
      return null;
  }
}

export function allowedTreatmentActions(f: TreatmentActionFacts): TreatmentAction[] {
  return TREATMENT_ACTIONS.filter((a) => treatmentActionBlocker(a, f) === null);
}

/**
 * The lifecycle state a risk under treatment should be in, given all of its treatments:
 * work still open → Treatment In Progress; otherwise completion awaiting validation →
 * Validation; otherwise → Monitoring.
 * Applies only while the risk is in Treatment In Progress or Validation; returns null otherwise.
 */
export function lifecycleForTreatments(current: LifecycleStatus, statuses: TreatmentStatus[]): LifecycleStatus | null {
  if (current !== "TREATMENT_IN_PROGRESS" && current !== "VALIDATION") return null;
  const target: LifecycleStatus = statuses.some((s) => OPEN_TREATMENT_STATUSES.includes(s))
    ? "TREATMENT_IN_PROGRESS"
    : statuses.includes("COMPLETED_SELF_REPORTED")
      ? "VALIDATION"
      : "MONITORING";
  return target === current ? null : target;
}
