import type { WorkflowRecordType } from "@/generated/prisma/enums";
import { DEFAULT_MAPPING_WORKFLOW, MAPPING_WORKFLOW } from "@/server/domains/framework/workflow";
import { DEFAULT_POLICY_WORKFLOW, POLICY_WORKFLOW } from "@/server/domains/policy/workflow";
import { DEFAULT_SOA_WORKFLOW, SOA_WORKFLOW } from "@/server/domains/soa/workflow";
import { DEFAULT_ENGAGEMENT_WORKFLOW, ENGAGEMENT_WORKFLOW } from "@/server/domains/engagement/workflow";
import { DEFAULT_TEMPLATE_WORKFLOW, TEMPLATE_WORKFLOW } from "@/server/domains/template/workflow";
import { DEFAULT_BOARD_WORKFLOW, BOARD_WORKFLOW } from "@/server/domains/board/workflow";
import { DEFAULT_VENDOR_WORKFLOW, VENDOR_WORKFLOW } from "@/server/domains/vendor/workflow";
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
  ASSESSMENT_TEMPLATE: {
    descriptor: TEMPLATE_WORKFLOW,
    defaultDefinition: DEFAULT_TEMPLATE_WORKFLOW,
    changeSummary: "Default assessment template approval: one approval by the CISO, who did not submit or edit it.",
  },
  ENGAGEMENT_ASSESSMENT: {
    descriptor: ENGAGEMENT_WORKFLOW,
    defaultDefinition: DEFAULT_ENGAGEMENT_WORKFLOW,
    changeSummary: "Default engagement assessment approval: one approval by the CISO, who did not submit or assess it.",
  },
  VENDOR: {
    descriptor: VENDOR_WORKFLOW,
    defaultDefinition: DEFAULT_VENDOR_WORKFLOW,
    changeSummary: "Vendor onboarding approvals are enforced in the vendor intake service; no default workflow stages are seeded.",
  },
  BOARD_RECORD: {
    descriptor: BOARD_WORKFLOW,
    defaultDefinition: DEFAULT_BOARD_WORKFLOW,
    changeSummary: "Default board record approval: CISO, then executive confirmation. Narrative topics are entered before submission.",
  },
};
