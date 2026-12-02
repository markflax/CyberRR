import type { Permission } from "@/server/authz/permissions";

export interface NavItem {
  label: string;
  href: string;
  /** Feature flag. Modules that are not implemented stay hidden rather than showing dead links. */
  enabled: boolean;
  permission?: Permission;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

/**
 * The full product navigation. Only enabled items are rendered.
 * Enable an item when its module meets the definition of done, not before.
 */
export const NAVIGATION: NavGroup[] = [
  {
    label: "Overview",
    items: [
      { label: "Executive Dashboard", href: "/dashboard", enabled: true, permission: "dashboard.view" },
      { label: "My Workspace", href: "/workspace", enabled: true, permission: "risk.view" },
      { label: "Position Snapshots", href: "/snapshots", enabled: true, permission: "snapshot.view" },
      { label: "Enterprise Risk Profile", href: "/risk-profile", enabled: false },
      { label: "Emerging Risks", href: "/emerging-risks", enabled: false },
    ],
  },
  {
    label: "Risk Management",
    items: [
      { label: "Cyber Risk Register", href: "/risks", enabled: true, permission: "risk.view" },
      { label: "Risk Appetite and Tolerance", href: "/appetite", enabled: false },
      { label: "Risk Treatment", href: "/treatments", enabled: false },
      { label: "POA&M", href: "/poam", enabled: false },
      { label: "Risk Acceptance", href: "/acceptances", enabled: false },
      { label: "Exceptions", href: "/exceptions", enabled: false },
    ],
  },
  {
    label: "Control Assurance",
    items: [
      { label: "Controls Library", href: "/controls", enabled: true, permission: "risk.view" },
      { label: "Control Testing", href: "/control-tests", enabled: false },
      { label: "Evidence Repository", href: "/evidence", enabled: false },
      { label: "Framework Mapping", href: "/frameworks", enabled: false },
    ],
  },
  {
    label: "Governance",
    items: [
      { label: "Approvals", href: "/approvals", enabled: true, permission: "risk.view" },
      { label: "Audit History", href: "/audit", enabled: true, permission: "audit.view" },
      { label: "Incident Materiality", href: "/materiality", enabled: false },
      { label: "Board Reporting", href: "/board", enabled: false },
    ],
  },
  {
    label: "Administration",
    items: [
      { label: "Risk Methodology", href: "/admin/methodology", enabled: true, permission: "risk.view" },
      { label: "Users and Permissions", href: "/admin/users", enabled: true, permission: "user.manage" },
      { label: "Integrations", href: "/admin/integrations", enabled: false },
    ],
  },
];
