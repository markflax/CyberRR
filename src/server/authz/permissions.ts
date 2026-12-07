import type { Classification, RoleKey } from "@/generated/prisma/enums";
import { CONTROL_GRANTS } from "./grants/control";
import { EVIDENCE_GRANTS } from "./grants/evidence";
import { EXCEPTION_GRANTS } from "./grants/exception";
import { FINDING_GRANTS } from "./grants/finding";
import { FRAMEWORK_GRANTS } from "./grants/framework";
import { INVENTORY_GRANTS } from "./grants/inventory";
import { PLATFORM_GRANTS } from "./grants/platform";
import { POLICY_GRANTS } from "./grants/policy";
import { RISK_GRANTS } from "./grants/risk";
import { SOA_GRANTS } from "./grants/soa";
import { ENGAGEMENT_GRANTS } from "./grants/engagement";
import { QUANT_GRANTS } from "./grants/quant";
import { TEMPLATE_GRANTS } from "./grants/template";
import { VENDOR_GRANTS } from "./grants/vendor";
import { VENDOR_PORTAL_GRANTS } from "./grants/vendor-portal";
import { AUDIT_ENGAGEMENT_GRANTS } from "./grants/audit-engagement";
import { AUDITOR_PORTAL_GRANTS } from "./grants/auditor-portal";
import { INTELLIGENCE_GRANTS } from "./grants/intelligence";

/**
 * Authorization policy: one table, composed from per-domain files in `grants/` and exhaustively
 * unit tested.
 *
 * Each role grants a permission with a scope:
 *   "any"   on any record in the user's organization that their clearance allows them to see
 *   "party" only on records where the user is a named party (owner, sponsor, risk manager,
 *           assigned assessor or creator; for exceptions, the requester, the named owners
 *           and the assessor; for assets, the business and technical owners and the creator;
 *           for business processes, the process owner and the creator; for evidence, the person
 *           who uploaded it and its named owner; for policy documents, the owner and the creator;
 *           for findings, the owner and the creator)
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
  "risk.comment",
  "control.view",
  "control.manage",
  "control.classify",
  "control.export",
  "control.planTests",
  "control.test",
  "control.reviewTest",
  "control.classifyDeficiency",
  "framework.view",
  "framework.import",
  "framework.manage",
  "framework.map",
  "framework.approveMapping",
  "framework.export",
  "soa.view",
  "soa.prepare",
  "soa.approve",
  "soa.export",
  "template.view",
  "template.manage",
  "template.approve",
  "template.export",
  "engagement.view",
  "engagement.manage",
  "engagement.respond",
  "engagement.approve",
  "engagement.export",
  "quant.view",
  "quant.manage",
  "quant.approve",
  "quant.export",
  "finding.view",
  "finding.create",
  "finding.manage",
  "finding.export",
  "remediation.manage",
  "remediation.validate",
  "audit.view",
  "methodology.edit",
  "methodology.approve",
  "snapshot.capture",
  "snapshot.view",
  "reporting.snapshot.capture",
  "reporting.snapshot.view",
  "reporting.board.view",
  "reporting.board.prepare",
  "reporting.board.approve",
  "reporting.template.view",
  "reporting.template.manage",
  "intelligence.alert.view",
  "intelligence.alert.acknowledge",
  "intelligence.alert.manage",
  "config.manage",
  "integration.manage",
  "integration.view",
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
  "inventory.view",
  "inventory.manage",
  "inventory.import",
  "inventory.export",
  "inventory.comment",
  "vendor.view",
  "vendor.manage",
  "vendor.tier",
  "vendor.export",
  "vendor.comment",
  "vendorPortal.view",
  "vendorPortal.respond",
  "vendorPortal.upload",
  "audit.engagement.view",
  "audit.engagement.manage",
  "audit.engagement.grant",
  "auditorPortal.view",
  "evidence.view",
  "evidence.manage",
  "evidence.review",
  "evidence.export",
  "policy.view",
  "policy.manage",
  "policy.approve",
  "policy.export",
  "workflow.manage",
  "workflow.approve",
  "job.view",
] as const;

export type Permission = (typeof PERMISSIONS)[number];
export type Scope = "any" | "party";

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
  CONTROL_TESTER: "CONFIDENTIAL",
  VENDOR_MANAGER: "INTERNAL",
  PROCUREMENT: "INTERNAL",
  PRIVACY_OFFICER: "CONFIDENTIAL",
  EXTERNAL_AUDITOR: "PUBLIC",
  VENDOR_RESPONDENT: "PUBLIC",
};

/**
 * Grants are kept per domain in `grants/` and composed here into the one table. A new module adds
 * a file of its own. The external auditor holds portal-only grants (G30); the vendor respondent
 * holds portal-only grants (G26), with scope enforced in each portal domain.
 */
export const EXTERNAL_ROLES: readonly RoleKey[] = ["EXTERNAL_AUDITOR", "VENDOR_RESPONDENT"];

const DOMAIN_GRANTS = [RISK_GRANTS, EXCEPTION_GRANTS, INVENTORY_GRANTS, VENDOR_GRANTS, VENDOR_PORTAL_GRANTS, AUDIT_ENGAGEMENT_GRANTS, AUDITOR_PORTAL_GRANTS, EVIDENCE_GRANTS, POLICY_GRANTS, CONTROL_GRANTS, FRAMEWORK_GRANTS, SOA_GRANTS, TEMPLATE_GRANTS, ENGAGEMENT_GRANTS, QUANT_GRANTS, FINDING_GRANTS, INTELLIGENCE_GRANTS, PLATFORM_GRANTS] as const;

export const ROLE_GRANTS: Record<RoleKey, Partial<Record<Permission, Scope>>> = Object.fromEntries(
  (Object.keys(ROLE_CLEARANCE) as RoleKey[]).map((role) => [role, Object.assign({}, ...DOMAIN_GRANTS.map((domain) => domain[role] ?? {}))]),
) as Record<RoleKey, Partial<Record<Permission, Scope>>>;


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
