import type { RoleKey } from "@/generated/prisma/enums";
import type { Permission } from "../permissions";
import type { Grants } from "./types";

type AuditEngagementPermission = Extract<Permission, `audit.engagement.${string}`>;

const VIEW: Grants<AuditEngagementPermission> = { "audit.engagement.view": "any" };

const MANAGE: Grants<AuditEngagementPermission> = {
  "audit.engagement.view": "any",
  "audit.engagement.manage": "any",
  "audit.engagement.grant": "any",
};

/**
 * `audit.engagement.*`: audit readiness engagements, requests and auditor grants (G30).
 *
 * - `audit.engagement.view` reads engagements and requests.
 * - `audit.engagement.manage` creates and updates engagements, requests, findings and management responses.
 * - `audit.engagement.grant` issues and revokes external auditor access grants.
 */
export const AUDIT_ENGAGEMENT_GRANTS: Partial<Record<RoleKey, Grants<AuditEngagementPermission>>> = {
  SYSTEM_ADMINISTRATOR: VIEW,
  CISO: MANAGE,
  CYBER_RISK_MANAGER: MANAGE,
  BUSINESS_RISK_OWNER: VIEW,
  CONTROL_OWNER: VIEW,
  TREATMENT_OWNER: VIEW,
  INTERNAL_AUDITOR: MANAGE,
  COMPLIANCE_MANAGER: MANAGE,
  EXECUTIVE: VIEW,
};