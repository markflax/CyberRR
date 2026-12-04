import { defineRecordTabs } from "@/lib/record-tabs";

export const VENDOR_TABS = defineRecordTabs([
  { key: "overview", label: "Overview", standard: "overview" },
  { key: "tier", label: "Tiering" },
  { key: "due-diligence", label: "Due Diligence", standard: "evidence" },
  { key: "relationships", label: "Relationships", standard: "relationships" },
  { key: "history", label: "History", standard: "history" },
] as const);