import type { RoleKey } from "@/generated/prisma/enums";
import type { RecordTypeDescriptor, WorkflowDefinition } from "@/server/platform/workflow/definition";

/** Roles that may approve a board record through the workflow engine. */
export const BOARD_APPROVER_ROLES = ["CISO", "EXECUTIVE"] as const satisfies readonly RoleKey[];

export const BOARD_SUBMIT_FIELDS = ["title", "managementActions", "decisionsRequiringAttention"] as const;

export const BOARD_WORKFLOW: RecordTypeDescriptor = {
  label: "Board reporting record",
  facts: {},
  roleFacts: [],
  parties: ["SUBMITTER"],
  approverRoles: BOARD_APPROVER_ROLES,
  states: { SUBMIT: { label: "Submitted for board approval", fields: BOARD_SUBMIT_FIELDS } },
};

/**
 * Default: CISO approval, then an optional executive confirmation stage. Organizations may replace
 * this definition through the workflow administration screens (ADR-015).
 */
export const DEFAULT_BOARD_WORKFLOW: WorkflowDefinition = {
  stages: [
    {
      key: "ciso_approval",
      label: "CISO approval",
      slaDays: 10,
      escalateTo: [],
      steps: [
        {
          key: "board_ciso",
          label: "CISO approval",
          approvers: { roles: ["CISO"] },
        },
      ],
    },
    {
      key: "secondary_approval",
      label: "Secondary approval",
      slaDays: 7,
      escalateTo: ["CISO"],
      steps: [
        {
          key: "board_executive",
          label: "Executive confirmation",
          approvers: { roles: ["EXECUTIVE"] },
        },
      ],
    },
  ],
  requiredFields: { SUBMIT: ["title", "managementActions", "decisionsRequiringAttention"] },
  segregation: { exclude: ["SUBMITTER"] },
};