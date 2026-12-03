import type { RoleKey } from "@/generated/prisma/enums";
import type { Permission } from "../permissions";
import type { Grants } from "./types";

type InventoryPermission = Extract<Permission, `inventory.${string}`>;

const VIEW: Grants<InventoryPermission> = { "inventory.view": "any" };

/**
 * `inventory.*`: assets, applications and business processes. Every internal role can read the
 * inventory within its clearance and scope, because risks and exceptions name inventory records.
 * The risk office and the administrator maintain it; analysts and business risk owners maintain the
 * records they own or created. Linking a risk to an asset is a risk edit (`risk.edit`), not an
 * inventory permission.
 */
export const INVENTORY_GRANTS: Partial<Record<RoleKey, Grants<InventoryPermission>>> = {
  SYSTEM_ADMINISTRATOR: {
    "inventory.view": "any",
    "inventory.manage": "any",
    "inventory.import": "any",
    "inventory.export": "any",
    "inventory.comment": "any",
  },
  CISO: {
    "inventory.view": "any",
    "inventory.manage": "any",
    "inventory.import": "any",
    "inventory.export": "any",
    "inventory.comment": "any",
  },
  CYBER_RISK_MANAGER: {
    "inventory.view": "any",
    "inventory.manage": "any",
    "inventory.import": "any",
    "inventory.export": "any",
    "inventory.comment": "any",
  },
  SECURITY_ANALYST: {
    "inventory.view": "any",
    "inventory.manage": "party",
    "inventory.export": "any",
    "inventory.comment": "party",
  },
  BUSINESS_RISK_OWNER: {
    "inventory.view": "any",
    "inventory.manage": "party",
    "inventory.comment": "party",
  },
  CONTROL_OWNER: VIEW,
  TREATMENT_OWNER: VIEW,
  RISK_ASSESSOR: VIEW,
  RISK_APPROVER: VIEW,
  INTERNAL_AUDITOR: { "inventory.view": "any", "inventory.export": "any" },
  COMPLIANCE_MANAGER: { "inventory.view": "any", "inventory.export": "any" },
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
