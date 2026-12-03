import type { RoleKey } from "@/generated/prisma/enums";
import type { Permission } from "../permissions";
import type { Grants } from "./types";

type SoaPermission = Extract<Permission, `soa.${string}`>;

const VIEW: Grants<SoaPermission> = { "soa.view": "any" };

/**
 * `soa.*`: the Statement of Applicability (G13, ADR-034).
 *
 * - `soa.view` reads statements, their entries and published versions. Held by exactly the roles
 *   that hold `framework.view`. Linked risks and evidence are shown only where the reader may see
 *   them; the rest are counted as hidden.
 * - `soa.prepare` creates a statement, records applicability, justifications, implementation,
 *   owners, review dates and links, adds organization controls and submits for approval. Recording
 *   a licence attestation also needs `framework.import`.
 * - `soa.approve` decides approval steps. The roles are SOA_APPROVER_ROLES; the approver never
 *   submitted the statement or edited it since its last publication.
 * - `soa.export` exports a published version or the working draft as CSV or a printable page.
 */
export const SOA_GRANTS: Partial<Record<RoleKey, Grants<SoaPermission>>> = {
  SYSTEM_ADMINISTRATOR: VIEW,
  CISO: { "soa.view": "any", "soa.prepare": "any", "soa.approve": "any", "soa.export": "any" },
  CYBER_RISK_MANAGER: { "soa.view": "any", "soa.prepare": "any", "soa.export": "any" },
  SECURITY_ANALYST: VIEW,
  BUSINESS_RISK_OWNER: VIEW,
  CONTROL_OWNER: VIEW,
  TREATMENT_OWNER: VIEW,
  RISK_ASSESSOR: VIEW,
  RISK_APPROVER: VIEW,
  INTERNAL_AUDITOR: { "soa.view": "any", "soa.export": "any" },
  COMPLIANCE_MANAGER: { "soa.view": "any", "soa.prepare": "any", "soa.approve": "any", "soa.export": "any" },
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
