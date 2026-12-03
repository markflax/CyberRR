import type { Classification, RoleKey } from "@/generated/prisma/enums";

/**
 * Authorization policy: a flat, exhaustively unit-tested table.
 *
 * Each role grants a permission with a scope:
 *   "any"   on any record in the user's organization that their clearance allows them to see
 *   "party" only on records where the user is a named party (owner, sponsor, risk manager,
 *           assigned assessor or creator; for exceptions, the requester, the named owners
 *           and the assessor)
 *
 * Deliberate separations:
 * - System Administrator configures the platform but cannot assess or approve risk.
 * - The CISO can approve but is not made owner of risks by default.
 * - Approval additionally enforces segregation of duties per record (see authorize.ts).
 */
export const PERMISSIONS = [
  "dashboard.view",
  "risk.view",
  "risk.create",
  "risk.import",
  "risk.edit",
  "risk.assignOwner",
  "risk.assess",
  "risk.review",
  "risk.approve",
  "risk.accept",
  "risk.escalate",
  "risk.close",
  "risk.reopen",
  "risk.export",
  "control.manage",
  "audit.view",
  "methodology.edit",
  "methodology.approve",
  "snapshot.capture",
  "snapshot.view",
  "config.manage",
  "integration.manage",
  "user.manage",
  "exception.view",
  "exception.create",
  "exception.edit",
  "exception.assess",
  "exception.securityReview",
  "exception.accept",
  "exception.export",
  "exception.suspend",
  "exception.revoke",
  "exception.validateClosure",
  "exception.review",
  "exception.evidenceManage",
  "exception.comment",
] as const;

export type Permission = (typeof PERMISSIONS)[number];
export type Scope = "any" | "party";
type Grants = Partial<Record<Permission, Scope>>;

const VIEW: Grants = { "dashboard.view": "any", "risk.view": "any", "exception.view": "any" };

export const ROLE_GRANTS: Record<RoleKey, Grants> = {
  SYSTEM_ADMINISTRATOR: {
    ...VIEW,
    "risk.export": "any",
    "exception.export": "any",
    "audit.view": "any",
    "config.manage": "any",
    "integration.manage": "any",
    "user.manage": "any",
  },
  CISO: {
    ...VIEW,
    "risk.create": "any",
    "risk.import": "any",
    "risk.edit": "any",
    "risk.assignOwner": "any",
    "risk.assess": "any",
    "risk.review": "any",
    "risk.approve": "any",
    "risk.escalate": "any",
    "risk.close": "any",
    "risk.reopen": "any",
    "risk.export": "any",
    "control.manage": "any",
    "audit.view": "any",
    "methodology.edit": "any",
    "methodology.approve": "any",
    "snapshot.capture": "any",
    "snapshot.view": "any",
    "exception.create": "any",
    "exception.edit": "any",
    "exception.assess": "any",
    "exception.securityReview": "any",
    "exception.accept": "any",
    "exception.export": "any",
    "exception.suspend": "any",
    "exception.revoke": "any",
    "exception.validateClosure": "any",
    "exception.review": "any",
    "exception.evidenceManage": "any",
    "exception.comment": "any",
  },
  CYBER_RISK_MANAGER: {
    ...VIEW,
    "risk.create": "any",
    "risk.import": "any",
    "risk.edit": "any",
    "risk.assignOwner": "any",
    "risk.assess": "any",
    "risk.review": "any",
    "risk.escalate": "any",
    "risk.reopen": "any",
    "risk.export": "any",
    "control.manage": "any",
    "audit.view": "any",
    "methodology.edit": "any",
    "snapshot.capture": "any",
    "snapshot.view": "any",
    "exception.create": "any",
    "exception.edit": "any",
    "exception.assess": "any",
    "exception.securityReview": "any",
    "exception.export": "any",
    "exception.suspend": "any",
    "exception.validateClosure": "any",
    "exception.review": "any",
    "exception.evidenceManage": "any",
    "exception.comment": "any",
  },
  SECURITY_ANALYST: {
    ...VIEW,
    "risk.create": "any",
    "risk.edit": "party",
    "risk.assess": "party",
    "risk.export": "any",
    "exception.create": "any",
    "exception.edit": "party",
    "exception.assess": "party",
    "exception.export": "any",
    "exception.review": "party",
    "exception.comment": "party",
  },
  BUSINESS_RISK_OWNER: {
    ...VIEW,
    "risk.create": "any",
    "risk.edit": "party",
    "risk.assess": "party",
    "risk.accept": "party",
    "risk.escalate": "party",
    "risk.export": "any",
    "exception.create": "any",
    "exception.edit": "party",
    "exception.assess": "party",
    "exception.accept": "party",
    "exception.export": "any",
    "exception.review": "party",
    "exception.comment": "party",
  },
  CONTROL_OWNER: { ...VIEW, "control.manage": "any", "exception.create": "any", "exception.edit": "party", "exception.review": "party", "exception.comment": "party" },
  TREATMENT_OWNER: { ...VIEW, "exception.create": "any", "exception.edit": "party", "exception.comment": "party" },
  RISK_ASSESSOR: {
    ...VIEW,
    "risk.create": "any",
    "risk.assess": "any",
    "risk.export": "any",
    "exception.create": "any",
    "exception.edit": "party",
    "exception.assess": "any",
    "exception.export": "any",
    "exception.comment": "party",
  },
  RISK_APPROVER: {
    ...VIEW,
    "risk.review": "any",
    "risk.approve": "any",
    "risk.export": "any",
    "audit.view": "any",
    "exception.accept": "any",
    "exception.export": "any",
    "exception.comment": "any",
  },
  INTERNAL_AUDITOR: { ...VIEW, "risk.export": "any", "exception.export": "any", "audit.view": "any" },
  COMPLIANCE_MANAGER: { ...VIEW, "risk.export": "any", "exception.export": "any", "audit.view": "any" },
  LEGAL_REVIEWER: { ...VIEW },
  FINANCE_REVIEWER: { ...VIEW },
  EXECUTIVE: { ...VIEW, "risk.export": "any", "exception.export": "any" },
  BOARD_VIEWER: { ...VIEW },
  READ_ONLY_USER: { ...VIEW },
};

