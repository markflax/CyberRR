/**
 * Product module switch (ADR-056). The platform still contains every module; this switch controls
 * which ones are exposed in navigation, APIs, search, metrics, jobs and record links. Permissions
 * are unchanged — re-enabling a module restores prior behaviour for roles that hold its grants.
 */

import type { RecordType } from "@/server/platform/records/types";

export const PRODUCT_MODULES = [
  "risk",
  "exception",
  "inventory",
  "control",
  "policy",
  "framework",
  "soa",
  "evidence",
  "finding",
  "remediation",
  "engagement",
  "quant",
  "vendor",
  "reporting",
  "snapshot",
  "audit",
  "auditor-portal",
  "vendor-portal",
  "intelligence",
  "integration",
  "workflow-admin",
  "job-admin",
] as const;

export type ProductModule = (typeof PRODUCT_MODULES)[number];

export const DEFAULT_ENABLED_MODULES: readonly ProductModule[] = ["risk", "exception"];

const MODULE_ALIASES: Record<string, ProductModule> = {
  risks: "risk",
  exceptions: "exception",
  controls: "control",
  policies: "policy",
  frameworks: "framework",
  vendors: "vendor",
  assessments: "engagement",
  templates: "engagement",
  reporting: "reporting",
  intelligence: "intelligence",
  integrations: "integration",
};

let cachedEnabled: ReadonlySet<ProductModule> | null = null;

function parseEnabledModules(): ReadonlySet<ProductModule> {
  const raw = process.env.ENABLED_MODULES?.trim();
  if (!raw) {
    return new Set(DEFAULT_ENABLED_MODULES);
  }
  if (raw === "*" || raw.toLowerCase() === "all") {
    return new Set(PRODUCT_MODULES);
  }
  const out = new Set<ProductModule>();
  for (const part of raw.split(",")) {
    const token = part.trim().toLowerCase();
    if (!token) continue;
    const mod = (MODULE_ALIASES[token] ?? token) as ProductModule;
    if ((PRODUCT_MODULES as readonly string[]).includes(mod)) out.add(mod);
  }
  if (out.size === 0) return new Set(DEFAULT_ENABLED_MODULES);
  return out;
}

/** Modules currently enabled for this process. Parsed once per runtime from ENABLED_MODULES. */
export function enabledModules(): ReadonlySet<ProductModule> {
  if (!cachedEnabled) cachedEnabled = parseEnabledModules();
  return cachedEnabled;
}

/** @internal Tests may reset the parse cache after changing ENABLED_MODULES. */
export function resetEnabledModulesCacheForTests(): void {
  cachedEnabled = null;
}

export function isModuleEnabled(module: ProductModule): boolean {
  return enabledModules().has(module);
}

export function allModulesEnabled(): boolean {
  return enabledModules().size === PRODUCT_MODULES.length;
}

/** Path prefixes longest-first. First match wins; unmatched app paths are shell-only (allowed). */
const PATH_PREFIX_TO_MODULE: readonly { prefix: string; module: ProductModule }[] = [
  { prefix: "/api/v1/auditor-portal", module: "auditor-portal" },
  { prefix: "/auditor-portal", module: "auditor-portal" },
  { prefix: "/api/v1/vendor-portal", module: "vendor-portal" },
  { prefix: "/vendor-portal", module: "vendor-portal" },
  { prefix: "/api/v1/integrations", module: "integration" },
  { prefix: "/admin/integrations", module: "integration" },
  { prefix: "/admin/workflows", module: "workflow-admin" },
  { prefix: "/admin/jobs", module: "job-admin" },
  { prefix: "/assessments/quantitative", module: "quant" },
  { prefix: "/api/v1/intelligence", module: "intelligence" },
  { prefix: "/intelligence", module: "intelligence" },
  { prefix: "/api/v1/reporting", module: "reporting" },
  { prefix: "/reporting", module: "reporting" },
  { prefix: "/dashboard", module: "reporting" },
  { prefix: "/risk-profile", module: "reporting" },
  { prefix: "/snapshots", module: "snapshot" },
  { prefix: "/api/v1/engagements", module: "engagement" },
  { prefix: "/assessments", module: "engagement" },
  { prefix: "/api/v1/templates", module: "engagement" },
  { prefix: "/api/v1/vendors", module: "vendor" },
  { prefix: "/vendors", module: "vendor" },
  { prefix: "/api/v1/findings", module: "finding" },
  { prefix: "/findings", module: "finding" },
  { prefix: "/api/v1/remediation", module: "remediation" },
  { prefix: "/remediation", module: "remediation" },
  { prefix: "/api/v1/soa", module: "soa" },
  { prefix: "/soa", module: "soa" },
  { prefix: "/api/v1/frameworks", module: "framework" },
  { prefix: "/frameworks", module: "framework" },
  { prefix: "/obligations", module: "framework" },
  { prefix: "/api/v1/policies", module: "policy" },
  { prefix: "/policies", module: "policy" },
  { prefix: "/api/v1/controls", module: "control" },
  { prefix: "/controls", module: "control" },
  { prefix: "/api/v1/evidence", module: "evidence" },
  { prefix: "/evidence", module: "evidence" },
  { prefix: "/api/v1/assets", module: "inventory" },
  { prefix: "/api/v1/processes", module: "inventory" },
  { prefix: "/inventory", module: "inventory" },
  { prefix: "/api/v1/exceptions", module: "exception" },
  { prefix: "/exceptions", module: "exception" },
  { prefix: "/api/v1/risks", module: "risk" },
  { prefix: "/risks", module: "risk" },
  { prefix: "/admin/methodology", module: "risk" },
  { prefix: "/appetite", module: "risk" },
  { prefix: "/treatments", module: "risk" },
  { prefix: "/approvals", module: "risk" },
  { prefix: "/audit", module: "audit" },
  { prefix: "/audits", module: "audit" },
  { prefix: "/materiality", module: "reporting" },
  { prefix: "/acceptances", module: "risk" },
  { prefix: "/poam", module: "finding" },
];

