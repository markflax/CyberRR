import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { RoleKey } from "@/generated/prisma/enums";
import { NAVIGATION, type NavItem } from "@/lib/navigation";
import { can, type RequestContext } from "@/server/authz/authorize";
import type { PERMISSIONS } from "@/server/authz/permissions";
import { contentSha256 } from "@/server/canonical";
import { BUILT_IN_CATALOG_FILES, CATALOG_DIR, findBuiltInCatalog, identifierCatalogs, IDENTIFIER_CATALOG_FILES } from "@/server/domains/framework/builtin";
import {
  buildSoaContent,
  diffSoaContent,
  isIso27001,
  isLicensedFramework,
  licensedTextIncluded,
  parseSoaContent,
  renderSoaEntries,
  soaContentSha256,
  soaCounts,
  soaCsv,
  SOA_CSV_HEADER,
  soaEntryIssues,
  soaSubmissionIssues,
  type SoaSource,
  type SoaSourceEntry,
  type SoaVisibility,
} from "@/server/domains/soa/rules";
import { soaEntryUpdateSchema, soaExportSchema } from "@/server/domains/soa/schemas";
import { DEFAULT_SOA_WORKFLOW, SOA_APPROVER_ROLES, SOA_WORKFLOW } from "@/server/domains/soa/workflow";
import { definitionProblems } from "@/server/platform/workflow/definition";
import { WORKFLOW_RECORD_TYPES } from "@/server/platform/workflow/registry";

const ALL_ROLES = Object.values(RoleKey);
const EXTERNAL: RoleKey[] = ["EXTERNAL_AUDITOR", "VENDOR_RESPONDENT"];
const ctx = (roles: RoleKey[]): RequestContext => ({ userId: "me", organizationId: "org-a", roles, scope: null, name: "Test", email: "t@example.test", correlationId: "c" });
const holders = (p: (typeof PERMISSIONS)[number]) => ALL_ROLES.filter((r) => can(ctx([r]), p)).sort();

const ISO = { key: "iso-iec-27001", name: "ISO/IEC 27001", publisher: "ISO/IEC" };
const ALL: SoaVisibility = { risk: () => true, evidence: () => true };

const entry = (overrides: Partial<SoaSourceEntry> = {}): SoaSourceEntry => ({
  reference: "A.5.1",
  sortOrder: 1,
  source: "FRAMEWORK",
  sourceTitle: "Licensed title",
  sourceText: "Licensed requirement text.",
  description: null,
  applicability: "APPLICABLE",
  inclusionJustification: "Treats risks in the register.",
  exclusionJustification: null,
  implementationStatus: "IMPLEMENTED",
  owner: { id: "u1", name: "Andre Dubois" },
  reviewDueOn: new Date("2027-06-30T00:00:00.000Z"),
  controls: [{ id: "c2", code: "CTL-0002", name: "Second" }, { id: "c1", code: "CTL-0001", name: "First" }],
  risks: [{ id: "r10", number: "RSK-0010", title: "Ten" }, { id: "r2", number: "RSK-0002", title: "Two" }],
  evidence: [{ id: "e1", number: "EVD-0001", title: "Policy export" }],
  ...overrides,
});

const source = (overrides: Partial<SoaSource> = {}, entries: SoaSourceEntry[] = [entry()]): SoaSource => ({
  soa: { id: "soa1", title: "ISMS statement", scopeStatement: "All corporate systems.", licenceAttestation: null },
  framework: ISO,
  version: { label: "2022", licenceType: "IDENTIFIERS_ONLY", licenceAttestation: null },
  entries,
  ...overrides,
});

const submissionEntry = (overrides: Partial<Parameters<typeof soaEntryIssues>[0]> = {}) => ({
  reference: "A.5.1",
  applicability: "APPLICABLE" as const,
  inclusionJustification: "Treats risks in the register.",
  exclusionJustification: null,
  implementationStatus: "PARTIALLY_IMPLEMENTED" as const,
  ownerId: "u1",
  evidenceCount: 0,
  ...overrides,
});

