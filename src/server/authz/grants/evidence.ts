import type { RoleKey } from "@/generated/prisma/enums";
import type { Permission } from "../permissions";
import type { Grants } from "./types";

type EvidencePermission = Extract<Permission, `evidence.${string}`>;

const VIEW: Grants<EvidencePermission> = { "evidence.view": "any" };

/**
 * `evidence.*`: the shared evidence library. Every internal role can open the library; what it lists
 * is still limited to documents within the caller's clearance that are linked to a record the caller
 * can see, or that the caller uploaded or owns. Attaching evidence to a record stays a permission of
 * the module that owns the record (for example `exception.edit` or `control.manage`).
 *
 * - `evidence.manage` edits catalog fields and adds versions from the library: on any document for
 *   the risk office and compliance, on documents they uploaded or own for practitioners.
 * - `evidence.review` accepts or rejects a version. The reviewer is never the uploader of the
 *   version; that is enforced per record, not here.
 * - `evidence.export` exports the library register, with the same filter as the list.
 */
export const EVIDENCE_GRANTS: Partial<Record<RoleKey, Grants<EvidencePermission>>> = {
  SYSTEM_ADMINISTRATOR: VIEW,
  CISO: { "evidence.view": "any", "evidence.manage": "any", "evidence.review": "any", "evidence.export": "any" },
  CYBER_RISK_MANAGER: { "evidence.view": "any", "evidence.manage": "any", "evidence.review": "any", "evidence.export": "any" },
  SECURITY_ANALYST: { "evidence.view": "any", "evidence.manage": "party" },
  BUSINESS_RISK_OWNER: { "evidence.view": "any", "evidence.manage": "party" },
  CONTROL_OWNER: { "evidence.view": "any", "evidence.manage": "party" },
  TREATMENT_OWNER: { "evidence.view": "any", "evidence.manage": "party" },
  RISK_ASSESSOR: { "evidence.view": "any", "evidence.manage": "party", "evidence.review": "any" },
  RISK_APPROVER: VIEW,
  INTERNAL_AUDITOR: { "evidence.view": "any", "evidence.export": "any" },
  COMPLIANCE_MANAGER: { "evidence.view": "any", "evidence.manage": "any", "evidence.review": "any", "evidence.export": "any" },
  LEGAL_REVIEWER: VIEW,
  FINANCE_REVIEWER: VIEW,
  EXECUTIVE: VIEW,
  BOARD_VIEWER: VIEW,
  READ_ONLY_USER: VIEW,
  CONTROL_TESTER: { "evidence.view": "any", "evidence.manage": "party", "evidence.review": "any" },
  VENDOR_MANAGER: VIEW,
  PROCUREMENT: VIEW,
  PRIVACY_OFFICER: VIEW,
};
