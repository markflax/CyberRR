import { defineRecordTabs } from "@/lib/record-tabs";

/** Statement of Applicability record tabs (ADR-011). The overview is the working copy's entries. */
export const SOA_TABS = defineRecordTabs([
  { key: "overview", label: "Entries", standard: "overview" },
  { key: "approval", label: "Approval", standard: "workflow" },
  { key: "versions", label: "Published versions" },
  { key: "history", label: "History", standard: "history" },
] as const);
