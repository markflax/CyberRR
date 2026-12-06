import { describe, expect, it } from "vitest";
import { RoleKey } from "@/generated/prisma/enums";
import { NAVIGATION } from "@/lib/navigation";
import { can, canOnPolicy, canViewPolicy, policyVisibilityWhere, type PolicyAccessFields, type RequestContext } from "@/server/authz/authorize";
import { grantScope, PERMISSIONS } from "@/server/authz/permissions";
import { contentSha256 } from "@/server/canonical";
import {
  contentEditable,
  policyEvidenceFrozen,
  policyFacts,
  policyMaterialContent,
  reviewOverdue,
  submissionProblems,
  type PolicyContentSource,
} from "@/server/domains/policy/rules";
import { DEFAULT_POLICY_WORKFLOW, POLICY_APPROVER_ROLES } from "@/server/domains/policy/workflow";

const ALL_ROLES = Object.values(RoleKey);
const ctx = (roles: RoleKey[], userId = "me", organizationId = "org-a"): RequestContext => ({
  userId,
  organizationId,
  roles,
  scope: null,
  name: "Test",
  email: "t@example.test",
  correlationId: "c",
});
const doc = (overrides: Partial<PolicyAccessFields> = {}): PolicyAccessFields => ({ organizationId: "org-a", classification: "INTERNAL", ownerId: "owner", createdById: "author", ...overrides });
const holders = (permission: (typeof PERMISSIONS)[number]) => ALL_ROLES.filter((r) => can(ctx([r]), permission)).sort();

const TODAY = new Date("2026-12-03T00:00:00Z");
const d = (iso: string) => new Date(`${iso}T00:00:00Z`);

function source(version: Partial<PolicyContentSource["version"]> = {}): PolicyContentSource {
  return {
    document: { policyNumber: "POL-2026-0001", title: "Access Control Standard", documentType: "STANDARD", classification: "INTERNAL", ownerId: "owner" },
    version: {
      versionNumber: 1,
      body: "Workforce sign-in requires MFA.",
      changeSummary: null,
      effectiveDate: d("2026-12-10"),
      reviewDate: d("2027-12-10"),
      approvalAuthority: "RISK_APPROVER",
      audience: "All staff",
      businessUnitIds: [],
      regionIds: [],
      ...version,
    },
  };
}

describe("policy permissions", () => {
  it("adds six permissions", () => {
    for (const p of ["policy.view", "policy.manage", "policy.approve", "policy.export", "workflow.manage", "workflow.approve"] as const) expect(PERMISSIONS).toContain(p);
  });

  it("gives the library to every internal role and to no external one", () => {
    expect(holders("policy.view")).toEqual(
      ALL_ROLES.filter((r) => r !== "EXTERNAL_AUDITOR" && r !== "VENDOR_RESPONDENT" && r !== "BOARD_VIEWER").sort(),
    );
  });

  it("limits who manages, approves and exports policies, and who changes approval workflows", () => {
    expect(holders("policy.manage")).toEqual(["BUSINESS_RISK_OWNER", "CISO", "COMPLIANCE_MANAGER", "CONTROL_OWNER", "CYBER_RISK_MANAGER", "SECURITY_ANALYST"]);
    for (const r of ["BUSINESS_RISK_OWNER", "CONTROL_OWNER", "SECURITY_ANALYST"] as RoleKey[]) expect(grantScope([r], "policy.manage"), r).toBe("party");
    expect(holders("policy.approve")).toEqual(["CISO", "COMPLIANCE_MANAGER", "CYBER_RISK_MANAGER", "EXECUTIVE", "RISK_APPROVER"]);
    expect(holders("policy.export")).toEqual(["CISO", "COMPLIANCE_MANAGER", "CYBER_RISK_MANAGER", "INTERNAL_AUDITOR"]);
    expect(holders("workflow.manage")).toEqual(["CISO", "COMPLIANCE_MANAGER", "CYBER_RISK_MANAGER"]);
    expect(holders("workflow.approve")).toEqual(["CISO"]);
  });

  it("offers as approval authorities exactly the roles that hold policy.approve", () => {
    expect([...POLICY_APPROVER_ROLES].sort()).toEqual(holders("policy.approve"));
  });

  it("shows the navigation items only to holders", () => {
    const items = NAVIGATION.flatMap((s) => s.items).flatMap((i) => [i, ...(i.children ?? [])]);
    expect(items.find((i) => i.href === "/policies")).toMatchObject({ enabled: true, permission: "policy.view" });
    expect(items.find((i) => i.href === "/admin/workflows")).toMatchObject({ enabled: true, permission: ["workflow.manage", "workflow.approve"] });
  });
});

