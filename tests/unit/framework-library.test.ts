import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { RoleKey } from "@/generated/prisma/enums";
import { COVERAGES, MAPPING_DISCLAIMER } from "@/lib/frameworks";
import { NAVIGATION, type NavItem } from "@/lib/navigation";
import { contentSha256 } from "@/server/canonical";
import { can, type RequestContext } from "@/server/authz/authorize";
import { PERMISSIONS } from "@/server/authz/permissions";
import { BUILT_IN_CATALOG_FILES, builtInCatalogs, CATALOG_DIR, loadBuiltInCatalog } from "@/server/domains/framework/builtin";
import {
  CATALOG_FORMAT,
  csvTemplate,
  licenceProblems,
  licensedContentMatch,
  MAX_REQUIREMENTS,
  normalizeImport,
  parseCatalogJson,
  parseOscalCatalog,
  parseRequirementsCsv,
  structureProblems,
  type ImportDetails,
} from "@/server/domains/framework/catalog";
import {
  addMonthsUtc,
  computeSuccession,
  deadlineState,
  mappingSubmissionProblems,
  strongestCoverage,
  successionSummary,
  unknownReplacements,
  versionDecisionBlocker,
} from "@/server/domains/framework/rules";
import { deadlineInputSchema, exportRequirementsSchema, mappingFilterSchema } from "@/server/domains/framework/schemas";
import { DEFAULT_MAPPING_WORKFLOW, MAPPING_APPROVER_ROLES, MAPPING_WORKFLOW } from "@/server/domains/framework/workflow";
import { definitionProblems } from "@/server/platform/workflow/definition";
import { WORKFLOW_RECORD_TYPES } from "@/server/platform/workflow/registry";

const ALL_ROLES = Object.values(RoleKey);
const EXTERNAL: RoleKey[] = ["EXTERNAL_AUDITOR", "VENDOR_RESPONDENT"];
const ctx = (roles: RoleKey[]): RequestContext => ({ userId: "me", organizationId: "org-a", roles, scope: null, name: "Test", email: "t@example.test", correlationId: "c" });
const holders = (permission: (typeof PERMISSIONS)[number]) => ALL_ROLES.filter((r) => can(ctx([r]), permission)).sort();
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

const catalog = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({
    format: CATALOG_FORMAT,
    formatVersion: 1,
    framework: { key: "acme-baseline", name: "Acme Baseline", kind: "INTERNAL", publisher: null, description: null },
    version: { label: "1.0", licenceType: "PUBLIC_DOMAIN", contentScope: "FULL_TEXT", attribution: null, sourceName: null, sourceUrl: null, sourceVersion: null, publishedOn: null },
    requirements: [
      { identifier: "A", title: "Area A" },
      { identifier: "A.1", title: "First", description: "Do the first thing.", parent: "A" },
    ],
    ...overrides,
  });

const details = (overrides: Partial<ImportDetails> = {}): ImportDetails => ({
  format: "CSV",
  content: "identifier,title\nR1,One\nR2,Two\n",
  key: "acme-csv",
  name: "Acme CSV",
  kind: "CONTRACTUAL",
  publisher: null,
  description: null,
  label: "2026",
  licenceType: "PUBLIC_DOMAIN",
  contentScope: "FULL_TEXT",
  attribution: null,
  sourceName: null,
  sourceUrl: null,
  sourceVersion: null,
  publishedOn: null,
  ...overrides,
});

