import { defineRecordTabs } from "@/lib/record-tabs";

export const REMEDIATION_TABS = defineRecordTabs([
  { key: "overview", label: "Overview", standard: "overview" },
  { key: "dependencies", label: "Dependencies", standard: "relationships" },
  { key: "workflow", label: "Progress and Validation", standard: "workflow" },
  { key: "history", label: "History", standard: "history" },
] as const);
