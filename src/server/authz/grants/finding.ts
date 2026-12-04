import type { RoleKey } from "@/generated/prisma/enums";
import type { Permission } from "../permissions";
import type { Grants } from "./types";

type FindingPermission = Extract<Permission, `finding.${string}` | `remediation.${string}`>;

const VIEW: Grants<FindingPermission> = { "finding.view": "any" };

const REMEDIATION_LEAD: Grants<FindingPermission> = {
  "finding.view": "any",
  "finding.create": "any",
  "finding.manage": "any",
  "finding.export": "any",
  "finding.triage": "any",
  "remediation.manage": "any",
  "remediation.validate": "any",
};

/**
 * `finding.*` and `remediation.*`: the findings register and remediation actions (G11, ADR-032).
 *
 * - `finding.view` opens the findings and remediation registers. It is held by every role that
 *   holds `risk.view`; each finding is then checked for clearance, scope and named-party access,
 *   like a risk. A remediation action is visible with its parent finding or exception, and always
 *   to its owner.
 * - `finding.create` records a finding. `finding.manage` edits, links, closes and reopens one:
 *   "any" for the CISO, the cyber risk manager and the compliance manager, "party" (findings the
 *   person owns or created) for the security analyst and the risk assessor.
 * - `remediation.manage` adds remediation actions, changes their due dates, cancels them and
 *   manages dependencies. The owner of an action reports progress and completion without it.
 * - `remediation.validate` validates or rejects a reported completion, never one the same person
 *   owns or reported (service and check constraint).
 * - `finding.export` exports both registers.
 * - `finding.triage` (G16, ADR-037) accepts, merges or dismisses a finding an assessment's finding
 *   rules proposed: the CISO, the cyber risk manager and the compliance manager. Never the
 *   assessment's submitter, answerers or owner (service and check constraint).
 */
export const FINDING_GRANTS: Partial<Record<RoleKey, Grants<FindingPermission>>> = {
  SYSTEM_ADMINISTRATOR: VIEW,
  CISO: REMEDIATION_LEAD,
  CYBER_RISK_MANAGER: REMEDIATION_LEAD,
  SECURITY_ANALYST: { "finding.view": "any", "finding.create": "any", "finding.manage": "party" },
  BUSINESS_RISK_OWNER: VIEW,
  CONTROL_OWNER: VIEW,
  TREATMENT_OWNER: VIEW,
  RISK_ASSESSOR: { "finding.view": "any", "finding.create": "any", "finding.manage": "party" },
  RISK_APPROVER: VIEW,
  INTERNAL_AUDITOR: { "finding.view": "any", "finding.export": "any" },
  COMPLIANCE_MANAGER: REMEDIATION_LEAD,
  LEGAL_REVIEWER: VIEW,
  FINANCE_REVIEWER: VIEW,
  EXECUTIVE: VIEW,
  BOARD_VIEWER: VIEW,
  READ_ONLY_USER: VIEW,
  CONTROL_TESTER: VIEW,
  VENDOR_MANAGER: VIEW,
  PROCUREMENT: VIEW,
  PRIVACY_OFFICER: VIEW,
};