describe("framework permissions", () => {
  it("adds six framework permissions, 62 in total then, 68 since G11 added six findings permissions 72 since G12 added four control testing permissions 76 since G13 added four Statement of Applicability permissions 79 since G14 added three template permissions 84 since G15 added five assessment permissions and 85 since G16 added finding triage", () => {
    expect(PERMISSIONS.filter((p) => p.startsWith("framework."))).toEqual([
      "framework.view",
      "framework.import",
      "framework.manage",
      "framework.map",
      "framework.approveMapping",
      "framework.export",
    ]);
    expect(PERMISSIONS).toHaveLength(85);
  });

  it("lets exactly the roles that can read controls read the library, and no external role", () => {
    expect(holders("framework.view")).toEqual(holders("control.view"));
    for (const role of EXTERNAL) expect(can(ctx([role]), "framework.view"), role).toBe(false);
  });

  it("limits import, management, mapping, approval and export to their roles", () => {
    expect(holders("framework.import")).toEqual(["CISO", "COMPLIANCE_MANAGER", "SYSTEM_ADMINISTRATOR"]);
    expect(holders("framework.manage")).toEqual(["CISO", "COMPLIANCE_MANAGER", "CYBER_RISK_MANAGER"]);
    expect(holders("framework.map")).toEqual(["CISO", "COMPLIANCE_MANAGER", "CONTROL_OWNER", "CYBER_RISK_MANAGER"]);
    expect(holders("framework.approveMapping")).toEqual(["CISO", "COMPLIANCE_MANAGER", "CYBER_RISK_MANAGER"]);
    expect(holders("framework.export")).toEqual(["CISO", "COMPLIANCE_MANAGER", "CYBER_RISK_MANAGER", "INTERNAL_AUDITOR"]);
  });

  it("routes mapping approval only to roles that hold framework.approveMapping", () => {
    expect([...MAPPING_APPROVER_ROLES].sort()).toEqual(holders("framework.approveMapping"));
  });
});

describe("default control mapping workflow", () => {
  it("is valid for the mapping record type and installed with this exact hash", () => {
    expect(definitionProblems(DEFAULT_MAPPING_WORKFLOW, MAPPING_WORKFLOW)).toEqual([]);
    expect(WORKFLOW_RECORD_TYPES.CONTROL_MAPPING.defaultDefinition).toBe(DEFAULT_MAPPING_WORKFLOW);
    // The backfill in 20261213000100_frameworks stores this definition for existing organizations.
    expect(contentSha256(DEFAULT_MAPPING_WORKFLOW)).toBe("6b5ed79b7cca47b187a3bf6f5b78263b8b9375478eaeef61d88fb6fc5fd20336");
    const backfill = readFileSync(join(process.cwd(), "prisma/migrations/20261213000100_frameworks/migration.sql"), "utf8");
    expect(backfill).toContain("6b5ed79b7cca47b187a3bf6f5b78263b8b9375478eaeef61d88fb6fc5fd20336");
  });

  it("excludes the submitter, the authors and the control owner", () => {
    expect(DEFAULT_MAPPING_WORKFLOW.segregation.exclude).toEqual(["SUBMITTER", "AUTHOR", "OWNER"]);
  });
});

