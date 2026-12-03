import type { RoleKey } from "@/generated/prisma/enums";
import type { RecordTypeDescriptor, WorkflowDefinition } from "@/server/platform/workflow/definition";

/** Roles holding `soa.approve`: the only roles a Statement of Applicability definition may route to. Unit tested against the grants. */
export const SOA_APPROVER_ROLES = ["CISO", "COMPLIANCE_MANAGER"] as const satisfies readonly RoleKey[];

/** Fields a definition may require on submission. */
export const SOA_SUBMIT_FIELDS = ["scopeStatement", "licenceAttestation"] as const;

export const SOA_WORKFLOW: RecordTypeDescriptor = {
  label: "Statement of Applicability",
  facts: {
    licensedText: { label: "Licensed text included", boolean: true },
  },
  roleFacts: [],
  parties: ["SUBMITTER", "AUTHOR"],
  approverRoles: SOA_APPROVER_ROLES,
  states: { SUBMIT: { label: "Submitted for approval", fields: SOA_SUBMIT_FIELDS } },
};

/**
 * The definition every organization starts with: one approval by the CISO, who did not submit the
 * Statement of Applicability or edit it since it was last published. Changed only by proposal and
 * approval (ADR-015, ADR-026).
 */
export const DEFAULT_SOA_WORKFLOW: WorkflowDefinition = {
  stages: [
    {
      key: "approval",
      label: "Statement of Applicability approval",
      slaDays: 10,
      escalateTo: [],
      steps: [
        {
          key: "soa_approval",
          label: "Statement of Applicability approval",
          approvers: { roles: ["CISO"] },
        },
      ],
    },
  ],
  requiredFields: { SUBMIT: ["scopeStatement"] },
  segregation: { exclude: ["SUBMITTER", "AUTHOR"] },
};
