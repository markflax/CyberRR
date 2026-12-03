import { Client } from "pg";
import { beforeAll, describe, expect, it } from "vitest";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { createControl } from "@/server/domains/control/service";
import { createEvidence } from "@/server/domains/evidence/service";
import { createMapping, decideMappingStep, submitMapping } from "@/server/domains/framework/mapping";
import { addBuiltInFramework, checkFrameworkImport, decideFrameworkVersion, importFrameworkVersion } from "@/server/domains/framework/service";
import { CATALOG_FORMAT } from "@/server/domains/framework/catalog";
import { createRisk } from "@/server/domains/risk/service";
import { parseSoaContent, soaCsv, soaContentSha256 } from "@/server/domains/soa/rules";
import {
  addSoaControl,
  attestSoaLicence,
  createSoa,
  decideSoaStep,
  exportSoaCsv,
  getSoaDetail,
  getSoaEntryDetail,
  getSoaPrint,
  getSoaVersion,
  linkSoaEvidence,
  linkSoaRisk,
  listMySoaApprovals,
  listSoaActivity,
  listSoas,
  removeSoaControl,
  submitSoa,
  unlinkSoaRisk,
  updateSoa,
  updateSoaEntry,
  withdrawSoa,
} from "@/server/domains/soa/service";
import { asMigrator, reapplyFrom, rollBackTo } from "./migrations";
import { createTestOrg, riskInput } from "./helpers";

type Org = Awaited<ReturnType<typeof createTestOrg>>;

let org: Org;
let other: Org;
let admin: RequestContext;
let ciso: RequestContext;
let ciso2: RequestContext;
let crm: RequestContext;
let compliance: RequestContext;
let compliance2: RequestContext;
let auditor: RequestContext;
let reader: RequestContext;
let outsider: RequestContext;
let isoVersionId: string;
let soaId: string;
let controlId: string;
let extraControlId: string;
let riskId: string;
let restrictedRiskId: string;
let evidenceId: string;

const ACTIVATE = "Checked the identifiers against our licensed copy.";
const DECIDE = "Reviewed every entry and its justification.";
const ATTEST = "We hold a corporate licence for ISO/IEC 27001:2022 (order 4711).";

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

const entryOf = async (reference: string, id = soaId) => getDb().soaEntry.findFirstOrThrow({ where: { soaId: id, reference, removedAt: null } });
const soaRow = async (id = soaId) => getDb().statementOfApplicability.findUniqueOrThrow({ where: { id } });
const pendingStep = async (id = soaId) =>
  getDb().approvalStep.findFirstOrThrow({ where: { status: "PENDING", instance: { soaId: id, status: "IN_PROGRESS" } }, select: { id: true, recordVersionId: true, contentSha256: true } });
const decide = async (by: RequestContext, decision: "APPROVE" | "RETURN" = "APPROVE", id = soaId) => {
  const s = await pendingStep(id);
  return decideSoaStep(by, { stepId: s.id, recordVersionId: s.recordVersionId, contentSha256: s.contentSha256, decision, rationale: DECIDE });
};
const submit = async (by: RequestContext, id = soaId) => {
  const d = await getSoaDetail(by, id);
  return submitSoa(by, id, { rowVersion: d.soa.rowVersion, contentSha256: d.contentSha256 });
};
const actions = async (recordId: string) =>
  (await getDb().auditEvent.findMany({ where: { recordType: "StatementOfApplicability", recordId }, orderBy: [{ occurredAt: "asc" }, { id: "asc" }] })).map((e) => e.action);

const APPLICABLE = (ownerId: string, extra: Record<string, unknown> = {}) => ({
  applicability: "APPLICABLE",
  inclusionJustification: "Required to treat the risks in our register.",
  implementationStatus: "PARTIALLY_IMPLEMENTED",
  ownerId,
  reviewDueOn: "2027-06-30",
  ...extra,
});
const EXCLUDED = { applicability: "NOT_APPLICABLE", exclusionJustification: "No such activity within the scope of the ISMS." };

