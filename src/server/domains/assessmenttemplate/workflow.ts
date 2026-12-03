import type { RoleKey } from "@/generated/prisma/enums";
import type { RecordTypeDescriptor, WorkflowDefinition } from "@/server/platform/workflow/definition";

/** Roles holding `template.approve`: the only roles a template publication definition may route to. Unit tested against the grants. */
export const TEMPLATE_APPROVER_ROLES = ["CISO", "CYBER_RISK_MANAGER"] as const satisfies readonly RoleKey[];

/** Fields a definition may require on submission. */
export const TEMPLATE_SUBMIT_FIELDS = ["changeSummary", "introduction"] as const;

export const TEMPLATE_WORKFLOW: RecordTypeDescriptor = {
  label: "Assessment template version",
  facts: {
    scored: { label: "Has scored questions", boolean: true },
    findingRules: { label: "Has finding rules", boolean: true },
  },
  roleFacts: [],
  parties: ["SUBMITTER", "AUTHOR"],
  approverRoles: TEMPLATE_APPROVER_ROLES,
  states: { SUBMIT: { label: "Submitted for publication", fields: TEMPLATE_SUBMIT_FIELDS } },
};

/**
 * The definition every organization starts with: one approval by a CISO or cyber risk manager who
 * did not submit the version and did not edit it. Changed only by proposal and approval (ADR-015).
 */
export const DEFAULT_TEMPLATE_WORKFLOW: WorkflowDefinition = {
  stages: [
    {
      key: "approval",
      label: "Template publication approval",
      slaDays: 10,
      escalateTo: [],
      steps: [
        {
          key: "template_approval",
          label: "Template publication approval",
          approvers: { roles: ["CISO", "CYBER_RISK_MANAGER"] },
        },
      ],
    },
  ],
  requiredFields: { SUBMIT: ["changeSummary"] },
  segregation: { exclude: ["SUBMITTER", "AUTHOR"] },
};
