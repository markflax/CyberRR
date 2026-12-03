import type { RemediationStatus } from "@/generated/prisma/enums";

/**
 * Remediation action rules (G11). Pure, so they are unit tested and so the interface offers
 * exactly the actions the server will accept. They generalize the treatment rules:
 *
 * - Completion is self-reported and is not trusted until someone else validates it.
 * - The owner of an action cannot move its deadline, cancel it or validate it.
 * - An action cannot be reported complete while an action it depends on is unfinished.
 * - Dependencies never form a cycle.
 * - Cost and risk reduction are estimates; nothing here reads them.
 */

export const REMEDIATION_ACTIONS = ["START", "COMPLETE", "VALIDATE", "REJECT_COMPLETION", "CANCEL", "CHANGE_DUE_DATE"] as const;
export type RemediationProgressAction = (typeof REMEDIATION_ACTIONS)[number];

const FROM: Record<RemediationProgressAction, readonly RemediationStatus[]> = {
  START: ["PLANNED"],
  COMPLETE: ["PLANNED", "IN_PROGRESS"],
  VALIDATE: ["COMPLETED_SELF_REPORTED"],
  REJECT_COMPLETION: ["COMPLETED_SELF_REPORTED"],
  CANCEL: ["PLANNED", "IN_PROGRESS"],
  CHANGE_DUE_DATE: ["PLANNED", "IN_PROGRESS"],
};

const TO: Record<Exclude<RemediationProgressAction, "CHANGE_DUE_DATE">, RemediationStatus> = {
  START: "IN_PROGRESS",
  COMPLETE: "COMPLETED_SELF_REPORTED",
  VALIDATE: "VALIDATED",
  REJECT_COMPLETION: "IN_PROGRESS",
  CANCEL: "CANCELLED",
};

/** Every status change the rules allow, which the database trigger also enforces. */
export const REMEDIATION_TRANSITIONS: Readonly<Record<RemediationStatus, readonly RemediationStatus[]>> = {
  PLANNED: ["IN_PROGRESS", "COMPLETED_SELF_REPORTED", "CANCELLED"],
  IN_PROGRESS: ["COMPLETED_SELF_REPORTED", "CANCELLED"],
  COMPLETED_SELF_REPORTED: ["VALIDATED", "IN_PROGRESS"],
  VALIDATED: [],
  CANCELLED: [],
};

export function remediationTransitionAllowed(from: RemediationStatus, to: RemediationStatus): boolean {
  return REMEDIATION_TRANSITIONS[from].includes(to);
}

export function nextRemediationStatus(action: RemediationProgressAction, current: RemediationStatus): RemediationStatus {
  return action === "CHANGE_DUE_DATE" ? current : TO[action];
}

/** Work not yet finished: still to do, or reported but not validated. */
export const UNFINISHED_REMEDIATION: readonly RemediationStatus[] = ["PLANNED", "IN_PROGRESS", "COMPLETED_SELF_REPORTED"];
/** Statuses in which a prerequisite no longer holds up the actions that depend on it. */
export const SETTLED_REMEDIATION: readonly RemediationStatus[] = ["VALIDATED", "CANCELLED"];

export interface RemediationActionFacts {
  status: RemediationStatus;
  /** The parent finding is closed, so its actions can no longer change. */
  parentLocked: boolean;
  isOwner: boolean;
  /** The caller reported this action complete. */
  isCompleter: boolean;
  /** The caller holds `remediation.manage` and can see the parent record. */
  canManage: boolean;
  /** The caller holds `remediation.validate` and can see the parent record. */
  canValidate: boolean;
  /** Identifiers of prerequisites that are neither validated nor cancelled. */
  unsettledPrerequisites: readonly string[];
}

