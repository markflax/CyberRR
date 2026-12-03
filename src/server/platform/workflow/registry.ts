import type { WorkflowRecordType } from "@/generated/prisma/enums";
import { DEFAULT_POLICY_WORKFLOW, POLICY_WORKFLOW } from "@/server/domains/policy/workflow";
import type { RecordTypeDescriptor, WorkflowDefinition } from "./definition";

/** Every record type the workflow engine routes, with what it exposes and the definition it starts with. */
export const WORKFLOW_RECORD_TYPES: Record<
  WorkflowRecordType,
  { descriptor: RecordTypeDescriptor; defaultDefinition: WorkflowDefinition; changeSummary: string }
> = {
  POLICY_VERSION: {
    descriptor: POLICY_WORKFLOW,
    defaultDefinition: DEFAULT_POLICY_WORKFLOW,
    changeSummary: "Default policy approval: compliance review, then the approval authority (and the CISO for policies).",
  },
};
