import type { WorkflowRecordType } from "@/generated/prisma/enums";
import { ASSESSMENT_WORKFLOW, DEFAULT_ASSESSMENT_WORKFLOW } from "@/server/domains/assessmentrecord/workflow";
import { DEFAULT_TEMPLATE_WORKFLOW, TEMPLATE_WORKFLOW } from "@/server/domains/assessmenttemplate/workflow";
import { DEFAULT_MAPPING_WORKFLOW, MAPPING_WORKFLOW } from "@/server/domains/framework/workflow";
import { DEFAULT_POLICY_WORKFLOW, POLICY_WORKFLOW } from "@/server/domains/policy/workflow";
import { DEFAULT_SOA_WORKFLOW, SOA_WORKFLOW } from "@/server/domains/soa/workflow";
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
  CONTROL_MAPPING: {
    descriptor: MAPPING_WORKFLOW,
    defaultDefinition: DEFAULT_MAPPING_WORKFLOW,
    changeSummary: "Default mapping approval: one review by someone who did not write or submit the mapping and does not own the control.",
  },
  STATEMENT_OF_APPLICABILITY: {
    descriptor: SOA_WORKFLOW,
    defaultDefinition: DEFAULT_SOA_WORKFLOW,
    changeSummary: "Default Statement of Applicability approval: one approval by the CISO, who did not submit or edit it.",
  },
  TEMPLATE_VERSION: {
    descriptor: TEMPLATE_WORKFLOW,
    defaultDefinition: DEFAULT_TEMPLATE_WORKFLOW,
    changeSummary: "Default template publication: one approval by a CISO or cyber risk manager who did not submit or edit the version.",
  },
  ASSESSMENT: {
    descriptor: ASSESSMENT_WORKFLOW,
    defaultDefinition: DEFAULT_ASSESSMENT_WORKFLOW,
    changeSummary: "Default assessment approval: a review by a cyber risk manager or compliance manager, then a risk approver or the CISO (the CISO alone for a crown jewel), none of whom submitted it, answered it or owns it.",
  },
};