/** Why the caller may not take this action now, or null when they may. */
export function remediationActionBlocker(action: RemediationProgressAction, f: RemediationActionFacts): string | null {
  if (f.parentLocked) return "The finding is closed; reopen it before changing its remediation actions.";
  if (!FROM[action].includes(f.status)) return "This action is not available in the remediation action's current status.";
  switch (action) {
    case "START":
      return f.isOwner || f.canManage ? null : "Only the action owner or a remediation manager can update progress.";
    case "COMPLETE":
      if (!f.isOwner && !f.canManage) return "Only the action owner or a remediation manager can report completion.";
      if (f.unsettledPrerequisites.length > 0) return `This action depends on ${f.unsettledPrerequisites.join(", ")}, which must be validated or cancelled first.`;
      return null;
    case "CHANGE_DUE_DATE":
    case "CANCEL":
      if (!f.canManage) return "Changing the due date or cancelling a remediation action requires remediation management authority.";
      if (f.isOwner) return "Segregation of duties: the action owner cannot move their own deadline or cancel their own action.";
      return null;
    case "VALIDATE":
    case "REJECT_COMPLETION":
      if (!f.canValidate) return "Validating a completed remediation action requires validation authority.";
      if (f.isOwner) return "Segregation of duties: the action owner cannot validate their own work.";
      if (f.isCompleter) return "Segregation of duties: you reported this action complete.";
      return null;
  }
}

export function allowedRemediationActions(f: RemediationActionFacts): RemediationProgressAction[] {
  return REMEDIATION_ACTIONS.filter((a) => remediationActionBlocker(a, f) === null);
}

// ───────────────────────────── Due dates ─────────────────────────────

/** Why a first due date is refused, or null. Calendar days are compared in UTC. */
export function initialDueDateBlocker(due: Date, today: Date): string | null {
  return due < today ? "The due date cannot be in the past." : null;
}

/** Why a new due date is refused, or null. The original due date is never changed; only the current one moves. */
export function dueDateChangeBlocker(newDue: Date, currentDue: Date, today: Date): string | null {
  if (newDue.getTime() === currentDue.getTime()) return "The new due date is the same as the current one.";
  if (newDue <= today) return "The new due date must be in the future.";
  return null;
}

/** Overdue: unfinished work whose current due date is before today. Reported completion is not overdue. */
export function isRemediationOverdue(status: RemediationStatus, currentDueDate: Date, today: Date): boolean {
  return (status === "PLANNED" || status === "IN_PROGRESS") && currentDueDate < today;
}

/** Days between the original and the current due date; positive when the action has slipped. */
export function slippageDays(originalDueDate: Date, currentDueDate: Date): number {
  return Math.round((currentDueDate.getTime() - originalDueDate.getTime()) / 86_400_000);
}

// ───────────────────────────── Dependencies ─────────────────────────────

export interface DependencyEdge {
  actionId: string;
  dependsOnId: string;
}

/**
 * Whether adding "`actionId` depends on `dependsOnId`" would close a cycle: true when the action is
 * the prerequisite itself, or when the prerequisite already depends, directly or through others,
 * on the action.
 */
export function wouldCreateCycle(edges: readonly DependencyEdge[], actionId: string, dependsOnId: string): boolean {
  if (actionId === dependsOnId) return true;
  const prerequisitesOf = new Map<string, string[]>();
  for (const e of edges) prerequisitesOf.set(e.actionId, [...(prerequisitesOf.get(e.actionId) ?? []), e.dependsOnId]);
  const seen = new Set<string>();
  const stack = [dependsOnId];
  while (stack.length > 0) {
    const current = stack.pop() as string;
    if (current === actionId) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    stack.push(...(prerequisitesOf.get(current) ?? []));
  }
  return false;
}

/** Why a dependency cannot be added, or null. */
export function dependencyBlocker(
  edges: readonly DependencyEdge[],
  action: { id: string; status: RemediationStatus },
  prerequisite: { id: string; status: RemediationStatus },
): string | null {
  if (action.id === prerequisite.id) return "An action cannot depend on itself.";
  if (!UNFINISHED_REMEDIATION.includes(action.status) || action.status === "COMPLETED_SELF_REPORTED") {
    return "Dependencies can be added only to planned or in-progress actions.";
  }
  if (prerequisite.status === "CANCELLED") return "A cancelled action cannot be a prerequisite.";
  if (edges.some((e) => e.actionId === action.id && e.dependsOnId === prerequisite.id)) return "This dependency already exists.";
  if (wouldCreateCycle(edges, action.id, prerequisite.id)) return "That dependency would form a cycle.";
  return null;
}
