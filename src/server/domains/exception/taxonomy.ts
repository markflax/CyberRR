/**
 * Default exception taxonomy. Seeded for new organizations by bootstrapOrganization and
 * backfilled for existing ones by the exception_core migration (keep the two in step).
 *
 * `requirements` are checked at submission by rules.ts:
 *   "obligations"           regulatory and contractual obligations must be stated
 *   "dataClassifications"   affected data classifications must be recorded
 *   "scope:<KIND>"          at least one included scope item of that kind
 *   "doc:<KIND>"            at least one supporting reference of that kind
 */
export interface DefaultExceptionCategory {
  code: string;
  name: string;
  parent?: string;
  /** Name of the DEFAULT_CATEGORIES risk category whose appetite statement applies. */
  riskCategory?: string;
  reviewFrequencyDays: number;
  maxDurationDays?: number;
  requirements: string[];
}

export const DEFAULT_EXCEPTION_CATEGORIES: DefaultExceptionCategory[] = [
  { code: "POLICY", name: "Policy", riskCategory: "Security governance", reviewFrequencyDays: 90, requirements: [] },
  { code: "SECURITY_STANDARD", name: "Security standard", riskCategory: "Security governance", reviewFrequencyDays: 90, requirements: [] },
  { code: "VULNERABILITY", name: "Vulnerability", riskCategory: "Vulnerability management", reviewFrequencyDays: 30, requirements: ["scope:ASSET"] },
  { code: "PATCH_MANAGEMENT", name: "Patch management", riskCategory: "Vulnerability management", reviewFrequencyDays: 30, requirements: [] },
  { code: "PATCH_OS", name: "Operating system patching", parent: "PATCH_MANAGEMENT", riskCategory: "Vulnerability management", reviewFrequencyDays: 30, requirements: [] },
  { code: "PATCH_APPLICATION", name: "Application patching", parent: "PATCH_MANAGEMENT", riskCategory: "Vulnerability management", reviewFrequencyDays: 30, requirements: [] },
  { code: "IDENTITY_ACCESS", name: "Identity and access", riskCategory: "Identity and access management", reviewFrequencyDays: 90, requirements: [] },
  { code: "IAM_MFA", name: "Multi-factor authentication", parent: "IDENTITY_ACCESS", riskCategory: "Identity and access management", reviewFrequencyDays: 90, requirements: [] },
  { code: "IAM_PRIVILEGED", name: "Privileged access", parent: "IDENTITY_ACCESS", riskCategory: "Privileged access", reviewFrequencyDays: 30, requirements: [] },
  { code: "ENDPOINT", name: "Endpoint security", riskCategory: "Endpoint security", reviewFrequencyDays: 90, requirements: [] },
  { code: "NETWORK", name: "Network security", riskCategory: "Network security", reviewFrequencyDays: 90, requirements: [] },
  { code: "CLOUD", name: "Cloud security", riskCategory: "Cloud security", reviewFrequencyDays: 90, requirements: ["scope:CLOUD_RESOURCE"] },
  { code: "DATA_PROTECTION", name: "Data protection", riskCategory: "Data protection", reviewFrequencyDays: 90, requirements: ["dataClassifications"] },
  { code: "LEGACY_TECHNOLOGY", name: "Legacy technology", riskCategory: "Technology obsolescence", reviewFrequencyDays: 90, requirements: [] },
  { code: "THIRD_PARTY", name: "Third-party security", riskCategory: "Third-party security", reviewFrequencyDays: 90, requirements: ["scope:VENDOR"] },
  { code: "APPLICATION_SECURITY", name: "Application security", riskCategory: "Application security", reviewFrequencyDays: 90, requirements: ["scope:APPLICATION"] },
  { code: "ARCHITECTURE", name: "Architecture", riskCategory: "Security governance", reviewFrequencyDays: 180, requirements: ["doc:ARCHITECTURE_DECISION"] },
  { code: "REGULATORY", name: "Regulatory", riskCategory: "Regulatory compliance", reviewFrequencyDays: 30, maxDurationDays: 90, requirements: ["obligations", "doc:LEGAL_COMPLIANCE_ASSESSMENT"] },
  { code: "BUSINESS_CONTINUITY", name: "Business continuity", riskCategory: "Business continuity", reviewFrequencyDays: 90, requirements: [] },
  { code: "M_AND_A", name: "Mergers and acquisitions", riskCategory: "Mergers and acquisitions", reviewFrequencyDays: 90, requirements: [] },
  { code: "AUDIT_FINDING_EXTENSION", name: "Audit finding extension", riskCategory: "Regulatory compliance", reviewFrequencyDays: 30, maxDurationDays: 90, requirements: ["obligations"] },
  { code: "EMERGENCY", name: "Emergency", reviewFrequencyDays: 7, maxDurationDays: 3, requirements: [] },
  { code: "AI_SECURITY", name: "AI security", riskCategory: "Artificial intelligence", reviewFrequencyDays: 90, requirements: [] },
];

/** Labels for requirement keys, used in submission messages and on the category picker. */
export function requirementLabel(key: string): string {
  if (key === "obligations") return "regulatory and contractual obligations";
  if (key === "dataClassifications") return "affected data classifications";
  const [kind, value] = key.split(":");
  const words = (value ?? "").toLowerCase().replaceAll("_", " ");
  if (kind === "scope") return `a scope item of type ${words}`;
  if (kind === "doc") return `a supporting reference of type ${words}`;
  return key;
}
