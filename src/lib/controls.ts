/** Option lists and display helpers for the control library. Shared by server and client components. */
import { label } from "@/lib/format";
import type { NamedOption } from "@/lib/inventory";

const options = (values: readonly string[], name: (v: string) => string = label): NamedOption[] => values.map((id) => ({ id, name: name(id) }));

export const CONTROL_DOMAIN_OPTIONS = options([
  "GOVERNANCE",
  "RISK_MANAGEMENT",
  "ASSET_MANAGEMENT",
  "IDENTITY_AND_ACCESS",
  "DATA_PROTECTION",
  "CRYPTOGRAPHY",
  "NETWORK_SECURITY",
  "ENDPOINT_SECURITY",
  "CLOUD_SECURITY",
  "SECURE_DEVELOPMENT",
  "VULNERABILITY_MANAGEMENT",
  "CHANGE_MANAGEMENT",
  "LOGGING_AND_MONITORING",
  "INCIDENT_RESPONSE",
  "BUSINESS_CONTINUITY",
  "THIRD_PARTY",
  "AWARENESS_AND_TRAINING",
  "PHYSICAL_SECURITY",
  "PRIVACY",
  "OTHER",
]);
export const CONTROL_TYPE_OPTIONS = options(["ADMINISTRATIVE", "TECHNICAL", "PHYSICAL"]);
export const CONTROL_NATURE_OPTIONS = options(["PREVENTIVE", "DETECTIVE", "CORRECTIVE"]);
export const CONTROL_AUTOMATION_OPTIONS = options(["MANUAL", "AUTOMATED", "HYBRID"]);
export const CONTROL_IMPLEMENTATION_OPTIONS = options(["IMPLEMENTED", "PARTIALLY_IMPLEMENTED", "PLANNED", "RETIRED"]);
export const CONTROL_FREQUENCY_OPTIONS = options(["CONTINUOUS", "DAILY", "WEEKLY", "MONTHLY", "QUARTERLY", "SEMI_ANNUALLY", "ANNUALLY", "EVENT_DRIVEN"]);
export const CONTROL_MATURITY_OPTIONS = options(["INITIAL", "DEVELOPING", "DEFINED", "MANAGED", "OPTIMIZING"]);
export const DESIGNATION_OPTIONS: NamedOption[] = [
  { id: "YES", name: "Yes" },
  { id: "NO", name: "No" },
  { id: "NOT_RECORDED", name: "Not recorded" },
];
export const SCOPE_TYPE_OPTIONS: NamedOption[] = [
  { id: "BUSINESS_UNIT", name: "Business unit" },
  { id: "LEGAL_ENTITY", name: "Legal entity" },
  { id: "REGION", name: "Geography" },
  { id: "ASSET", name: "Asset" },
];

/** A key control or SOX designation as shown: a missing designation is "Not recorded", never "No". */
export function designationLabel(value: boolean | null): string {
  return value === true ? "Yes" : value === false ? "No" : "Not recorded";
}

/** The id of the register's bulk owner form, which the row checkboxes join. */
export const BULK_FORM_ID = "control-bulk-owner";
