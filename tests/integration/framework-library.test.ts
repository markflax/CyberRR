import { Client } from "pg";
import { beforeAll, describe, expect, it } from "vitest";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { createControl } from "@/server/domains/control/service";
import { CATALOG_FORMAT } from "@/server/domains/framework/catalog";
import {
  createMapping,
  decideMappingStep,
  exportMappings,
  getMappingDetail,
  getMappingMatrix,
  listControlMappings,
  listMyMappingApprovals,
  retireMapping,
  reviseMapping,
  submitMapping,
  updateMapping,
} from "@/server/domains/framework/mapping";
import {
  addBuiltInFramework,
  addObligationDeadline,
  checkFrameworkImport,
  createObligation,
  decideFrameworkVersion,
  exportFrameworkRequirements,
  getFrameworkDetail,
  getRequirementDetail,
  importFrameworkVersion,
  listFrameworks,
  listObligations,
  retireObligationDeadline,
  setDeadlineDueDate,
  setFrameworkApplicability,
  updateObligation,
} from "@/server/domains/framework/service";
import { asMigrator, reapplyFrom, rollBackTo } from "./migrations";
import { createTestOrg } from "./helpers";

type Org = Awaited<ReturnType<typeof createTestOrg>>;

let org: Org;
let other: Org;
let admin: RequestContext;
let ciso: RequestContext;
let crm: RequestContext;
let compliance: RequestContext;
let compliance2: RequestContext;
let controlOwner: RequestContext;
let auditor: RequestContext;
let reader: RequestContext;
let external: RequestContext;
let outsider: RequestContext;
let csf: { versionId: string };
let sp80053: { versionId: string };

const ACTIVATE = "Checked against the publisher's release notes.";
const RATIONALE = "The control enforces this for every workforce account.";

async function expectError(promise: Promise<unknown>, code: string, message?: RegExp) {
  await expect(promise).rejects.toMatchObject({ code, ...(message ? { message: expect.stringMatching(message) } : {}) });
}

const asApp = async <T>(run: (client: Client) => Promise<T>): Promise<T> => {
  const client = new Client({ connectionString: process.env.TEST_DATABASE_URL });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
};

const requirement = async (versionId: string, identifier: string) => (await getDb().frameworkRequirement.findFirstOrThrow({ where: { frameworkVersionId: versionId, identifier }, select: { id: true } })).id;
const mappingVersion = async (id: string) => (await getDb().controlRequirementMapping.findUniqueOrThrow({ where: { id } })).rowVersion;
const pendingStep = async (mappingId: string) =>
  getDb().approvalStep.findFirstOrThrow({ where: { status: "PENDING", instance: { mappingId, status: "IN_PROGRESS" } }, select: { id: true, recordVersionId: true, contentSha256: true } });
const approve = async (by: RequestContext, mappingId: string, decision: "APPROVE" | "RETURN" = "APPROVE") => {
  const s = await pendingStep(mappingId);
  return decideMappingStep(by, { stepId: s.id, recordVersionId: s.recordVersionId, contentSha256: s.contentSha256, decision, rationale: "Coverage and rationale reviewed." });
};
const actions = async (recordType: string, recordId: string) =>
  (await getDb().auditEvent.findMany({ where: { recordType, recordId }, orderBy: [{ occurredAt: "asc" }, { id: "asc" }] })).map((e) => e.action);

/** A small catalog in the documented JSON format. */
const catalogJson = (key: string, label: string, requirements: Record<string, unknown>[], extra: { kind?: string; licenceType?: string; contentScope?: string; name?: string } = {}) =>
  JSON.stringify({
    format: CATALOG_FORMAT,
    formatVersion: 1,
    framework: { key, name: extra.name ?? `Framework ${key}`, kind: extra.kind ?? "INTERNAL", publisher: null, description: null },
    version: { label, licenceType: extra.licenceType ?? "PUBLIC_DOMAIN", contentScope: extra.contentScope ?? "FULL_TEXT", attribution: null, sourceName: null, sourceUrl: null, sourceVersion: null, publishedOn: null },
    requirements,
  });

async function importJson(by: RequestContext, content: string, attestation: string | null = null) {
  const check = await checkFrameworkImport(by, { format: "JSON", content });
  if (!check.ok) throw new Error(JSON.stringify(check.problems));
  return importFrameworkVersion(by, { format: "JSON", content, sha256: check.preview.sha256, attestation });
}

const mapAndSubmit = async (by: RequestContext, controlId: string, requirementId: string, coverage = "FULL") => {
  const m = await createMapping(by, { controlId, requirementId, coverage, rationale: RATIONALE });
  await submitMapping(by, m.id, { rowVersion: 1 });
  return m;
};

