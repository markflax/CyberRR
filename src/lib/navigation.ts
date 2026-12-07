import { allModulesEnabled, isNavHrefEnabled } from "@/lib/modules";
import type { Permission } from "@/server/authz/permissions";

/** Serializable section icon id (mapped to Lucide in the client shell). */
export type NavSectionIcon = "home" | "shield" | "clipboard" | "building" | "scale" | "landmark" | "sparkles" | "settings";

export type NavCountKey = "workApprovals" | "navApprovals" | "exceptionApprovals";

export interface NavItem {
  label: string;
  href: string;
  /** Feature flag. Modules that are not implemented stay hidden rather than showing dead links. */
  enabled: boolean;
  /** Shown when the caller holds this permission, or any of them when a list is given. */
  permission?: Permission | Permission[];
  /** In-page tabs for this item. The parent's href is the default tab when one matches. */
  children?: NavItem[];
  /** When false, the URL stays in the command palette but is omitted from SectionTabs. */
  showInTabs?: boolean;
  /** A server-computed count shown beside the label. */
  countKey?: NavCountKey;
}

export interface NavSection {
  id: string;
  label: string;
  icon: NavSectionIcon;
  items: NavItem[];
}

/**
 * Navigation when ENABLED_MODULES is the default (risk and exception only). Full platform sections
 * remain in NAV_SECTIONS for when every module is enabled.
 */
export const SCOPED_NAV_SECTIONS: NavSection[] = [
  {
    id: "home",
    label: "Home",
    icon: "home",
    items: [
      { label: "Overview", href: "/home", enabled: true },
      { label: "My Work", href: "/workspace", enabled: true, countKey: "workApprovals" },
    ],
  },
  {
    id: "risk",
    label: "Risk",
    icon: "shield",
    items: [{ label: "Risk Register", href: "/risks", enabled: true, permission: "risk.view" }],
  },
  {
    id: "exceptions",
    label: "Exceptions",
    icon: "clipboard",
    items: [
      {
        label: "Exceptions",
        href: "/exceptions/register",
        enabled: true,
        permission: "exception.view",
        children: [
          { label: "Register", href: "/exceptions/register", enabled: true, permission: "exception.view" },
          { label: "Mine", href: "/exceptions/mine", enabled: true, permission: "exception.view" },
          {
            label: "My Approvals",
            href: "/exceptions/approvals",
            enabled: true,
            permission: ["exception.securityReview", "exception.accept"],
            countKey: "exceptionApprovals",
          },
          { label: "Expiring", href: "/exceptions/expiring", enabled: true, permission: "exception.view" },
          { label: "Overdue", href: "/exceptions/overdue", enabled: true, permission: "exception.view" },
          { label: "Renewals", href: "/exceptions/renewals", enabled: true, permission: "exception.view" },
          { label: "Acceptance records", href: "/exceptions/acceptances", enabled: true, permission: "exception.view" },
          { label: "History", href: "/exceptions/audit", enabled: true, permission: "audit.view" },
          { label: "Create exception", href: "/exceptions/new", enabled: true, permission: "exception.create", showInTabs: false },
        ],
      },
    ],
  },
];

/** Settings visible in the reduced product scope. */
export const SCOPED_SETTINGS_SECTION: NavSection = {
  id: "settings",
  label: "Settings",
  icon: "settings",
  items: [
    { label: "Users & Permissions", href: "/admin/users", enabled: true, permission: "user.manage" },
    { label: "Organization Structure", href: "/admin/organization", enabled: true, permission: "config.manage" },
    { label: "Risk Methodology", href: "/admin/methodology", enabled: true, permission: ["methodology.edit", "methodology.approve"] },
  ],
};

