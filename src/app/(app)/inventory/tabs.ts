import { defineRecordTabs } from "@/lib/record-tabs";

export const INVENTORY_TABS = defineRecordTabs([
  { key: "overview", label: "Overview", standard: "overview" },
  { key: "relationships", label: "Relationships", standard: "relationships" },
  { key: "history", label: "History", standard: "history" },
] as const);
