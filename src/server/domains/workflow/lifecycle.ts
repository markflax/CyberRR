import type { LifecycleStatus } from "@/generated/prisma/enums";

/**
 * Default risk lifecycle, version "default-v2".
 *
 * Phase 1 defines the workflow in code and records the version in audit events.
 * A configurable workflow engine with stored definitions is planned for Phase 2.
 *
 * v2 adds Treatment In Progress → Monitoring, for a risk whose treatments were all cancelled
 * (nothing is left to validate). Audit events written under v1 keep the "default-v1" label.
 */
export const WORKFLOW_VERSION = "default-v2";

export const LIFECYCLE_ORDER: LifecycleStatus[] = [
  "DRAFT",
  "IDENTIFIED",
  "TRIAGE",
  "ASSESSMENT",
  "REVIEW",
  "TREATMENT_PLANNING",
  "APPROVAL",
  "TREATMENT_IN_PROGRESS",
  "VALIDATION",
  "MONITORING",
  "CLOSED",
];

const TRANSITIONS: Record<LifecycleStatus, LifecycleStatus[]> = {
  DRAFT: ["IDENTIFIED"],
  IDENTIFIED: ["TRIAGE", "ASSESSMENT"],
  TRIAGE: ["ASSESSMENT"],
  ASSESSMENT: ["REVIEW", "APPROVAL"],
  REVIEW: ["TREATMENT_PLANNING", "ASSESSMENT"],
  TREATMENT_PLANNING: ["APPROVAL", "ASSESSMENT"],
  // Approved goes forward; returned goes back to assessment.
  APPROVAL: ["TREATMENT_IN_PROGRESS", "MONITORING", "ASSESSMENT"],
  // Reassessment is always possible from an active post-approval state.
  TREATMENT_IN_PROGRESS: ["VALIDATION", "MONITORING", "ASSESSMENT"],
  VALIDATION: ["MONITORING", "TREATMENT_IN_PROGRESS", "ASSESSMENT"],
  MONITORING: ["ASSESSMENT", "CLOSED"],
  // Reopening returns a closed risk to assessment; closed risks are never deleted.
  CLOSED: ["ASSESSMENT"],
};

export function allowedTransitions(from: LifecycleStatus): LifecycleStatus[] {
  return TRANSITIONS[from];
}

export function canTransition(from: LifecycleStatus, to: LifecycleStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export interface TransitionFacts {
  hasOwner: boolean;
}

/** Returns the reason a transition is not permitted, or null when it is. */
export function transitionBlocker(from: LifecycleStatus, to: LifecycleStatus, facts: TransitionFacts): string | null {
  if (!canTransition(from, to)) {
    return `A risk cannot move from ${label(from)} to ${label(to)} under workflow ${WORKFLOW_VERSION}.`;
  }
  if (to !== "DRAFT" && !facts.hasOwner) {
    return "An accountable business risk owner must be assigned before the risk leaves Draft.";
  }
  return null;
}

/** States from which a new assessment may be started. */
export const ASSESSABLE_STATES: LifecycleStatus[] = [
  "IDENTIFIED",
  "TRIAGE",
  "ASSESSMENT",
  "TREATMENT_IN_PROGRESS",
  "VALIDATION",
  "MONITORING",
];

export function label(status: string): string {
  return status
    .toLowerCase()
    .split("_")
    .map((w) => (w === "in" ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}
