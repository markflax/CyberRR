import { describe, expect, it } from "vitest";
import { RoleKey } from "@/generated/prisma/enums";
import { designationLabel } from "@/lib/controls";
import { NAVIGATION, type NavItem } from "@/lib/navigation";
import { can, type RequestContext } from "@/server/authz/authorize";
import { PERMISSIONS } from "@/server/authz/permissions";
import { compensationBlocker, designationFromValue, designationValue, parseSelections, reassignmentBlocker, SCOPE_TARGET_FIELD } from "@/server/domains/control/rules";
import {
  bulkReassignSchema,
  CHANGE_HISTORY_RECORD_TYPES,
  CONTROL_COLUMNS,
  controlFilterSchema,
  controlInputSchema,
  controlListQuerySchema,
  designationSchema,
  MAX_BULK_CONTROLS,
} from "@/server/domains/control/schemas";
import { viewPath, viewQuerySchemaFor } from "@/server/domains/savedview/rules";

const ALL_ROLES = Object.values(RoleKey);
const EXTERNAL: RoleKey[] = ["EXTERNAL_AUDITOR", "VENDOR_RESPONDENT"];
const ctx = (roles: RoleKey[]): RequestContext => ({ userId: "me", organizationId: "org-a", roles, scope: null, name: "Test", email: "t@example.test", correlationId: "c" });
const holders = (permission: (typeof PERMISSIONS)[number]) => ALL_ROLES.filter((r) => can(ctx([r]), permission)).sort();

describe("control library permissions", () => {
  it("defines view, manage, classify and export", () => {
    expect(PERMISSIONS).toEqual(expect.arrayContaining(["control.view", "control.manage", "control.classify", "control.export"]));
  });

  it("lets exactly the roles that can read risks read the control library, so G9 changes no one's visibility", () => {
    expect(holders("control.view")).toEqual(holders("risk.view"));
    for (const role of EXTERNAL) expect(can(ctx([role]), "control.view"), role).toBe(false);
  });

  it("keeps control.manage with the CISO, the risk manager and control owners", () => {
    expect(holders("control.manage")).toEqual(["CISO", "CONTROL_OWNER", "CYBER_RISK_MANAGER"]);
  });

  it("restricts key control and SOX designation to the CISO, the risk manager and the compliance manager", () => {
    expect(holders("control.classify")).toEqual(["CISO", "COMPLIANCE_MANAGER", "CYBER_RISK_MANAGER"]);
    expect(can(ctx(["CONTROL_OWNER"]), "control.classify")).toBe(false);
    expect(can(ctx(["READ_ONLY_USER"]), "control.manage")).toBe(false);
  });

  it("lets the CISO, risk manager, internal audit and compliance export the library", () => {
    expect(holders("control.export")).toEqual(["CISO", "COMPLIANCE_MANAGER", "CYBER_RISK_MANAGER", "INTERNAL_AUDITOR"]);
  });
});

describe("control input", () => {
  const base = { name: "Quarterly firewall review", nature: "DETECTIVE" };

  it("leaves every new library field empty when not given, never defaulted", () => {
    const parsed = controlInputSchema.parse({ ...base, domain: "", controlType: "", frequency: "", testingFrequency: "", maturity: "", category: "", operatorId: "", businessOwnerId: "" });
    expect(parsed.domain).toBeUndefined();
    expect(parsed.controlType).toBeUndefined();
    expect(parsed.frequency).toBeUndefined();
    expect(parsed.testingFrequency).toBeUndefined();
    expect(parsed.maturity).toBeUndefined();
    expect(parsed.category).toBeUndefined();
    expect(parsed.operatorId).toBeUndefined();
    expect(parsed.businessOwnerId).toBeUndefined();
  });

  it("accepts the library fields and refuses values outside the lists", () => {
    expect(controlInputSchema.parse({ ...base, domain: "NETWORK_SECURITY", controlType: "TECHNICAL", frequency: "QUARTERLY", maturity: "DEFINED" })).toMatchObject({ domain: "NETWORK_SECURITY", frequency: "QUARTERLY" });
    expect(controlInputSchema.safeParse({ ...base, domain: "NIST_CSF" }).success).toBe(false);
    expect(controlInputSchema.safeParse({ ...base, frequency: "HOURLY" }).success).toBe(false);
    expect(controlInputSchema.safeParse({ ...base, nature: "" }).success).toBe(false);
  });

  it("has no key control or SOX field: those are designated separately", () => {
    expect(Object.keys(controlInputSchema.shape)).not.toContain("keyControl");
    expect(Object.keys(controlInputSchema.shape)).not.toContain("soxRelevant");
  });

  it("requires a rationale and a row version to change a designation", () => {
    expect(designationSchema.safeParse({ keyControl: "YES", soxRelevant: "NOT_RECORDED", rationale: "Annual review", rowVersion: "3" }).success).toBe(true);
    expect(designationSchema.safeParse({ keyControl: "YES", soxRelevant: "NO", rationale: "short", rowVersion: 1 }).success).toBe(false);
    expect(designationSchema.safeParse({ keyControl: "YES", soxRelevant: "NO", rationale: "Annual review" }).success).toBe(false);
    expect(designationSchema.safeParse({ keyControl: "MAYBE", soxRelevant: "NO", rationale: "Annual review", rowVersion: 1 }).success).toBe(false);
  });
});