/** Primary navigation sections (UX1). Settings is pinned separately. */
export const NAV_SECTIONS: NavSection[] = [
  {
    id: "home",
    label: "Home",
    icon: "home",
    items: [
      { label: "My Work", href: "/workspace", enabled: true, countKey: "workApprovals" },
      { label: "Executive Overview", href: "/reporting", enabled: true, permission: "dashboard.view" },
      { label: "Position Snapshots", href: "/snapshots", enabled: true, permission: "snapshot.view", showInTabs: false },
      { label: "Enterprise Risk Profile", href: "/risk-profile", enabled: false },
      { label: "Emerging Risks", href: "/intelligence/emerging", enabled: true, permission: "intelligence.alert.view", showInTabs: false },
    ],
  },
  {
    id: "risk",
    label: "Risk",
    icon: "shield",
    items: [
      { label: "Risk Register", href: "/risks", enabled: true, permission: "risk.view" },
      {
        label: "Findings",
        href: "/findings",
        enabled: true,
        permission: "finding.view",
        children: [
          { label: "All", href: "/findings", enabled: true, permission: "finding.view" },
          { label: "Control deficiencies", href: "/findings?kind=DEFICIENCY&notClosed=1", enabled: true, permission: "finding.view" },
          { label: "Assessment", href: "/assessments/findings", enabled: true, permission: "finding.view" },
          { label: "Vendor", href: "/vendors/findings", enabled: true, permission: "finding.view" },
        ],
      },
      {
        label: "Remediation",
        href: "/remediation",
        enabled: true,
        permission: "finding.view",
        children: [
          { label: "Actions", href: "/remediation", enabled: true, permission: "finding.view" },
          { label: "Exception plans", href: "/exceptions/remediation", enabled: true, permission: "finding.view" },
        ],
      },
      {
        label: "Exceptions",
        href: "/exceptions/overview",
        enabled: true,
        permission: "exception.view",
        children: [
          { label: "Overview", href: "/exceptions/overview", enabled: true, permission: "exception.view" },
          { label: "Register", href: "/exceptions/register", enabled: true, permission: "exception.view" },
          { label: "Mine", href: "/exceptions/mine", enabled: true, permission: "exception.view" },
          {
            label: "My Approvals",
            href: "/exceptions/approvals",
            enabled: true,
            permission: ["exception.securityReview", "exception.accept"],
            countKey: "exceptionApprovals",
          },
          { label: "Expiring", href: "/exceptions/expiring", enabled: true, permission: "exception.view" },
          { label: "Overdue", href: "/exceptions/overdue", enabled: true, permission: "exception.view" },
          { label: "Renewals", href: "/exceptions/renewals", enabled: true, permission: "exception.view" },
          { label: "Acceptance records", href: "/exceptions/acceptances", enabled: true, permission: "exception.view" },
          { label: "History", href: "/exceptions/audit", enabled: true, permission: "audit.view" },
          { label: "Create exception", href: "/exceptions/new", enabled: true, permission: "exception.create", showInTabs: false },
        ],
      },
      {
        label: "Assets & Processes",
        href: "/inventory/assets",
        enabled: true,
        permission: "inventory.view",
        children: [
          { label: "Assets", href: "/inventory/assets", enabled: true, permission: "inventory.view" },
          { label: "Business processes", href: "/inventory/processes", enabled: true, permission: "inventory.view" },
        ],
      },
      { label: "Risk Appetite and Tolerance", href: "/appetite", enabled: false },
      { label: "Risk Treatment", href: "/treatments", enabled: false },
      { label: "POA&M", href: "/poam", enabled: false },
      { label: "Risk Acceptance", href: "/acceptances", enabled: false },
    ],
  },
  {
    id: "assessments",
    label: "Assessments",
    icon: "clipboard",
    items: [
      {
        label: "Assessments",
        href: "/assessments",
        enabled: true,
        permission: "engagement.view",
        children: [
          { label: "Overview", href: "/assessments", enabled: true, permission: "engagement.view" },
          { label: "All", href: "/assessments/all", enabled: true, permission: "engagement.view" },
          { label: "Campaigns", href: "/assessments/campaigns", enabled: true, permission: "engagement.view" },
          { label: "Scheduled", href: "/assessments/scheduled", enabled: true, permission: "engagement.view" },
          { label: "History", href: "/assessments/history", enabled: true, permission: "engagement.view" },
        ],
      },
      { label: "Quantitative Analysis", href: "/assessments/quantitative", enabled: true, permission: "quant.view" },
      {
        label: "Templates",
        href: "/assessments/templates",
        enabled: true,
        permission: "template.view",
        children: [
          { label: "Templates", href: "/assessments/templates", enabled: true, permission: "template.view" },
          { label: "Builder", href: "/assessments/builder", enabled: true, permission: "template.manage" },
        ],
      },
    ],
  },
  {
    id: "third-parties",
    label: "Third Parties",
    icon: "building",
    items: [
      {
        label: "Vendors",
        href: "/vendors/inventory",
        enabled: true,
        permission: "vendor.view",
        children: [
          { label: "Inventory", href: "/vendors/inventory", enabled: true, permission: "vendor.view" },
          { label: "Intake", href: "/vendors/intake", enabled: true, permission: "vendor.view" },
          { label: "Due diligence", href: "/vendors/due-diligence", enabled: true, permission: "vendor.view" },
          { label: "Contracts", href: "/vendors/contracts", enabled: true, permission: "vendor.view" },
          { label: "Offboarding", href: "/vendors/offboarding", enabled: true, permission: "vendor.view" },
          { label: "Monitoring", href: "/vendors/monitoring", enabled: true, permission: "vendor.view" },
          { label: "Fourth-party", href: "/vendors/fourth-party", enabled: true, permission: "vendor.view" },
          { label: "Overview", href: "/vendors", enabled: true, permission: "vendor.view", showInTabs: false },
        ],
      },
      {
        label: "Vendor Assessments",
        href: "/vendors/assessments",
        enabled: true,
        permission: ["engagement.view", "template.view", "finding.view", "exception.view"],
        children: [
          { label: "Assessments", href: "/vendors/assessments", enabled: true, permission: "engagement.view" },
          { label: "Questionnaires", href: "/vendors/questionnaires", enabled: true, permission: "template.view" },
          { label: "Findings", href: "/vendors/findings", enabled: true, permission: "finding.view" },
          { label: "Exceptions", href: "/vendors/exceptions", enabled: true, permission: "exception.view" },
        ],
      },
      { label: "Reporting", href: "/vendors/reporting", enabled: true, permission: "vendor.view" },
    ],
  },
  {
    id: "compliance",
    label: "Compliance",
    icon: "scale",
    items: [
      {
        label: "Policies",
        href: "/policies",
        enabled: true,
        permission: "policy.view",
        children: [
          { label: "Library", href: "/policies", enabled: true, permission: "policy.view" },
          { label: "Policy exceptions", href: "/policies/exceptions", enabled: true, permission: "exception.view" },
        ],
      },
      {
        label: "Controls",
        href: "/controls/overview",
        enabled: true,
        permission: "control.view",
        children: [
          { label: "Overview", href: "/controls/overview", enabled: true, permission: "control.view" },
          { label: "Library", href: "/controls", enabled: true, permission: "control.view" },
          { label: "Testing", href: "/controls/tests", enabled: true, permission: "control.view" },
          { label: "Assessments", href: "/controls/assessments", enabled: true, permission: "engagement.view" },
          { label: "Deficiencies", href: "/controls/deficiencies", enabled: true, permission: "finding.view" },
          { label: "History", href: "/controls/history", enabled: true, permission: "audit.view" },
        ],
      },
      {
        label: "Frameworks",
        href: "/frameworks",
        enabled: true,
        permission: "framework.view",
        children: [
          { label: "Library", href: "/frameworks", enabled: true, permission: "framework.view" },
          { label: "Mapping", href: "/frameworks/mapping", enabled: true, permission: "framework.view" },
          { label: "Obligations", href: "/obligations", enabled: true, permission: "framework.view" },
        ],
      },
      { label: "Statement of Applicability", href: "/soa", enabled: true, permission: "soa.view" },
      { label: "Evidence", href: "/evidence", enabled: true, permission: "evidence.view" },
    ],
  },
  {
    id: "governance",
    label: "Governance & Reporting",
    icon: "landmark",
    items: [
      {
        label: "Reporting",
        href: "/reporting",
        enabled: true,
        permission: "dashboard.view",
        children: [
          { label: "Executive Overview", href: "/reporting", enabled: true, permission: "dashboard.view" },
          { label: "Risk Posture", href: "/dashboard", enabled: true, permission: "dashboard.view" },
          { label: "Third-Party Risk", href: "/reporting/vendors", enabled: true, permission: "vendor.view" },
          { label: "Remediation", href: "/reporting/remediation", enabled: true, permission: "finding.view" },
          { label: "Audit Readiness", href: "/reporting/audits", enabled: true, permission: "audit.engagement.view" },
          { label: "Exceptions Overview", href: "/exceptions/overview", enabled: true, permission: "exception.view" },
          { label: "Framework Compliance", href: "/reporting/frameworks", enabled: true, permission: "framework.view" },
          { label: "Control Effectiveness", href: "/reporting/controls", enabled: true, permission: "control.view" },
          { label: "Regulatory Obligations", href: "/reporting/obligations", enabled: true, permission: "framework.view" },
          { label: "Reporting Snapshots", href: "/reporting/snapshots", enabled: true, permission: "reporting.snapshot.view" },
          { label: "Board Dashboard", href: "/reporting/board", enabled: true, permission: "reporting.board.view" },
          { label: "Report Builder", href: "/reporting/builder", enabled: true, permission: "reporting.template.view" },
          { label: "Scheduled Reports", href: "/reporting/scheduled", enabled: true, permission: "reporting.template.view" },
        ],
      },
      {
        label: "Approvals",
        href: "/approvals",
        enabled: true,
        permission: ["risk.view", "policy.approve", "framework.approveMapping", "soa.approve", "template.approve", "engagement.approve"],
        countKey: "navApprovals",
      },
      { label: "Position Snapshots", href: "/snapshots", enabled: true, permission: "snapshot.view", showInTabs: false },
      { label: "Audit History", href: "/audit", enabled: true, permission: "audit.view" },
      { label: "Incident Materiality", href: "/materiality", enabled: false },
    ],
  },
  {
    id: "intelligence",
    label: "AI & Analytics",
    icon: "sparkles",
    items: [
      {
        label: "Intelligence",
        href: "/intelligence",
        enabled: true,
        permission: "intelligence.alert.view",
        children: [
          { label: "Overview", href: "/intelligence", enabled: true, permission: "intelligence.alert.view" },
          { label: "Emerging Risks", href: "/intelligence/emerging", enabled: true, permission: "intelligence.alert.view" },
          { label: "Threat Intelligence", href: "/intelligence/threats", enabled: true, permission: "intelligence.alert.view" },
          { label: "Executive Insights", href: "/intelligence/insights", enabled: true, permission: ["intelligence.alert.view", "reporting.snapshot.view"] },
          { label: "AI Risk Analyst", href: "/intelligence/analyst", enabled: false },
          { label: "Predictive Analytics", href: "/intelligence/forecasts", enabled: false },
          { label: "Risk Correlation", href: "/intelligence/correlation", enabled: false },
          { label: "Scenario Analysis", href: "/intelligence/scenarios", enabled: false },
          { label: "Remediation Prioritization", href: "/intelligence/prioritization", enabled: false },
          { label: "AI Recommendations", href: "/intelligence/recommendations", enabled: false },
          { label: "AI Governance", href: "/intelligence/governance", enabled: false },
          { label: "Model Configuration", href: "/intelligence/models", enabled: false },
        ],
      },
    ],
  },
];

