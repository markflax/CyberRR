import { AssessmentType, Classification } from "@/generated/prisma/enums";
import type { RoleKey } from "@/generated/prisma/enums";
import type { RecordTypeDescriptor, WorkflowDefinition } from "@/server/platform/workflow/definition";

/** Roles holding `assessment.approve`: the only roles an assessment definition may route to. Unit tested against the grants. */
export const ASSESSMENT_APPROVER_ROLES = ["CISO", "CYBER_RISK_MANAGER", "COMPLIANCE_MANAGER", "RISK_APPROVER"] as const satisfies readonly RoleKey[];

/** Fields a definition may require on submission. */
export const ASSESSMENT_SUBMIT_FIELDS = ["executiveSummary", "assumptions", "startDate"] as const;

export const ASSESSMENT_WORKFLOW: RecordTypeDescriptor = {
  label: "Assessment",
  facts: {
    crownJewel: { label: "Covers a crown jewel", boolean: true },
    classification: { label: "Data classification", values: Object.values(Classification) },
    assessmentType: { label: "Assessment type", values: Object.values(AssessmentType) },
  },
  roleFacts: [],
  parties: ["SUBMITTER", "AUTHOR", "OWNER"],
  approverRoles: ASSESSMENT_APPROVER_ROLES,
  states: { SUBMIT: { label: "Submitted for review", fields: ASSESSMENT_SUBMIT_FIELDS } },
};

/**
 * The definition every organization starts with: a review by a cyber risk manager or compliance
 * manager, then approval by a risk approver or the CISO, or by the CISO alone when the assessment
 * covers a crown jewel. No one who submitted it, answered it or owns what it assesses may decide a
 * step. Changed only by proposal and approval (ADR-015).
 */
export const DEFAULT_ASSESSMENT_WORKFLOW: WorkflowDefinition = {
  stages: [
    {
      key: "review",
      label: "Assessment review",
      slaDays: 10,
      escalateTo: [],
      steps: [{ key: "assessment_review", label: "Assessment review", approvers: { roles: ["CYBER_RISK_MANAGER", "COMPLIANCE_MANAGER"] } }],
    },
    {
      key: "approval",
      label: "Assessment approval",
      slaDays: 10,
      escalateTo: [],
      steps: [
        { key: "assessment_approval", label: "Assessment approval", approvers: { roles: ["RISK_APPROVER", "CISO"] }, when: { not: { fact: "crownJewel", equals: true } } },
        { key: "crown_jewel_approval", label: "CISO approval of a crown jewel assessment", approvers: { roles: ["CISO"] }, when: { fact: "crownJewel", equals: true } },
      ],
    },
  ],
  requiredFields: { SUBMIT: ["executiveSummary"] },
  segregation: { exclude: ["SUBMITTER", "AUTHOR", "OWNER"] },
};
