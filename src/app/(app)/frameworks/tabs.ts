import { defineRecordTabs } from "@/lib/record-tabs";

/** Framework record tabs (ADR-011). The overview is the requirement browser of the chosen version. */
export const FRAMEWORK_TABS = defineRecordTabs([
  { key: "overview", label: "Requirements", standard: "overview" },
  { key: "applicability", label: "Applicability", standard: "relationships" },
  { key: "versions", label: "Versions", standard: "workflow" },
  { key: "history", label: "History", standard: "history" },
] as const);

/** Mapping record tabs (ADR-011). */
export const MAPPING_TABS = defineRecordTabs([
  { key: "overview", label: "Overview", standard: "overview" },
  { key: "workflow", label: "Approval", standard: "workflow" },
  { key: "history", label: "History", standard: "history" },
] as const);
