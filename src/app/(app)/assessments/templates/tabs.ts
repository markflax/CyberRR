import { defineRecordTabs } from "@/lib/record-tabs";

/** Assessment template record tabs (ADR-011). */
export const TEMPLATE_TABS = defineRecordTabs([
  { key: "overview", label: "Overview", standard: "overview" },
  { key: "versions", label: "Versions" },
  { key: "approval", label: "Approval", standard: "workflow" },
  { key: "history", label: "History", standard: "history" },
] as const);