describe("policy visibility", () => {
  it("shows a document within clearance, or to its owner and author, in the same organization only", () => {
    expect(canViewPolicy(ctx(["READ_ONLY_USER"]), doc())).toBe(true);
    expect(canViewPolicy(ctx(["READ_ONLY_USER"]), doc({ classification: "RESTRICTED" }))).toBe(false);
    expect(canViewPolicy(ctx(["READ_ONLY_USER"], "owner"), doc({ classification: "RESTRICTED" }))).toBe(true);
    expect(canViewPolicy(ctx(["CONTROL_OWNER"], "author"), doc({ classification: "RESTRICTED" }))).toBe(true);
    expect(canViewPolicy(ctx(["CISO"]), doc({ organizationId: "org-b" }))).toBe(false);
    expect(canViewPolicy(ctx(["EXTERNAL_AUDITOR"]), doc({ classification: "PUBLIC" }))).toBe(false);
  });

  it("lets practitioners manage only documents they own or wrote", () => {
    expect(canOnPolicy(ctx(["CONTROL_OWNER"], "owner"), "policy.manage", doc())).toBe(true);
    expect(canOnPolicy(ctx(["CONTROL_OWNER"], "someone"), "policy.manage", doc())).toBe(false);
    expect(canOnPolicy(ctx(["COMPLIANCE_MANAGER"], "someone"), "policy.manage", doc())).toBe(true);
    expect(canOnPolicy(ctx(["RISK_APPROVER"]), "policy.manage", doc())).toBe(false);
  });

  it("builds a query filter equivalent to the check", () => {
    expect(policyVisibilityWhere(ctx(["EXTERNAL_AUDITOR"]))).toEqual({ id: "__none__" });
    const where = policyVisibilityWhere(ctx(["READ_ONLY_USER"], "me"));
    expect(where).toMatchObject({ organizationId: "org-a", OR: expect.arrayContaining([{ ownerId: "me" }, { createdById: "me" }]) });
  });
});

describe("policy rules", () => {
  it("submits a complete version and lists what an incomplete one lacks", () => {
    expect(submissionProblems(DEFAULT_POLICY_WORKFLOW, source(), TODAY)).toEqual([]);
    const empty = submissionProblems(DEFAULT_POLICY_WORKFLOW, source({ body: " ", effectiveDate: null, reviewDate: null, approvalAuthority: null, audience: null }), TODAY);
    expect(empty.map((i) => i.path)).toEqual(["body", "effectiveDate", "reviewDate", "approvalAuthority", "audience"]);
  });

  it("requires a change summary from the second version on", () => {
    expect(submissionProblems(DEFAULT_POLICY_WORKFLOW, source({ versionNumber: 2 }), TODAY)).toEqual([{ path: "changeSummary", message: "Describe what changed from the previous version." }]);
    expect(submissionProblems(DEFAULT_POLICY_WORKFLOW, source({ versionNumber: 2, changeSummary: "Tightened MFA scope." }), TODAY)).toEqual([]);
  });

  it("checks the dates: effective not in the past, review after effective", () => {
    expect(submissionProblems(DEFAULT_POLICY_WORKFLOW, source({ effectiveDate: d("2026-12-02") }), TODAY).map((i) => i.path)).toEqual(["effectiveDate"]);
    expect(submissionProblems(DEFAULT_POLICY_WORKFLOW, source({ effectiveDate: TODAY }), TODAY)).toEqual([]);
    expect(submissionProblems(DEFAULT_POLICY_WORKFLOW, source({ reviewDate: d("2026-12-10") }), TODAY).map((i) => i.path)).toEqual(["reviewDate"]);
  });

  it("uses the definition's required fields", () => {
    const strict = { ...DEFAULT_POLICY_WORKFLOW, requiredFields: { SUBMIT: ["body", "businessUnits", "regions"] } };
    expect(submissionProblems(strict, source(), TODAY).map((i) => i.path)).toEqual(["businessUnits", "regions"]);
    expect(submissionProblems(strict, source({ businessUnitIds: ["bu"], regionIds: ["r"], audience: null }), TODAY)).toEqual([]);
  });

  it("hashes the material content stably, and differently when anything an approver sees changes", () => {
    const a = contentSha256(policyMaterialContent(source({ businessUnitIds: ["b", "a"] })));
    expect(contentSha256(policyMaterialContent(source({ businessUnitIds: ["a", "b"] })))).toBe(a);
    expect(contentSha256(policyMaterialContent(source({ businessUnitIds: ["a", "b"], body: "Changed." })))).not.toBe(a);
    const retitled = source({ businessUnitIds: ["a", "b"] });
    retitled.document.title = "Identity Standard";
    expect(contentSha256(policyMaterialContent(retitled))).not.toBe(a);
  });

  it("gives routing the document type, classification, authority and whether it is a first version", () => {
    expect(policyFacts(source({ versionNumber: 3 }))).toEqual({ documentType: "STANDARD", classification: "INTERNAL", approvalAuthority: "RISK_APPROVER", firstVersion: false });
  });

  it("closes evidence and content at approval, and counts only a passed review date as overdue", () => {
    expect(["DRAFT", "IN_REVIEW"].map((s) => policyEvidenceFrozen(s as "DRAFT"))).toEqual([false, false]);
    expect(["APPROVED", "PUBLISHED", "SUPERSEDED"].map((s) => policyEvidenceFrozen(s as "DRAFT"))).toEqual([true, true, true]);
    expect(["DRAFT", "IN_REVIEW", "APPROVED", "PUBLISHED"].map((s) => contentEditable(s as "DRAFT"))).toEqual([true, true, false, false]);
    expect(reviewOverdue(d("2026-12-02"), TODAY)).toBe(true);
    expect(reviewOverdue(TODAY, TODAY)).toBe(false);
    expect(reviewOverdue(null, TODAY)).toBe(false);
  });
});
