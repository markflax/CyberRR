import type { RoleKey } from "@/generated/prisma/enums";
import type { Permission } from "../permissions";
import type { Grants } from "./types";

type ControlPermission = Extract<Permission, `control.${string}`>;

const VIEW: Grants<ControlPermission> = { "control.view": "any" };

/**
 * `control.*`: the master control library (G9).
 *
 * - `control.view` opens the library. It is held by exactly the roles that hold `risk.view`, which
 *   is what opened the library before G9, so nobody gained or lost sight of a control. Controls
 *   carry no classification; anyone with the library sees every control of the organization.
 * - `control.manage` creates and edits controls, records where they apply and which controls
 *   compensate for them, attaches evidence and reassigns owners in bulk. Unchanged from before G9.
 * - `control.classify` designates a control as a key control and as SOX relevant, with a
 *   rationale. It is separate from `control.manage` so that the people who run a control do not
 *   decide whether it is in scope for financial reporting assurance.
 * - `control.export` exports the library register, with the same filter as the list, and the
 *   control test register (G12).
 * - `control.planTests` keeps a control's test plan: frequency, procedure, population and sampling.
 * - `control.test` records and submits tests, and proposes a deficiency classification. Nobody
 *   tests a control they operate (service and trigger).
 * - `control.reviewTest` reviews a submitted test: returns it, or concludes it. Concluding a
 *   failing test creates the control deficiency finding and its remediation action and flags
 *   dependent exceptions, under this permission and not `finding.create`. The reviewer is never
 *   the tester or the control's operator (service, check constraint and trigger).
 * - `control.classifyDeficiency` finalizes the SOX classification of a deficiency: internal audit
 *   and the CISO only (plan decision M3), never the tester who found it.
 */
export const CONTROL_GRANTS: Partial<Record<RoleKey, Grants<ControlPermission>>> = {
  SYSTEM_ADMINISTRATOR: VIEW,
  CISO: {
    "control.view": "any",
    "control.manage": "any",
    "control.classify": "any",
    "control.export": "any",
    "control.planTests": "any",
    "control.test": "any",
    "control.reviewTest": "any",
    "control.classifyDeficiency": "any",
  },
  CYBER_RISK_MANAGER: {
    "control.view": "any",
    "control.manage": "any",
    "control.classify": "any",
    "control.export": "any",
    "control.planTests": "any",
    "control.test": "any",
    "control.reviewTest": "any",
  },
  SECURITY_ANALYST: VIEW,
  BUSINESS_RISK_OWNER: VIEW,
  CONTROL_OWNER: { "control.view": "any", "control.manage": "any" },
  TREATMENT_OWNER: VIEW,
  RISK_ASSESSOR: VIEW,
  RISK_APPROVER: VIEW,
  INTERNAL_AUDITOR: {
    "control.view": "any",
    "control.export": "any",
    "control.planTests": "any",
    "control.test": "any",
    "control.reviewTest": "any",
    "control.classifyDeficiency": "any",
  },
  COMPLIANCE_MANAGER: {
    "control.view": "any",
    "control.classify": "any",
    "control.export": "any",
    "control.planTests": "any",
    "control.test": "any",
    "control.reviewTest": "any",
  },
  LEGAL_REVIEWER: VIEW,
  FINANCE_REVIEWER: VIEW,
  EXECUTIVE: VIEW,
  BOARD_VIEWER: VIEW,
  READ_ONLY_USER: VIEW,
  CONTROL_TESTER: { "control.view": "any", "control.test": "any" },
  VENDOR_MANAGER: VIEW,
  PROCUREMENT: VIEW,
  PRIVACY_OFFICER: VIEW,
};
