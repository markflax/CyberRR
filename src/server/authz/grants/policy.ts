import type { RoleKey } from "@/generated/prisma/enums";
import type { Permission } from "../permissions";
import type { Grants } from "./types";

type PolicyPermission = Extract<Permission, `policy.${string}` | `workflow.${string}`>;

const VIEW: Grants<PolicyPermission> = { "policy.view": "any" };

/**
 * `policy.*`: the Policy Library, and `workflow.*`: the approval definitions that route it.
 *
 * - `policy.view` opens the library. What it lists is still limited to documents within the
 *   caller's clearance, or that the caller owns or created.
 * - `policy.manage` creates documents, edits drafts, submits, withdraws and publishes: on any
 *   document for the risk office and compliance, on documents they own or created for practitioners.
 * - `policy.approve` lets a role be routed a policy approval step; the role itself must also be the
 *   one the step names. These roles are the choices for a version's approval authority. The
 *   approver is never the submitter, the last author or the owner; that is enforced per record.
 * - `policy.export` exports the library register, with the same filter as the list.
 * - `workflow.manage` proposes a new approval definition; `workflow.approve` activates or rejects
 *   one. The approver is never the proposer.
 */
export const POLICY_GRANTS: Partial<Record<RoleKey, Grants<PolicyPermission>>> = {
  SYSTEM_ADMINISTRATOR: VIEW,
  CISO: {
    "policy.view": "any",
    "policy.manage": "any",
    "policy.approve": "any",
    "policy.export": "any",
    "workflow.manage": "any",
    "workflow.approve": "any",
  },
  CYBER_RISK_MANAGER: {
    "policy.view": "any",
    "policy.manage": "any",
    "policy.approve": "any",
    "policy.export": "any",
    "workflow.manage": "any",
  },
  SECURITY_ANALYST: { "policy.view": "any", "policy.manage": "party" },
  BUSINESS_RISK_OWNER: { "policy.view": "any", "policy.manage": "party" },
  CONTROL_OWNER: { "policy.view": "any", "policy.manage": "party" },
  TREATMENT_OWNER: VIEW,
  RISK_ASSESSOR: VIEW,
  RISK_APPROVER: { "policy.view": "any", "policy.approve": "any" },
  INTERNAL_AUDITOR: { "policy.view": "any", "policy.export": "any" },
  COMPLIANCE_MANAGER: {
    "policy.view": "any",
    "policy.manage": "any",
    "policy.approve": "any",
    "policy.export": "any",
    "workflow.manage": "any",
  },
  LEGAL_REVIEWER: VIEW,
  FINANCE_REVIEWER: VIEW,
  EXECUTIVE: { "policy.view": "any", "policy.approve": "any" },
  BOARD_VIEWER: VIEW,
  READ_ONLY_USER: VIEW,
  CONTROL_TESTER: VIEW,
  VENDOR_MANAGER: VIEW,
  PROCUREMENT: VIEW,
  PRIVACY_OFFICER: VIEW,
};