/** Decides every undecided entry: the first three applicable, the rest not applicable. */
async function decideAll(by: RequestContext, ownerId: string, id = soaId) {
  const entries = await getDb().soaEntry.findMany({ where: { soaId: id, removedAt: null, applicability: null }, orderBy: { sortOrder: "asc" } });
  for (const [i, e] of entries.entries()) {
    await updateSoaEntry(by, e.id, { ...(i < 3 ? APPLICABLE(ownerId) : EXCLUDED), rowVersion: e.rowVersion });
  }
}

async function activeIso(o: Org, importer: RequestContext, activator: RequestContext) {
  const added = await addBuiltInFramework(importer, { file: "iso-iec-27001-2022.json" });
  await decideFrameworkVersion(activator, { versionId: added.versionId, decision: "ACTIVATE", rationale: ACTIVATE });
  return added.versionId;
}

beforeAll(async () => {
  org = await createTestOrg("Statement of Applicability Org");
  other = await createTestOrg("Other Statement Org");
  admin = await org.user("admin", ["SYSTEM_ADMINISTRATOR"]);
  ciso = await org.user("ciso", ["CISO"]);
  ciso2 = await org.user("ciso-2", ["CISO"]);
  crm = await org.user("crm", ["CYBER_RISK_MANAGER"]);
  compliance = await org.user("compliance", ["COMPLIANCE_MANAGER"]);
  compliance2 = await org.user("compliance-2", ["COMPLIANCE_MANAGER"]);
  auditor = await org.user("auditor", ["INTERNAL_AUDITOR"]);
  reader = await org.user("reader", ["READ_ONLY_USER"]);
  outsider = await other.user("outsider", ["CISO", "COMPLIANCE_MANAGER"]);
  isoVersionId = await activeIso(org, admin, compliance);

  controlId = (await createControl(crm, { name: "Identity and access management", nature: "PREVENTIVE" })).id;
  extraControlId = (await createControl(crm, { name: "Supplier security clauses", nature: "PREVENTIVE" })).id;
  const requirement = await getDb().frameworkRequirement.findFirstOrThrow({ where: { frameworkVersionId: isoVersionId, identifier: "A.5.15" } });
  const mapping = await createMapping(crm, { controlId, requirementId: requirement.id, coverage: "FULL", rationale: "The control enforces access control for every account." });
  await submitMapping(crm, mapping.id, { rowVersion: 1 });
  const step = await getDb().approvalStep.findFirstOrThrow({ where: { status: "PENDING", instance: { mappingId: mapping.id } } });
  await decideMappingStep(compliance2, { stepId: step.id, recordVersionId: step.recordVersionId, contentSha256: step.contentSha256, decision: "APPROVE", rationale: "Coverage and rationale reviewed." });

  riskId = (await createRisk(crm, riskInput(org.category("Ransomware").id))).id;
  restrictedRiskId = (await createRisk(crm, riskInput(org.category("Ransomware").id, { title: "Restricted insider fraud scenario", classification: "RESTRICTED" }))).id;
  evidenceId = (await createEvidence(crm, { type: "CONTROL", id: controlId }, { role: "OPERATING_EVIDENCE", title: "Quarterly access review sign-off", contentKind: "NOTE", body: "Signed off by the identity lead." })).evidenceId;
}, 120_000);

describe("ISO/IEC 27001 identifiers", () => {
  it("ship as identifiers only, with no titles or text, and become a version awaiting activation", async () => {
    const reqs = await getDb().frameworkRequirement.findMany({ where: { frameworkVersionId: isoVersionId } });
    expect(reqs).toHaveLength(97);
    expect(reqs.every((r) => r.title === null && r.description === null)).toBe(true);
    const version = await getDb().frameworkVersion.findUniqueOrThrow({ where: { id: isoVersionId } });
    expect(version).toMatchObject({ licenceType: "IDENTIFIERS_ONLY", contentScope: "IDENTIFIERS_ONLY", importFormat: "BUILT_IN", licenceAttestation: null });
  });
});

