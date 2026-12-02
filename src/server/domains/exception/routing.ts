import type { AppetiteStatus, ExceptionApprovalStepKind, RiskRating, RoleKey } from "@/generated/prisma/enums";
import type { ExceptionPolicy } from "./policy";

/**
 * Approval routing for a submitted exception version. Pure.
 *
 *   sequence 1  SECURITY_CONCURRENCE  security concurrence roles
 *   sequence 2  RISK_ACCEPTANCE       the named accountable risk owner
 *               TIER_APPROVAL         when the residual rating or appetite status requires it
 *
 * Steps with the same sequence run in parallel. When the accountable risk owner is also the
 * requester or submitter, they cannot accept their own request: the acceptance step goes to the
 * tier's roles (or the fallback roles when no tier applies) and no separate tier step is added.
 */

export interface RoutingFacts {
  residualRating: RiskRating | null;
  appetiteStatus: AppetiteStatus;
  riskOwnerId: string;
  requesterId: string;
  submittedById: string;
}

export interface PlannedStep {
  kind: ExceptionApprovalStepKind;
  sequence: number;
  eligibleRoles: RoleKey[];
  namedApproverId: string | null;
}

/** Roles that must also accept, given the current residual rating and appetite status, or null when none. */
export function tierRoles(policy: ExceptionPolicy, rating: RiskRating | null, appetite: AppetiteStatus): RoleKey[] | null {
  const sets: RoleKey[][] = [];
  const t = policy.tierApproverRoles;
  if (appetite === "OUTSIDE_TOLERANCE" && t.OUTSIDE_TOLERANCE) sets.push(t.OUTSIDE_TOLERANCE);
  if (rating === "CRITICAL" && t.CRITICAL) sets.push(t.CRITICAL);
  else if (rating === "HIGH" && t.HIGH) sets.push(t.HIGH);
  if (sets.length === 0) return null;
  // Where two rules apply, only roles satisfying both qualify; if they share none, the first (tolerance) rule wins.
  const both = sets.reduce((acc, s) => acc.filter((r) => s.includes(r)));
  return both.length > 0 ? both : (sets[0] ?? null);
}

export function routeApprovals(policy: ExceptionPolicy, facts: RoutingFacts): PlannedStep[] {
  const tier = tierRoles(policy, facts.residualRating, facts.appetiteStatus);
  const steps: PlannedStep[] = [
    { kind: "SECURITY_CONCURRENCE", sequence: 1, eligibleRoles: [...policy.securityConcurrenceRoles], namedApproverId: null },
  ];
  const ownerConflicted = facts.riskOwnerId === facts.requesterId || facts.riskOwnerId === facts.submittedById;
  if (ownerConflicted) {
    steps.push({ kind: "RISK_ACCEPTANCE", sequence: 2, eligibleRoles: [...(tier ?? policy.riskAcceptanceFallbackRoles)], namedApproverId: null });
    return steps;
  }
  steps.push({ kind: "RISK_ACCEPTANCE", sequence: 2, eligibleRoles: [], namedApproverId: facts.riskOwnerId });
  if (tier) steps.push({ kind: "TIER_APPROVAL", sequence: 2, eligibleRoles: [...tier], namedApproverId: null });
  return steps;
}

export const STEP_LABEL: Record<ExceptionApprovalStepKind, string> = {
  SECURITY_CONCURRENCE: "Security concurrence",
  RISK_ACCEPTANCE: "Business risk acceptance",
  TIER_APPROVAL: "Tier approval",
};
