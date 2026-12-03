import type { RoleKey } from "@/generated/prisma/enums";
import type { RecordTypeDescriptor, WorkflowDefinition } from "@/server/platform/workflow/definition";

/** Roles holding `template.approve`: the only roles a template definition may route to. Unit tested against the grants. */
export const TEMPLATE_APPROVER_ROLES = ["CISO", "COMPLIANCE_MANAGER"] as const satisfies readonly RoleKey[];

export const TEMPLATE_SUBMIT_FIELDS = ["description"] as const;

export const TEMPLATE_WORKFLOW: RecordTypeDescriptor = {
  label: "Assessment template",
  facts: {
    isStarter: { label: "Starter template", boolean: true },
  },
  roleFacts: [],
  parties: ["SUBMITTER", "AUTHOR"],
  approverRoles: TEMPLATE_APPROVER_ROLES,
  states: { SUBMIT: { label: "Submitted for approval", fields: TEMPLATE_SUBMIT_FIELDS } },
};

/**
 * The definition every organization starts with: one approval by the CISO, who did not submit the
 * template or edit it since it was last published. Changed only by proposal and approval (ADR-026).
 */
export const DEFAULT_TEMPLATE_WORKFLOW: WorkflowDefinition = {
  stages: [
    {
      key: "approval",
      label: "Assessment template approval",
      slaDays: 10,
      escalateTo: [],
      steps: [
        {
          key: "template_approval",
          label: "Assessment template approval",
          approvers: { roles: ["CISO"] },
        },
      ],
    },
  ],
  requiredFields: { SUBMIT: ["description"] },
  segregation: { exclude: ["SUBMITTER", "AUTHOR"] },
};