const CLASSIFICATION_RANK: Record<Classification, number> = {
  PUBLIC: 0,
  INTERNAL: 1,
  CONFIDENTIAL: 2,
  RESTRICTED: 3,
};

/** Highest confidentiality classification each role may see without being a named party. */
export const ROLE_CLEARANCE: Record<RoleKey, Classification> = {
  SYSTEM_ADMINISTRATOR: "CONFIDENTIAL",
  CISO: "RESTRICTED",
  CYBER_RISK_MANAGER: "RESTRICTED",
  SECURITY_ANALYST: "CONFIDENTIAL",
  BUSINESS_RISK_OWNER: "CONFIDENTIAL",
  CONTROL_OWNER: "CONFIDENTIAL",
  TREATMENT_OWNER: "CONFIDENTIAL",
  RISK_ASSESSOR: "CONFIDENTIAL",
  RISK_APPROVER: "RESTRICTED",
  INTERNAL_AUDITOR: "RESTRICTED",
  COMPLIANCE_MANAGER: "CONFIDENTIAL",
  LEGAL_REVIEWER: "RESTRICTED",
  FINANCE_REVIEWER: "CONFIDENTIAL",
  EXECUTIVE: "CONFIDENTIAL",
  BOARD_VIEWER: "INTERNAL",
  READ_ONLY_USER: "INTERNAL",
};

export function classificationRank(c: Classification): number {
  return CLASSIFICATION_RANK[c];
}

/** Classifications visible to a set of roles without a named-party relationship. */
export function visibleClassifications(roles: readonly RoleKey[]): Classification[] {
  const max = roles.reduce((m, r) => Math.max(m, CLASSIFICATION_RANK[ROLE_CLEARANCE[r]]), -1);
  return (Object.keys(CLASSIFICATION_RANK) as Classification[]).filter((c) => CLASSIFICATION_RANK[c] <= max);
}

/** Broadest scope with which any of the roles grants the permission, or null when none does. */
export function grantScope(roles: readonly RoleKey[], permission: Permission): Scope | null {
  let scope: Scope | null = null;
  for (const role of roles) {
    const s = ROLE_GRANTS[role][permission];
    if (s === "any") return "any";
    if (s === "party") scope = "party";
  }
  return scope;
}

/**
 * Roles allowed to decide an assessment approval.
 * Phase 1 policy (code-defined, to become configurable approval tiers in Phase 2):
 * a Critical residual rating or a residual score outside tolerance requires the CISO.
 */
export function requiredApproverRoles(input: {
  residualRating: string | null;
  appetiteStatus: string;
}): RoleKey[] {
  if (input.residualRating === "CRITICAL" || input.appetiteStatus === "OUTSIDE_TOLERANCE") return ["CISO"];
  return ["RISK_APPROVER", "CISO"];
}