/** Pinned at the bottom of the sidebar for admin-capable roles. */
export const SETTINGS_SECTION: NavSection = {
  id: "settings",
  label: "Settings",
  icon: "settings",
  items: [
    { label: "Users & Permissions", href: "/admin/users", enabled: true, permission: "user.manage" },
    { label: "Organization Structure", href: "/admin/organization", enabled: true, permission: "config.manage" },
    { label: "Workflow Definitions", href: "/admin/workflows", enabled: true, permission: ["workflow.manage", "workflow.approve"] },
    { label: "Scheduled Jobs", href: "/admin/jobs", enabled: true, permission: "job.view" },
    { label: "Integrations", href: "/admin/integrations", enabled: true, permission: "integration.view" },
    {
      label: "Risk Methodology",
      href: "/admin/methodology",
      enabled: true,
      permission: ["methodology.edit", "methodology.approve"],
    },
    {
      label: "Assessment Configuration",
      href: "/assessments/configuration",
      enabled: true,
      permission: ["methodology.edit", "methodology.approve", "template.manage"],
    },
  ],
};

/** @deprecated Use NAV_SECTIONS. Kept so older tests can migrate gradually. */
export interface NavGroup {
  label: string;
  items: NavItem[];
}

/** Sections for the current ENABLED_MODULES configuration. */
export function activeNavSections(): NavSection[] {
  return allModulesEnabled() ? NAV_SECTIONS : SCOPED_NAV_SECTIONS;
}