describe("creating a statement", () => {
  it("is offered for an active ISO/IEC 27001 version, creates an entry for each control, and is refused twice, to the wrong role and outside the organization", async () => {
    const before = await listSoas(compliance);
    expect(before.candidates.map((c) => c.id)).toEqual([isoVersionId]);
    expect((await listSoas(reader)).candidates).toEqual([]);
    await expectError(createSoa(reader, { frameworkVersionId: isoVersionId, title: "Reader statement", scopeStatement: "Everything the reader can think of." }), "FORBIDDEN");
    await expectError(createSoa(outsider, { frameworkVersionId: isoVersionId, title: "Outsider statement", scopeStatement: "Another organization's version." }), "VALIDATION");
    await expectError(createSoa(compliance, { frameworkVersionId: isoVersionId, title: "x", scopeStatement: "short" }), "VALIDATION");
    const created = await createSoa(compliance, { frameworkVersionId: isoVersionId, title: "ISMS Statement of Applicability", scopeStatement: "Information security management system for all corporate operations." });
    soaId = created.id;
    expect(created.entries).toBe(93);
    await expectError(createSoa(compliance, { frameworkVersionId: isoVersionId, title: "Second statement", scopeStatement: "A second statement of the same version." }), "CONFLICT");
    expect(await actions(soaId)).toEqual(["soa.created"]);
    const detail = await getSoaDetail(reader, soaId);
    expect(detail.counts).toMatchObject({ total: 93, undecided: 93, applicable: 0, notApplicable: 0 });
    expect(detail.can).toMatchObject({ prepare: false, submit: false, export: false });
    expect(detail.entries.find((e) => e.reference === "A.5.15")?.controls.map((c) => c.id)).toEqual([controlId]);
    await expectError(getSoaDetail(outsider, soaId), "NOT_FOUND");
    await expectError(getSoaDetail(await org.user("external", ["EXTERNAL_AUDITOR"]), soaId), "FORBIDDEN");
  }, 60_000);

  it("is built only from ISO/IEC 27001", async () => {
    const content = JSON.stringify({
      format: CATALOG_FORMAT,
      formatVersion: 1,
      framework: { key: "acme-internal", name: "Acme internal standard", kind: "INTERNAL", publisher: null, description: null },
      version: { label: "1", licenceType: "PUBLIC_DOMAIN", contentScope: "FULL_TEXT", attribution: null, sourceName: null, sourceUrl: null, sourceVersion: null, publishedOn: null },
      requirements: [{ identifier: "AC-1", title: "Access", description: "Control access." }],
    });
    const check = await checkFrameworkImport(admin, { format: "JSON", content });
    if (!check.ok) throw new Error("check failed");
    const imported = await importFrameworkVersion(admin, { format: "JSON", content, sha256: check.preview.sha256, attestation: null });
    await decideFrameworkVersion(compliance, { versionId: imported.versionId, decision: "ACTIVATE", rationale: ACTIVATE });
    await expect(createSoa(compliance, { frameworkVersionId: imported.versionId, title: "Acme statement", scopeStatement: "Applicability of the internal standard." })).rejects.toMatchObject({
      code: "VALIDATION",
      issues: [{ path: "frameworkVersionId", message: expect.stringMatching(/ISO\/IEC 27001/) }],
    });
  }, 60_000);
});

