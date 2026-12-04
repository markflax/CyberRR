import type { Permission } from "@/server/authz/permissions";

export interface NavItem {
  label: string;
  href: string;
  /** Feature flag. Modules that are not implemented stay hidden rather than showing dead links. */
  enabled: boolean;
  /** Shown when the caller holds this permission, or any of them when a list is given. */
  permission?: Permission | Permission[];
  /** One level of sub-items, shown under the parent. The parent's href is the default sub-item. */
  children?: NavItem[];
  /** A server-computed count shown beside the label. */
  countKey?: "exceptionApprovals";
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
      { label: "My Work", href: "/workspace", enabled: true },
      { label: "Notifications", href: "/notifications", enabled: true },
      { label: "Position Snapshots", href: "/snapshots", enabled: true, permission: "snapshot.view" },
      { label: "Enterprise Risk Profile", href: "/risk-profile", enabled: false },
      { label: "Emerging Risks", href: "/emerging-risks", enabled: false },
    ],
  },
  {
    label: "Risk Management",
    items: [
      { label: "Cyber Risk Register", href: "/risks", enabled: true, permission: "risk.view" },
      { label: "Findings", href: "/findings", enabled: true, permission: "finding.view" },
      { label: "Remediation Actions", href: "/remediation", enabled: true, permission: "finding.view" },
      { label: "Risk Appetite and Tolerance", href: "/appetite", enabled: false },
      { label: "Risk Treatment", href: "/treatments", enabled: false },
      { label: "POA&M", href: "/poam", enabled: false },
      { label: "Risk Acceptance", href: "/acceptances", enabled: false },
      {
        label: "Exception Management",
        href: "/exceptions/register",
        enabled: true,
        permission: "exception.view",
        children: [
          { label: "Exception Overview", href: "/exceptions/overview", enabled: true, permission: "exception.view" },
          { label: "Exception Register", href: "/exceptions/register", enabled: true, permission: "exception.view" },
          { label: "Create Exception", href: "/exceptions/new", enabled: true, permission: "exception.create" },
          { label: "My Exceptions", href: "/exceptions/mine", enabled: true, permission: "exception.view" },
          {
            label: "My Approvals",
            href: "/exceptions/approvals",
            enabled: true,
            permission: ["exception.securityReview", "exception.accept"],
            countKey: "exceptionApprovals",
          },
          { label: "Expiring Exceptions", href: "/exceptions/expiring", enabled: true, permission: "exception.view" },
          { label: "Overdue Exceptions", href: "/exceptions/overdue", enabled: true, permission: "exception.view" },
          { label: "Compensating Controls", href: "/exceptions/controls", enabled: false },
          { label: "Remediation Plans", href: "/exceptions/remediation", enabled: true, permission: "finding.view" },
          { label: "Renewal Requests", href: "/exceptions/renewals", enabled: true, permission: "exception.view" },
          { label: "Risk Acceptance Records", href: "/exceptions/acceptances", enabled: true, permission: "exception.view" },
          { label: "Reports and Analytics", href: "/exceptions/reports", enabled: false },
          { label: "Audit History", href: "/exceptions/audit", enabled: true, permission: "audit.view" },
          { label: "Administration", href: "/exceptions/admin", enabled: false },
        ],
      },
    ],
  },
  {
    label: "Organization Context",
    items: [
      { label: "Asset Inventory", href: "/inventory/assets", enabled: true, permission: "inventory.view" },
      { label: "Business Processes", href: "/inventory/processes", enabled: true, permission: "inventory.view" },
    ],
  },
  {
    // Blade 3 (G9). Tabs that later phases build stay disabled until then.
    label: "Policy and Control Mapping",
    items: [
      {
        label: "Policy and Control Mapping",
        href: "/controls",
        enabled: true,
        permission: ["control.view", "policy.view", "evidence.view", "framework.view", "soa.view"],
        children: [
          { label: "Overview", href: "/controls/overview", enabled: true, permission: "control.view" },
          { label: "Policy Library", href: "/policies", enabled: true, permission: "policy.view" },
          { label: "Control Library", href: "/controls", enabled: true, permission: "control.view" },
          { label: "Framework Library", href: "/frameworks", enabled: true, permission: "framework.view" },
          { label: "Framework Mapping", href: "/frameworks/mapping", enabled: true, permission: "framework.view" },
          { label: "Statement of Applicability", href: "/soa", enabled: true, permission: "soa.view" },
          { label: "Control Assessments", href: "/controls/assessments", enabled: true, permission: "engagement.view" },
          { label: "Control Testing", href: "/controls/tests", enabled: true, permission: "control.view" },
          { label: "Evidence Library", href: "/evidence", enabled: true, permission: "evidence.view" },
          { label: "Control Deficiencies", href: "/controls/deficiencies", enabled: true, permission: "finding.view" },
          { label: "Policy Exceptions", href: "/policies/exceptions", enabled: true, permission: "exception.view" },
          { label: "Compliance Obligations", href: "/obligations", enabled: true, permission: "framework.view" },
          { label: "Change History", href: "/controls/history", enabled: true, permission: "audit.view" },
        ],
      },
    ],
  },
  {
    label: "Third-Party Risk Management",
    items: [
      {
        label: "Third-Party Risk Management",
        href: "/vendors/inventory",
        enabled: true,
        permission: "vendor.view",
        children: [
          { label: "Overview", href: "/vendors", enabled: true, permission: "vendor.view" },
          { label: "Vendor Inventory", href: "/vendors/inventory", enabled: true, permission: "vendor.view" },
          { label: "Vendor Intake", href: "/vendors/intake", enabled: true, permission: "vendor.view" },
          { label: "Due Diligence", href: "/vendors/due-diligence", enabled: true, permission: "vendor.view" },
          { label: "Questionnaires", href: "/vendors/questionnaires", enabled: true, permission: "template.view" },
          { label: "Vendor Assessments", href: "/vendors/assessments", enabled: true, permission: "engagement.view" },
          { label: "Contract Reviews", href: "/vendors/contracts", enabled: true, permission: "vendor.view" },
          { label: "Continuous Monitoring", href: "/vendors/monitoring", enabled: true, permission: "vendor.view" },
          { label: "Fourth-Party Risk", href: "/vendors/fourth-party", enabled: true, permission: "vendor.view" },
          { label: "Findings and Remediation", href: "/vendors/findings", enabled: true, permission: "finding.view" },
          { label: "Vendor Exceptions", href: "/vendors/exceptions", enabled: true, permission: "exception.view" },
          { label: "Offboarding", href: "/vendors/offboarding", enabled: true, permission: "vendor.view" },
          { label: "Reporting", href: "/vendors/reporting", enabled: false },
        ],
      },
    ],
  },
  {
    label: "Automated Risk Assessments",
    items: [
      {
        label: "Automated Risk Assessments",
        href: "/assessments/templates",
        enabled: true,
        permission: "template.view",
        children: [
          { label: "Overview", href: "/assessments", enabled: true, permission: "engagement.view" },
          { label: "All Assessments", href: "/assessments/all", enabled: true, permission: "engagement.view" },
          { label: "Templates", href: "/assessments/templates", enabled: true, permission: "template.view" },
          { label: "Campaigns", href: "/assessments/campaigns", enabled: true, permission: "engagement.view" },
          { label: "Builder", href: "/assessments/builder", enabled: true, permission: "template.manage" },
          { label: "Quantitative Analysis", href: "/assessments/quantitative", enabled: true, permission: "quant.view" },
          { label: "Scheduled", href: "/assessments/scheduled", enabled: true, permission: "engagement.view" },
          { label: "Findings", href: "/assessments/findings", enabled: true, permission: "finding.view" },
          { label: "History", href: "/assessments/history", enabled: true, permission: "engagement.view" },
          { label: "Configuration", href: "/assessments/configuration", enabled: true, permission: "risk.view" },
        ],
      },
    ],
  },
  {
    label: "Governance",
    items: [
      { label: "Approvals", href: "/approvals", enabled: true, permission: ["risk.view", "policy.approve", "framework.approveMapping", "soa.approve", "template.approve", "engagement.approve"] },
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
      { label: "Organization Structure", href: "/admin/organization", enabled: true, permission: "config.manage" },
      { label: "Workflow Definitions", href: "/admin/workflows", enabled: true, permission: ["workflow.manage", "workflow.approve"] },
      { label: "Scheduled Jobs", href: "/admin/jobs", enabled: true, permission: "job.view" },
      { label: "Integrations", href: "/admin/integrations", enabled: true, permission: "integration.view" },
    ],
  },
];
