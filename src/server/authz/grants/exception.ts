import type { RoleKey } from "@/generated/prisma/enums";
import type { Permission } from "../permissions";
import type { Grants } from "./types";

type ExceptionPermission = Extract<Permission, `exception.${string}`>;

/** `exception.*`: policy exceptions, their review, acceptance and evidence. */
export const EXCEPTION_GRANTS: Partial<Record<RoleKey, Grants<ExceptionPermission>>> = {
  SYSTEM_ADMINISTRATOR: {
    "exception.view": "any",
    "exception.export": "any",
  },
  CISO: {
    "exception.view": "any",
    "exception.create": "any",
    "exception.edit": "any",
    "exception.assess": "any",
    "exception.securityReview": "any",
    "exception.accept": "any",
    "exception.export": "any",
    "exception.suspend": "any",
    "exception.revoke": "any",
    "exception.validateClosure": "any",
    "exception.review": "any",
    "exception.evidenceManage": "any",
    "exception.comment": "any",
  },
  CYBER_RISK_MANAGER: {
    "exception.view": "any",
    "exception.create": "any",
    "exception.edit": "any",
    "exception.assess": "any",
    "exception.securityReview": "any",
    "exception.export": "any",
    "exception.suspend": "any",
    "exception.validateClosure": "any",
    "exception.review": "any",
    "exception.evidenceManage": "any",
    "exception.comment": "any",
  },
  SECURITY_ANALYST: {
    "exception.view": "any",
    "exception.create": "any",
    "exception.edit": "party",
    "exception.assess": "party",
    "exception.export": "any",
    "exception.review": "party",
    "exception.comment": "party",
  },
  BUSINESS_RISK_OWNER: {
    "exception.view": "any",
    "exception.create": "any",
    "exception.edit": "party",
    "exception.assess": "party",
    "exception.accept": "party",
    "exception.export": "any",
    "exception.review": "party",
    "exception.comment": "party",
  },
  CONTROL_OWNER: {
    "exception.view": "any",
    "exception.create": "any",
    "exception.edit": "party",
    "exception.review": "party",
    "exception.comment": "party",
  },
  TREATMENT_OWNER: {
    "exception.view": "any",
    "exception.create": "any",
    "exception.edit": "party",
    "exception.comment": "party",
  },
  RISK_ASSESSOR: {
    "exception.view": "any",
    "exception.create": "any",
    "exception.edit": "party",
    "exception.assess": "any",
    "exception.export": "any",
    "exception.comment": "party",
  },
  RISK_APPROVER: {
    "exception.view": "any",
    "exception.accept": "any",
    "exception.export": "any",
    "exception.comment": "any",
  },
  INTERNAL_AUDITOR: {
    "exception.view": "any",
    "exception.export": "any",
  },
  COMPLIANCE_MANAGER: {
    "exception.view": "any",
    "exception.export": "any",
  },
  LEGAL_REVIEWER: {
    "exception.view": "any",
  },
  FINANCE_REVIEWER: {
    "exception.view": "any",
  },
  EXECUTIVE: {
    "exception.view": "any",
    "exception.export": "any",
  },
  BOARD_VIEWER: {
    "exception.view": "any",
  },
  READ_ONLY_USER: {
    "exception.view": "any",
  },
  CONTROL_TESTER: { "exception.view": "any" },
  VENDOR_MANAGER: { "exception.view": "any" },
  PROCUREMENT: { "exception.view": "any" },
  PRIVACY_OFFICER: { "exception.view": "any" },
};