describe("preparing entries", () => {
  it("validates each decision, refuses stale and unauthorized changes, and audits each change under the statement", async () => {
    const e = await entryOf("A.5.1");
    await expectError(updateSoaEntry(compliance, e.id, { applicability: "APPLICABLE", exclusionJustification: "Not used in our organization.", rowVersion: e.rowVersion }), "VALIDATION");
    await expectError(updateSoaEntry(compliance, e.id, { applicability: "NOT_APPLICABLE", implementationStatus: "PLANNED", exclusionJustification: "Not used in our organization.", rowVersion: e.rowVersion }), "VALIDATION");
    await expectError(updateSoaEntry(compliance, e.id, { ...APPLICABLE(outsider.userId), rowVersion: e.rowVersion }), "VALIDATION");
    await expectError(updateSoaEntry(reader, e.id, { ...APPLICABLE(compliance.userId), rowVersion: e.rowVersion }), "FORBIDDEN");
    await expectError(updateSoaEntry(outsider, e.id, { ...APPLICABLE(outsider.userId), rowVersion: e.rowVersion }), "NOT_FOUND");
    await updateSoaEntry(compliance, e.id, { ...APPLICABLE(compliance.userId), description: "Our policies for information security.", rowVersion: e.rowVersion });
    await expectError(updateSoaEntry(compliance, e.id, { ...EXCLUDED, rowVersion: e.rowVersion }), "CONFLICT");
    const after = await entryOf("A.5.1");
    expect(after).toMatchObject({ applicability: "APPLICABLE", implementationStatus: "PARTIALLY_IMPLEMENTED", ownerId: compliance.userId, updatedById: compliance.userId, rowVersion: e.rowVersion + 1 });
    const event = (await getDb().auditEvent.findMany({ where: { recordType: "StatementOfApplicability", recordId: soaId, action: "soa.entry_updated" } })).at(-1);
    expect(event?.newValues).toMatchObject({ reference: "A.5.1", applicability: "APPLICABLE", ownerId: compliance.userId, reviewDueOn: "2027-06-30" });
  });

  it("links risks and evidence the preparer can see, and counts the ones a reader cannot see", async () => {
    const e = await entryOf("A.5.15");
    await expectError(linkSoaRisk(compliance, e.id, { riskId: restrictedRiskId }), "VALIDATION");
    await linkSoaRisk(compliance, e.id, { riskId });
    await linkSoaRisk(ciso2, e.id, { riskId: restrictedRiskId });
    await expectError(linkSoaRisk(compliance, e.id, { riskId }), "CONFLICT");
    await linkSoaEvidence(compliance, e.id, { evidenceId });
    await expectError(linkSoaRisk(reader, e.id, { riskId }), "FORBIDDEN");
    const asCompliance = await getSoaEntryDetail(compliance, soaId, e.id);
    expect(asCompliance.risks.map((l) => l.risk.id)).toEqual([riskId]);
    expect(asCompliance.hiddenRisks).toBe(1);
    expect(asCompliance.evidence.map((l) => l.evidence.id)).toEqual([evidenceId]);
    const asCiso = await getSoaEntryDetail(ciso, soaId, e.id);
    expect(asCiso.risks.map((l) => l.risk.id).sort()).toEqual([riskId, restrictedRiskId].sort());
    const hiddenLink = asCiso.risks.find((l) => l.risk.id === restrictedRiskId);
    await expectError(unlinkSoaRisk(compliance, hiddenLink?.id ?? ""), "NOT_FOUND");
    await updateSoaEntry(compliance, e.id, { ...APPLICABLE(crm.userId, { implementationStatus: "IMPLEMENTED" }), rowVersion: e.rowVersion });
  });

  it("adds organization controls beyond Annex A, removes them with a reason, and keeps framework entries", async () => {
    const s = await soaRow();
    const added = await addSoaControl(compliance, soaId, { controlId: extraControlId, rowVersion: s.rowVersion });
    await expectError(addSoaControl(compliance, soaId, { controlId: extraControlId, rowVersion: s.rowVersion + 1 }), "CONFLICT", /already in the statement/);
    const entry = await getDb().soaEntry.findUniqueOrThrow({ where: { id: added.id } });
    await removeSoaControl(compliance, entry.id, { reason: "Added by mistake, covered by A.5.19.", rowVersion: entry.rowVersion });
    const s2 = await soaRow();
    const again = await addSoaControl(compliance, soaId, { controlId: extraControlId, rowVersion: s2.rowVersion });
    const fresh = await getDb().soaEntry.findUniqueOrThrow({ where: { id: again.id } });
    await updateSoaEntry(compliance, fresh.id, { ...APPLICABLE(crm.userId), description: "Security clauses in every supplier contract.", rowVersion: fresh.rowVersion });
    const framework = await entryOf("A.5.2");
    await expectError(removeSoaControl(compliance, framework.id, { reason: "Trying to remove an Annex A control.", rowVersion: framework.rowVersion }), "WORKFLOW", /stays in the statement/);
    await expect(getDb().soaEntry.update({ where: { id: framework.id }, data: { removedAt: new Date(), removedById: compliance.userId, removalReason: "Removed in the database." } })).rejects.toThrow(/SoaEntry_removal_valid/);
    await expect(getDb().soaEntry.update({ where: { id: framework.id }, data: { reference: "A.9.9" } })).rejects.toThrow(/keeps its statement, source and reference/);
  });
});