beforeAll(async () => {
  org = await createTestOrg("Framework Library Org");
  other = await createTestOrg("Other Framework Org");
  admin = await org.user("admin", ["SYSTEM_ADMINISTRATOR"]);
  ciso = await org.user("ciso", ["CISO"]);
  crm = await org.user("crm", ["CYBER_RISK_MANAGER"]);
  compliance = await org.user("compliance", ["COMPLIANCE_MANAGER"]);
  compliance2 = await org.user("compliance-2", ["COMPLIANCE_MANAGER"]);
  controlOwner = await org.user("control-owner", ["CONTROL_OWNER"]);
  auditor = await org.user("auditor", ["INTERNAL_AUDITOR"]);
  reader = await org.user("reader", ["READ_ONLY_USER"]);
  external = await org.user("external", ["EXTERNAL_AUDITOR"]);
  outsider = await other.user("outsider", ["COMPLIANCE_MANAGER"]);
  csf = await addBuiltInFramework(admin, { file: "nist-csf-2.0.json" });
  sp80053 = await addBuiltInFramework(admin, { file: "nist-sp-800-53-r5.json" });
  await decideFrameworkVersion(compliance, { versionId: csf.versionId, decision: "ACTIVATE", rationale: ACTIVATE });
  await decideFrameworkVersion(compliance, { versionId: sp80053.versionId, decision: "ACTIVATE", rationale: ACTIVATE });
}, 120_000);

describe("frameworks migration", () => {
  it("keeps existing records through rollback and re-apply, and gives every organization the mapping workflow again", async () => {
    const control = await createControl(crm, { name: "Control kept through the frameworks rollback", nature: "PREVENTIVE", ownerId: controlOwner.userId });
    await mapAndSubmit(crm, control.id, await requirement(csf.versionId, "PR.AA-01"));
    await asMigrator(async (client) => {
      await client.query("BEGIN");
      try {
        const count = async (table: string, where = "") => (await client.query(`SELECT count(*)::int AS n FROM "${table}" ${where}`)).rows[0].n as number;
        const controlRow = async () => (await client.query(`SELECT "id", "controlCode", "name", "ownerId", "rowVersion" FROM "Control" WHERE "id" = $1`, [control.id])).rows[0];
        const before = await controlRow();
        const controls = await count("Control");
        const policyRuns = await count("WorkflowInstance", `WHERE "subjectType" = 'POLICY_VERSION'`);
        const policyRecordVersions = await count("RecordVersion", `WHERE "subjectType" = 'POLICY_VERSION'`);
        const audit = await count("AuditEvent");
        const orgs = await count("Organization");

        await rollBackTo(client, "20261213000100_frameworks");
        for (const table of ["Framework", "FrameworkVersion", "FrameworkRequirement", "RequirementSuccession", "FrameworkApplicability", "ControlRequirementMapping", "ObligationDetail", "ObligationDeadline"]) {
          expect((await client.query(`SELECT to_regclass($1) AS t`, [`"${table}"`])).rows[0].t, table).toBeNull();
        }
        expect((await client.query(`SELECT column_name FROM information_schema.columns WHERE table_name IN ('RecordVersion', 'WorkflowInstance') AND column_name = 'mappingId'`)).rows).toEqual([]);
        expect(await count("WorkflowDefinitionVersion", `WHERE "recordType" = 'CONTROL_MAPPING'`)).toBe(0);
        expect(await controlRow()).toEqual(before);
        expect(await count("Control")).toBe(controls);
        expect(await count("WorkflowInstance", `WHERE "subjectType" = 'POLICY_VERSION'`)).toBe(policyRuns);
        expect(await count("RecordVersion", `WHERE "subjectType" = 'POLICY_VERSION'`)).toBe(policyRecordVersions);
        expect(await count("AuditEvent")).toBe(audit);

        await reapplyFrom(client, "20261213000100_frameworks");
        expect(await controlRow()).toEqual(before);
        expect(await count("Control")).toBe(controls);
        expect(await count("WorkflowInstance", `WHERE "subjectType" = 'POLICY_VERSION'`)).toBe(policyRuns);
        expect(await count("Framework")).toBe(0);
        expect(await count("WorkflowDefinitionVersion", `WHERE "recordType" = 'CONTROL_MAPPING' AND "status" = 'ACTIVE'`)).toBe(orgs);
        expect((await client.query(`SELECT DISTINCT "definitionSha256" FROM "WorkflowDefinitionVersion" WHERE "recordType" = 'CONTROL_MAPPING'`)).rows).toEqual([
          { definitionSha256: "6b5ed79b7cca47b187a3bf6f5b78263b8b9375478eaeef61d88fb6fc5fd20336" },
        ]);
      } finally {
        await client.query("ROLLBACK");
      }
    });
    expect((await listControlMappings(reader, control.id))?.map((m) => m.status)).toEqual(["IN_REVIEW"]);
  }, 120_000);
});

