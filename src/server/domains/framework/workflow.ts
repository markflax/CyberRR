import type { RoleKey } from "@/generated/prisma/enums";
import { COVERAGES, FRAMEWORK_KINDS } from "@/lib/frameworks";
import type { RecordTypeDescriptor, WorkflowDefinition } from "@/server/platform/workflow/definition";

/** Roles holding `framework.approveMapping`: the only roles a mapping definition may route to. Unit tested against the grants. */
export const MAPPING_APPROVER_ROLES = ["CISO", "CYBER_RISK_MANAGER", "COMPLIANCE_MANAGER"] as const satisfies readonly RoleKey[];

export const MAPPING_SUBMIT_FIELDS = ["rationale"] as const;

export const MAPPING_WORKFLOW: RecordTypeDescriptor = {
  label: "Control mapping",
  facts: {
    coverage: { label: "Coverage", values: COVERAGES },
    frameworkKind: { label: "Framework kind", values: FRAMEWORK_KINDS },
  },
  roleFacts: [],
  parties: ["SUBMITTER", "AUTHOR", "OWNER"],
  approverRoles: MAPPING_APPROVER_ROLES,
  states: { SUBMIT: { label: "Submitted for approval", fields: MAPPING_SUBMIT_FIELDS } },
};

/**
 * The definition every organization starts with: one review by a compliance manager, risk manager
 * or the CISO who did not write the mapping, submit it or own the control. Changed only by
 * proposal and approval (ADR-015, ADR-026).
 */
export const DEFAULT_MAPPING_WORKFLOW: WorkflowDefinition = {
  stages: [
    {
      key: "review",
      label: "Mapping review",
      slaDays: 10,
      escalateTo: ["CISO"],
      steps: [
        {
          key: "mapping_review",
          label: "Mapping review",
          approvers: { roles: ["COMPLIANCE_MANAGER", "CYBER_RISK_MANAGER", "CISO"] },
        },
      ],
    },
  ],
  requiredFields: { SUBMIT: ["rationale"] },
  segregation: { exclude: ["SUBMITTER", "AUTHOR", "OWNER"] },
};