describe("approval and publication", () => {
  it("lists what is missing, refuses an incomplete or stale submission, and needs an approver who did not prepare it", async () => {
    const detail = await getSoaDetail(compliance, soaId);
    expect(detail.submissionIssues.length).toBeGreaterThan(80);
    await expectError(submit(compliance), "VALIDATION", /not ready/);
    await decideAll(compliance, compliance.userId);
    const ready = await getSoaDetail(compliance, soaId);
    expect(ready.submissionIssues).toEqual([]);
    await expectError(submitSoa(compliance, soaId, { rowVersion: ready.soa.rowVersion, contentSha256: "0".repeat(64) }), "CONFLICT");
    await expectError(submit(reader), "FORBIDDEN");
    await submit(compliance);
    expect((await soaRow()).status).toBe("IN_REVIEW");

    const e = await entryOf("A.5.2");
    await expectError(updateSoaEntry(compliance, e.id, { ...EXCLUDED, exclusionJustification: "Changed while in review.", rowVersion: e.rowVersion }), "WORKFLOW", /in review/);
    await expect(getDb().soaEntry.update({ where: { id: e.id }, data: { exclusionJustification: "Changed in the database while in review." } })).rejects.toThrow(/in review cannot be edited/);

    // ciso2 linked a risk, so is an author; compliance managers are not approvers in the default definition.
    await expectError(decide(ciso2), "FORBIDDEN");
    await expectError(decide(compliance2), "FORBIDDEN");
    expect((await listMySoaApprovals(ciso)).map((a) => a.soaId)).toEqual([soaId]);
    expect(await listMySoaApprovals(compliance2)).toEqual([]);
    const outcome = await decide(ciso);
    expect(outcome).toMatchObject({ outcome: "APPROVED", version: 1 });
    const s = await soaRow();
    expect(s.status).toBe("DRAFT");
    const pub = await getDb().soaPublication.findFirstOrThrow({ where: { soaId } });
    expect(pub).toMatchObject({ version: 1, publishedById: ciso.userId });
    expect(await actions(soaId)).toEqual(expect.arrayContaining(["soa.submitted", "soa.step_approved", "soa.published"]));
  }, 60_000);

  it("keeps a published version immutable and reproducible byte for byte from its record version", async () => {
    const pub = await getDb().soaPublication.findFirstOrThrow({ where: { soaId, version: 1 }, include: { recordVersion: true, publishedBy: true } });
    const first = await exportSoaCsv(ciso, soaId, { version: 1 });
    // A.5.2 to A.5.4 were decided applicable before version 1; change one of them in the working copy.
    const e = await entryOf("A.5.3");
    await updateSoaEntry(compliance, e.id, { ...EXCLUDED, rowVersion: e.rowVersion });
    const again = await exportSoaCsv(ciso, soaId, { version: 1 });
    expect(again.csv).toBe(first.csv);
    expect(first.filename).toBe("statement-of-applicability-iso-iec-27001-v1.csv");
    const content = parseSoaContent(pub.recordVersion.content);
    expect(soaContentSha256(content)).toBe(pub.contentSha256);
    const rebuilt = soaCsv(content, { risk: () => true, evidence: () => true }, { version: 1, approvedBy: pub.publishedBy.name, approvedOn: pub.publishedAt.toISOString().slice(0, 10) });
    expect(Buffer.from(rebuilt).equals(Buffer.from(first.csv))).toBe(true);
    expect(first.csv).toContain("Approved by ciso on");
    const working = await exportSoaCsv(ciso, soaId, {});
    expect(working.filename).toBe("statement-of-applicability-iso-iec-27001-draft.csv");
    expect(working.csv).toContain("Draft, not approved");
    expect(working.csv).not.toBe(first.csv);

    await asApp(async (client) => {
      await expect(client.query(`UPDATE "SoaPublication" SET "contentSha256" = $1 WHERE "id" = $2`, ["0".repeat(64), pub.id])).rejects.toThrow(/permission denied/);
      await expect(client.query(`DELETE FROM "SoaPublication" WHERE "id" = $1`, [pub.id])).rejects.toThrow(/permission denied/);
      await expect(client.query(`DELETE FROM "SoaEntry" WHERE "soaId" = $1`, [soaId])).rejects.toThrow(/permission denied/);
      await expect(client.query(`DELETE FROM "StatementOfApplicability" WHERE "id" = $1`, [soaId])).rejects.toThrow(/permission denied/);
      await expect(client.query(`UPDATE "RecordVersion" SET "content" = '{}'::jsonb WHERE "id" = $1`, [pub.recordVersionId])).rejects.toThrow(/permission denied/);
    });
    await expect(
      getDb().soaPublication.create({ data: { organizationId: org.organizationId, soaId, version: 3, recordVersionId: pub.recordVersionId, contentSha256: pub.contentSha256, publishedById: ciso.userId, publishedAt: new Date() } }),
    ).rejects.toThrow();
  }, 60_000);

  it("refuses to submit an unchanged statement, and shows the difference between versions", async () => {
    // Putting A.5.3 back as it was makes the working copy the same as version 1.
    const e = await entryOf("A.5.3");
    await updateSoaEntry(compliance, e.id, { ...APPLICABLE(compliance.userId), rowVersion: e.rowVersion });
    expect((await getSoaDetail(compliance, soaId)).unchangedSinceVersion).toBe(1);
    await expectError(submit(compliance), "VALIDATION", /not ready/);
    const e4 = await entryOf("A.5.4");
    await updateSoaEntry(compliance, e4.id, { ...EXCLUDED, rowVersion: e4.rowVersion });
    await submit(compliance);
    await decide(ciso, "RETURN");
    expect((await soaRow()).status).toBe("DRAFT");
    await submit(compliance);
    const s = await soaRow();
    await withdrawSoa(compliance, soaId, { reason: "Waiting for the supplier review to finish.", rowVersion: s.rowVersion });
    expect((await soaRow()).status).toBe("DRAFT");
    await expectError(withdrawSoa(compliance, soaId, { reason: "Waiting for the supplier review to finish.", rowVersion: (await soaRow()).rowVersion }), "WORKFLOW");
    await submit(compliance);
    await decide(ciso);
    const v2 = await getSoaVersion(reader, soaId, "2");
    expect(v2.publication.version).toBe(2);
    expect(v2.diff?.changed.map((c) => c.reference)).toEqual(["A.5.4"]);
    expect(v2.diff?.changed[0]?.fields.map((f) => f.field)).toEqual(["applicability", "inclusionJustification", "exclusionJustification", "implementationStatus", "owner", "reviewDueOn"]);
    expect(v2.diff?.added).toEqual([]);
    await expectError(getSoaVersion(reader, soaId, "9"), "NOT_FOUND");
    const actionsNow = await actions(soaId);
    expect(actionsNow).toEqual(expect.arrayContaining(["soa.step_returned", "soa.withdrawn"]));
    expect(actionsNow.filter((a) => a === "soa.published")).toHaveLength(2);
  }, 60_000);
});

