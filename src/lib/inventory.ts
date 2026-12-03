/** Option lists for inventory forms and filters. Shared by server and client components. */

export interface NamedOption {
  id: string;
  name: string;
}

export const CLASSIFICATION_OPTIONS: NamedOption[] = [
  { id: "PUBLIC", name: "Public" },
  { id: "INTERNAL", name: "Internal" },
  { id: "CONFIDENTIAL", name: "Confidential" },
  { id: "RESTRICTED", name: "Restricted" },
];

export const ASSET_KIND_OPTIONS: NamedOption[] = [
  { id: "APPLICATION", name: "Application" },
  { id: "SYSTEM", name: "System" },
  { id: "INFRASTRUCTURE", name: "Infrastructure" },
  { id: "CLOUD_RESOURCE", name: "Cloud resource" },
  { id: "DATA_STORE", name: "Data store" },
  { id: "ENDPOINT_GROUP", name: "Endpoint group" },
  { id: "OTHER", name: "Other" },
];

export const CRITICALITY_OPTIONS: NamedOption[] = [
  { id: "LOW", name: "Low" },
  { id: "MEDIUM", name: "Medium" },
  { id: "HIGH", name: "High" },
  { id: "CRITICAL", name: "Critical" },
];