describe("designations", () => {
  it("maps yes, no and not recorded without treating a missing designation as no", () => {
    expect(designationFromValue("YES")).toBe(true);
    expect(designationFromValue("NO")).toBe(false);
    expect(designationFromValue("NOT_RECORDED")).toBeNull();
    expect(designationValue(null)).toBe("NOT_RECORDED");
    expect(designationValue(false)).toBe("NO");
    expect(designationLabel(null)).toBe("Not recorded");
    expect(designationLabel(false)).toBe("No");
  });
});

describe("applicability", () => {
  it("names one target column per scope type", () => {
    expect(SCOPE_TARGET_FIELD).toEqual({ BUSINESS_UNIT: "businessUnitId", LEGAL_ENTITY: "legalEntityId", REGION: "regionId", ASSET: "assetId" });
  });
});

describe("compensating controls", () => {
  const ok = { controlId: "a", compensatingControlId: "b", alreadyRecorded: false, reciprocal: false, compensatingRetired: false };

  it("allows a new pair of different, active controls", () => {
    expect(compensationBlocker(ok)).toBeNull();
  });

  it("refuses self-compensation, duplicates, reciprocal pairs and retired controls", () => {
    expect(compensationBlocker({ ...ok, compensatingControlId: "a" })).toMatch(/itself/);
    expect(compensationBlocker({ ...ok, alreadyRecorded: true })).toMatch(/already recorded/);
    expect(compensationBlocker({ ...ok, reciprocal: true })).toMatch(/each other/);
    expect(compensationBlocker({ ...ok, compensatingRetired: true })).toMatch(/retired/);
  });
});

describe("bulk owner reassignment", () => {
  it("reads id and row version from each selection and flags a control selected twice", () => {
    expect(parseSelections(["c1:3", "c2:1"])).toEqual({ selections: [{ id: "c1", rowVersion: 3 }, { id: "c2", rowVersion: 1 }], duplicate: false });
    expect(parseSelections(["c1:3", "c1:4"]).duplicate).toBe(true);
  });

  it("accepts at most the limit, each with a row version, and requires a reason", () => {
    const valid = { selected: ["c1:1"], ownerId: "u1", reason: "Team reorganization" };
    expect(bulkReassignSchema.safeParse(valid).success).toBe(true);
    expect(bulkReassignSchema.safeParse({ ...valid, selected: [] }).success).toBe(false);
    expect(bulkReassignSchema.safeParse({ ...valid, selected: ["c1"] }).success).toBe(false);
    expect(bulkReassignSchema.safeParse({ ...valid, selected: ["c1:1;DROP"] }).success).toBe(false);
    expect(bulkReassignSchema.safeParse({ ...valid, selected: Array.from({ length: MAX_BULK_CONTROLS + 1 }, (_, i) => `c${i}:1`) }).success).toBe(false);
    expect(bulkReassignSchema.safeParse({ ...valid, reason: "move" }).success).toBe(false);
  });

  it("refuses duplicates, an inactive owner and controls that were not found", () => {
    const ok = { selected: 2, found: 2, duplicate: false, ownerActive: true };
    expect(reassignmentBlocker(ok)).toBeNull();
    expect(reassignmentBlocker({ ...ok, duplicate: true })).toMatch(/twice/);
    expect(reassignmentBlocker({ ...ok, ownerActive: false })).toMatch(/active person/);
    expect(reassignmentBlocker({ ...ok, found: 1 })).toMatch(/not found/);
  });
});