const SHELL_PREFIXES = [
  "/login",
  "/api/auth",
  "/api/v1/health",
  "/api/v1/search",
  "/home",
  "/workspace",
  "/notifications",
  "/admin/users",
  "/admin/organization",
];

export function moduleForPathname(pathname: string): ProductModule | null {
  const path = pathname.split("?")[0] ?? pathname;
  for (const { prefix, module } of PATH_PREFIX_TO_MODULE) {
    if (path === prefix || path.startsWith(`${prefix}/`)) return module;
  }
  return null;
}

export function isPathAllowedForEnabledModules(pathname: string): boolean {
  const path = pathname.split("?")[0] ?? pathname;
  if (path === "/") return true;
  for (const prefix of SHELL_PREFIXES) {
    if (path === prefix || path.startsWith(`${prefix}/`)) return true;
  }
  const mod = moduleForPathname(path);
  if (!mod) return true;
  return isModuleEnabled(mod);
}

const RECORD_TYPE_MODULE: Record<RecordType, ProductModule> = {
  RISK: "risk",
  EXCEPTION: "exception",
  ASSET: "inventory",
  BUSINESS_PROCESS: "inventory",
  CONTROL: "control",
  ASSESSMENT_CONTROL: "control",
  POLICY_DOCUMENT: "policy",
  POLICY_VERSION: "policy",
  EVIDENCE: "evidence",
  ENGAGEMENT_ASSESSMENT: "engagement",
  VENDOR: "vendor",
  AUDIT_REQUEST: "audit",
};

export function moduleForRecordType(type: RecordType): ProductModule {
  return RECORD_TYPE_MODULE[type];
}

export function isRecordTypeEnabled(type: RecordType): boolean {
  return isModuleEnabled(moduleForRecordType(type));
}

const METRIC_DOMAIN_MODULE = {
  risk: "risk",
  exception: "exception",
  engagement: "engagement",
  remediation: "remediation",
  finding: "finding",
  vendor: "vendor",
  controltest: "control",
  deficiency: "control",
  obligation: "framework",
  frameworkCompliance: "framework",
  auditEngagement: "audit",
  quant: "quant",
  intelligence: "intelligence",
} as const satisfies Record<string, ProductModule>;

export function isMetricDomainEnabled(key: string): boolean {
  const mod = METRIC_DOMAIN_MODULE[key as keyof typeof METRIC_DOMAIN_MODULE];
  if (!mod) return true;
  return isModuleEnabled(mod);
}

type ScheduledJobKey =
  | "reminders"
  | "assessment_schedules"
  | "integration_sync"
  | "report_snapshots"
  | "report_schedules"
  | "analytics_alerts";

const JOB_MODULE: Record<ScheduledJobKey, ProductModule | "reminders-core"> = {
  reminders: "reminders-core",
  assessment_schedules: "engagement",
  integration_sync: "integration",
  report_snapshots: "reporting",
  report_schedules: "reporting",
  analytics_alerts: "intelligence",
};

/** Whether a scheduled job should run while modules are reduced. */
export function isJobEnabledForModules(job: ScheduledJobKey): boolean {
  const mapped = JOB_MODULE[job];
  if (mapped === "reminders-core") return true;
  return isModuleEnabled(mapped);
}

export function navModuleForHref(href: string): ProductModule | null {
  const path = href.split("?")[0] ?? href;
  return moduleForPathname(path);
}

export function isNavHrefEnabled(href: string, itemEnabled: boolean): boolean {
  if (!itemEnabled) return false;
  const mod = navModuleForHref(href);
  if (!mod) return true;
  return isModuleEnabled(mod);
}

/** Use for any UI anchor: returns the href only when its module is enabled. */
export function hrefIfAllowed(href: string | undefined): string | undefined {
  if (!href) return undefined;
  const path = href.split("?")[0] ?? href;
  return isPathAllowedForEnabledModules(path) ? href : undefined;
}