describe("framework versions and licences", () => {
  it("adds the public catalogs as versions awaiting activation, which their importer cannot activate", async () => {
    const fresh = await createTestOrg("Fresh Framework Org");
    const freshAdmin = await fresh.user("admin", ["SYSTEM_ADMINISTRATOR", "COMPLIANCE_MANAGER"]);
    const freshCompliance = await fresh.user("compliance", ["COMPLIANCE_MANAGER"]);
    const before = await listFrameworks(freshCompliance);
    expect(before.frameworks).toEqual([]);
    expect(before.builtIns.map((b) => b.file)).toContain("gdpr-2016-679.json");
    const added = await addBuiltInFramework(freshAdmin, { file: "sec-cybersecurity-disclosure.json" });
    const detail = await getFrameworkDetail(freshCompliance, "sec-cybersecurity-disclosure");
    expect(detail.versions[0]).toMatchObject({ status: "PENDING_APPROVAL", importFormat: "BUILT_IN", licenceType: "PUBLIC_DOMAIN" });
    expect(detail.applicability).toBeNull();
    await expectError(decideFrameworkVersion(freshAdmin, { versionId: added.versionId, decision: "ACTIVATE", rationale: ACTIVATE }), "WORKFLOW", /someone else/);
    await expectError(decideFrameworkVersion(freshCompliance, { versionId: added.versionId, decision: "ACTIVATE", rationale: "short" }), "VALIDATION");
    await decideFrameworkVersion(freshCompliance, { versionId: added.versionId, decision: "ACTIVATE", rationale: ACTIVATE });
    await expectError(decideFrameworkVersion(freshCompliance, { versionId: added.versionId, decision: "REJECT", rationale: ACTIVATE }), "CONFLICT");
    await expectError(addBuiltInFramework(freshAdmin, { file: "sec-cybersecurity-disclosure.json" }), "CONFLICT", /already in the library/);
    const fw = await getDb().framework.findFirstOrThrow({ where: { organizationId: fresh.organizationId, key: "sec-cybersecurity-disclosure" } });
    expect(await actions("Framework", fw.id)).toEqual(["framework.created", "framework.version_imported", "framework.version_activated"]);
  }, 60_000);

  it("refuses the importer as the decider in the database too", async () => {
    const pending = await importJson(admin, catalogJson("acme-decider", "1.0", [{ identifier: "D.1", title: "One" }]));
    await expect(
      getDb().frameworkVersion.update({
        where: { id: pending.versionId },
        data: { status: "ACTIVE", isActive: true, decidedById: admin.userId, decidedAt: new Date(), decisionRationale: "Activating my own import." },
      }),
    ).rejects.toThrow(/FrameworkVersion_decider_not_importer/);
    await expect(getDb().frameworkVersion.update({ where: { id: csf.versionId }, data: { decidedById: admin.userId } })).rejects.toThrow(/keeps its decision/);
  });

  it("imports customer-licensed content only with an audited attestation, and never as public", async () => {
    const iso = (licenceType: string) =>
      catalogJson("iso-27001-annex-a", "2022", [{ identifier: "A.5", title: "Organizational controls" }, { identifier: "A.5.1", title: "Policies for information security", description: "Licensed text held by the customer.", parent: "A.5" }], { name: "ISO/IEC 27001:2022 Annex A", licenceType });
    const publicCheck = await checkFrameworkImport(compliance, { format: "JSON", content: iso("PUBLIC_DOMAIN") });
    expect(publicCheck.ok).toBe(false);
    if (!publicCheck.ok) expect(publicCheck.problems.map((p) => p.field)).toContain("licenceType");

    const content = iso("CUSTOMER_LICENSED");
    const check = await checkFrameworkImport(compliance, { format: "JSON", content });
    expect(check.ok && check.preview).toMatchObject({ needsAttestation: true, licensedPublication: "ISO/IEC standards", requirementCount: 2 });
    if (!check.ok) return;
    await expectError(importFrameworkVersion(compliance, { format: "JSON", content, sha256: check.preview.sha256, attestation: null }), "VALIDATION", /attestation/);
    await expectError(importFrameworkVersion(compliance, { format: "JSON", content, sha256: "0".repeat(64), attestation: "x".repeat(30) }), "CONFLICT");
    await expectError(importFrameworkVersion(reader, { format: "JSON", content, sha256: check.preview.sha256, attestation: "x".repeat(30) }), "FORBIDDEN");
    const attestation = "Licence 2026-ISO-0042 held by the compliance office for internal use.";
    const imported = await importFrameworkVersion(compliance, { format: "JSON", content, sha256: check.preview.sha256, attestation });
    const fw = await getDb().framework.findFirstOrThrow({ where: { organizationId: org.organizationId, key: "iso-27001-annex-a" } });
    const attested = await getDb().auditEvent.findFirstOrThrow({ where: { recordType: "Framework", recordId: fw.id, action: "framework.licence_attested" } });
    expect(attested.rationale).toBe(attestation);
    expect(attested.actorId).toBe(compliance.userId);
    await decideFrameworkVersion(ciso, { versionId: imported.versionId, decision: "ACTIVATE", rationale: ACTIVATE });

    const excluded = await exportFrameworkRequirements(auditor, imported.versionId, {});
    expect(excluded.includeText).toBe(false);
    expect(excluded.rows.every((r) => r.title === null && r.description === null && r.category === null)).toBe(true);
    const included = await exportFrameworkRequirements(auditor, imported.versionId, { licensedText: "include" });
    expect(included.rows[1]).toMatchObject({ identifier: "A.5.1", title: "Policies for information security", parent: "A.5" });
    expect((await exportFrameworkRequirements(auditor, csf.versionId, {})).includeText).toBe(true);
    await expectError(exportFrameworkRequirements(reader, imported.versionId, {}), "FORBIDDEN");
    await expectError(exportFrameworkRequirements(outsider, imported.versionId, {}), "NOT_FOUND");
    const exports = await getDb().auditEvent.findMany({ where: { recordId: fw.id, action: "framework.requirements_exported" } });
    expect(exports.map((e) => (e.newValues as { licensedText: string }).licensedText).sort()).toEqual(["exclude", "include"]);
  });

  it("keeps identifiers-only content free of text in the database", async () => {
    const content = catalogJson("sig-lite-ids", "2026", [{ identifier: "A.1" }, { identifier: "A.2" }], { name: "SIG Lite identifiers", licenceType: "IDENTIFIERS_ONLY", contentScope: "IDENTIFIERS_ONLY" });
    const imported = await importJson(compliance, content);
    await expect(
      getDb().frameworkRequirement.create({ data: { organizationId: org.organizationId, frameworkVersionId: imported.versionId, identifier: "A.3", title: "Not allowed", sortOrder: 3 } }),
    ).rejects.toThrow(/identifiers only|content scope|IDENTIFIERS_ONLY/i);
  });

  it("records applicability per organization, with nothing assumed, and checks the row version", async () => {
    expect((await getFrameworkDetail(reader, "nist-csf")).applicability).toBeNull();
    await expectError(setFrameworkApplicability(reader, "nist-csf", { status: "APPLICABLE", justification: "Adopted by the board.", rowVersion: 0 }), "FORBIDDEN");
    await setFrameworkApplicability(compliance, "nist-csf", { status: "APPLICABLE", justification: "Adopted by the board in 2026.", scopeDescription: "All units", rowVersion: 0 });
    await expectError(setFrameworkApplicability(compliance, "nist-csf", { status: "NOT_APPLICABLE", justification: "Changed our mind entirely.", rowVersion: 0 }), "CONFLICT");
    await setFrameworkApplicability(ciso, "nist-csf", { status: "UNDER_REVIEW", justification: "Re-examining after the merger.", rowVersion: 1 });
    expect((await getFrameworkDetail(reader, "nist-csf")).applicability).toMatchObject({ status: "UNDER_REVIEW", rowVersion: 2 });
    await expectError(setFrameworkApplicability(outsider, "nist-csf", { status: "APPLICABLE", justification: "Not my organization.", rowVersion: 0 }), "NOT_FOUND");
    const fw = await getDb().framework.findFirstOrThrow({ where: { organizationId: org.organizationId, key: "nist-csf" } });
    expect((await actions("Framework", fw.id)).filter((a) => a === "framework.applicability_set")).toHaveLength(2);
  });
});