describe("export", () => {
  it("is limited to soa.export, audited, and names only the risks the reader can see", async () => {
    await expectError(exportSoaCsv(reader, soaId, { version: 1 }), "FORBIDDEN");
    await expectError(exportSoaCsv(outsider, soaId, { version: 1 }), "NOT_FOUND");
    await expectError(getSoaPrint(reader, soaId, {}), "FORBIDDEN");
    await expectError(exportSoaCsv(ciso, soaId, { version: "x" }), "VALIDATION");
    const asCompliance = await exportSoaCsv(compliance, soaId, { version: 2 });
    const asCiso = await exportSoaCsv(ciso, soaId, { version: 2 });
    expect(asCiso.csv).toContain("Restricted insider fraud scenario");
    expect(asCompliance.csv).not.toContain("Restricted insider fraud scenario");
    expect(asCompliance.csv).toContain("1 not visible to you");
    const auditorExport = await exportSoaCsv(auditor, soaId, { version: 2 });
    expect(auditorExport.csv).toContain("Restricted insider fraud scenario");
    await getSoaPrint(auditor, soaId, { version: 2 });
    const exported = await getDb().auditEvent.findMany({ where: { recordType: "StatementOfApplicability", recordId: soaId, action: { in: ["soa.exported", "soa.printed"] }, actorId: auditor.userId } });
    expect(exported.map((e) => e.action).sort()).toEqual(["soa.exported", "soa.printed"]);
    expect(exported.find((e) => e.action === "soa.exported")?.newValues).toMatchObject({ format: "csv", version: 2 });
  });
});

