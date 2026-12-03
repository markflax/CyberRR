/**
 * Standard record detail tabs (GRC platform specification, "User Experience Requirements"):
 * every record detail page is organized under the same six headings, in this order, where they
 * apply. A module may split a heading into several tabs (the exception has two workflow tabs) or
 * add its own tabs between them, but the record opens on Overview and ends with History, and a
 * heading that does not apply yet is left out rather than shown empty (ADR-011).
 */
export const STANDARD_TABS = ["overview", "relationships", "evidence", "workflow", "remediation", "history"] as const;
export type StandardTab = (typeof STANDARD_TABS)[number];

export const STANDARD_TAB_LABEL: Record<StandardTab, string> = {
  overview: "Overview",
  relationships: "Relationships",
  evidence: "Evidence",
  workflow: "Workflow",
  remediation: "Remediation",
  history: "History",
};

export interface RecordTab {
  key: string;
  label: string;
  /** The standard heading the tab belongs to, or none for a tab specific to the module. */
  standard?: StandardTab;
}

/**
 * Checks a detail page's tabs against the standard: unique URL-safe keys, Overview first and History
 * last. Called once at module load, so a page that breaks the rule fails its first test run.
 */
export function defineRecordTabs<const T extends readonly RecordTab[]>(tabs: T): T {
  const problems = recordTabProblems(tabs);
  if (problems.length > 0) throw new Error(`Record tabs do not follow the standard: ${problems.join(" ")}`);
  return tabs;
}

export function recordTabProblems(tabs: readonly RecordTab[]): string[] {
  const problems: string[] = [];
  if (tabs.length === 0) return ["A record needs at least an Overview tab."];
  const keys = tabs.map((t) => t.key);
  if (new Set(keys).size !== keys.length) problems.push("Tab keys must be unique.");
  if (keys.some((k) => !/^[a-z][a-z-]*$/.test(k))) problems.push("Tab keys must be lower-case words.");
  if (tabs[0]?.standard !== "overview") problems.push("The first tab must be the Overview.");
  const last = tabs[tabs.length - 1];
  if (tabs.length > 1 && last?.standard !== "history") problems.push("The last tab must be the History.");
  if (tabs.filter((t) => t.standard === "overview").length > 1) problems.push("Only one tab can be the Overview.");
  if (tabs.filter((t) => t.standard === "history").length > 1) problems.push("Only one tab can be the History.");
  return problems;
}

/** The tab named in the address, or the first tab when it names none of them. */
export function currentTab<T extends RecordTab>(tabs: readonly T[], requested: string | undefined): T["key"] {
  return (tabs.find((t) => t.key === requested) ?? tabs[0]!).key;
}
