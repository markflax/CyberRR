/** Option lists and display text for the Statement of Applicability. Shared by server and client components. */
import type { NamedOption } from "@/lib/inventory";

export const SOA_APPLICABILITIES = ["APPLICABLE", "NOT_APPLICABLE"] as const;
export type SoaApplicabilityValue = (typeof SOA_APPLICABILITIES)[number];
export const SOA_APPLICABILITY_LABEL: Record<SoaApplicabilityValue, string> = {
  APPLICABLE: "Applicable",
  NOT_APPLICABLE: "Not applicable",
};
export const SOA_APPLICABILITY_OPTIONS: NamedOption[] = SOA_APPLICABILITIES.map((id) => ({ id, name: SOA_APPLICABILITY_LABEL[id] }));

export const SOA_IMPLEMENTATION_STATUSES = ["NOT_IMPLEMENTED", "PLANNED", "PARTIALLY_IMPLEMENTED", "IMPLEMENTED"] as const;
export type SoaImplementationValue = (typeof SOA_IMPLEMENTATION_STATUSES)[number];
export const SOA_IMPLEMENTATION_LABEL: Record<SoaImplementationValue, string> = {
  NOT_IMPLEMENTED: "Not implemented",
  PLANNED: "Planned",
  PARTIALLY_IMPLEMENTED: "Partially implemented",
  IMPLEMENTED: "Implemented",
};
export const SOA_IMPLEMENTATION_OPTIONS: NamedOption[] = SOA_IMPLEMENTATION_STATUSES.map((id) => ({ id, name: SOA_IMPLEMENTATION_LABEL[id] }));

export const SOA_STATUS_LABEL: Record<"DRAFT" | "IN_REVIEW", string> = {
  DRAFT: "Draft",
  IN_REVIEW: "In review",
};

/** Shown with every published version and export. An SoA records decisions; it is not a certificate. */
export const SOA_DISCLAIMER = "A Statement of Applicability records the organization's decisions. It is not evidence of certification.";

/** Shown where licensed text is left out. */
export const SOA_LICENSED_TEXT_NOTE =
  "Requirement titles and text, and the descriptions entered for framework entries, are left out of published versions and exports until the organization attests that it holds a licence for this framework's text.";