describe("licensed text", () => {
  it("is left out of published content and exports until the organization attests a licence", async () => {
    const v2 = await getSoaVersion(ciso, soaId, "2");
    expect(v2.content.licensedText).toBe("excluded");
    expect(v2.entries.find((e) => e.reference === "A.5.1")?.description).toBeNull();
    const orgEntry = v2.entries.find((e) => e.source === "ORGANIZATION");
    expect(orgEntry?.description).toBe("Security clauses in every supplier contract.");
    expect(orgEntry?.title).toBe("Supplier security clauses");
    const before = await exportSoaCsv(ciso, soaId, {});
    expect(before.csv).not.toContain("Our policies for information security.");

    const s = await soaRow();
    await expectError(attestSoaLicence(crm, soaId, { attestation: ATTEST, rowVersion: s.rowVersion }), "FORBIDDEN");
    await expectError(attestSoaLicence(compliance, soaId, { attestation: "too short", rowVersion: s.rowVersion }), "VALIDATION");
    await attestSoaLicence(compliance, soaId, { attestation: ATTEST, rowVersion: s.rowVersion });
    await expectError(attestSoaLicence(compliance, soaId, { attestation: ATTEST, rowVersion: (await soaRow()).rowVersion }), "CONFLICT");
    await expect(getDb().statementOfApplicability.update({ where: { id: soaId }, data: { licenceAttestation: null, licenceAttestedById: null, licenceAttestedAt: null } })).rejects.toThrow(/cannot be changed or removed/);
    const after = await exportSoaCsv(ciso, soaId, {});
    expect(after.csv).toContain("Our policies for information security.");
    expect((await getSoaDetail(ciso, soaId)).licensedText).toBe("included");
    // Version 2 was published without the text and stays that way.
    expect((await exportSoaCsv(ciso, soaId, { version: 2 })).csv).not.toContain("Our policies for information security.");
    const attested = (await listSoaActivity(ciso, soaId)).find((e) => e.action === "soa.licence_attested");
    expect(attested?.rationale).toBe(ATTEST);
  });
});

describe("editing the statement", () => {
  it("changes title and scope in draft, refuses a stale or unauthorized change, and audits it", async () => {
    const s = await soaRow();
    await expectError(updateSoa(reader, soaId, { title: "Renamed", scopeStatement: "A scope long enough.", rowVersion: s.rowVersion }), "FORBIDDEN");
    await updateSoa(compliance, soaId, { title: "ISMS Statement of Applicability 2027", scopeStatement: s.scopeStatement, rowVersion: s.rowVersion });
    await expectError(updateSoa(compliance, soaId, { title: "Again", scopeStatement: s.scopeStatement, rowVersion: s.rowVersion }), "CONFLICT");
    expect((await soaRow()).title).toBe("ISMS Statement of Applicability 2027");
    expect(await actions(soaId)).toContain("soa.updated");
  });
});

