import { defineRecordTabs } from "@/lib/record-tabs";

export const FINDING_TABS = defineRecordTabs([
  { key: "overview", label: "Overview", standard: "overview" },
  { key: "relationships", label: "Relationships", standard: "relationships" },
  { key: "remediation", label: "Remediation", standard: "remediation" },
  { key: "history", label: "History", standard: "history" },
] as const);