describe("control to requirement mapping", () => {
  it("maps one control to requirements of CSF 2.0 and SP 800-53, approved through the workflow", async () => {
    const control = await createControl(crm, { name: "Workforce MFA", nature: "PREVENTIVE", ownerId: controlOwner.userId });
    const toCsf = await mapAndSubmit(crm, control.id, await requirement(csf.versionId, "PR.AA-03"), "PARTIAL");
    const to53 = await mapAndSubmit(crm, control.id, await requirement(sp80053.versionId, "IA-2(1)"), "FULL");
    expect((await listMyMappingApprovals(compliance)).map((a) => a.mappingId)).toEqual(expect.arrayContaining([toCsf.id, to53.id]));
    expect(await listMyMappingApprovals(reader)).toEqual([]);
    await approve(compliance, toCsf.id);
    await approve(ciso, to53.id);

    const mine = await listControlMappings(reader, control.id);
    expect(mine?.map((m) => [m.requirement.frameworkVersion.framework.key, m.requirement.identifier, m.status, m.coverage]).sort()).toEqual([
      ["nist-csf", "PR.AA-03", "APPROVED", "PARTIAL"],
      ["nist-sp-800-53", "IA-2(1)", "APPROVED", "FULL"],
    ]);
    const matrix = await getMappingMatrix(reader, { controlId: control.id });
    const row = matrix.matrix.find((r) => r.control.id === control.id);
    const cell = (key: string) => row?.cells.find((c) => c.frameworkId === matrix.frameworks.find((f) => f.key === key)?.id);
    expect(cell("nist-csf")).toMatchObject({ approved: 1, open: 0, strongest: "PARTIAL" });
    expect(cell("nist-sp-800-53")).toMatchObject({ approved: 1, open: 0, strongest: "FULL" });
    expect(matrix.disclaimer).toBe("Mapping is not evidence of compliance.");
    expect(matrix.rows.map((r) => r.id).sort()).toEqual([toCsf.id, to53.id].sort());

    const approved = await getDb().controlRequirementMapping.findUniqueOrThrow({ where: { id: toCsf.id } });
    expect(approved).toMatchObject({ status: "APPROVED", approvedById: compliance.userId });
    expect(approved.approvedRecordVersionId).not.toBeNull();
    expect(await actions("ControlRequirementMapping", toCsf.id)).toEqual(["mapping.created", "mapping.submitted", "mapping.step_approved", "mapping.approved"]);
    const req = await getRequirementDetail(reader, await requirement(sp80053.versionId, "IA-2(1)"));
    expect(req.requirement.mappings.map((m) => m.id)).toContain(to53.id);
    expect(req.can.map).toBe(false);

    const rows = await exportMappings(auditor, { controlId: control.id });
    expect(rows).toHaveLength(2);
    await expectError(exportMappings(reader, {}), "FORBIDDEN");
    expect(await getDb().auditEvent.count({ where: { organizationId: org.organizationId, action: "mapping.exported", actorId: auditor.userId } })).toBe(1);
  });

  it("refuses the submitter, the author and the control owner as approver (segregation of duties)", async () => {
    const control = await createControl(crm, { name: "Owned by a compliance manager", nature: "DETECTIVE", ownerId: compliance2.userId });
    const draft = await createMapping(ciso, { controlId: control.id, requirementId: await requirement(csf.versionId, "DE.CM-01"), coverage: "PARTIAL", rationale: RATIONALE });
    await updateMapping(crm, draft.id, { coverage: "SUPPORTING", rationale: `${RATIONALE} Edited.`, rowVersion: 1 });
    await expectError(submitMapping(compliance, draft.id, { rowVersion: 2 }), "WORKFLOW", /No one can decide/);
    const independent = await org.user("ciso-2", ["CISO"]);
    await submitMapping(compliance, draft.id, { rowVersion: 2 });
    await expectError(approve(compliance, draft.id), "FORBIDDEN", /submitted|wrote|own/i);
    await expectError(approve(ciso, draft.id), "FORBIDDEN", /submitted|wrote|own/i);
    await expectError(approve(crm, draft.id), "FORBIDDEN", /submitted|wrote|own/i);
    await expectError(approve(compliance2, draft.id), "FORBIDDEN", /submitted|wrote|own/i);
    await expectError(approve(controlOwner, draft.id), "FORBIDDEN");
    await expectError(approve(outsider, draft.id), "NOT_FOUND");
    expect((await getMappingDetail(compliance2, draft.id)).runs[0]?.excludedYou).toBe(true);
    await approve(independent, draft.id);
    expect((await getDb().controlRequirementMapping.findUniqueOrThrow({ where: { id: draft.id } })).approvedById).toBe(independent.userId);
  });

  it("refuses an approver who wrote the mapping in the database too", async () => {
    const control = await createControl(crm, { name: "Database check control", nature: "PREVENTIVE" });
    const m = await createMapping(crm, { controlId: control.id, requirementId: await requirement(csf.versionId, "PR.AA-02"), coverage: "FULL", rationale: RATIONALE });
    await expect(asApp((c) => c.query(`UPDATE "ControlRequirementMapping" SET "status" = 'APPROVED', "approvedById" = "createdById", "approvedAt" = now() WHERE "id" = $1`, [m.id]))).rejects.toThrow();
    await expect(asApp((c) => c.query(`DELETE FROM "ControlRequirementMapping" WHERE "id" = $1`, [m.id]))).rejects.toThrow(/permission denied/);
    await expect(asApp((c) => c.query(`UPDATE "FrameworkRequirement" SET "title" = 'Changed' WHERE "frameworkVersionId" = $1`, [csf.versionId]))).rejects.toThrow(/permission denied/);
    await expect(asApp((c) => c.query(`DELETE FROM "FrameworkVersion" WHERE "id" = $1`, [csf.versionId]))).rejects.toThrow(/permission denied/);
    await expect(
      getDb().controlRequirementMapping.create({ data: { organizationId: org.organizationId, controlId: control.id, requirementId: await requirement(csf.versionId, "PR.AA-04"), coverage: "FULL", status: "APPROVED", createdById: crm.userId, lastEditedById: crm.userId } }),
    ).rejects.toThrow();
  });

  it("enforces roles, organizations, draft-only edits and stale row versions", async () => {
    const control = await createControl(crm, { name: "Access reviews", nature: "DETECTIVE", ownerId: controlOwner.userId });
    const reqId = await requirement(sp80053.versionId, "AC-2");
    await expectError(createMapping(reader, { controlId: control.id, requirementId: reqId }), "FORBIDDEN");
    await expectError(createMapping(external, { controlId: control.id, requirementId: reqId }), "FORBIDDEN");
    await expectError(createMapping(outsider, { controlId: control.id, requirementId: reqId }), "VALIDATION");
    const otherControl = await createControl(await other.user("other-crm", ["CYBER_RISK_MANAGER"]), { name: "Other org control", nature: "PREVENTIVE" });
    await expectError(createMapping(crm, { controlId: otherControl.id, requirementId: reqId }), "VALIDATION");
    const m = await createMapping(controlOwner, { controlId: control.id, requirementId: reqId });
    await expectError(createMapping(crm, { controlId: control.id, requirementId: reqId }), "CONFLICT");
    await expectError(submitMapping(controlOwner, m.id, { rowVersion: 1 }), "VALIDATION", /not ready/);
    await updateMapping(controlOwner, m.id, { coverage: "PARTIAL", rationale: RATIONALE, rowVersion: 1 });
    await expectError(updateMapping(controlOwner, m.id, { coverage: "FULL", rationale: RATIONALE, rowVersion: 1 }), "CONFLICT");
    await expectError(getMappingDetail(outsider, m.id), "NOT_FOUND");
    await expectError(getMappingDetail(external, m.id), "FORBIDDEN");
    await submitMapping(controlOwner, m.id, { rowVersion: 2 });
    await expectError(updateMapping(controlOwner, m.id, { coverage: "FULL", rationale: RATIONALE, rowVersion: 3 }), "WORKFLOW");
    await expectError(approve(controlOwner, m.id), "FORBIDDEN");

    await reviseMapping(controlOwner, m.id, { reason: "Coverage needs another look.", rowVersion: 3 });
    const detail = await getMappingDetail(reader, m.id);
    expect(detail.mapping.status).toBe("DRAFT");
    expect(detail.runs[0]?.status).not.toBe("IN_PROGRESS");
    expect(detail.runs[0]?.steps.every((s) => s.status !== "PENDING")).toBe(true);
    await submitMapping(controlOwner, m.id, { rowVersion: await mappingVersion(m.id) });
    await approve(compliance, m.id, "RETURN");
    expect((await getDb().controlRequirementMapping.findUniqueOrThrow({ where: { id: m.id } })).status).toBe("DRAFT");
    await retireMapping(controlOwner, m.id, { reason: "Replaced by the identity governance control.", rowVersion: await mappingVersion(m.id) });
    await expectError(updateMapping(controlOwner, m.id, { coverage: "FULL", rationale: RATIONALE, rowVersion: await mappingVersion(m.id) }), "WORKFLOW");
    expect(await actions("ControlRequirementMapping", m.id)).toEqual([
      "mapping.created",
      "mapping.updated",
      "mapping.submitted",
      "mapping.withdrawn",
      "mapping.submitted",
      "mapping.step_returned",
      "mapping.retired",
    ]);
    const again = await createMapping(controlOwner, { controlId: control.id, requirementId: reqId, coverage: "FULL", rationale: RATIONALE });
    expect(again.id).not.toBe(m.id);
  });
});

