import { defineRecordTabs } from "@/lib/record-tabs";

export const EXCEPTION_TABS = defineRecordTabs([
  { key: "overview", label: "Overview", standard: "overview" },
  { key: "scope", label: "Scope" },
  { key: "assessment", label: "Risk Assessment" },
  { key: "controls", label: "Compensating Controls", standard: "relationships" },
  { key: "remediation", label: "Remediation Plan", standard: "remediation" },
  { key: "approvals", label: "Approvals and Risk Acceptance", standard: "workflow" },
  { key: "lifecycle", label: "Renewals and Reviews", standard: "workflow" },
  { key: "documents", label: "Documentation and Evidence", standard: "evidence" },
  { key: "related", label: "Related Records", standard: "relationships" },
  { key: "activity", label: "Activity", standard: "history" },
] as const);
