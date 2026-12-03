import { defineRecordTabs } from "@/lib/record-tabs";

export const CONTROL_TABS = defineRecordTabs([
  { key: "overview", label: "Overview", standard: "overview" },
  { key: "relationships", label: "Relationships", standard: "relationships" },
  { key: "evidence", label: "Evidence", standard: "evidence" },
  { key: "testing", label: "Testing" },
  { key: "deficiencies", label: "Deficiencies", standard: "remediation" },
  { key: "history", label: "History", standard: "history" },
] as const);

export const CONTROL_TEST_TABS = defineRecordTabs([
  { key: "overview", label: "Overview", standard: "overview" },
  { key: "review", label: "Review", standard: "workflow" },
  { key: "history", label: "History", standard: "history" },
] as const);