describe("framework version succession", () => {
  it("keeps a superseded version's mappings readable, links successors and refuses new work on it", async () => {
    const v1 = await importJson(
      admin,
      catalogJson("acme-baseline", "1.0", [
        { identifier: "A.1", title: "Inventory", description: "Keep an asset inventory." },
        { identifier: "A.2", title: "Patching", description: "Patch monthly." },
        { identifier: "A.3", title: "Retired", description: "Old rule." },
      ]),
    );
    await decideFrameworkVersion(compliance, { versionId: v1.versionId, decision: "ACTIVATE", rationale: ACTIVATE });
    const control = await createControl(crm, { name: "Patch management", nature: "PREVENTIVE", ownerId: controlOwner.userId });
    const approved = await mapAndSubmit(crm, control.id, await requirement(v1.versionId, "A.2"));
    await approve(compliance, approved.id);
    const inReview = await mapAndSubmit(crm, control.id, await requirement(v1.versionId, "A.1"), "PARTIAL");

    const v2 = await importJson(
      admin,
      catalogJson("acme-baseline", "2.0", [
        { identifier: "A.1", title: "Inventory", description: "Keep  an asset inventory." },
        { identifier: "B.1", title: "Vulnerability management", description: "Remediate to agreed timelines.", replaces: ["A.2"] },
      ]),
    );
    await decideFrameworkVersion(compliance, { versionId: v2.versionId, decision: "ACTIVATE", rationale: ACTIVATE });
    const versions = await getDb().frameworkVersion.findMany({ where: { id: { in: [v1.versionId, v2.versionId] } }, select: { id: true, status: true } });
    expect(Object.fromEntries(versions.map((v) => [v.id, v.status]))).toEqual({ [v1.versionId]: "SUPERSEDED", [v2.versionId]: "ACTIVE" });

    const detail = await getMappingDetail(reader, approved.id);
    expect(detail.mapping).toMatchObject({ status: "APPROVED", coverage: "FULL" });
    expect(detail.current).toBe(false);
    expect(detail.mapping.requirement.successors.map((s) => [s.relation, s.toRequirement?.identifier])).toEqual([["REPLACED", "B.1"]]);
    expect((await getMappingDetail(crm, approved.id)).can).toEqual({ edit: false, submit: false, revise: false, retire: true });
    await expectError(reviseMapping(crm, approved.id, { reason: "Trying to reopen it.", rowVersion: await mappingVersion(approved.id) }), "WORKFLOW");
    await expectError(createMapping(crm, { controlId: control.id, requirementId: await requirement(v1.versionId, "A.3"), coverage: "FULL", rationale: RATIONALE }), "WORKFLOW");
    await expectError(approve(compliance, inReview.id), "WORKFLOW", /no longer active/);
    await retireMapping(crm, inReview.id, { reason: "Version superseded before review.", rowVersion: await mappingVersion(inReview.id) });

    const withdrawn = await getRequirementDetail(reader, await requirement(v1.versionId, "A.3"));
    expect(withdrawn.requirement.successors.map((s) => [s.relation, s.toRequirement])).toEqual([["WITHDRAWN", null]]);
    const unchanged = await getRequirementDetail(reader, await requirement(v2.versionId, "A.1"));
    expect(unchanged.requirement.predecessors.map((p) => p.relation)).toEqual(["UNCHANGED"]);

    expect((await getMappingMatrix(reader, { framework: "acme-baseline" })).rows.map((r) => r.id)).toEqual([]);
    expect((await getMappingMatrix(reader, { framework: "acme-baseline", current: "all", status: "APPROVED" })).rows.map((r) => r.id)).toEqual([approved.id]);
    const fwDetail = await getFrameworkDetail(reader, "acme-baseline", { version: "1.0" });
    expect(fwDetail.selected?.status).toBe("SUPERSEDED");
    expect(fwDetail.requirements.find((r) => r.identifier === "A.2")?.approved).toBe(1);
    const fw = await getDb().framework.findFirstOrThrow({ where: { organizationId: org.organizationId, key: "acme-baseline" } });
    expect(await actions("Framework", fw.id)).toEqual([
      "framework.created",
      "framework.version_imported",
      "framework.version_activated",
      "framework.version_imported",
      "framework.version_superseded",
      "framework.version_activated",
    ]);
  });

  it("refuses replacements of identifiers the active version does not have", async () => {
    const check = await checkFrameworkImport(admin, { format: "JSON", content: catalogJson("acme-baseline", "3.0", [{ identifier: "C.1", replaces: ["Z.9"] }]) });
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.problems.map((p) => p.field)).toEqual(["replaces"]);
  });
});