export function activeSettingsSection(): NavSection {
  return allModulesEnabled() ? SETTINGS_SECTION : SCOPED_SETTINGS_SECTION;
}

/** Flattened groups for legacy callers (unit tests). */
export const NAVIGATION: NavGroup[] = [...NAV_SECTIONS, SETTINGS_SECTION].map((s) => ({ label: s.label, items: s.items }));

const PATH_ONLY = (href: string) => href.split("?")[0] ?? href;

/** Whether `pathname` is this nav target or a record page under it. */
export function navHrefActive(pathname: string, href: string): boolean {
  const path = PATH_ONLY(href);
  return pathname === path || pathname.startsWith(`${path}/`);
}

/** True when the current page belongs to this item's tab section (including record URLs). */
export function navItemInSection(pathname: string, item: NavItem): boolean {
  const roots = item.children?.length ? [item.href, ...item.children.map((c) => c.href)] : [item.href];
  return roots.some((href) => navHrefActive(pathname, href));
}

export function tabItems(item: NavItem): NavItem[] {
  return (item.children ?? []).filter((c) => c.enabled && c.showInTabs !== false);
}

export interface SectionTabLink {
  label: string;
  href: string;
  count?: number;
}

/** The tab strip for the current path, if any. */
export function sectionTabsForPath(pathname: string, sections: NavSection[]): { label: string; tabs: SectionTabLink[] } | null {
  for (const section of sections) {
    for (const item of section.items) {
      if (!item.enabled || !item.children?.length) continue;
      if (!navItemInSection(pathname, item)) continue;
      return { label: item.label, tabs: tabItems(item).map((t) => ({ label: t.label, href: t.href })) };
    }
  }
  return null;
}

export interface PalettePage {
  label: string;
  href: string;
}

/** Every enabled page URL for the command palette (parents and tabs). */
export function commandPalettePages(sections: NavSection[]): PalettePage[] {
  const out: PalettePage[] = [];
  const seen = new Set<string>();
  const add = (label: string, href: string, enabled: boolean) => {
    if (!isNavHrefEnabled(href, enabled) || seen.has(href)) return;
    seen.add(href);
    out.push({ label, href });
  };
  for (const section of sections) {
    for (const item of section.items) {
      if (!item.enabled) continue;
      if (item.children?.length) {
        for (const child of item.children) {
          if (child.enabled) add(`${item.label} › ${child.label}`, child.href, child.enabled);
        }
      } else {
        add(item.label, item.href, item.enabled);
      }
    }
  }
  return out;
}

export function adminCapable(visibleSettingsCount: number): boolean {
  return visibleSettingsCount > 0;
}

/** Whether a nav item should appear for the signed-in user, including the module switch. */
export function navItemVisible(
  item: NavItem,
  holdsPermission: (item: NavItem) => boolean,
): boolean {
  if (!isNavHrefEnabled(item.href, item.enabled)) return false;
  return holdsPermission(item);
}