describe("import validation", () => {
  it("accepts the documented catalog JSON and refuses unknown keys, bad identifiers and duplicates", () => {
    expect(parseCatalogJson(catalog()).ok).toBe(true);
    expect(parseCatalogJson("{not json").ok).toBe(false);
    expect(parseCatalogJson(catalog({ extra: 1 })).ok).toBe(false);
    expect(parseCatalogJson(catalog({ formatVersion: 2 })).ok).toBe(false);
    expect(parseCatalogJson(catalog({ requirements: [{ identifier: "<script>" }] })).ok).toBe(false);
    const dup = parseCatalogJson(catalog({ requirements: [{ identifier: "A" }, { identifier: "a" }] }));
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.problems[0]?.message).toMatch(/more than once/);
  });

  it("refuses a parent listed after its child, which also rules out cycles", () => {
    const r = parseCatalogJson(catalog({ requirements: [{ identifier: "A.1", parent: "A" }, { identifier: "A" }] }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems[0]?.field).toBe("parent");
  });

  it("caps the number of requirements", () => {
    const many = Array.from({ length: MAX_REQUIREMENTS + 1 }, (_, i) => ({ identifier: `R${i}` }));
    expect(structureProblems(many.map((m) => ({ ...m, title: null, description: null, parent: null, category: null, sourceReference: null, replaces: [], obligation: null }))).map((p) => p.field)).toContain("requirements");
  });

  it("parses CSV with its header in any order, reports lines, and checks unknown columns", () => {
    const ok = parseRequirementsCsv('title,identifier,parent,replaces\n"Area, A",A,,\nSub,A.1,A,OLD-1;OLD-2\n');
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.requirements[1]).toMatchObject({ identifier: "A.1", parent: "A", replaces: ["OLD-1", "OLD-2"], title: "Sub" });
    expect(parseRequirementsCsv("identifier,colour\nA,red\n").ok).toBe(false);
    expect(parseRequirementsCsv("title\nA\n").ok).toBe(false);
    const bad = parseRequirementsCsv("identifier\nA\n<b>\n");
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.problems[0]?.line).toBe(3);
    expect(parseRequirementsCsv(csvTemplate()).ok).toBe(true);
  });

  it("reads an OSCAL catalog with nested controls, rendered parameters and withdrawn controls left out", () => {
    const oscal = JSON.stringify({
      catalog: {
        metadata: { title: "Mini catalog", version: "1.2", published: "2026-01-02T00:00:00Z" },
        groups: [
          {
            id: "ac",
            title: "Access Control",
            controls: [
              {
                id: "ac-1",
                title: "Policy",
                props: [{ name: "label", value: "AC-1" }],
                params: [{ id: "ac-1_prm_1", label: "frequency" }],
                parts: [{ name: "statement", prose: "Review the policy {{ insert: param, ac-1_prm_1 }}." }],
                controls: [{ id: "ac-1.1", title: "Enhancement", props: [{ name: "label", value: "AC-1(1)" }] }],
              },
              { id: "ac-2", title: "Gone", props: [{ name: "label", value: "AC-2" }, { name: "status", value: "withdrawn" }] },
            ],
          },
        ],
      },
    });
    const r = parseOscalCatalog(oscal);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.requirements.map((x) => [x.identifier, x.parent])).toEqual([["AC", null], ["AC-1", "AC"], ["AC-1(1)", "AC-1"]]);
    expect(r.requirements[1]?.description).toBe("Review the policy [Assignment: organization-defined frequency].");
    expect(r.summary).toMatchObject({ title: "Mini catalog", version: "1.2", published: "2026-01-02", withdrawn: 1 });
    expect(parseOscalCatalog(JSON.stringify({ notACatalog: true })).ok).toBe(false);
  });

  it("normalizes CSV and OSCAL with the form's details, and JSON with its own", () => {
    const csv = normalizeImport(details());
    expect(csv.ok).toBe(true);
    if (csv.ok) expect(csv.framework.key).toBe("acme-csv");
    expect(normalizeImport(details({ key: "BAD KEY" })).ok).toBe(false);
    expect(normalizeImport(details({ key: "mapping" })).ok).toBe(false);
    const json = normalizeImport(details({ format: "JSON", content: catalog(), key: undefined }));
    expect(json.ok && json.framework.key).toBe("acme-baseline");
  });

  it("allows obligation details only on a regulation's requirements", () => {
    const withObligation = catalog({
      requirements: [{ identifier: "Art. 1", obligation: { regulator: "Regulator", jurisdiction: "Somewhere", obligationType: "NOTIFICATION", deadlines: [] } }],
    });
    const r = normalizeImport(details({ format: "JSON", content: withObligation }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems.map((p) => p.field)).toContain("obligation");
    const reg = JSON.parse(withObligation) as { framework: { kind: string } };
    reg.framework.kind = "REGULATION";
    expect(normalizeImport(details({ format: "JSON", content: JSON.stringify(reg) })).ok).toBe(true);
  });

  it("checks deadline shapes as the database does", () => {
    const base = { label: "Notify", trigger: null, recurrenceMonths: null, nextDueOn: null, periodValue: null, periodUnit: null };
    expect(deadlineInputSchema.safeParse({ ...base, kind: "EVENT_DRIVEN", trigger: "A breach", periodValue: 72, periodUnit: "HOURS" }).success).toBe(true);
    expect(deadlineInputSchema.safeParse({ ...base, kind: "EVENT_DRIVEN", recurrenceMonths: 12 }).success).toBe(false);
    expect(deadlineInputSchema.safeParse({ ...base, kind: "EVENT_DRIVEN", nextDueOn: "2027-01-01" }).success).toBe(false);
    expect(deadlineInputSchema.safeParse({ ...base, kind: "FIXED_DATE" }).success).toBe(false);
    expect(deadlineInputSchema.safeParse({ ...base, kind: "RETENTION", periodValue: 6, periodUnit: "YEARS" }).success).toBe(true);
    expect(deadlineInputSchema.safeParse({ ...base, kind: "RETENTION" }).success).toBe(false);
    expect(deadlineInputSchema.safeParse({ ...base, kind: "RECURRING", recurrenceMonths: 12 }).success).toBe(true);
    expect(deadlineInputSchema.safeParse({ ...base, kind: "RECURRING" }).success).toBe(false);
    expect(deadlineInputSchema.safeParse({ ...base, kind: "EVENT_DRIVEN", trigger: "A breach", periodValue: 72 }).success).toBe(false);
  });
});

