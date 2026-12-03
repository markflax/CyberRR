import type { RoleKey } from "@/generated/prisma/enums";
import type { Permission } from "../permissions";
import type { Grants } from "./types";

type RiskPermission = Extract<Permission, `risk.${string}`>;

/** `risk.*`: viewing, creating, assessing, approving, exporting and commenting on risks. */
export const RISK_GRANTS: Partial<Record<RoleKey, Grants<RiskPermission>>> = {
  SYSTEM_ADMINISTRATOR: {
    "risk.view": "any",
    "risk.export": "any",
  },
  CISO: {
    "risk.view": "any",
    "risk.create": "any",
    "risk.import": "any",
    "risk.edit": "any",
    "risk.assignOwner": "any",
    "risk.assess": "any",
    "risk.review": "any",
    "risk.approve": "any",
    "risk.escalate": "any",
    "risk.close": "any",
    "risk.reopen": "any",
    "risk.export": "any",
    "risk.comment": "any",
  },
  CYBER_RISK_MANAGER: {
    "risk.view": "any",
    "risk.create": "any",
    "risk.import": "any",
    "risk.edit": "any",
    "risk.assignOwner": "any",
    "risk.assess": "any",
    "risk.review": "any",
    "risk.escalate": "any",
    "risk.reopen": "any",
    "risk.export": "any",
    "risk.comment": "any",
  },
  SECURITY_ANALYST: {
    "risk.view": "any",
    "risk.create": "any",
    "risk.edit": "party",
    "risk.assess": "party",
    "risk.export": "any",
    "risk.comment": "party",
  },
  BUSINESS_RISK_OWNER: {
    "risk.view": "any",
    "risk.create": "any",
    "risk.edit": "party",
    "risk.assess": "party",
    "risk.accept": "party",
    "risk.escalate": "party",
    "risk.export": "any",
    "risk.comment": "party",
  },
  CONTROL_OWNER: {
    "risk.view": "any",
  },
  TREATMENT_OWNER: {
    "risk.view": "any",
  },
  RISK_ASSESSOR: {
    "risk.view": "any",
    "risk.create": "any",
    "risk.assess": "any",
    "risk.export": "any",
    "risk.comment": "party",
  },
  RISK_APPROVER: {
    "risk.view": "any",
    "risk.review": "any",
    "risk.approve": "any",
    "risk.export": "any",
    "risk.comment": "any",
  },
  INTERNAL_AUDITOR: {
    "risk.view": "any",
    "risk.export": "any",
  },
  COMPLIANCE_MANAGER: {
    "risk.view": "any",
    "risk.export": "any",
  },
  LEGAL_REVIEWER: {
    "risk.view": "any",
  },
  FINANCE_REVIEWER: {
    "risk.view": "any",
  },
  EXECUTIVE: {
    "risk.view": "any",
    "risk.export": "any",
  },
  BOARD_VIEWER: {
    "risk.view": "any",
  },
  READ_ONLY_USER: {
    "risk.view": "any",
  },
  CONTROL_TESTER: { "risk.view": "any" },
  VENDOR_MANAGER: { "risk.view": "any" },
  PROCUREMENT: { "risk.view": "any" },
  PRIVACY_OFFICER: { "risk.view": "any" },
};
