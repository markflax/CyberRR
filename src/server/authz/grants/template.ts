import type { RoleKey } from "@/generated/prisma/enums";
import type { Permission } from "../permissions";
import type { Grants } from "./types";

type TemplatePermission = Extract<Permission, `template.${string}`>;

const VIEW: Grants<TemplatePermission> = { "template.view": "any" };

/**
 * `template.*`: assessment templates and the question library (G14, ADR-035).
 *
 * - `template.view` reads templates, their versions, the preview and the question library. Held by
 *   every internal role; external auditors and vendor respondents hold none.
 * - `template.manage` creates, adds from a starter, clones, edits drafts in the builder, submits
 *   and withdraws versions, archives templates and maintains the question library.
 * - `template.approve` decides publication steps. The roles are TEMPLATE_APPROVER_ROLES; the
 *   approver never submitted the version or edited it.
 */
export const TEMPLATE_GRANTS: Partial<Record<RoleKey, Grants<TemplatePermission>>> = {
  SYSTEM_ADMINISTRATOR: VIEW,
  CISO: { "template.view": "any", "template.manage": "any", "template.approve": "any" },
  CYBER_RISK_MANAGER: { "template.view": "any", "template.manage": "any", "template.approve": "any" },
  SECURITY_ANALYST: VIEW,
  BUSINESS_RISK_OWNER: VIEW,
  CONTROL_OWNER: VIEW,
  TREATMENT_OWNER: VIEW,
  RISK_ASSESSOR: VIEW,
  RISK_APPROVER: VIEW,
  INTERNAL_AUDITOR: VIEW,
  COMPLIANCE_MANAGER: { "template.view": "any", "template.manage": "any" },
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
