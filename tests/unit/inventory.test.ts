import { describe, expect, it } from "vitest";
import { INVENTORY_TABS } from "@/app/(app)/inventory/tabs";
import { fmtMinutes } from "@/lib/format";
import { recordTabProblems } from "@/lib/record-tabs";
import { EXTERNAL_ROLES, grantScope } from "@/server/authz/permissions";
import { parseCsv, toCsv } from "@/server/csv";
import { ASSET_IMPORT_COLUMNS, assetImportTemplate, MAX_ASSET_IMPORT_ROWS, validateAssetImportRows, type AssetImportReferences } from "@/server/domains/inventory/import";
import { editBlocker, linkTargetBlocker, provenanceSummary, reactivateBlocker, retireBlocker, riskLinkBlocker, verificationBlocker } from "@/server/domains/inventory/rules";
import { assetFilterSchema, assetInputSchema, processInputSchema } from "@/server/domains/inventory/schemas";

const NOW = new Date("2026-12-02T12:00:00Z");
const HEADER = ASSET_IMPORT_COLUMNS.map((c) => c.column);

const refs = (overrides: Partial<AssetImportReferences> = {}): AssetImportReferences => ({
  legalEntities: new Map([["meridian events ltd", ["le-1"]]]),
  regions: new Map([["emea", ["reg-emea"]]]),
  businessUnits: new Map([
    ["venues", ["bu-venues"]],
    ["finance", ["bu-finance"]],
    ["twin", ["bu-a", "bu-b"]],
  ]),
  people: new Map([["carla.mendes@meridian.example", ["u-carla"]]]),
  importedSourceIds: new Map(),
  ...overrides,
});

const file = (rows: Record<string, string>[]) => parseCsv(toCsv(HEADER, rows.map((r) => HEADER.map((h) => r[h] ?? ""))));
const row = (extra: Record<string, string> = {}) => ({ name: "Ticketing platform", kind: "APPLICATION", ...extra });

describe("inventory rules", () => {
  it("refuses links to a retired record but keeps the rule out of active ones", () => {
    expect(linkTargetBlocker("asset", { status: "ACTIVE" })).toBeNull();
    expect(linkTargetBlocker("asset", { status: "RETIRED" })).toMatch(/retired/);
    expect(linkTargetBlocker("business process", { status: "RETIRED" })).toMatch(/business process is retired/);
  });

  it("follows the risk edit rule for risk links: not on closed or archived risks", () => {
    expect(riskLinkBlocker({ isArchived: false, lifecycleStatus: "MONITORING" })).toBeNull();
    expect(riskLinkBlocker({ isArchived: false, lifecycleStatus: "CLOSED" })).toMatch(/Closed or archived/);
    expect(riskLinkBlocker({ isArchived: true, lifecycleStatus: "IDENTIFIED" })).toMatch(/Closed or archived/);
  });

  it("allows edits, retirement and reactivation only from the right status", () => {
    expect(editBlocker("asset", { status: "ACTIVE" })).toBeNull();
    expect(editBlocker("asset", { status: "RETIRED" })).toMatch(/Reactivate/);
    expect(retireBlocker("asset", { status: "ACTIVE" })).toBeNull();
    expect(retireBlocker("asset", { status: "RETIRED" })).toMatch(/already retired/);
    expect(reactivateBlocker("asset", { status: "RETIRED" })).toBeNull();
    expect(reactivateBlocker("asset", { status: "ACTIVE" })).toMatch(/not retired/);
  });

  it("allows simulated provenance only in a demonstration organization and never stores AI drafts", () => {
    expect(verificationBlocker("SIMULATED", { isDemo: true })).toBeNull();
    expect(verificationBlocker("SIMULATED", { isDemo: false })).toMatch(/demonstration/);
    expect(verificationBlocker("AI_DRAFT", { isDemo: true })).toMatch(/AI draft is not a record/);
    expect(verificationBlocker("UNVERIFIED", { isDemo: false })).toBeNull();
    expect(verificationBlocker(null, { isDemo: false })).toBeNull();
  });

  it("describes provenance in plain words and says nothing for records entered here", () => {
    expect(provenanceSummary({ sourceSystem: null, sourceRecordId: null, verificationStatus: null })).toBeNull();
    expect(provenanceSummary({ sourceSystem: "csv-import", sourceRecordId: "CMDB-7", verificationStatus: "UNVERIFIED" })).toBe("CSV import, source record CMDB-7 (unverified)");
    expect(provenanceSummary({ sourceSystem: "demo-seed", sourceRecordId: null, verificationStatus: "SIMULATED" })).toBe("demo-seed (simulated)");
  });
});

