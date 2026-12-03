import type { RoleKey } from "@/generated/prisma/enums";
import type { Permission } from "../permissions";
import type { Grants } from "./types";

type TemplatePermission = Extract<Permission, `template.${string}`>;

const VIEW: Grants<TemplatePermission> = { "template.view": "any" };

/**
 * `template.*`: assessment templates and the builder (G14, ADR-035).
 *
 * - `template.view` reads templates and published versions.
 * - `template.manage` creates, clones, edits, archives and submits templates.
 * - `template.approve` decides approval steps. Segregation excludes submitters and authors.
 * - `template.export` exports a published version as CSV.
 */
export const TEMPLATE_GRANTS: Partial<Record<RoleKey, Grants<TemplatePermission>>> = {
  SYSTEM_ADMINISTRATOR: VIEW,
  CISO: { "template.view": "any", "template.manage": "any", "template.approve": "any", "template.export": "any" },
  CYBER_RISK_MANAGER: { "template.view": "any", "template.manage": "any", "template.export": "any" },
  SECURITY_ANALYST: { "template.view": "any", "template.manage": "any" },
  BUSINESS_RISK_OWNER: VIEW,
  CONTROL_OWNER: VIEW,
  TREATMENT_OWNER: VIEW,
  RISK_ASSESSOR: { "template.view": "any", "template.manage": "any" },
  RISK_APPROVER: VIEW,
  INTERNAL_AUDITOR: { "template.view": "any", "template.export": "any" },
  COMPLIANCE_MANAGER: { "template.view": "any", "template.manage": "any", "template.approve": "any", "template.export": "any" },
  LEGAL_REVIEWER: VIEW,
  FINANCE_REVIEWER: VIEW,
  EXECUTIVE: VIEW,
  BOARD_VIEWER: VIEW,
  READ_ONLY_USER: VIEW,
  CONTROL_TESTER: VIEW,
  VENDOR_MANAGER: VIEW,
  PROCUREMENT: VIEW,
  PRIVACY_OFFICER: { "template.view": "any", "template.manage": "any" },
};