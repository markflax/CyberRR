/** Option lists and display helpers for control testing and deficiencies (G12). Shared by server and client components. */
import { label } from "@/lib/format";
import type { NamedOption } from "@/lib/inventory";

const options = (values: readonly string[], name: (v: string) => string = label): NamedOption[] => values.map((id) => ({ id, name: name(id) }));

export const CONCLUSION_OPTIONS = options(["NOT_TESTED", "EFFECTIVE", "PARTIALLY_EFFECTIVE", "INEFFECTIVE"]);
export const TEST_FREQUENCY_OPTIONS = options(["DAILY", "WEEKLY", "MONTHLY", "QUARTERLY", "SEMI_ANNUALLY", "ANNUALLY"]);
export const TEST_STATUS_LABEL: Record<string, string> = {
  DRAFT: "Draft",
  PENDING_REVIEW: "Awaiting review",
  REVIEWED: "Reviewed",
  CANCELLED: "Cancelled",
};
export const TEST_STATUS_OPTIONS = options(Object.keys(TEST_STATUS_LABEL), (v) => TEST_STATUS_LABEL[v] ?? label(v));

export const CLASSIFICATION_LABEL: Record<string, string> = {
  DEFICIENCY: "Deficiency",
  SIGNIFICANT_DEFICIENCY: "Significant deficiency",
  MATERIAL_WEAKNESS: "Material weakness",
};
export const DEFICIENCY_CLASSIFICATION_OPTIONS = options(Object.keys(CLASSIFICATION_LABEL), (v) => CLASSIFICATION_LABEL[v] ?? label(v));

export const DUE_STATE_LABEL: Record<string, string> = { OVERDUE: "Overdue", DUE_SOON: "Due within 30 days", SCHEDULED: "Scheduled" };

export const TEST_PRESETS = [
  { name: "Awaiting my review", query: { awaitingMyReview: "1" } },
  { name: "My tests", query: { mine: "1" } },
  { name: "Awaiting review", query: { status: "PENDING_REVIEW" } },
  { name: "Failed", query: { failed: "1" } },
] as const;

export const DEFICIENCY_PRESETS = [
  { name: "Open", query: { notClosed: "1" } },
  { name: "Not yet classified", query: { notClosed: "1", unclassified: "1" } },
  { name: "Awaiting retest", query: { retestPending: "1" } },
  { name: "Material weaknesses", query: { classification: "MATERIAL_WEAKNESS" } },
] as const;

export const ROLLUP_NOTE =
  "Overall effectiveness is a project default rule (effectiveness-rollup-v1): the worse of the design and operating results, and Not tested when either is missing. It is not taken from any framework, and design and operation are always shown separately.";
