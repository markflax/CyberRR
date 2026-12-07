import type { RoleKey } from "@/generated/prisma/enums";
import type { Permission } from "../permissions";
import type { Grants } from "./types";

type IntelligencePermission = Extract<Permission, `intelligence.${string}`>;

const VIEW: Grants<IntelligencePermission> = { "intelligence.alert.view": "any" };

/** Rule-based emerging risk alerts (G33). Board viewer, external auditor and vendor respondent excluded. */
export const INTELLIGENCE_GRANTS: Partial<Record<RoleKey, Grants<IntelligencePermission>>> = {
  CISO: {
    ...VIEW,
    "intelligence.alert.acknowledge": "any",
    "intelligence.alert.manage": "any",
  },
  CYBER_RISK_MANAGER: {
    ...VIEW,
    "intelligence.alert.acknowledge": "any",
    "intelligence.alert.manage": "any",
  },
  SECURITY_ANALYST: {
    ...VIEW,
    "intelligence.alert.acknowledge": "any",
  },
  RISK_APPROVER: VIEW,
  INTERNAL_AUDITOR: VIEW,
  COMPLIANCE_MANAGER: VIEW,
  EXECUTIVE: VIEW,
  READ_ONLY_USER: VIEW,
  RISK_ASSESSOR: VIEW,
};