import type { RoleKey } from "@/generated/prisma/enums";
import type { Permission } from "../permissions";
import type { Grants } from "./types";

type VendorPermission = Extract<Permission, `vendor.${string}`>;

const VIEW: Grants<VendorPermission> = { "vendor.view": "any" };

/**
 * Third-party inventory (G21). Vendor managers and procurement maintain records they are named on;
 * the risk office confirms tiering. Linking a risk to a vendor is a risk edit, not a vendor permission.
 */
export const VENDOR_GRANTS: Partial<Record<RoleKey, Grants<VendorPermission>>> = {
  SYSTEM_ADMINISTRATOR: {
    "vendor.view": "any",
    "vendor.manage": "any",
    "vendor.export": "any",
    "vendor.comment": "any",
  },
  CISO: {
    "vendor.view": "any",
    "vendor.manage": "any",
    "vendor.tier": "any",
    "vendor.export": "any",
    "vendor.comment": "any",
  },
  CYBER_RISK_MANAGER: {
    "vendor.view": "any",
    "vendor.manage": "any",
    "vendor.tier": "any",
    "vendor.export": "any",
    "vendor.comment": "any",
  },
  SECURITY_ANALYST: VIEW,
  BUSINESS_RISK_OWNER: VIEW,
  RISK_ASSESSOR: VIEW,
  RISK_APPROVER: VIEW,
  CONTROL_OWNER: VIEW,
  TREATMENT_OWNER: VIEW,
  INTERNAL_AUDITOR: { "vendor.view": "any", "vendor.export": "any" },
  COMPLIANCE_MANAGER: { "vendor.view": "any", "vendor.export": "any" },
  LEGAL_REVIEWER: VIEW,
  FINANCE_REVIEWER: VIEW,
  EXECUTIVE: VIEW,
  BOARD_VIEWER: VIEW,
  READ_ONLY_USER: VIEW,
  CONTROL_TESTER: VIEW,
  VENDOR_MANAGER: {
    "vendor.view": "any",
    "vendor.manage": "party",
    "vendor.tier": "party",
    "vendor.export": "any",
    "vendor.comment": "party",
  },
  PROCUREMENT: {
    "vendor.view": "any",
    "vendor.manage": "party",
    "vendor.export": "any",
    "vendor.comment": "party",
  },
  PRIVACY_OFFICER: VIEW,
};