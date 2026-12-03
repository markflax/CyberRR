import { defineRecordTabs } from "@/lib/record-tabs";

export const CONTROL_TABS = defineRecordTabs([
  { key: "overview", label: "Overview", standard: "overview" },
  { key: "relationships", label: "Relationships", standard: "relationships" },
  { key: "evidence", label: "Evidence", standard: "evidence" },
  { key: "history", label: "History", standard: "history" },
] as const);
