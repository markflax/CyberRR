import type { RoleKey } from "@/generated/prisma/enums";
import type { Permission } from "../permissions";
import type { Grants } from "./types";

type AssessmentPermission = Extract<Permission, `assessment.${string}`>;

const VIEW: Grants<AssessmentPermission> = { "assessment.view": "any" };
const RESPONDENT: Grants<AssessmentPermission> = { "assessment.view": "any", "assessment.respond": "party" };
const LEAD: Grants<AssessmentPermission> = {
  "assessment.view": "any",
  "assessment.manage": "any",
  "assessment.respond": "party",
  "assessment.approve": "any",
  "assessment.export": "any",
};

/**
 * `assessment.*`: assessment records, their answers and their review (G15, ADR-036).
 *
 * - `assessment.view` opens the registers. Held by every role that holds `risk.view`; each
 *   assessment is then checked for clearance, scope and named-party access, like a risk. Its
 *   parties are its owner, lead assessor, creator, reviewers and anyone ever assigned to it.
 * - `assessment.manage` creates assessments, sets their scope and people, assigns sections and
 *   questions, launches, cancels, closes and starts reassessments: "any" for the CISO, the cyber
 *   risk manager and the compliance manager, "party" (assessments the person is named on: owner,
 *   lead assessor, creator, reviewer or assignee) for the risk assessor.
 * - `assessment.respond` answers, delegates and provides requested evidence. It is always "party":
 *   only the person a question is assigned to (or the lead assessor, for unassigned questions)
 *   saves its answer.
 * - `assessment.approve` decides review and approval steps and requests more evidence. The roles
 *   are ASSESSMENT_APPROVER_ROLES; the approver never submitted the assessment, answered it or owns
 *   what it assesses.
 * - `assessment.export` exports the register.
 */
export const ASSESSMENT_GRANTS: Partial<Record<RoleKey, Grants<AssessmentPermission>>> = {
  SYSTEM_ADMINISTRATOR: VIEW,
  CISO: LEAD,
  CYBER_RISK_MANAGER: LEAD,
  SECURITY_ANALYST: RESPONDENT,
  BUSINESS_RISK_OWNER: RESPONDENT,
  CONTROL_OWNER: RESPONDENT,
  TREATMENT_OWNER: RESPONDENT,
  RISK_ASSESSOR: { "assessment.view": "any", "assessment.manage": "party", "assessment.respond": "party" },
  RISK_APPROVER: { "assessment.view": "any", "assessment.approve": "any" },
  INTERNAL_AUDITOR: { "assessment.view": "any", "assessment.export": "any" },
  COMPLIANCE_MANAGER: LEAD,
  LEGAL_REVIEWER: RESPONDENT,
  FINANCE_REVIEWER: RESPONDENT,
  EXECUTIVE: VIEW,
  BOARD_VIEWER: VIEW,
  READ_ONLY_USER: VIEW,
  CONTROL_TESTER: RESPONDENT,
  VENDOR_MANAGER: RESPONDENT,
  PROCUREMENT: RESPONDENT,
  PRIVACY_OFFICER: RESPONDENT,
};