describe("inventory input", () => {
  it("keeps unrecorded values unrecorded rather than defaulting them low", () => {
    const parsed = assetInputSchema.parse({ name: "Ledger", kind: "SYSTEM", dataClassification: "", crownJewel: undefined });
    expect(parsed.dataClassification).toBeUndefined();
    expect(parsed.crownJewel).toBe(false);
    expect(parsed.classification).toBe("INTERNAL");
    const process = processInputSchema.parse({ name: "Payroll", criticality: "", rtoMinutes: "", rpoMinutes: "" });
    expect(process.criticality).toBeUndefined();
    expect(process.rtoMinutes).toBeUndefined();
  });

  it("reads checkboxes as booleans and recovery objectives as whole minutes up to a year", () => {
    expect(assetInputSchema.parse({ name: "Ledger", kind: "SYSTEM", crownJewel: "on" }).crownJewel).toBe(true);
    expect(processInputSchema.parse({ name: "Payroll", rtoMinutes: "240" }).rtoMinutes).toBe(240);
    expect(processInputSchema.safeParse({ name: "Payroll", rtoMinutes: "-1" }).success).toBe(false);
    expect(processInputSchema.safeParse({ name: "Payroll", rtoMinutes: "1.5" }).success).toBe(false);
    expect(processInputSchema.safeParse({ name: "Payroll", rpoMinutes: "525601" }).success).toBe(false);
  });

  it("refuses an unknown kind and a filter value that is not a classification", () => {
    expect(assetInputSchema.safeParse({ name: "Ledger", kind: "SPACESHIP" }).success).toBe(false);
    expect(assetFilterSchema.safeParse({ dataClassification: "SECRET" }).success).toBe(false);
    expect(assetFilterSchema.parse({ dataClassification: "NOT_RECORDED" }).dataClassification).toBe("NOT_RECORDED");
  });
});