describe("Statement of Applicability permissions", () => {
  it("lets every framework reader view statements and keeps external roles out", () => {
    expect(holders("soa.view")).toEqual(holders("framework.view"));
    for (const role of EXTERNAL) for (const p of ["soa.view", "soa.prepare", "soa.approve", "soa.export"] as const) expect(can(ctx([role]), p), `${role} ${p}`).toBe(false);
  });

  it("limits preparing, approving and exporting to the named roles", () => {
    expect(holders("soa.prepare")).toEqual(["CISO", "COMPLIANCE_MANAGER", "CYBER_RISK_MANAGER"]);
    expect(holders("soa.approve")).toEqual(["CISO", "COMPLIANCE_MANAGER"]);
    expect(holders("soa.export")).toEqual(["CISO", "COMPLIANCE_MANAGER", "CYBER_RISK_MANAGER", "INTERNAL_AUDITOR"]);
  });

  it("routes approval only to roles that hold soa.approve", () => {
    expect([...SOA_APPROVER_ROLES].sort()).toEqual(holders("soa.approve"));
  });
});

describe("default Statement of Applicability workflow", () => {
  it("is valid for its record type and installed with this exact hash", () => {
    expect(definitionProblems(DEFAULT_SOA_WORKFLOW, SOA_WORKFLOW)).toEqual([]);
    expect(WORKFLOW_RECORD_TYPES.STATEMENT_OF_APPLICABILITY.defaultDefinition).toBe(DEFAULT_SOA_WORKFLOW);
    // The backfill in 20261216000100_statement_of_applicability stores this definition for existing organizations.
    expect(contentSha256(DEFAULT_SOA_WORKFLOW)).toBe("ee12a7cb4dc6febaf1793abc42df9081d861eb382f47e4f102943ba8207535e4");
    const backfill = readFileSync(join(process.cwd(), "prisma/migrations/20261216000100_statement_of_applicability/migration.sql"), "utf8");
    expect(backfill).toContain("ee12a7cb4dc6febaf1793abc42df9081d861eb382f47e4f102943ba8207535e4");
  });

  it("is approved by the CISO, who neither submitted nor edited it", () => {
    expect(DEFAULT_SOA_WORKFLOW.stages.flatMap((s) => s.steps.map((st) => st.approvers))).toEqual([{ roles: ["CISO"] }]);
    expect(DEFAULT_SOA_WORKFLOW.segregation.exclude).toEqual(["SUBMITTER", "AUTHOR"]);
  });

  it("refuses a definition routing to a role without soa.approve", () => {
    const def = structuredClone(DEFAULT_SOA_WORKFLOW);
    def.stages[0]!.steps[0]!.approvers = { roles: ["CYBER_RISK_MANAGER"] };
    expect(definitionProblems(def, SOA_WORKFLOW).length).toBeGreaterThan(0);
  });
});

describe("ISO/IEC 27001 identifier catalog", () => {
  const [iso] = identifierCatalogs();

  it("ships the 2022 Annex A identifiers with no titles or text", () => {
    expect(IDENTIFIER_CATALOG_FILES).toEqual(["iso-iec-27001-2022.json"]);
    expect(iso?.catalog.version).toMatchObject({ label: "2022", licenceType: "IDENTIFIERS_ONLY", contentScope: "IDENTIFIERS_ONLY" });
    const rows = iso?.catalog.requirements ?? [];
    expect(rows).toHaveLength(97);
    const leaves = (group: string) => rows.filter((r) => r.parent === group).length;
    expect([leaves("A.5"), leaves("A.6"), leaves("A.7"), leaves("A.8")]).toEqual([37, 8, 14, 34]);
    for (const r of rows) {
      expect(r.title ?? null, r.identifier).toBeNull();
      expect(r.description ?? null, r.identifier).toBeNull();
    }
  });

  it("is found as a shipped catalog but not listed with the public catalogs", () => {
    expect(findBuiltInCatalog("iso-iec-27001-2022.json")?.catalog.framework.key).toBe("iso-iec-27001");
    expect(BUILT_IN_CATALOG_FILES as readonly string[]).not.toContain("iso-iec-27001-2022.json");
  });

  it("holds no requirement text in the shipped file", () => {
    const raw = JSON.parse(readFileSync(join(CATALOG_DIR, "iso-iec-27001-2022.json"), "utf8")) as { requirements: Record<string, unknown>[] };
    const empty = (v: unknown) => v === null || (Array.isArray(v) && v.length === 0);
    for (const r of raw.requirements) expect(Object.keys(r).filter((k) => !["identifier", "parent"].includes(k) && !empty(r[k])), String(r.identifier)).toEqual([]);
  });
});

