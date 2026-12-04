import type { IntegrationCatalogEntry } from "./types";

/**
 * Every integration named in the platform specification. Status is the truth for the
 * Administration → Integrations page (G20, criterion 16). Only connectors marked BUILT_* have
 * runtime implementations in this phase.
 */
export const INTEGRATION_CATALOG: readonly IntegrationCatalogEntry[] = [
  {
    key: "cisa_kev",
    name: "CISA Known Exploited Vulnerabilities",
    category: "Threat intelligence",
    description: "Public JSON catalog of CVEs with a known-exploited flag. Imported as read-only threat indicators.",
    status: "BUILT_UNVERIFIED",
    enableFlagEnv: "INTEGRATION_CISA_KEV_ENABLED",
    readOnly: true,
  },
  {
    key: "nist_nvd",
    name: "NIST National Vulnerability Database",
    category: "Threat intelligence",
    description: "Public CVE API (rate-limited). Interface planned; not scheduled in this phase.",
    status: "INTERFACE_ONLY",
    enableFlagEnv: "INTEGRATION_NIST_NVD_ENABLED",
    readOnly: true,
  },
  {
    key: "entra_directory",
    name: "Microsoft Entra ID directory sync",
    category: "Identity",
    description: "Sign-in exists; directory sync to roles and owners is not implemented.",
    status: "BUILT_UNVERIFIED",
    readOnly: true,
  },
  {
    key: "microsoft_sentinel",
    name: "Microsoft Sentinel",
    category: "Microsoft security",
    description: "Security incident and alert ingestion.",
    status: "NOT_BUILT",
    readOnly: true,
  },
  {
    key: "microsoft_defender",
    name: "Microsoft Defender",
    category: "Microsoft security",
    description: "Endpoint and identity protection signals.",
    status: "NOT_BUILT",
    readOnly: true,
  },
  {
    key: "microsoft_purview",
    name: "Microsoft Purview",
    category: "Microsoft security",
    description: "Data governance and compliance signals.",
    status: "NOT_BUILT",
    readOnly: true,
  },
  {
    key: "crowdstrike_falcon",
    name: "CrowdStrike Falcon",
    category: "Control operation",
    description: "Endpoint detection and response signals.",
    status: "NOT_BUILT",
    readOnly: true,
  },
  {
    key: "wiz",
    name: "Wiz",
    category: "Control operation",
    description: "Cloud security posture signals.",
    status: "NOT_BUILT",
    readOnly: true,
  },
  {
    key: "zscaler",
    name: "Zscaler",
    category: "Control operation",
    description: "Secure web gateway signals.",
    status: "NOT_BUILT",
    readOnly: true,
  },
  {
    key: "abnormal_security",
    name: "Abnormal Security",
    category: "Control operation",
    description: "Email security signals.",
    status: "NOT_BUILT",
    readOnly: true,
  },
  {
    key: "mimecast",
    name: "Mimecast",
    category: "Control operation",
    description: "Email security signals.",
    status: "NOT_BUILT",
    readOnly: true,
  },
  {
    key: "freshservice",
    name: "Freshservice",
    category: "Ticketing",
    description: "Remediation ticket status (read-only first).",
    status: "NOT_BUILT",
    readOnly: true,
  },
  {
    key: "vulnerability_management",
    name: "Vulnerability management platform",
    category: "Vulnerability",
    description: "Findings and asset exposure from a VM tool.",
    status: "NOT_BUILT",
    readOnly: true,
  },
  {
    key: "cmdb",
    name: "CMDB",
    category: "Inventory",
    description: "Asset inventory synchronization.",
    status: "NOT_BUILT",
    readOnly: true,
  },
  {
    key: "procurement",
    name: "Procurement system",
    category: "Third party",
    description: "Vendor and spend facts.",
    status: "NOT_BUILT",
    readOnly: true,
  },
  {
    key: "erp",
    name: "ERP",
    category: "Third party",
    description: "Financial and vendor master data.",
    status: "NOT_BUILT",
    readOnly: true,
  },
  {
    key: "securityscorecard",
    name: "SecurityScorecard",
    category: "Security ratings",
    description: "Third-party security rating data.",
    status: "NOT_BUILT",
    readOnly: true,
  },
  {
    key: "bitsight",
    name: "BitSight",
    category: "Security ratings",
    description: "Third-party security rating data.",
    status: "NOT_BUILT",
    readOnly: true,
  },
  {
    key: "upguard",
    name: "UpGuard",
    category: "Security ratings",
    description: "Third-party security rating data.",
    status: "NOT_BUILT",
    readOnly: true,
  },
  {
    key: "black_kite",
    name: "Black Kite",
    category: "Security ratings",
    description: "Third-party security rating data.",
    status: "NOT_BUILT",
    readOnly: true,
  },
  {
    key: "recorded_future",
    name: "Recorded Future",
    category: "Threat intelligence",
    description: "Commercial threat intelligence feed.",
    status: "NOT_BUILT",
    readOnly: true,
  },
  {
    key: "file_import",
    name: "File import (CSV / JSON / OSCAL)",
    category: "Data loading",
    description: "Risk and asset CSV import and framework catalog import are built in-product; no outbound connector.",
    status: "VERIFIED",
    verifiedOn: "2026-12-01",
    readOnly: true,
  },
  {
    key: "notify_email",
    name: "Email notifications (Microsoft Graph)",
    category: "Notifications",
    description: "Outbound email adapter exists but is off unless explicitly enabled.",
    status: "BUILT_UNVERIFIED",
    enableFlagEnv: "NOTIFY_EMAIL_ENABLED",
    readOnly: true,
  },
  {
    key: "notify_teams",
    name: "Teams notifications",
    category: "Notifications",
    description: "Outbound Teams adapter exists but is off unless explicitly enabled.",
    status: "BUILT_UNVERIFIED",
    enableFlagEnv: "NOTIFY_TEAMS_ENABLED",
    readOnly: true,
  },
] as const;

export function catalogByKey(key: string): IntegrationCatalogEntry | undefined {
  return INTEGRATION_CATALOG.find((e) => e.key === key);
}

export function connectorEnabledInEnvironment(entry: IntegrationCatalogEntry): boolean {
  if (!entry.enableFlagEnv) return false;
  return process.env[entry.enableFlagEnv]?.toLowerCase() === "true";
}

export function statusLabel(status: IntegrationCatalogEntry["status"]): string {
  switch (status) {
    case "NOT_BUILT":
      return "Not built";
    case "INTERFACE_ONLY":
      return "Interface only";
    case "BUILT_UNVERIFIED":
      return "Built, not verified";
    case "VERIFIED":
      return "Verified";
    default:
      return status;
  }
}