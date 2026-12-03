import { defineRecordTabs } from "@/lib/record-tabs";

export const TEMPLATE_TABS = defineRecordTabs([
  { key: "builder", label: "Builder", standard: "overview" },
  { key: "rules", label: "Rules" },
  { key: "preview", label: "Preview" },
  { key: "approval", label: "Approval", standard: "workflow" },
  { key: "versions", label: "Published versions" },
  { key: "history", label: "History", standard: "history" },
] as const);