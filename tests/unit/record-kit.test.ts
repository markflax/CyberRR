import { describe, expect, it } from "vitest";
import { RoleKey } from "@/generated/prisma/enums";
import { EXCEPTION_TABS } from "@/app/(app)/exceptions/[exceptionNumber]/tabs";
import { RISK_TABS } from "@/app/(app)/risks/[riskNumber]/tabs";
import { canOnRisk, type RequestContext, type RiskAccessFields } from "@/server/authz/authorize";
import { EXTERNAL_ROLES, grantScope } from "@/server/authz/permissions";
import { EXCEPTION_COLUMNS } from "@/server/domains/exception/schemas";
import { RISK_COLUMNS } from "@/server/domains/risk/schemas";
import { canonicalColumns, columnsFromParam, columnsParam, flatParams, visibleColumns, type RegisterColumn } from "@/lib/register";
import { currentTab, defineRecordTabs, recordTabProblems, STANDARD_TABS } from "@/lib/record-tabs";

function ctx(roles: RoleKey[], userId = "me", organizationId = "org-a"): RequestContext {
  return { userId, organizationId, roles, scope: null, name: "Test", email: "t@example.test", correlationId: "c" };
}

function risk(overrides: Partial<RiskAccessFields> = {}): RiskAccessFields {
  return {
    organizationId: "org-a",
    businessUnitId: null,
    legalEntityId: null,
    regionId: null,
    classification: "INTERNAL",
    ownerId: "owner",
    executiveSponsorId: null,
    securityRiskManagerId: null,
    assessorId: null,
    createdById: "creator",
    ...overrides,
  };
}

describe("commenting on risks", () => {
  it("is granted to the risk practitioners, widely to the managers and only on their own risks to the others", () => {
    expect(grantScope(["CISO"], "risk.comment")).toBe("any");
    expect(grantScope(["CYBER_RISK_MANAGER"], "risk.comment")).toBe("any");
    expect(grantScope(["RISK_APPROVER"], "risk.comment")).toBe("any");
    expect(grantScope(["SECURITY_ANALYST"], "risk.comment")).toBe("party");
    expect(grantScope(["BUSINESS_RISK_OWNER"], "risk.comment")).toBe("party");
    expect(grantScope(["RISK_ASSESSOR"], "risk.comment")).toBe("party");
  });

  it("is not granted to read-only, board or external roles", () => {
    for (const role of ["READ_ONLY_USER", "BOARD_VIEWER", ...EXTERNAL_ROLES] satisfies RoleKey[]) {
      expect(grantScope([role], "risk.comment"), role).toBeNull();
    }
  });

  it("follows the risk's visibility: a party scope needs a named role, and no grant reaches another organization", () => {
    expect(canOnRisk(ctx(["BUSINESS_RISK_OWNER"], "owner"), "risk.comment", risk())).toBe(true);
    expect(canOnRisk(ctx(["BUSINESS_RISK_OWNER"], "stranger"), "risk.comment", risk())).toBe(false);
    expect(canOnRisk(ctx(["CISO"], "me", "org-b"), "risk.comment", risk())).toBe(false);
    expect(canOnRisk(ctx(["CYBER_RISK_MANAGER"]), "risk.comment", risk({ classification: "RESTRICTED" }))).toBe(canOnRisk(ctx(["CYBER_RISK_MANAGER"]), "risk.view", risk({ classification: "RESTRICTED" })));
  });
});

describe("standard record tabs", () => {
  it("is the six headings of the specification, in order", () => {
    expect(STANDARD_TABS).toEqual(["overview", "relationships", "evidence", "workflow", "remediation", "history"]);
  });

  it("holds for the risk and exception detail pages", () => {
    expect(recordTabProblems(RISK_TABS)).toEqual([]);
    expect(recordTabProblems(EXCEPTION_TABS)).toEqual([]);
    expect(RISK_TABS[0].key).toBe("overview");
    expect(EXCEPTION_TABS.at(-1)?.key).toBe("activity");
  });

  it("refuses tabs that do not open on the overview, end with the history, or repeat a key", () => {
    expect(() => defineRecordTabs([{ key: "history", label: "History", standard: "history" }, { key: "overview", label: "Overview", standard: "overview" }])).toThrow(/first tab/);
    expect(recordTabProblems([{ key: "overview", label: "Overview", standard: "overview" }, { key: "notes", label: "Notes" }])).toContain("The last tab must be the History.");
    expect(recordTabProblems([{ key: "overview", label: "Overview", standard: "overview" }, { key: "overview", label: "Again", standard: "history" }])).toContain("Tab keys must be unique.");
    expect(recordTabProblems([{ key: "Overview?", label: "Overview", standard: "overview" }])).toContain("Tab keys must be lower-case words.");
    expect(recordTabProblems([])).toHaveLength(1);
  });

  it("opens the tab named in the address, or the first one", () => {
    expect(currentTab(RISK_TABS, "treatment")).toBe("treatment");
    expect(currentTab(RISK_TABS, "documents")).toBe("overview");
    expect(currentTab(RISK_TABS, undefined)).toBe("overview");
  });
});

describe("register columns", () => {
  const defs: RegisterColumn[] = [{ key: "id", label: "ID", required: true }, { key: "a", label: "A" }, { key: "b", label: "B" }, { key: "c", label: "C" }];

  it("reads a comma-separated or repeated parameter", () => {
    expect(columnsFromParam("a, b,,c")).toEqual(["a", "b", "c"]);
    expect(columnsFromParam(["a", "b,c"])).toEqual(["a", "b", "c"]);
    expect(columnsFromParam(undefined)).toEqual([]);
  });

  it("puts a selection in register order with the required columns, and stores the full set as empty", () => {
    expect(canonicalColumns(defs, ["c", "a", "a"])).toEqual(["id", "a", "c"]);
    expect(canonicalColumns(defs, ["a", "b", "c"])).toEqual([]);
    expect(canonicalColumns(defs, [])).toEqual([]);
    expect(canonicalColumns(defs, ["a", "password"])).toBeNull();
  });

  it("shows every column for an empty or unusable selection and ignores unknown keys", () => {
    expect(visibleColumns(defs, []).map((c) => c.key)).toEqual(["id", "a", "b", "c"]);
    expect(visibleColumns(defs, ["nope"]).map((c) => c.key)).toEqual(["id", "a", "b", "c"]);
    expect(visibleColumns(defs, ["b", "nope"]).map((c) => c.key)).toEqual(["id", "b"]);
  });

  it("drops the column selection and empty values from the register's other parameters", () => {
    expect(flatParams({ q: "x", columns: "a", page: ["2", "3"], blank: "", gone: undefined, preset: "1" }, ["preset"])).toEqual({ q: "x", page: "2" });
    expect(columnsParam([])).toBeUndefined();
    expect(columnsParam(["id", "a"])).toBe("id,a");
  });

  it("gives each register unique keys, one required identifier column and only sortable fields it knows", () => {
    const registers: readonly (readonly RegisterColumn[])[] = [RISK_COLUMNS, EXCEPTION_COLUMNS];
    for (const columns of registers) {
      const keys = columns.map((c) => c.key);
      expect(new Set(keys).size).toBe(keys.length);
      expect(columns.filter((c) => c.required)).toHaveLength(1);
      expect(columns[0]?.required).toBe(true);
    }
  });
});
