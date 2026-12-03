import { defineRecordTabs } from "@/lib/record-tabs";

export const EVIDENCE_TABS = defineRecordTabs([
  { key: "overview", label: "Overview", standard: "overview" },
  { key: "relationships", label: "Supported records", standard: "relationships" },
  { key: "history", label: "History", standard: "history" },
] as const);
