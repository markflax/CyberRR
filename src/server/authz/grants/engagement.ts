import type { RoleKey } from "@/generated/prisma/enums";
import type { Permission } from "../permissions";
import type { Grants } from "./types";

type EngagementPermission = Extract<Permission, `engagement.${string}`>;

const VIEW: Grants<EngagementPermission> = { "engagement.view": "any" };

/**
 * `engagement.*`: questionnaire-based assessment engagements (G15, ADR-036).
 *
 * - `engagement.view` reads assessments and responses the caller may see.
 * - `engagement.manage` creates, assigns, updates metadata and submits (any, or party for named roles).
 * - `engagement.respond` saves answers on assigned questions (party: assignees and assessor).
 * - `engagement.approve` decides workflow steps. Segregation excludes submitter and assessor.
 * - `engagement.export` exports the register and submitted snapshots.
 */
export const ENGAGEMENT_GRANTS: Partial<Record<RoleKey, Grants<EngagementPermission>>> = {
  SYSTEM_ADMINISTRATOR: VIEW,
  CISO: { "engagement.view": "any", "engagement.manage": "any", "engagement.respond": "any", "engagement.approve": "any", "engagement.export": "any" },
  CYBER_RISK_MANAGER: { "engagement.view": "any", "engagement.manage": "any", "engagement.respond": "any", "engagement.export": "any" },
  SECURITY_ANALYST: { "engagement.view": "any", "engagement.manage": "any", "engagement.respond": "any" },
  BUSINESS_RISK_OWNER: { "engagement.view": "any", "engagement.respond": "party" },
  CONTROL_OWNER: { "engagement.view": "any", "engagement.respond": "party" },
  TREATMENT_OWNER: VIEW,
  RISK_ASSESSOR: { "engagement.view": "any", "engagement.manage": "any", "engagement.respond": "any", "engagement.export": "any" },
  RISK_APPROVER: VIEW,
  INTERNAL_AUDITOR: { "engagement.view": "any", "engagement.export": "any" },
  COMPLIANCE_MANAGER: { "engagement.view": "any", "engagement.manage": "any", "engagement.respond": "any", "engagement.approve": "any", "engagement.export": "any" },
  LEGAL_REVIEWER: VIEW,
  FINANCE_REVIEWER: VIEW,
  EXECUTIVE: VIEW,
  BOARD_VIEWER: {},
  READ_ONLY_USER: VIEW,
  CONTROL_TESTER: { "engagement.view": "any", "engagement.respond": "party" },
  VENDOR_MANAGER: {},
  PROCUREMENT: {},
  PRIVACY_OFFICER: { "engagement.view": "any", "engagement.manage": "any", "engagement.respond": "any" },
};