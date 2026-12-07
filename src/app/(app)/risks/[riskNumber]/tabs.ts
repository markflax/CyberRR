import { isModuleEnabled } from "@/lib/modules";
import { defineRecordTabs } from "@/lib/record-tabs";

export const RISK_TABS = defineRecordTabs([
  { key: "overview", label: "Overview", standard: "overview" },
  { key: "assessment", label: "Assessment" },
  { key: "controls", label: "Controls", standard: "relationships" },
  { key: "treatment", label: "Treatment", standard: "remediation" },
  { key: "approvals", label: "Acceptance and Approvals", standard: "workflow" },
  { key: "inventory", label: "Assets and Processes", standard: "relationships" },
  { key: "exceptions", label: "Exceptions", standard: "relationships" },
  { key: "activity", label: "Activity History", standard: "history" },
] as const);

/** Tabs shown for the current ENABLED_MODULES configuration. */
export function visibleRiskTabs() {
  return RISK_TABS.filter((t) => {
    if (t.key === "controls") return isModuleEnabled("control");
    if (t.key === "inventory") return isModuleEnabled("inventory") || isModuleEnabled("vendor");
    return true;
  });
}