describe("asset CSV import validation", () => {
  it("accepts the template it offers", () => {
    const result = validateAssetImportRows(parseCsv(assetImportTemplate()), refs(), null, NOW);
    expect(result.errors).toEqual([]);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.input.crownJewel).toBe(true);
    expect(result.rows[0]?.sourceRecordId).toBe("CMDB-001");
  });

  it("resolves names and emails to this organization's records", () => {
    const result = validateAssetImportRows(file([row({ business_unit: "Venues", region: "emea", legal_entity: "Meridian Events Ltd", business_owner_email: "Carla.Mendes@meridian.example" })]), refs(), null, NOW);
    expect(result.errors).toEqual([]);
    expect(result.rows[0]?.input).toMatchObject({ businessUnitId: "bu-venues", regionId: "reg-emea", legalEntityId: "le-1", businessOwnerId: "u-carla" });
  });

  it("reports every problem with its line and column", () => {
    const result = validateAssetImportRows(
      file([row({ kind: "spaceship", crown_jewel: "maybe" }), row({ name: "", business_unit: "Nowhere", business_owner_email: "ghost@example.com" }), row({ business_unit: "Twin", observed_at: "2027-01-01", confidence: "TOTAL" })]),
      refs(),
      null,
      NOW,
    );
    expect(result.rows).toEqual([]);
    const at = (line: number) => result.errors.filter((e) => e.line === line).map((e) => e.column).sort();
    expect(at(2)).toEqual(["crown_jewel", "kind"]);
    expect(at(3)).toEqual(["business_owner_email", "business_unit", "name"]);
    expect(at(4)).toEqual(["business_unit", "confidence", "observed_at"]);
  });

  it("refuses a source record imported before or repeated in the file", () => {
    const result = validateAssetImportRows(
      file([row({ source_record_id: "CMDB-1" }), row({ source_record_id: "cmdb-1" }), row({ source_record_id: "CMDB-9" })]),
      refs({ importedSourceIds: new Map([["cmdb-9", "AST-2026-0004"]]) }),
      null,
      NOW,
    );
    expect(result.errors.map((e) => e.message)).toEqual(['"cmdb-1" also appears on line 2.', '"CMDB-9" was already imported as AST-2026-0004.']);
    expect(result.rows.map((r) => r.line)).toEqual([2]);
  });

  it("refuses rows outside a scoped importer's business units", () => {
    const scope = { businessUnitIds: ["bu-venues"], legalEntityIds: [], regionIds: [] };
    const result = validateAssetImportRows(file([row({ business_unit: "Venues" }), row({ business_unit: "Finance" }), row()]), refs(), scope, NOW);
    expect(result.rows.map((r) => r.line)).toEqual([2]);
    expect(result.errors.map((e) => [e.line, e.column])).toEqual([
      [3, "business_unit"],
      [4, "business_unit"],
    ]);
  });

  it("refuses unknown and missing columns before reading rows", () => {
    const records = parseCsv("name,colour\nLedger,blue\n");
    const result = validateAssetImportRows(records, refs(), null, NOW);
    expect(result.errors.map((e) => e.message)).toEqual(['Unknown column "colour". Column names are listed on this page.', 'Missing required column "kind".']);
  });

  it("caps the number of rows in one file", () => {
    const many = Array.from({ length: MAX_ASSET_IMPORT_ROWS + 1 }, (_, i) => row({ name: `Asset ${i}` }));
    const result = validateAssetImportRows(file(many), refs(), null, NOW);
    expect(result.rows).toEqual([]);
    expect(result.errors[0]?.message).toMatch(/at most 500/);
  });
});

describe("inventory permissions", () => {
  it("lets every internal role read the inventory and no external role", () => {
    for (const role of EXTERNAL_ROLES) expect(grantScope([role], "inventory.view")).toBeNull();
    for (const role of ["READ_ONLY_USER", "CONTROL_OWNER", "PRIVACY_OFFICER"] as const) {
      expect(grantScope([role], "inventory.view")).toBe("any");
      expect(grantScope([role], "inventory.manage")).toBeNull();
    }
    expect(grantScope(["BOARD_VIEWER"], "inventory.view")).toBeNull();
  });

  it("gives the risk office full maintenance and owners maintenance of their own records", () => {
    expect(grantScope(["CYBER_RISK_MANAGER"], "inventory.manage")).toBe("any");
    expect(grantScope(["CYBER_RISK_MANAGER"], "inventory.import")).toBe("any");
    expect(grantScope(["SECURITY_ANALYST"], "inventory.manage")).toBe("party");
    expect(grantScope(["SECURITY_ANALYST"], "inventory.import")).toBeNull();
    expect(grantScope(["BUSINESS_RISK_OWNER"], "inventory.manage")).toBe("party");
    expect(grantScope(["BUSINESS_RISK_OWNER"], "inventory.export")).toBeNull();
    expect(grantScope(["INTERNAL_AUDITOR"], "inventory.export")).toBe("any");
    expect(grantScope(["INTERNAL_AUDITOR"], "inventory.manage")).toBeNull();
  });
});

describe("inventory presentation", () => {
  it("shows recovery objectives readably and never shows a missing one as zero", () => {
    expect(fmtMinutes(null)).toBe("Not recorded");
    expect(fmtMinutes(undefined)).toBe("Not recorded");
    expect(fmtMinutes(0)).toBe("0 min");
    expect(fmtMinutes(45)).toBe("45 min");
    expect(fmtMinutes(240)).toBe("4 h");
    expect(fmtMinutes(1440 + 150)).toBe("1 d 2 h 30 min");
  });

  it("uses the standard record tabs", () => {
    expect(recordTabProblems(INVENTORY_TABS)).toEqual([]);
    expect(INVENTORY_TABS.map((t) => t.key)).toEqual(["overview", "relationships", "history"]);
  });
});
