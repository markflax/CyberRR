import type { RoleKey } from "@/generated/prisma/enums";
import type { RecordTypeDescriptor, WorkflowDefinition } from "@/server/platform/workflow/definition";

/** Roles holding `engagement.approve`: the only roles an engagement definition may route to. */
export const ENGAGEMENT_APPROVER_ROLES = ["CISO", "COMPLIANCE_MANAGER"] as const satisfies readonly RoleKey[];

export const ENGAGEMENT_SUBMIT_FIELDS = ["scopeStatement", "executiveSummary"] as const;

export const ENGAGEMENT_WORKFLOW: RecordTypeDescriptor = {
  label: "Engagement assessment",
  facts: {},
  roleFacts: [],
  parties: ["SUBMITTER", "ASSESSOR"],
  approverRoles: ENGAGEMENT_APPROVER_ROLES,
  states: { SUBMIT: { label: "Submitted for approval", fields: ENGAGEMENT_SUBMIT_FIELDS } },
};

/** Default approval route seeded in migration `20261218000100_assessment_engagements`. */
export const DEFAULT_ENGAGEMENT_WORKFLOW: WorkflowDefinition = {
  stages: [
    {
      key: "approval",
      label: "Engagement assessment approval",
      slaDays: 10,
      escalateTo: [],
      steps: [
        {
          key: "assessment_approval",
          label: "Engagement assessment approval",
          approvers: { roles: ["CISO"] },
        },
      ],
    },
  ],
  requiredFields: { SUBMIT: ["scopeStatement", "executiveSummary"] },
  segregation: { exclude: ["SUBMITTER", "ASSESSOR"] },
};