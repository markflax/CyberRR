import type { RoleKey } from "@/generated/prisma/enums";
import type { RecordTypeDescriptor, WorkflowDefinition } from "@/server/platform/workflow/definition";

/** Roles holding `policy.approve`: the choices for a version's approval authority. Unit tested against the grants. */
export const POLICY_APPROVER_ROLES = [
  "CISO",
  "CYBER_RISK_MANAGER",
  "COMPLIANCE_MANAGER",
  "RISK_APPROVER",
  "EXECUTIVE",
] as const satisfies readonly RoleKey[];

export const POLICY_DOCUMENT_TYPES = ["POLICY", "STANDARD", "PROCEDURE", "GUIDELINE", "TECHNICAL_BASELINE"] as const;

/** Fields of a policy version a definition may require on submission. */
export const POLICY_SUBMIT_FIELDS = [
  "body",
  "changeSummary",
  "effectiveDate",
  "reviewDate",
  "approvalAuthority",
  "audience",
  "businessUnits",
  "regions",
] as const;

export const POLICY_WORKFLOW: RecordTypeDescriptor = {
  label: "Policy version",
  facts: {
    documentType: { label: "Document type", values: POLICY_DOCUMENT_TYPES },
    classification: { label: "Classification", values: ["PUBLIC", "INTERNAL", "CONFIDENTIAL", "RESTRICTED"] },
    approvalAuthority: { label: "Approval authority", values: POLICY_APPROVER_ROLES },
    firstVersion: { label: "First version of the document", boolean: true },
  },
  roleFacts: ["approvalAuthority"],
  parties: ["SUBMITTER", "AUTHOR", "OWNER"],
  approverRoles: POLICY_APPROVER_ROLES,
  states: { SUBMIT: { label: "Submitted for approval", fields: POLICY_SUBMIT_FIELDS } },
};

/**
 * The definition every organization starts with. Compliance review first; then the approval
 * authority named on the version, and the CISO as well for a policy (not a standard or procedure)
 * whose authority is someone else. Changed only by proposal and approval.
 */
export const DEFAULT_POLICY_WORKFLOW: WorkflowDefinition = {
  stages: [
    {
      key: "review",
      label: "Compliance review",
      slaDays: 10,
      escalateTo: ["CISO"],
      steps: [
        {
          key: "compliance_review",
          label: "Compliance review",
          approvers: { roles: ["COMPLIANCE_MANAGER", "CYBER_RISK_MANAGER"] },
        },
      ],
    },
    {
      key: "approval",
      label: "Approval",
      slaDays: 10,
      escalateTo: ["CISO"],
      steps: [
        {
          key: "authority_approval",
          label: "Approval by the approval authority",
          approvers: { roleFromFact: "approvalAuthority" },
        },
        {
          key: "ciso_approval",
          label: "CISO approval",
          approvers: { roles: ["CISO"] },
          when: {
            all: [
              { fact: "documentType", in: ["POLICY"] },
              { fact: "approvalAuthority", notIn: ["CISO"] },
            ],
          },
        },
      ],
    },
  ],
  requiredFields: { SUBMIT: ["body", "effectiveDate", "reviewDate", "approvalAuthority", "audience"] },
  segregation: { exclude: ["SUBMITTER", "AUTHOR", "OWNER"] },
};