describe("database rules", () => {
  it("refuses entries for requirements of another version, cross-organization links and out-of-order publications", async () => {
    const otherVersion = await activeIso(other, await other.user("other-admin", ["SYSTEM_ADMINISTRATOR"]), outsider);
    const otherReq = await getDb().frameworkRequirement.findFirstOrThrow({ where: { frameworkVersionId: otherVersion, identifier: "A.5.1" } });
    await expect(
      getDb().soaEntry.create({ data: { organizationId: org.organizationId, soaId, requirementId: otherReq.id, reference: "A.5.1", sortOrder: 1, createdById: compliance.userId } }),
    ).rejects.toThrow(/requirement of the statement's framework version/);
    const entry = await entryOf("A.5.5");
    const foreignRisk = (await createRisk(outsider, riskInput(other.category("Ransomware").id))).id;
    await expect(getDb().soaEntryRisk.create({ data: { organizationId: org.organizationId, entryId: entry.id, riskId: foreignRisk, createdById: compliance.userId } })).rejects.toThrow(/risk of its organization/);
    await expect(
      getDb().statementOfApplicability.update({ where: { id: soaId }, data: { status: "IN_REVIEW" } }),
    ).rejects.toThrow(/only with an approval run in progress/);
  });
});

describe("Statement of Applicability migration", () => {
  it("keeps existing records through rollback and re-apply, and gives every organization the workflow again", async () => {
    await asMigrator(async (client) => {
      await client.query("BEGIN");
      try {
        const count = async (table: string, where = "") => (await client.query(`SELECT count(*)::int AS n FROM "${table}" ${where}`)).rows[0].n as number;
        const frameworks = await count("FrameworkVersion");
        const mappingRuns = await count("WorkflowInstance", `WHERE "subjectType" = 'CONTROL_MAPPING'`);
        const policyRuns = await count("WorkflowInstance", `WHERE "subjectType" = 'POLICY_VERSION'`);
        const audit = await count("AuditEvent");
        const orgs = await count("Organization");

        await rollBackTo(client, "20261216000100_statement_of_applicability");
        for (const table of ["StatementOfApplicability", "SoaEntry", "SoaEntryRisk", "SoaEntryEvidence", "SoaPublication"]) {
          expect((await client.query(`SELECT to_regclass($1) AS t`, [`"${table}"`])).rows[0].t, table).toBeNull();
        }
        expect((await client.query(`SELECT column_name FROM information_schema.columns WHERE table_name IN ('RecordVersion', 'WorkflowInstance') AND column_name = 'soaId'`)).rows).toEqual([]);
        expect(await count("WorkflowDefinitionVersion", `WHERE "recordType" = 'STATEMENT_OF_APPLICABILITY'`)).toBe(0);
        expect(await count("FrameworkVersion")).toBe(frameworks);
        expect(await count("WorkflowInstance", `WHERE "subjectType" = 'CONTROL_MAPPING'`)).toBe(mappingRuns);
        expect(await count("WorkflowInstance", `WHERE "subjectType" = 'POLICY_VERSION'`)).toBe(policyRuns);
        expect(await count("AuditEvent")).toBe(audit);

        await reapplyFrom(client, "20261216000100_statement_of_applicability");
        expect(await count("StatementOfApplicability")).toBe(0);
        expect(await count("FrameworkVersion")).toBe(frameworks);
        expect(await count("WorkflowDefinitionVersion", `WHERE "recordType" = 'STATEMENT_OF_APPLICABILITY' AND "status" = 'ACTIVE'`)).toBe(orgs);
        expect((await client.query(`SELECT DISTINCT "definitionSha256" FROM "WorkflowDefinitionVersion" WHERE "recordType" = 'STATEMENT_OF_APPLICABILITY'`)).rows).toEqual([
          { definitionSha256: "ee12a7cb4dc6febaf1793abc42df9081d861eb382f47e4f102943ba8207535e4" },
        ]);
      } finally {
        await client.query("ROLLBACK");
      }
    });
    expect((await getSoaDetail(reader, soaId)).publications).toHaveLength(2);
  }, 120_000);
});
