import { label } from "./format";

/** Names that differ from the key's plain wording. The keys themselves never change. */
const ROLE_LABELS: Record<string, string> = {
  SYSTEM_ADMINISTRATOR: "Platform administrator",
  SECURITY_ANALYST: "Risk analyst",
};

/** The name shown to people for a role key. */
export function roleLabel(key: string): string {
  return ROLE_LABELS[key] ?? label(key);
}

/** Role keys with a one-line summary of the authority each grants. Shown wherever roles are assigned. */
export const ROLE_SUMMARIES: { key: string; summary: string }[] = [
  { key: "SYSTEM_ADMINISTRATOR", summary: "Manages users and configuration. Cannot assess or approve risk." },
  { key: "CISO", summary: "Full risk authority. Required approver for Critical or outside-tolerance positions." },
  { key: "CYBER_RISK_MANAGER", summary: "Maintains the register: create, edit, assign owners, assess, export, manage controls." },
  { key: "SECURITY_ANALYST", summary: "Creates risks; edits and assesses risks they are named on." },
  { key: "BUSINESS_RISK_OWNER", summary: "Can be made accountable owner; edits and assesses their own risks." },
  { key: "RISK_ASSESSOR", summary: "Creates and assesses risks." },
  { key: "RISK_APPROVER", summary: "Approves or returns assessments up to High and within tolerance." },
  { key: "CONTROL_OWNER", summary: "Manages the controls library." },
  { key: "TREATMENT_OWNER", summary: "View access; can be assigned treatment actions." },
  { key: "INTERNAL_AUDITOR", summary: "View, export and audit history, including Restricted risks." },
  { key: "COMPLIANCE_MANAGER", summary: "View, export and audit history." },
  { key: "LEGAL_REVIEWER", summary: "View access, including Restricted risks." },
  { key: "FINANCE_REVIEWER", summary: "View access." },
  { key: "EXECUTIVE", summary: "View and export." },
  { key: "BOARD_VIEWER", summary: "View access to Public and Internal risks." },
  { key: "READ_ONLY_USER", summary: "View access to Public and Internal risks." },
  { key: "CONTROL_TESTER", summary: "View access, including Confidential records. Control testing arrives in a later phase." },
  { key: "VENDOR_MANAGER", summary: "Maintains vendors they are named on, confirms tiering for those vendors, and exports the inventory. View access up to Internal elsewhere." },
  { key: "PROCUREMENT", summary: "Maintains vendors they are named on and exports the inventory. Cannot confirm or override tiering. View access up to Internal elsewhere." },
  { key: "PRIVACY_OFFICER", summary: "View access, including Confidential records. Privacy review arrives in a later phase." },
  { key: "EXTERNAL_AUDITOR", summary: "Auditor portal only (G30): read-only, time-boxed access to one engagement when auditor access is enabled." },
  { key: "VENDOR_RESPONDENT", summary: "Vendor respondent portal only (G26): one invited questionnaire at a time when the portal is enabled." },
];