describe("compliance obligations", () => {
  let gdpr: { versionId: string };
  let sec: { versionId: string };

  beforeAll(async () => {
    gdpr = await addBuiltInFramework(admin, { file: "gdpr-2016-679.json" });
    sec = await addBuiltInFramework(admin, { file: "sec-cybersecurity-disclosure.json" });
    await decideFrameworkVersion(compliance, { versionId: gdpr.versionId, decision: "ACTIVATE", rationale: ACTIVATE });
    await decideFrameworkVersion(compliance, { versionId: sec.versionId, decision: "ACTIVATE", rationale: ACTIVATE });
  }, 60_000);

  it("lists the obligations of active regulations from their public text, and never shows an unscheduled deadline as met", async () => {
    const list = await listObligations(reader, {});
    const art33 = list.rows.find((o) => o.requirement.identifier === "Art. 33");
    expect(art33).toMatchObject({ regulator: expect.stringMatching(/supervisory authorities/i), obligationType: "NOTIFICATION" });
    expect(art33?.deadlines.map((d) => [d.kind, d.periodValue, d.periodUnit, d.state])).toEqual([["EVENT_DRIVEN", 72, "HOURS", "ON_EVENT"]]);
    const annual = list.rows.find((o) => o.requirement.identifier === "S-K Item 106(b)");
    expect(annual?.deadlines[0]).toMatchObject({ kind: "RECURRING", recurrenceMonths: 12, nextDueOn: null, state: "NOT_SCHEDULED" });
    expect(list.counts.notScheduled).toBeGreaterThanOrEqual(2);
    expect((await listObligations(reader, { due: "NOT_SCHEDULED" })).rows.every((o) => o.states.includes("NOT_SCHEDULED"))).toBe(true);
    expect((await listObligations(outsider, {})).rows).toEqual([]);
    await expectError(listObligations(external, {}), "FORBIDDEN");
  });

  it("schedules, adds and retires deadlines with authorization, audit and row versions", async () => {
    const annual = await getDb().obligationDeadline.findFirstOrThrow({ where: { organizationId: org.organizationId, kind: "RECURRING", obligationDetail: { requirement: { identifier: "S-K Item 106(b)" } } } });
    await expectError(setDeadlineDueDate(reader, { deadlineId: annual.id, nextDueOn: "2027-03-01", rowVersion: annual.rowVersion }), "FORBIDDEN");
    await expectError(setDeadlineDueDate(outsider, { deadlineId: annual.id, nextDueOn: "2027-03-01", rowVersion: annual.rowVersion }), "NOT_FOUND");
    await setDeadlineDueDate(compliance, { deadlineId: annual.id, nextDueOn: "2020-03-01", rowVersion: annual.rowVersion });
    await expectError(setDeadlineDueDate(compliance, { deadlineId: annual.id, nextDueOn: "2027-03-01", rowVersion: annual.rowVersion }), "CONFLICT");
    expect((await listObligations(reader, { due: "OVERDUE" })).rows.map((o) => o.requirement.identifier)).toContain("S-K Item 106(b)");

    const breach = await getDb().obligationDeadline.findFirstOrThrow({ where: { organizationId: org.organizationId, kind: "EVENT_DRIVEN", obligationDetail: { requirement: { identifier: "Art. 33" } } } });
    await expectError(setDeadlineDueDate(compliance, { deadlineId: breach.id, nextDueOn: "2027-03-01", rowVersion: breach.rowVersion }), "WORKFLOW");

    const detail = await getDb().obligationDetail.findFirstOrThrow({ where: { organizationId: org.organizationId, requirement: { identifier: "Art. 33" } } });
    await addObligationDeadline(compliance, detail.id, { label: "Internal escalation to the DPO", kind: "EVENT_DRIVEN", periodValue: 24, periodUnit: "HOURS", trigger: "Detection of a suspected breach" });
    await expectError(addObligationDeadline(compliance, detail.id, { label: "Bad shape", kind: "RECURRING" }), "VALIDATION");
    await updateObligation(compliance, detail.id, { regulator: detail.regulator, jurisdiction: detail.jurisdiction, obligationType: detail.obligationType, note: "Owned by the privacy office.", ownerId: compliance2.userId, rowVersion: detail.rowVersion });
    await expectError(updateObligation(compliance, detail.id, { regulator: detail.regulator, jurisdiction: detail.jurisdiction, obligationType: detail.obligationType, rowVersion: detail.rowVersion }), "CONFLICT");
    await retireObligationDeadline(compliance, { deadlineId: breach.id, reason: "Superseded by the internal escalation deadline.", rowVersion: breach.rowVersion });
    expect(await actions("ObligationDetail", detail.id)).toEqual(["obligation.deadline_added", "obligation.updated", "obligation.deadline_retired"]);
    expect((await getDb().obligationDeadline.findUniqueOrThrow({ where: { id: breach.id } })).retiredById).toBe(compliance.userId);
  });

  it("gives obligation details only to a regulation's requirements", async () => {
    await expectError(createObligation(compliance, await requirement(csf.versionId, "GV.OC-01"), { regulator: "Nobody", jurisdiction: "Nowhere", obligationType: "SAFEGUARD" }), "WORKFLOW");
    const art5 = await requirement(gdpr.versionId, "Art. 5");
    await expectError(createObligation(compliance, art5, { regulator: "EU supervisory authorities", jurisdiction: "European Union", obligationType: "GOVERNANCE" }), "CONFLICT");
    const art6 = await requirement(gdpr.versionId, "Art. 6");
    await createObligation(compliance, art6, { regulator: "EU supervisory authorities", jurisdiction: "European Union", obligationType: "GOVERNANCE" });
    const created = await getDb().obligationDetail.findUniqueOrThrow({ where: { requirementId: art6 } });
    expect(await actions("ObligationDetail", created.id)).toEqual(["obligation.created"]);
    await expectError(createObligation(reader, await requirement(gdpr.versionId, "Art. 7"), { regulator: "EU", jurisdiction: "EU", obligationType: "GOVERNANCE" }), "FORBIDDEN");
  });
});