describe("which frameworks a statement is built from", () => {
  it("recognizes ISO/IEC 27001 by key or name and nothing else", () => {
    expect(isIso27001(ISO)).toBe(true);
    expect(isIso27001({ key: "iso27001-2013", name: "Information security" })).toBe(true);
    expect(isIso27001({ key: "isms", name: "ISO 27001 (licensed)" })).toBe(true);
    expect(isIso27001({ key: "iso-27002", name: "ISO/IEC 27002" })).toBe(false);
    expect(isIso27001({ key: "nist-csf", name: "NIST CSF 270011" })).toBe(false);
    expect(isIso27001({ key: "acme-27001", name: "Acme baseline" })).toBe(false);
    expect(isIso27001({ key: "isms", name: "ISO/IEC 27001:2022 (licensed)" })).toBe(true);
    expect(isIso27001({ key: "bsi", name: "Biso 27001 guidance" })).toBe(false);
  });

  it("treats identifiers-only, customer-licensed and named licensed publications as licensed", () => {
    expect(isLicensedFramework(ISO, "IDENTIFIERS_ONLY")).toBe(true);
    expect(isLicensedFramework({ key: "contract", name: "Customer contract", publisher: null }, "CUSTOMER_LICENSED")).toBe(true);
    expect(isLicensedFramework({ key: "nist-csf", name: "NIST CSF", publisher: "NIST" }, "PUBLIC_DOMAIN")).toBe(false);
  });

  it("includes licensed text only once a licence is attested on the version or the statement", () => {
    const base = { framework: ISO, licenceType: "CUSTOMER_LICENSED" as const, versionAttestation: null, soaAttestation: null };
    expect(licensedTextIncluded(base)).toBe(false);
    expect(licensedTextIncluded({ ...base, soaAttestation: "   " })).toBe(false);
    expect(licensedTextIncluded({ ...base, versionAttestation: "Corporate licence 123 held." })).toBe(true);
    expect(licensedTextIncluded({ ...base, soaAttestation: "Corporate licence 123 held." })).toBe(true);
    expect(licensedTextIncluded({ framework: { key: "nist-csf", name: "NIST CSF", publisher: "NIST" }, licenceType: "PUBLIC_DOMAIN", versionAttestation: null, soaAttestation: null })).toBe(true);
  });
});

