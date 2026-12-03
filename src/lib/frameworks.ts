/** Option lists and display text for the framework library, mapping and obligations. Shared by server and client components. */
import { RATING_CLASS, label } from "@/lib/format";
import type { NamedOption } from "@/lib/inventory";

const options = (values: readonly string[], name: (v: string) => string = label): NamedOption[] => values.map((id) => ({ id, name: name(id) }));

/** Shown wherever a mapping is displayed. A mapping records a judgment about coverage; it proves nothing. */
export const MAPPING_DISCLAIMER = "Mapping is not evidence of compliance.";

export const FRAMEWORK_KINDS = ["FRAMEWORK", "REGULATION", "CONTRACTUAL", "INTERNAL"] as const;
export const FRAMEWORK_KIND_OPTIONS = options(FRAMEWORK_KINDS);

export const LICENCE_TYPES = ["PUBLIC_DOMAIN", "OPEN_WITH_ATTRIBUTION", "CUSTOMER_LICENSED", "IDENTIFIERS_ONLY"] as const;
export const LICENCE_LABEL: Record<(typeof LICENCE_TYPES)[number], string> = {
  PUBLIC_DOMAIN: "Public domain",
  OPEN_WITH_ATTRIBUTION: "Open, with attribution",
  CUSTOMER_LICENSED: "Customer licensed",
  IDENTIFIERS_ONLY: "Identifiers only",
};
export const LICENCE_OPTIONS = options(LICENCE_TYPES, (v) => LICENCE_LABEL[v as (typeof LICENCE_TYPES)[number]]);

export const CONTENT_SCOPES = ["FULL_TEXT", "TITLES_ONLY", "IDENTIFIERS_ONLY"] as const;
export const CONTENT_SCOPE_LABEL: Record<(typeof CONTENT_SCOPES)[number], string> = {
  FULL_TEXT: "Identifiers, titles and text",
  TITLES_ONLY: "Identifiers and titles",
  IDENTIFIERS_ONLY: "Identifiers only",
};
export const CONTENT_SCOPE_OPTIONS = options(CONTENT_SCOPES, (v) => CONTENT_SCOPE_LABEL[v as (typeof CONTENT_SCOPES)[number]]);

export const IMPORT_FORMATS = ["OSCAL", "JSON", "CSV"] as const;
export const IMPORT_FORMAT_OPTIONS: NamedOption[] = [
  { id: "OSCAL", name: "OSCAL catalog (JSON)" },
  { id: "JSON", name: "CyberRR catalog (JSON)" },
  { id: "CSV", name: "CSV" },
];

export const VERSION_STATUS_LABEL: Record<string, string> = {
  DRAFT: "Draft",
  PENDING_APPROVAL: "Awaiting activation",
  ACTIVE: "Active",
  SUPERSEDED: "Superseded",
  REJECTED: "Rejected",
};

export const APPLICABILITY_STATUSES = ["APPLICABLE", "NOT_APPLICABLE", "UNDER_REVIEW"] as const;
export const APPLICABILITY_OPTIONS = options(APPLICABILITY_STATUSES);

export const COVERAGES = ["FULL", "PARTIAL", "SUPPORTING", "NONE", "NOT_APPLICABLE", "PENDING_VALIDATION"] as const;
export type Coverage = (typeof COVERAGES)[number];
export const COVERAGE_LABEL: Record<Coverage, string> = {
  FULL: "Full",
  PARTIAL: "Partial",
  SUPPORTING: "Supporting",
  NONE: "None",
  NOT_APPLICABLE: "Not applicable",
  PENDING_VALIDATION: "Pending validation",
};
export const COVERAGE_HELP: Record<Coverage, string> = {
  FULL: "The control is designed to meet the whole requirement.",
  PARTIAL: "The control meets part of the requirement; other controls or work are needed.",
  SUPPORTING: "The control contributes to the requirement without meeting any part of it on its own.",
  NONE: "The control was considered and does not address the requirement.",
  NOT_APPLICABLE: "The requirement does not apply where this control operates.",
  PENDING_VALIDATION: "Coverage has not been judged yet.",
};
export const COVERAGE_OPTIONS = options(COVERAGES, (v) => COVERAGE_LABEL[v as Coverage]);
const NEUTRAL = "border-line bg-surface-2 text-fg";
const MUTED = "border-line bg-surface-2 text-muted";
export const COVERAGE_CLASS: Record<Coverage, string> = {
  FULL: RATING_CLASS.LOW,
  PARTIAL: RATING_CLASS.MODERATE,
  SUPPORTING: NEUTRAL,
  NONE: MUTED,
  NOT_APPLICABLE: MUTED,
  PENDING_VALIDATION: MUTED,
};

export const MAPPING_STATUSES = ["DRAFT", "IN_REVIEW", "APPROVED", "RETIRED"] as const;
export const MAPPING_STATUS_OPTIONS = options(MAPPING_STATUSES);

export const OBLIGATION_TYPES = ["NOTIFICATION", "DISCLOSURE", "RECORD_KEEPING", "SAFEGUARD", "GOVERNANCE", "ASSESSMENT", "RIGHTS_REQUEST"] as const;
export const OBLIGATION_TYPE_OPTIONS = options(OBLIGATION_TYPES);

export const DEADLINE_KINDS = ["EVENT_DRIVEN", "RECURRING", "FIXED_DATE", "RETENTION"] as const;
export const DEADLINE_KIND_LABEL: Record<(typeof DEADLINE_KINDS)[number], string> = {
  EVENT_DRIVEN: "After an event",
  RECURRING: "Recurring",
  FIXED_DATE: "Fixed date",
  RETENTION: "Retention period",
};
export const DEADLINE_KIND_OPTIONS = options(DEADLINE_KINDS, (v) => DEADLINE_KIND_LABEL[v as (typeof DEADLINE_KINDS)[number]]);

export const PERIOD_UNITS = ["HOURS", "DAYS", "BUSINESS_DAYS", "MONTHS", "YEARS"] as const;
export const PERIOD_UNIT_OPTIONS = options(PERIOD_UNITS);

/** "72 hours", "4 business days", "1 month". */
export function periodText(value: number | null, unit: string | null): string | null {
  if (value === null || unit === null) return null;
  const word = label(unit).toLowerCase();
  return `${value} ${value === 1 ? word.replace(/s$/, "") : word}`;
}