describe("licence-content rules (plan section 10)", () => {
  const fw = (name: string, key = "x-framework", publisher: string | null = null) => ({ key, name, publisher });
  const v = (licenceType: "PUBLIC_DOMAIN" | "OPEN_WITH_ATTRIBUTION" | "CUSTOMER_LICENSED" | "IDENTIFIERS_ONLY", contentScope: "FULL_TEXT" | "TITLES_ONLY" | "IDENTIFIERS_ONLY" = "FULL_TEXT", attribution: string | null = null) => ({ licenceType, contentScope, attribution });
  const req = (title: string | null, description: string | null) => [{ identifier: "A.5.1", title, description }];

  it("recognizes ISO, SIG, CAIQ and other licensed publications", () => {
    expect(licensedContentMatch(fw("ISO/IEC 27001:2022 Annex A"))).toBe("ISO/IEC standards");
    expect(licensedContentMatch(fw("Annex A", "iso-27002"))).toBe("ISO/IEC standards");
    expect(licensedContentMatch(fw("Questionnaire", "sig-lite"))).toBe("Shared Assessments SIG");
    expect(licensedContentMatch(fw("CAIQ v4"))).toBe("CSA CAIQ and CCM");
    expect(licensedContentMatch(fw("Cloud Controls Matrix"))).toBe("CSA CAIQ and CCM");
    expect(licensedContentMatch(fw("NIST Cybersecurity Framework", "nist-csf", "NIST"))).toBeNull();
  });

  it("never lets licensed publications be imported as public or open", () => {
    expect(licenceProblems(fw("ISO/IEC 27001"), v("PUBLIC_DOMAIN"), req("Policies", "Text")).map((p) => p.field)).toContain("licenceType");
    expect(licenceProblems(fw("SIG Core"), v("OPEN_WITH_ATTRIBUTION", "FULL_TEXT", "Shared Assessments"), req(null, null)).map((p) => p.field)).toContain("licenceType");
    expect(licenceProblems(fw("ISO/IEC 27001"), v("CUSTOMER_LICENSED"), req("Policies", "Text"))).toEqual([]);
    expect(licenceProblems(fw("ISO/IEC 27001"), v("IDENTIFIERS_ONLY", "IDENTIFIERS_ONLY"), req(null, null))).toEqual([]);
  });

  it("keeps identifiers-only and titles-only content free of what they exclude", () => {
    expect(licenceProblems(fw("ISO/IEC 27001"), v("IDENTIFIERS_ONLY", "IDENTIFIERS_ONLY"), req("Policies", null))).not.toEqual([]);
    expect(licenceProblems(fw("ISO/IEC 27001"), v("IDENTIFIERS_ONLY", "FULL_TEXT"), req(null, null))).not.toEqual([]);
    expect(licenceProblems(fw("Contract"), v("CUSTOMER_LICENSED", "TITLES_ONLY"), req("Title", "Text"))).not.toEqual([]);
    expect(licenceProblems(fw("Contract"), v("CUSTOMER_LICENSED", "TITLES_ONLY"), req("Title", null))).toEqual([]);
  });

  it("needs the attribution open content asks for", () => {
    expect(licenceProblems(fw("Open thing"), v("OPEN_WITH_ATTRIBUTION"), req("T", "D")).map((p) => p.field)).toEqual(["attribution"]);
  });

  it("ships only public-domain or openly licensed catalogs, none of them a licensed publication", () => {
    const catalogs = builtInCatalogs();
    expect(catalogs.map((c) => c.file).sort()).toEqual([...BUILT_IN_CATALOG_FILES].sort());
    for (const c of catalogs) {
      expect(["PUBLIC_DOMAIN", "OPEN_WITH_ATTRIBUTION"], c.file).toContain(c.catalog.version.licenceType);
      expect(licensedContentMatch(c.catalog.framework), c.file).toBeNull();
      expect(licenceProblems(c.catalog.framework, c.catalog.version, c.catalog.requirements), c.file).toEqual([]);
      // The EU Publications Office's persistent CELLAR identifier is an http URI.
      expect(c.catalog.source?.url, c.file).toMatch(/^https:\/\/|^http:\/\/publications\.europa\.eu\//);
      expect(c.catalog.source?.sha256, c.file).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it("holds no text of a licensed catalog anywhere in the shipped catalog files", () => {
    for (const file of BUILT_IN_CATALOG_FILES) {
      const raw = readFileSync(join(CATALOG_DIR, file), "utf8");
      expect(raw, file).not.toMatch(/ISO\/IEC 2700[12]|Shared Assessments|Consensus Assessments|Cloud Controls Matrix/i);
    }
  });

  it("refuses to load a shipped catalog that fails a licence rule", () => {
    expect(() => loadBuiltInCatalog("iso-27001.json")).toThrow(/Unknown built-in catalog/);
  });

  it("records the sources and versions verified for the public catalogs", () => {
    const byKey = Object.fromEntries(builtInCatalogs().map((c) => [c.catalog.framework.key, c.catalog]));
    expect(byKey["nist-csf"]?.version).toMatchObject({ label: "2.0", licenceType: "PUBLIC_DOMAIN" });
    expect(byKey["nist-csf"]?.requirements).toHaveLength(134);
    expect(byKey["nist-sp-800-53"]?.version).toMatchObject({ label: "Rev. 5", licenceType: "PUBLIC_DOMAIN" });
    expect(byKey["nist-sp-800-53"]?.requirements).toHaveLength(1034);
    expect(byKey["eu-gdpr"]?.version.licenceType).toBe("OPEN_WITH_ATTRIBUTION");
    expect(byKey["eu-gdpr"]?.version.attribution).toMatch(/European Union/);
    for (const key of ["eu-gdpr", "hipaa-security-rule", "sec-cybersecurity-disclosure"]) {
      expect(byKey[key]?.framework.kind, key).toBe("REGULATION");
      expect(byKey[key]?.requirements.some((r) => r.obligation), key).toBe(true);
    }
  });

  it("leaves licensed text out of exports unless asked", () => {
    expect(exportRequirementsSchema.parse({})).toEqual({ licensedText: "exclude" });
    expect(exportRequirementsSchema.parse({ licensedText: "include" })).toEqual({ licensedText: "include" });
    expect(exportRequirementsSchema.safeParse({ licensedText: "yes" }).success).toBe(false);
  });
});

describe("requirement succession", () => {
  const prev = [
    { identifier: "A.1", title: "One", description: "Do one." },
    { identifier: "A.2", title: "Two", description: "Do two." },
    { identifier: "A.3", title: "Three", description: null },
    { identifier: "A.4", title: "Four", description: null },
  ];
  const next = [
    { identifier: "a.1", title: "One", description: "Do  one.", replaces: [] },
    { identifier: "A.2", title: "Two, revised", description: "Do two.", replaces: [] },
    { identifier: "B.1", title: "New", description: null, replaces: ["A.3"] },
    { identifier: "B.2", title: "New too", description: null, replaces: ["A.3", "Z.9"] },
  ];

  it("links each previous requirement to what became of it", () => {
    expect(computeSuccession(prev, next)).toEqual([
      { from: "A.1", to: "a.1", relation: "UNCHANGED" },
      { from: "A.2", to: "A.2", relation: "CHANGED" },
      { from: "A.3", to: "B.1", relation: "REPLACED" },
      { from: "A.3", to: "B.2", relation: "REPLACED" },
      { from: "A.4", to: null, relation: "WITHDRAWN" },
    ]);
  });

  it("counts each previous requirement once and reports unknown replacements", () => {
    expect(successionSummary(computeSuccession(prev, next))).toEqual({ UNCHANGED: 1, CHANGED: 1, REPLACED: 1, WITHDRAWN: 1 });
    expect(unknownReplacements(prev, next)).toEqual(["Z.9"]);
  });

  it("lets only someone other than the importer decide a pending version", () => {
    expect(versionDecisionBlocker("u1", { status: "PENDING_APPROVAL", importedById: "u2" })).toBeNull();
    expect(versionDecisionBlocker("u1", { status: "PENDING_APPROVAL", importedById: "u1" })).toMatch(/someone else/);
    expect(versionDecisionBlocker("u1", { status: "ACTIVE", importedById: "u2" })).toMatch(/awaiting activation/);
  });
});

describe("mapping rules", () => {
  it("needs a judged coverage, a rationale and an active version before submission", () => {
    const ok = { coverage: "PARTIAL" as const, rationale: "Covers the workforce accounts.", versionStatus: "ACTIVE" };
    expect(mappingSubmissionProblems(DEFAULT_MAPPING_WORKFLOW, ok)).toEqual([]);
    expect(mappingSubmissionProblems(DEFAULT_MAPPING_WORKFLOW, { ...ok, rationale: null }).map((i) => i.path)).toEqual(["rationale"]);
    expect(mappingSubmissionProblems(DEFAULT_MAPPING_WORKFLOW, { ...ok, rationale: "short" }).map((i) => i.path)).toEqual(["rationale"]);
    expect(mappingSubmissionProblems(DEFAULT_MAPPING_WORKFLOW, { ...ok, coverage: "PENDING_VALIDATION" }).map((i) => i.path)).toEqual(["coverage"]);
    expect(mappingSubmissionProblems(DEFAULT_MAPPING_WORKFLOW, { ...ok, versionStatus: "SUPERSEDED" }).map((i) => i.path)).toEqual(["requirement"]);
  });

  it("shows the strongest approved coverage, and unmapped as unmapped rather than not covered", () => {
    expect(strongestCoverage([])).toBeNull();
    expect(strongestCoverage([{ coverage: "FULL", status: "DRAFT" }])).toBeNull();
    expect(strongestCoverage([{ coverage: "SUPPORTING", status: "APPROVED" }, { coverage: "PARTIAL", status: "APPROVED" }, { coverage: "FULL", status: "IN_REVIEW" }])).toBe("PARTIAL");
    expect(strongestCoverage([{ coverage: "NONE", status: "APPROVED" }])).toBe("NONE");
  });

  it("offers every coverage class and says mapping is not evidence of compliance", () => {
    expect(COVERAGES).toEqual(["FULL", "PARTIAL", "SUPPORTING", "NONE", "NOT_APPLICABLE", "PENDING_VALIDATION"]);
    expect(MAPPING_DISCLAIMER).toBe("Mapping is not evidence of compliance.");
  });

  it("shows active versions by default in the register", () => {
    expect(mappingFilterSchema.parse({})).toMatchObject({ current: "yes" });
    expect(mappingFilterSchema.safeParse({ status: "MAYBE" }).success).toBe(false);
  });
});

describe("obligation deadlines", () => {
  const today = d("2026-12-03");
  const dl = (kind: string, nextDueOn: string | null, retired = false) => ({ kind, nextDueOn: nextDueOn ? d(nextDueOn) : null, retiredAt: retired ? today : null });

  it("works out when a deadline falls due, on UTC calendar days", () => {
    expect(deadlineState(dl("EVENT_DRIVEN", null), today)).toBe("ON_EVENT");
    expect(deadlineState(dl("RETENTION", null), today)).toBe("RETENTION");
    expect(deadlineState(dl("RECURRING", null), today)).toBe("NOT_SCHEDULED");
    expect(deadlineState(dl("RECURRING", "2026-12-02"), today)).toBe("OVERDUE");
    expect(deadlineState(dl("FIXED_DATE", "2026-12-03"), today)).toBe("DUE_SOON");
    expect(deadlineState(dl("FIXED_DATE", "2027-01-02"), today)).toBe("DUE_SOON");
    expect(deadlineState(dl("FIXED_DATE", "2027-01-03"), today)).toBe("SCHEDULED");
    expect(deadlineState(dl("RECURRING", "2026-01-01", true), today)).toBeNull();
  });

  it("adds months and clamps to the end of a shorter month", () => {
    expect(addMonthsUtc(d("2026-01-31"), 1).toISOString().slice(0, 10)).toBe("2026-02-28");
    expect(addMonthsUtc(d("2026-12-15"), 12).toISOString().slice(0, 10)).toBe("2027-12-15");
  });
});

describe("framework navigation", () => {
  const blade = NAVIGATION.find((g) => g.label === "Policy and Control Mapping")?.items[0] as NavItem & { children: NavItem[] };
  const child = (href: string) => blade.children.find((c) => c.href === href);

  it("enables the Framework Library, Framework Mapping and Compliance Obligations tabs behind framework.view", () => {
    for (const href of ["/frameworks", "/frameworks/mapping", "/obligations"]) {
      expect(child(href), href).toMatchObject({ enabled: true, permission: "framework.view" });
    }
    expect([blade.permission].flat()).toContain("framework.view");
  });

  it("does not offer the tabs to external roles", () => {
    for (const role of EXTERNAL) expect(can(ctx([role]), "framework.view"), role).toBe(false);
  });
});
