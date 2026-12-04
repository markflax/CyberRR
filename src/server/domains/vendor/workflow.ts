import type { RecordTypeDescriptor, WorkflowDefinition } from "@/server/platform/workflow/definition";

/** Vendor onboarding uses lightweight approval in the vendor domain (G22); registry entry for record versions only. */
export const VENDOR_WORKFLOW: RecordTypeDescriptor = {
  label: "Vendor onboarding",
  facts: {},
  roleFacts: [],
  parties: ["SUBMITTER"],
  approverRoles: ["CISO", "CYBER_RISK_MANAGER"],
  states: {},
};

export const DEFAULT_VENDOR_WORKFLOW: WorkflowDefinition = {
  stages: [],
  requiredFields: {},
  segregation: { exclude: ["SUBMITTER"] },
};