describe("submission rules", () => {
  it("needs a decision on every entry and a justification for it", () => {
    expect(soaEntryIssues(submissionEntry())).toEqual([]);
    expect(soaEntryIssues(submissionEntry({ applicability: null }))[0]?.message).toMatch(/decide whether it applies/);
    expect(soaEntryIssues(submissionEntry({ inclusionJustification: "short" }))[0]?.message).toMatch(/justification for including/);
    expect(soaEntryIssues(submissionEntry({ applicability: "NOT_APPLICABLE", inclusionJustification: null, implementationStatus: null, exclusionJustification: null }))[0]?.message).toMatch(/justification for excluding/);
    expect(soaEntryIssues(submissionEntry({ applicability: "NOT_APPLICABLE", inclusionJustification: null, implementationStatus: null, exclusionJustification: "Not used within the scope." }))).toEqual([]);
  });

  it("needs an owner and implementation status for an applicable entry, and evidence when implemented", () => {
    expect(soaEntryIssues(submissionEntry({ ownerId: null })).map((i) => i.message)).toEqual(["A.5.1: name its responsible owner."]);
    expect(soaEntryIssues(submissionEntry({ implementationStatus: null }))[0]?.message).toMatch(/implementation status/);
    expect(soaEntryIssues(submissionEntry({ implementationStatus: "IMPLEMENTED" }))[0]?.message).toMatch(/link evidence/);
    expect(soaEntryIssues(submissionEntry({ implementationStatus: "IMPLEMENTED", evidenceCount: 1 }))).toEqual([]);
  });

  it("applies the definition's required fields, refuses an empty statement and an unchanged one", () => {
    const ok = { scopeStatement: "All corporate systems.", licenceAttestation: null, entries: [submissionEntry()], unchangedSinceVersion: null };
    expect(soaSubmissionIssues(DEFAULT_SOA_WORKFLOW, ok)).toEqual([]);
    expect(soaSubmissionIssues(DEFAULT_SOA_WORKFLOW, { ...ok, scopeStatement: "short" }).map((i) => i.path)).toEqual(["scopeStatement"]);
    expect(soaSubmissionIssues(DEFAULT_SOA_WORKFLOW, { ...ok, entries: [] }).map((i) => i.path)).toEqual(["entries"]);
    expect(soaSubmissionIssues(DEFAULT_SOA_WORKFLOW, { ...ok, unchangedSinceVersion: 2 })[0]?.message).toBe("Nothing has changed since version 2 was published.");
    const strict = { ...DEFAULT_SOA_WORKFLOW, requiredFields: { SUBMIT: ["scopeStatement", "licenceAttestation"] } };
    expect(soaSubmissionIssues(strict, ok).map((i) => i.path)).toEqual(["licenceAttestation"]);
  });

  it("refuses a justification or status that does not match the decision instead of dropping it", () => {
    const base = { applicability: "NOT_APPLICABLE", exclusionJustification: "Not used within the scope.", rowVersion: 1 };
    expect(soaEntryUpdateSchema.safeParse(base).success).toBe(true);
    expect(soaEntryUpdateSchema.safeParse({ ...base, inclusionJustification: "Treats risks in the register." }).success).toBe(false);
    expect(soaEntryUpdateSchema.safeParse({ ...base, implementationStatus: "PLANNED" }).success).toBe(false);
    expect(soaEntryUpdateSchema.safeParse({ applicability: "APPLICABLE", exclusionJustification: "Not used within the scope.", rowVersion: 1 }).success).toBe(false);
  });

  it("accepts only a positive whole version number for export", () => {
    expect(soaExportSchema.parse({})).toEqual({ version: undefined });
    expect(soaExportSchema.parse({ version: "3" })).toEqual({ version: 3 });
    expect(soaExportSchema.safeParse({ version: "0" }).success).toBe(false);
    expect(soaExportSchema.safeParse({ version: "1;DROP" }).success).toBe(false);
  });
});

describe("published content", () => {
  it("leaves licensed titles, text and framework-entry descriptions out until a licence is attested", () => {
    const org = entry({ reference: "CTL-0099", source: "ORGANIZATION", sortOrder: 1_000_001, sourceTitle: "Our control", sourceText: null, description: "Our words." });
    const excluded = buildSoaContent(source({}, [entry({ description: "Customer paraphrase of licensed text." }), org]));
    expect(excluded.licensedText).toBe("excluded");
    expect(excluded.entries[0]).toMatchObject({ title: null, description: null });
    expect(excluded.entries[1]).toMatchObject({ title: "Our control", description: "Our words." });
    const attested = buildSoaContent(source({ soa: { id: "soa1", title: "ISMS statement", scopeStatement: "All corporate systems.", licenceAttestation: "Corporate licence 123 held." } }));
    expect(attested.licensedText).toBe("included");
    expect(attested.entries[0]).toMatchObject({ title: "Licensed title", description: "Licensed requirement text." });
  });

  it("is deterministic: order of inputs does not change the content or its hash", () => {
    const a = buildSoaContent(source({}, [entry(), entry({ reference: "A.5.2", sortOrder: 2 })]));
    const b = buildSoaContent(source({}, [entry({ reference: "A.5.2", sortOrder: 2, controls: [...entry().controls].reverse() }), entry({ risks: [...entry().risks].reverse() })]));
    expect(soaContentSha256(a)).toBe(soaContentSha256(b));
    expect(a.entries[0]?.controls.map((c) => c.code)).toEqual(["CTL-0001", "CTL-0002"]);
    expect(a.entries[0]?.risks.map((r) => r.number)).toEqual(["RSK-0002", "RSK-0010"]);
    expect(a.entries[0]?.reviewDueOn).toBe("2027-06-30");
  });

  it("reads back only content of its own format", () => {
    const c = buildSoaContent(source());
    expect(parseSoaContent(JSON.parse(JSON.stringify(c)))).toEqual(c);
    expect(() => parseSoaContent({ ...c, format: "other" })).toThrow(/known format/);
    expect(() => parseSoaContent(null)).toThrow();
  });

  it("counts undecided entries as undecided, never as not applicable", () => {
    expect(soaCounts([{ applicability: null, implementationStatus: null }, { applicability: "NOT_APPLICABLE", implementationStatus: null }, { applicability: "APPLICABLE", implementationStatus: null }])).toEqual({
      total: 3,
      undecided: 1,
      applicable: 1,
      notApplicable: 1,
      implemented: 0,
      implementationNotRecorded: 1,
    });
  });
});