describe("control register", () => {
  it("sorts by control ID ascending by default and accepts not recorded as a filter", () => {
    expect(controlListQuerySchema.parse({})).toMatchObject({ sort: "controlCode", dir: "asc", page: 1 });
    expect(controlFilterSchema.parse({ domain: "NOT_RECORDED", keyControl: "NOT_RECORDED" })).toMatchObject({ domain: "NOT_RECORDED", keyControl: "NOT_RECORDED" });
    expect(controlFilterSchema.safeParse({ keyControl: "TRUE" }).success).toBe(false);
  });

  it("always shows the control ID column", () => {
    expect(CONTROL_COLUMNS.find((c) => c.key === "controlCode")).toMatchObject({ required: true });
  });

  it("is a saved view module at /controls", () => {
    expect(viewPath("controls")).toBe("/controls");
    expect(viewQuerySchemaFor("controls").safeParse({ domain: "PRIVACY", sort: "name", dir: "desc" }).success).toBe(true);
    expect(viewQuerySchemaFor("controls").safeParse({ domain: "BOGUS" }).success).toBe(false);
  });
});

describe("Policy and Control Mapping navigation (Blade 3)", () => {
  const group = NAVIGATION.find((g) => g.label === "Policy and Control Mapping");
  const parent = group?.items[0] as NavItem & { children: NavItem[] };
  const child = (href: string) => parent.children.find((c) => c.href === href);

  it("replaces the Control Assurance group with one parent item whose children are its tabs", () => {
    expect(NAVIGATION.find((g) => g.label === "Control Assurance")).toBeUndefined();
    expect(group?.items).toHaveLength(1);
    expect(parent.children.map((c) => c.label)).toEqual([
      "Overview",
      "Policy Library",
      "Control Library",
      "Framework Library",
      "Framework Mapping",
      "Statement of Applicability",
      "Control Assessments",
      "Control Testing",
      "Evidence Library",
      "Control Deficiencies",
      "Policy Exceptions",
      "Compliance Obligations",
      "Change History",
    ]);
  });

  it("enables only the tabs that work, each with its permission", () => {
    expect(parent.children.filter((c) => c.enabled).map((c) => [c.href, c.permission])).toEqual([
      ["/controls/overview", "control.view"],
      ["/policies", "policy.view"],
      ["/controls", "control.view"],
      ["/frameworks", "framework.view"],
      ["/frameworks/mapping", "framework.view"],
      ["/soa", "soa.view"],
      ["/controls/tests", "control.view"],
      ["/evidence", "evidence.view"],
      ["/controls/deficiencies", "finding.view"],
      ["/policies/exceptions", "exception.view"],
      ["/obligations", "framework.view"],
      ["/controls/history", "audit.view"],
    ]);
    for (const later of ["/controls/assessments"]) {
      expect(child(later)?.enabled, later).toBe(false);
    }
  });

  it("does not offer the blade to external roles", () => {
    const permissions = [parent.permission].flat().filter((p): p is (typeof PERMISSIONS)[number] => !!p);
    for (const role of EXTERNAL) expect(permissions.some((p) => can(ctx([role]), p)), role).toBe(false);
  });

  it("limits the change history to Blade 3 record types", () => {
    expect([...CHANGE_HISTORY_RECORD_TYPES].sort()).toEqual([
      "Control",
      "ControlLibrary",
      "ControlRequirementMapping",
      "ControlTest",
      "ControlTestRegister",
      "Evidence",
      "EvidenceLibrary",
      "Framework",
      "FrameworkMapping",
      "ObligationDetail",
      "PolicyDocument",
      "PolicyLibrary",
      "PolicyVersion",
      "StatementOfApplicability",
    ]);
  });
});
