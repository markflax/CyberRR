import type { RoleKey } from "@/generated/prisma/enums";
import type { Permission } from "../permissions";
import type { Grants } from "./types";

type PlatformPermission = Exclude<
  Permission,
  `risk.${string}` | `exception.${string}` | `inventory.${string}` | `evidence.${string}` | `control.${string}` | `intelligence.${string}`
>;

/** The dashboard, audit history, methodology, snapshots and administration. */
export const PLATFORM_GRANTS: Partial<Record<RoleKey, Grants<PlatformPermission>>> = {
  SYSTEM_ADMINISTRATOR: {
    "dashboard.view": "any",
    "audit.view": "any",
    "config.manage": "any",
    "integration.manage": "any",
    "integration.view": "any",
    "user.manage": "any",
    "job.view": "any",
  },
  CISO: {
    "dashboard.view": "any",
    "audit.view": "any",
    "methodology.edit": "any",
    "methodology.approve": "any",
    "snapshot.capture": "any",
    "snapshot.view": "any",
    "reporting.snapshot.capture": "any",
    "reporting.snapshot.view": "any",
    "reporting.board.view": "any",
    "reporting.board.prepare": "any",
    "reporting.board.approve": "any",
    "reporting.template.view": "any",
    "reporting.template.manage": "any",
    "job.view": "any",
    "integration.view": "any",
  },
  CYBER_RISK_MANAGER: {
    "dashboard.view": "any",
    "audit.view": "any",
    "methodology.edit": "any",
    "snapshot.capture": "any",
    "snapshot.view": "any",
    "reporting.snapshot.capture": "any",
    "reporting.snapshot.view": "any",
    "reporting.board.view": "any",
    "reporting.board.prepare": "any",
    "reporting.board.approve": "any",
    "reporting.template.view": "any",
    "reporting.template.manage": "any",
    "job.view": "any",
    "integration.view": "any",
  },
  SECURITY_ANALYST: {
    "dashboard.view": "any",
    "reporting.snapshot.view": "any",
    "reporting.template.view": "any",
  },
  BUSINESS_RISK_OWNER: {
    "dashboard.view": "any",
  },
  CONTROL_OWNER: {
    "dashboard.view": "any",
  },
  TREATMENT_OWNER: {
    "dashboard.view": "any",
  },
  RISK_ASSESSOR: {
    "dashboard.view": "any",
  },
  RISK_APPROVER: {
    "dashboard.view": "any",
    "audit.view": "any",
    "reporting.snapshot.view": "any",
    "reporting.template.view": "any",
  },
  INTERNAL_AUDITOR: {
    "dashboard.view": "any",
    "audit.view": "any",
    "integration.view": "any",
    "reporting.snapshot.view": "any",
    "reporting.board.view": "any",
    "reporting.template.view": "any",
  },
  COMPLIANCE_MANAGER: {
    "dashboard.view": "any",
    "audit.view": "any",
    "reporting.snapshot.view": "any",
    "reporting.board.view": "any",
    "reporting.template.view": "any",
  },
  LEGAL_REVIEWER: {
    "dashboard.view": "any",
  },
  FINANCE_REVIEWER: {
    "dashboard.view": "any",
  },
  EXECUTIVE: {
    "dashboard.view": "any",
    "reporting.snapshot.view": "any",
    "reporting.board.view": "any",
    "reporting.board.approve": "any",
    "reporting.template.view": "any",
  },
  BOARD_VIEWER: {
    "reporting.board.view": "any",
  },
  READ_ONLY_USER: {
    "dashboard.view": "any",
    "reporting.snapshot.view": "any",
    "reporting.board.view": "any",
    "reporting.template.view": "any",
  },
  CONTROL_TESTER: { "dashboard.view": "any" },
  VENDOR_MANAGER: { "dashboard.view": "any" },
  PROCUREMENT: { "dashboard.view": "any" },
  PRIVACY_OFFICER: { "dashboard.view": "any" },
};