describe("difference between versions", () => {
  it("lists statement changes, added and removed entries and changed fields", () => {
    const v1 = buildSoaContent(source({}, [entry(), entry({ reference: "A.5.2", sortOrder: 2 })]));
    const v2 = buildSoaContent(
      source({ soa: { id: "soa1", title: "ISMS statement", scopeStatement: "All corporate and venue systems.", licenceAttestation: null } }, [
        entry({ applicability: "NOT_APPLICABLE", inclusionJustification: null, exclusionJustification: "Not used within the scope.", implementationStatus: null }),
        entry({ reference: "CTL-0099", source: "ORGANIZATION", sortOrder: 1_000_001 }),
      ]),
    );
    const d = diffSoaContent(v1, v2);
    expect(d.statement.map((s) => s.field)).toEqual(["scopeStatement"]);
    expect(d.added).toEqual(["CTL-0099"]);
    expect(d.removed).toEqual(["A.5.2"]);
    expect(d.changed).toHaveLength(1);
    expect(d.changed[0]?.fields.map((f) => f.field)).toEqual(["applicability", "inclusionJustification", "exclusionJustification", "implementationStatus"]);
    expect(d.unchanged).toBe(0);
    expect(diffSoaContent(v1, v1)).toMatchObject({ statement: [], added: [], removed: [], changed: [], unchanged: 2 });
  });

  it("does not report a change when only a linked risk's title changed", () => {
    const v1 = buildSoaContent(source());
    const v2 = buildSoaContent(source({}, [entry({ risks: entry().risks.map((r) => ({ ...r, title: `${r.title} (renamed)` })) })]));
    expect(diffSoaContent(v1, v2).changed).toEqual([]);
  });
});

describe("CSV export", () => {
  const content = buildSoaContent(source());

  it("has the documented columns and labels a working copy as a draft", () => {
    const csv = soaCsv(content, ALL, null);
    const [header, row] = csv.split("\r\n");
    expect(header).toBe(SOA_CSV_HEADER.join(","));
    expect(row).toContain("Draft, not approved");
    expect(row).toContain("RSK-0002 Two; RSK-0010 Ten");
  });

  it("names the approval of a published version and is the same bytes every time", () => {
    const approval = { version: 2, approvedBy: "Dana Whitfield", approvedOn: "2026-12-01" };
    const a = soaCsv(content, ALL, approval);
    expect(a).toContain("Approved by Dana Whitfield on 2026-12-01");
    expect(soaCsv(parseSoaContent(JSON.parse(JSON.stringify(content))), ALL, approval)).toBe(a);
  });

  it("counts risks and evidence the reader cannot see instead of naming them", () => {
    const hidden: SoaVisibility = { risk: (id) => id === "r2", evidence: () => false };
    const [e] = renderSoaEntries(content, hidden);
    expect(e).toMatchObject({ hiddenRisks: 1, hiddenEvidence: 1 });
    const csv = soaCsv(content, hidden, null);
    expect(csv).toContain("RSK-0002 Two; 1 not visible to you");
    expect(csv).not.toContain("RSK-0010");
    expect(csv).not.toContain("Policy export");
  });

  it("neutralises formula injection in text the organization entered", () => {
    const csv = soaCsv(buildSoaContent(source({}, [entry({ inclusionJustification: "=HYPERLINK(\"http://x\")" })])), ALL, null);
    expect(csv).not.toMatch(/,=HYPERLINK/);
  });
});

describe("Statement of Applicability navigation", () => {
  const blade = NAVIGATION.find((g) => g.label === "Policy and Control Mapping")?.items[0] as NavItem & { children: NavItem[] };
  const child = (href: string) => blade.children.find((c) => c.href === href);

  it("enables the Statement of Applicability tab behind soa.view, and Control Assessments behind assessment.view (G15)", () => {
    expect(child("/soa")).toMatchObject({ enabled: true, permission: "soa.view" });
    expect(child("/controls/assessments")).toMatchObject({ enabled: true, permission: "assessment.view" });
    expect([blade.permission].flat()).toContain("soa.view");
  });
});
