import type { RoleKey } from "@/generated/prisma/enums";
import type { Permission } from "../permissions";
import type { Grants } from "./types";

type QuantPermission = Extract<Permission, `quant.${string}`>;

const VIEW: Grants<QuantPermission> = { "quant.view": "any" };

/**
 * `quant.*`: FAIR-aligned quantitative analyses (G19). Does not change qualitative risk ratings.
 */
export const QUANT_GRANTS: Record<RoleKey, Partial<Grants<QuantPermission>>> = {
  SYSTEM_ADMINISTRATOR: {},
  CISO: { ...VIEW, "quant.manage": "any", "quant.approve": "any", "quant.export": "any" },
  CYBER_RISK_MANAGER: { ...VIEW, "quant.manage": "any", "quant.export": "any" },
  SECURITY_ANALYST: { ...VIEW, "quant.manage": "party" },
  BUSINESS_RISK_OWNER: {},
  CONTROL_OWNER: {},
  TREATMENT_OWNER: {},
  RISK_ASSESSOR: { ...VIEW, "quant.manage": "any", "quant.export": "any" },
  RISK_APPROVER: { ...VIEW, "quant.approve": "any", "quant.export": "any" },
  INTERNAL_AUDITOR: { ...VIEW, "quant.export": "any" },
  COMPLIANCE_MANAGER: {},
  LEGAL_REVIEWER: {},
  FINANCE_REVIEWER: { ...VIEW, "quant.export": "any" },
  EXECUTIVE: VIEW,
  BOARD_VIEWER: {},
  READ_ONLY_USER: VIEW,
  CONTROL_TESTER: {},
  VENDOR_MANAGER: {},
  PROCUREMENT: {},
  PRIVACY_OFFICER: {},
  EXTERNAL_AUDITOR: {},
  VENDOR_RESPONDENT: {},
};