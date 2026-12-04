/** Option lists and display helpers for findings and remediation actions. Shared by server and client components. */
import { label } from "@/lib/format";
import type { NamedOption } from "@/lib/inventory";

const options = (values: readonly string[], name: (v: string) => string = label): NamedOption[] => values.map((id) => ({ id, name: name(id) }));

export const FINDING_SOURCE_LABEL: Record<string, string> = {
  ASSESSMENT: "Assessment",
  CONTROL_TEST: "Control test",
  VENDOR: "Vendor review",
  AUDIT: "Audit",
  MONITORING: "Monitoring",
  MANUAL: "Recorded by hand",
};

export const FINDING_SOURCE_OPTIONS = options(Object.keys(FINDING_SOURCE_LABEL), (v) => FINDING_SOURCE_LABEL[v] ?? label(v));
export const FINDING_SEVERITY_OPTIONS = options(["CRITICAL", "HIGH", "MODERATE", "LOW"]);
export const FINDING_KIND_OPTIONS: NamedOption[] = [
  { id: "FINDING", name: "Finding" },
  { id: "DEFICIENCY", name: "Control deficiency" },
];
export const FINDING_STATUS_LABEL: Record<string, string> = {
  OPEN: "Open",
  IN_REMEDIATION: "In Remediation",
  CLOSED: "Closed",
  PROPOSED: "Proposed, awaiting triage",
  DISMISSED: "Dismissed in triage",
  MERGED: "Merged in triage",
};
export const FINDING_STATUS_OPTIONS = options(Object.keys(FINDING_STATUS_LABEL), (v) => FINDING_STATUS_LABEL[v] ?? label(v));
export const CLASSIFICATION_OPTIONS = options(["PUBLIC", "INTERNAL", "CONFIDENTIAL", "RESTRICTED"]);
export const LINK_TARGET_OPTIONS: NamedOption[] = [
  { id: "RISK", name: "Risk (CYB-…)" },
  { id: "CONTROL", name: "Control (CTL-…)" },
  { id: "EXCEPTION", name: "Exception (EXC-…)" },
  { id: "ASSET", name: "Asset (AST-…)" },
];

export const REMEDIATION_STATUS_LABEL: Record<string, string> = {
  PLANNED: "Planned",
  IN_PROGRESS: "In progress",
  COMPLETED_SELF_REPORTED: "Reported complete, awaiting validation",
  VALIDATED: "Validated",
  CANCELLED: "Cancelled",
};
export const REMEDIATION_STATUS_OPTIONS = options(Object.keys(REMEDIATION_STATUS_LABEL), (v) => REMEDIATION_STATUS_LABEL[v] ?? label(v));

/** The register presets, as query strings, shared by the page and the tests. */
export const FINDING_PRESETS = [
  { name: "Open findings", query: { notClosed: "1" } },
  { name: "Past target date", query: { overdue: "1" } },
  { name: "Mine", query: { mine: "1", notClosed: "1" } },
  { name: "Control deficiencies", query: { kind: "DEFICIENCY", notClosed: "1" } },
  { name: "Awaiting triage", query: { status: "PROPOSED" } },
] as const;

/** The Assessment Findings presets; the page always filters to findings from assessments. */
export const ASSESSMENT_FINDING_PRESETS = [
  { name: "Awaiting triage", query: { status: "PROPOSED" } },
  { name: "Accepted and open", query: { notClosed: "1" } },
  { name: "Dismissed", query: { status: "DISMISSED" } },
  { name: "Merged", query: { status: "MERGED" } },
  { name: "All", query: {} },
] as const;

export const REMEDIATION_PRESETS = [
  { name: "Unfinished", query: { unfinished: "1" } },
  { name: "Overdue", query: { overdue: "1" } },
  { name: "Mine", query: { mine: "1", unfinished: "1" } },
  { name: "Awaiting validation", query: { awaitingValidation: "1" } },
] as const;

export const ESTIMATE_NOTE = "Cost and risk reduction are estimates for planning. They are never used to calculate a risk score; a risk changes only through a new approved assessment.";
