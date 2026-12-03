import type { RoleKey } from "@/generated/prisma/enums";
import type { Permission } from "../permissions";
import type { Grants } from "./types";

type FrameworkPermission = Extract<Permission, `framework.${string}`>;

const VIEW: Grants<FrameworkPermission> = { "framework.view": "any" };

/**
 * `framework.*`: the framework library, control mapping and compliance obligations (G10, ADR-031).
 *
 * - `framework.view` opens the library, the mapping matrix and the obligations register. It is held
 *   by exactly the roles that hold `control.view`, because a mapping is read alongside the control
 *   it is about. Framework content carries no classification.
 * - `framework.import` imports a framework version (JSON, CSV or OSCAL) or adds a built-in public
 *   catalog, and gives the licence attestation that customer-licensed content needs. Held by the
 *   system administrator, the CISO and the compliance manager.
 * - `framework.manage` activates or rejects an imported version (never one the same person
 *   imported, ADR-015), records whether a framework applies, and maintains obligation details and
 *   deadlines.
 * - `framework.map` drafts, edits, submits, revises and retires control-to-requirement mappings.
 * - `framework.approveMapping` decides mapping approval steps. The roles are those the default
 *   mapping workflow routes to (MAPPING_APPROVER_ROLES); the approver never wrote or submitted the
 *   mapping and does not own the control.
 * - `framework.export` exports mappings and requirement lists, with licensed text excluded on request.
 */
export const FRAMEWORK_GRANTS: Partial<Record<RoleKey, Grants<FrameworkPermission>>> = {
  SYSTEM_ADMINISTRATOR: { "framework.view": "any", "framework.import": "any" },
  CISO: {
    "framework.view": "any",
    "framework.import": "any",
    "framework.manage": "any",
    "framework.map": "any",
    "framework.approveMapping": "any",
    "framework.export": "any",
  },
  CYBER_RISK_MANAGER: {
    "framework.view": "any",
    "framework.manage": "any",
    "framework.map": "any",
    "framework.approveMapping": "any",
    "framework.export": "any",
  },
  SECURITY_ANALYST: VIEW,
  BUSINESS_RISK_OWNER: VIEW,
  CONTROL_OWNER: { "framework.view": "any", "framework.map": "any" },
  TREATMENT_OWNER: VIEW,
  RISK_ASSESSOR: VIEW,
  RISK_APPROVER: VIEW,
  INTERNAL_AUDITOR: { "framework.view": "any", "framework.export": "any" },
  COMPLIANCE_MANAGER: {
    "framework.view": "any",
    "framework.import": "any",
    "framework.manage": "any",
    "framework.map": "any",
    "framework.approveMapping": "any",
    "framework.export": "any",
  },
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
