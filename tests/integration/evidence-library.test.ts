import { Client } from "pg";
import { beforeAll, describe, expect, it } from "vitest";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { decideApproval, saveAssessmentDraft, startAssessment, submitAssessment } from "@/server/domains/assessment/service";
import { createControl } from "@/server/domains/control/service";
import { CONTROL_REQUIRED_ROLES } from "@/server/domains/control/evidence-rules";
import {
  addEvidenceVersion,
  createEvidence,
  exportEvidenceLibrary,
  getEvidenceDetail,
  getEvidenceWorkspace,
  getExceptionEvidenceWorkspace,
  linkExistingEvidence,
  listEvidenceActivity,
  listEvidenceLibrary,
  readEvidenceFile,
  readLibraryEvidenceFile,
  reviewEvidenceVersion,
  supersedeEvidence,
  updateEvidenceCatalog,
} from "@/server/domains/evidence/service";
import { createExceptionDraft, listExceptionActivity, withdrawException } from "@/server/domains/exception/service";
import { assignOwner, createRisk, identifyRisk } from "@/server/domains/risk/service";
import { addComment } from "@/server/platform/comments/service";
import { asMigrator, reapplyFrom, rollBackTo } from "./migrations";
import { completeDraft, createTestOrg, riskInput } from "./helpers";

type Org = Awaited<ReturnType<typeof createTestOrg>>;

let org: Org;
let other: Org;
let controlOwner: RequestContext;
let crm: RequestContext;
let ciso: RequestContext;
let assessor: RequestContext;
let approver: RequestContext;
let analyst: RequestContext;
let otherAnalyst: RequestContext;
let reader: RequestContext;
let auditor: RequestContext;
let vendorManager: RequestContext;
let riskOwner: RequestContext;
let outsider: RequestContext;
let controlA: { id: string; controlCode: string };
let controlB: { id: string; controlCode: string };
let outsiderControlId: string;
let categoryId: string;

const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const control = (id: string) => ({ type: "CONTROL" as const, id });
const exception = (id: string) => ({ type: "EXCEPTION" as const, id });

async function expectError(promise: Promise<unknown>, code: string, message?: RegExp) {
  await expect(promise).rejects.toMatchObject({ code, ...(message ? { message: expect.stringMatching(message) } : {}) });
}

const noteOn = (who: RequestContext, ref: { type: "CONTROL" | "EXCEPTION"; id: string }, overrides: Record<string, unknown> = {}) =>
  createEvidence(who, ref, {
    role: ref.type === "CONTROL" ? "OPERATING_EVIDENCE" : "CONTROL_VALIDATION",
    title: "Quarterly access review sign-off",
    contentKind: "NOTE",
    body: "Signed off by the identity lead.",
    ...overrides,
  });

const rowVersionOf = async (evidenceId: string) => (await getDb().evidence.findUniqueOrThrow({ where: { id: evidenceId } })).rowVersion;

const asApp = async <T>(run: (client: Client) => Promise<T>): Promise<T> => {
  const client = new Client({ connectionString: process.env.TEST_DATABASE_URL });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
};

beforeAll(async () => {
  org = await createTestOrg("Evidence Library Org");
  other = await createTestOrg("Other Evidence Library Org");
  controlOwner = await org.user("control-owner", ["CONTROL_OWNER"]);
  crm = await org.user("crm", ["CYBER_RISK_MANAGER"]);
  ciso = await org.user("ciso", ["CISO"]);
  assessor = await org.user("assessor", ["RISK_ASSESSOR"]);
  approver = await org.user("approver", ["RISK_APPROVER"]);
  analyst = await org.user("analyst", ["SECURITY_ANALYST"]);
  otherAnalyst = await org.user("other-analyst", ["SECURITY_ANALYST"]);
  reader = await org.user("reader", ["READ_ONLY_USER"]);
  auditor = await org.user("auditor", ["INTERNAL_AUDITOR"]);
  vendorManager = await org.user("vendor-manager", ["VENDOR_MANAGER"]);
  riskOwner = await org.user("risk-owner", ["BUSINESS_RISK_OWNER"]);
  outsider = await other.user("outsider", ["CISO", "CYBER_RISK_MANAGER"]);
  const a = await createControl(crm, { name: "Quarterly user access reviews", nature: "DETECTIVE" });
  const b = await createControl(crm, { name: "Privileged access management", nature: "PREVENTIVE" });
  controlA = { id: a.id, controlCode: a.controlCode };
  controlB = { id: b.id, controlCode: b.controlCode };
  outsiderControlId = (await createControl(outsider, { name: "Another organization's control", nature: "PREVENTIVE" })).id;
  categoryId = (await getDb().exceptionCategory.findFirstOrThrow({ where: { organizationId: org.organizationId, code: "ENDPOINT" } })).id;
});

describe("catalog", () => {
  it("numbers a document added to a control, records its catalog, leaves unrecorded fields empty, and audits on both records", async () => {
    const created = await noteOn(controlOwner, control(controlA.id), {
      evidenceType: "ATTESTATION",
      collectionMethod: "ATTESTATION",
      sourceSystem: "Identity governance (test)",
      collectedAt: "2026-11-30",
      ownerId: controlOwner.userId,
      expiresOn: "2027-11-30",
    });
    expect(created.evidenceNumber).toMatch(/^EVD-\d{4}-\d{4}$/);
    expect(created).toMatchObject({ subjectType: "CONTROL", subjectId: controlA.id, subjectHref: `/controls/${controlA.controlCode}` });
    const detail = await getEvidenceDetail(controlOwner, created.evidenceNumber);
    expect(detail.evidence).toMatchObject({ evidenceType: "ATTESTATION", collectionMethod: "ATTESTATION", sourceSystem: "Identity governance (test)", ownerId: controlOwner.userId, reviewStatus: null, reportingPeriodStart: null });
    expect(detail.evidence.classification).toBe("INTERNAL");

    const bare = await noteOn(controlOwner, control(controlA.id), { title: "Uncatalogued note" });
    const bareDetail = await getEvidenceDetail(controlOwner, bare.evidenceNumber);
    expect(bareDetail.evidence).toMatchObject({ evidenceType: null, sourceSystem: null, collectionMethod: null, collectedAt: null, ownerId: null, expiresOn: null, expiry: "NO_EXPIRY" });
    expect(Number(bare.evidenceNumber.slice(-4))).toBe(Number(created.evidenceNumber.slice(-4)) + 1);

    const evidenceEvents = await listEvidenceActivity(controlOwner, created.evidenceId);
    expect(evidenceEvents.map((e) => e.action)).toContain("evidence.created");
    expect(evidenceEvents.every((e) => e.recordLabel === created.evidenceNumber)).toBe(true);
    const controlEvents = await getDb().auditEvent.findMany({ where: { recordType: "Control", recordId: controlA.id, action: "control.evidence_added" } });
    expect(controlEvents.some((e) => (e.newValues as { evidenceId?: string }).evidenceId === created.evidenceId)).toBe(true);
  });

  it("validates the reporting period and refuses an owner who is not cleared for the document", async () => {
    await expectError(noteOn(controlOwner, control(controlA.id), { reportingPeriodStart: "2026-10-01", reportingPeriodEnd: "2026-09-01" }), "VALIDATION");
    await expect(noteOn(crm, control(controlA.id), { classification: "CONFIDENTIAL", ownerId: vendorManager.userId })).rejects.toMatchObject({
      code: "VALIDATION",
      issues: [{ path: "ownerId", message: expect.stringMatching(/not cleared for confidential/) }],
    });
  });

  it("changes catalog fields with the rowVersion read, refuses a stale one, and audits the change", async () => {
    const created = await noteOn(controlOwner, control(controlA.id));
    const rowVersion = await rowVersionOf(created.evidenceId);
    await updateEvidenceCatalog(controlOwner, created.evidenceId, { rowVersion, evidenceType: "REPORT", expiresOn: "2027-01-31" });
    await expectError(updateEvidenceCatalog(controlOwner, created.evidenceId, { rowVersion, evidenceType: "LOG_EXTRACT" }), "CONFLICT");
    const updated = await getEvidenceDetail(controlOwner, created.evidenceNumber);
    expect(updated.evidence).toMatchObject({ evidenceType: "REPORT", rowVersion: rowVersion + 1 });
    const event = (await listEvidenceActivity(controlOwner, created.evidenceId)).find((e) => e.action === "evidence.catalog_updated");
    expect(event?.previousValues).toMatchObject({ evidenceType: null, expiresOn: null });
    expect(event?.newValues).toMatchObject({ evidenceType: "REPORT", expiresOn: "2027-01-31" });
  });

  it("refuses catalog changes from the wrong role, outside the caller's scope, and from another organization", async () => {
    const created = await noteOn(crm, control(controlA.id));
    const rowVersion = await rowVersionOf(created.evidenceId);
    await expectError(updateEvidenceCatalog(reader, created.evidenceId, { rowVersion, evidenceType: "REPORT" }), "FORBIDDEN");
    // Security analysts manage evidence they uploaded or own, not the risk office's.
    await expectError(updateEvidenceCatalog(analyst, created.evidenceId, { rowVersion, evidenceType: "REPORT" }), "FORBIDDEN");
    await expectError(updateEvidenceCatalog(outsider, created.evidenceId, { rowVersion, evidenceType: "REPORT" }), "NOT_FOUND");
    await expectError(getEvidenceDetail(outsider, created.evidenceNumber), "NOT_FOUND");
  });

  it("keeps the number and the review state out of the application's direct reach", async () => {
    const created = await noteOn(controlOwner, control(controlA.id));
    await expect(getDb().evidence.update({ where: { id: created.evidenceId }, data: { evidenceNumber: "EVD-2000-9999" } })).rejects.toThrow(/number/i);
    await expect(getDb().evidence.update({ where: { id: created.evidenceId }, data: { reviewStatus: "ACCEPTED", reviewedVersion: 1 } })).rejects.toThrow(/review/i);
  });
});

describe("reuse", () => {
  it("links one document to two controls and an exception, lists it on each, and audits every link", async () => {
    const ex = await createExceptionDraft(analyst, { title: "Legacy scanners without access reviews", categoryId });
    const created = await noteOn(analyst, exception(ex.id), { classification: "CONFIDENTIAL", title: "Access review for scanner accounts" });
    await linkExistingEvidence(controlOwner, created.evidenceId, { subjectType: "CONTROL", subjectId: controlA.id, role: "OPERATING_EVIDENCE" });
    await linkExistingEvidence(controlOwner, created.evidenceId, { subjectType: "CONTROL", subjectId: controlB.id, role: "DESIGN_EVIDENCE" });
    await expectError(linkExistingEvidence(controlOwner, created.evidenceId, { subjectType: "CONTROL", subjectId: controlB.id, role: "DESIGN_EVIDENCE" }), "CONFLICT", /already linked/);

    const detail = await getEvidenceDetail(controlOwner, created.evidenceNumber);
    expect(detail.links.rows.map((l) => [l.type, l.role]).sort()).toEqual([["CONTROL", "DESIGN_EVIDENCE"], ["CONTROL", "OPERATING_EVIDENCE"], ["EXCEPTION", "CONTROL_VALIDATION"]]);
    expect(detail.links.hidden).toBe(0);
    const onA = await getEvidenceWorkspace(controlOwner, control(controlA.id), CONTROL_REQUIRED_ROLES);
    expect(onA.documents.find((d) => d.id === created.evidenceId)).toMatchObject({ role: "OPERATING_EVIDENCE", linkCount: 3 });
    const onException = await getExceptionEvidenceWorkspace(analyst, ex.exceptionNumber);
    expect(onException.documents.find((d) => d.id === created.evidenceId)?.linkCount).toBe(3);

    const events = await listEvidenceActivity(crm, created.evidenceId);
    expect(events.filter((e) => e.action === "evidence.linked")).toHaveLength(2);
    // Evidence-level events name the linked records by id only, never by their labels.
    expect(JSON.stringify(events.map((e) => e.newValues))).not.toContain(controlA.controlCode);
    const controlEvents = await getDb().auditEvent.findMany({ where: { recordType: "Control", recordId: controlB.id, action: "control.evidence_linked" } });
    expect(controlEvents).toHaveLength(1);
  });

  it("refuses to link a document to a record classified above it, with a message saying what to do", async () => {
    const created = await noteOn(controlOwner, control(controlA.id));
    const ex = await createExceptionDraft(controlOwner, { title: "Exception classified above the note", categoryId });
    await expectError(
      linkExistingEvidence(controlOwner, created.evidenceId, { subjectType: "EXCEPTION", subjectId: ex.id, role: "CONTROL_VALIDATION" }),
      "WORKFLOW",
      /classified internal and the record is confidential\. Add a version classified confidential or higher first/i,
    );
    expect((await getEvidenceDetail(controlOwner, created.evidenceNumber)).evidence.classification).toBe("INTERNAL");
  });

  it("refuses a link when the caller cannot see the document or the record", async () => {
    // The document is visible only through an exception classified above the control owner's clearance.
    const ex = await createExceptionDraft(crm, { title: "Restricted exception with a privileged note", categoryId });
    await getDb().exception.update({ where: { id: ex.id }, data: { classification: "RESTRICTED" } });
    const restricted = await noteOn(crm, exception(ex.id), { classification: "RESTRICTED", title: "Privileged legal note" });
    await expectError(linkExistingEvidence(controlOwner, restricted.evidenceId, { subjectType: "CONTROL", subjectId: controlA.id, role: "OPERATING_EVIDENCE" }), "NOT_FOUND");

    // The document is visible, but the record is not.
    const confidential = await noteOn(crm, control(controlA.id), { classification: "CONFIDENTIAL" });
    await expectError(linkExistingEvidence(analyst, confidential.evidenceId, { subjectType: "EXCEPTION", subjectId: ex.id, role: "CONTROL_VALIDATION" }), "NOT_FOUND");
    // A record of another organization does not exist for the caller.
    await expectError(linkExistingEvidence(crm, confidential.evidenceId, { subjectType: "CONTROL", subjectId: outsiderControlId, role: "OPERATING_EVIDENCE" }), "NOT_FOUND");
    // Someone who may see the exception but is not a party to it cannot attach to it.
    const analystEx = await createExceptionDraft(analyst, { title: "Analyst's own exception", categoryId });
    await expectError(linkExistingEvidence(otherAnalyst, confidential.evidenceId, { subjectType: "EXCEPTION", subjectId: analystEx.id, role: "CONTROL_VALIDATION" }), "FORBIDDEN");
  });

  it("refuses links and new versions once a linked record is closed to changes, keeping E3's guarantee", async () => {
    const ex = await createExceptionDraft(analyst, { title: "Exception to be withdrawn", categoryId });
    const created = await noteOn(analyst, exception(ex.id), { classification: "CONFIDENTIAL" });
    await linkExistingEvidence(controlOwner, created.evidenceId, { subjectType: "CONTROL", subjectId: controlA.id, role: "OPERATING_EVIDENCE" });
    const rowVersion = (await getDb().exception.findUniqueOrThrow({ where: { id: ex.id } })).rowVersion;
    await withdrawException(analyst, ex.id, { rowVersion, rationale: "Withdrawn: no longer needed." });

    const docRow = await rowVersionOf(created.evidenceId);
    await expectError(
      addEvidenceVersion(controlOwner, created.evidenceId, { rowVersion: docRow, contentKind: "NOTE", body: "Changed after the exception closed.", changeNote: "Updated after closing." }, undefined, { scope: control(controlA.id) }),
      "WORKFLOW",
      /closed to changes/,
    );
    await expectError(supersedeEvidence(crm, created.evidenceId, { rowVersion: docRow, reason: "Replaced by a newer review." }, new Date(), control(controlA.id)), "WORKFLOW", /closed to changes/);
    await expectError(linkExistingEvidence(analyst, created.evidenceId, { subjectType: "EXCEPTION", subjectId: ex.id, role: "MEETING_NOTES" }), "WORKFLOW");
    // The withdrawn exception's history still shows the document as it was.
    expect((await listExceptionActivity(analyst, ex.id)).map((e) => e.action)).toContain("exception.evidence_added");
  });
});

describe("library visibility", () => {
  it("counts linked records the caller cannot see without naming them", async () => {
    const ex = await createExceptionDraft(crm, { title: "Restricted exception reusing a control document", categoryId });
    const created = await noteOn(crm, control(controlA.id), { classification: "CONFIDENTIAL" });
    await getDb().exception.update({ where: { id: ex.id }, data: { classification: "RESTRICTED" } });
    // The floor admits the link only from a document at or above the record, so raise the document first.
    await addEvidenceVersion(crm, created.evidenceId, { rowVersion: await rowVersionOf(created.evidenceId), contentKind: "NOTE", body: "Restricted detail.", changeNote: "Raised to restricted.", classification: "RESTRICTED" }, undefined, { scope: control(controlA.id) });
    await linkExistingEvidence(crm, created.evidenceId, { subjectType: "EXCEPTION", subjectId: ex.id, role: "CONTROL_VALIDATION" });

    const asCrm = await getEvidenceDetail(crm, created.evidenceNumber);
    expect(asCrm.links).toMatchObject({ hidden: 0 });
    expect(asCrm.links.rows).toHaveLength(2);
    // The control owner owns nothing here and is not cleared for Restricted: the document is not in the library for them.
    await expectError(getEvidenceDetail(controlOwner, created.evidenceNumber), "NOT_FOUND");

    const owned = await noteOn(controlOwner, control(controlB.id), { classification: "CONFIDENTIAL" });
    const restrictedEx = await createExceptionDraft(crm, { title: "Another restricted exception", categoryId });
    await getDb().exception.update({ where: { id: restrictedEx.id }, data: { classification: "RESTRICTED" } });
    await getDb().evidenceLink.create({
      data: { organizationId: org.organizationId, evidenceId: owned.evidenceId, subjectType: "EXCEPTION", exceptionId: restrictedEx.id, role: "CONTROL_VALIDATION", subjectVersion: 1, createdById: crm.userId },
    });
    const asUploader = await getEvidenceDetail(controlOwner, owned.evidenceNumber);
    expect(asUploader.links.rows.map((l) => l.type)).toEqual(["CONTROL"]);
    expect(asUploader.links.hidden).toBe(1);
    expect(JSON.stringify(asUploader)).not.toContain(restrictedEx.exceptionNumber);
    const page = await listEvidenceLibrary(controlOwner, { q: owned.evidenceNumber });
    expect(page.rows.map((r) => [r.evidenceNumber, r.visibleLinks])).toEqual([[owned.evidenceNumber, 1]]);
    // Filtering by the kind of record a document supports only uses links the caller can see.
    expect((await listEvidenceLibrary(controlOwner, { q: owned.evidenceNumber, subjectType: "EXCEPTION" })).total).toBe(0);
  });

  it("exports only what the caller may see, needs the export permission, and audits the export", async () => {
    const created = await noteOn(crm, control(controlA.id), { title: "Exported attestation" });
    await expectError(exportEvidenceLibrary(reader, {}), "FORBIDDEN");
    const rows = await exportEvidenceLibrary(auditor, { q: "Exported attestation" });
    expect(rows.map((r) => r.id)).toContain(created.evidenceId);
    const event = await getDb().auditEvent.findFirst({ where: { organizationId: org.organizationId, action: "evidence.exported", actorId: auditor.userId }, orderBy: { occurredAt: "desc" } });
    expect(event?.newValues).toMatchObject({ format: "csv", rowCount: rows.length });
    expect(await exportEvidenceLibrary(outsider, { q: "Exported attestation" })).toEqual([]);
  });

  it("does not serve a file through another record, another organization or above the caller's clearance", async () => {
    const file = { fileName: "access-review.txt", bytes: Buffer.from("Access review completed.\n", "utf8") };
    const created = await createEvidence(crm, control(controlA.id), { role: "OPERATING_EVIDENCE", title: "Access review export", contentKind: "FILE", classification: "CONFIDENTIAL" }, file);
    const ok = await readLibraryEvidenceFile(controlOwner, { evidenceId: created.evidenceId, version: 1 });
    expect(Buffer.from(ok.bytes).toString("utf8")).toBe("Access review completed.\n");
    expect((await readEvidenceFile(controlOwner, { scope: control(controlA.id), evidenceId: created.evidenceId, version: 1 })).sha256).toBe(ok.sha256);
    // Addressed through a control it is not linked to.
    await expectError(readEvidenceFile(controlOwner, { scope: control(controlB.id), evidenceId: created.evidenceId, version: 1 }), "NOT_FOUND");
    // Another organization, a clearance below the document, a version that does not exist.
    await expectError(readLibraryEvidenceFile(outsider, { evidenceId: created.evidenceId, version: 1 }), "NOT_FOUND");
    await expectError(readEvidenceFile(outsider, { scope: control(controlA.id), evidenceId: created.evidenceId, version: 1 }), "NOT_FOUND");
    await expectError(readLibraryEvidenceFile(vendorManager, { evidenceId: created.evidenceId, version: 1 }), "NOT_FOUND");
    await expectError(readLibraryEvidenceFile(controlOwner, { evidenceId: created.evidenceId, version: 2 }), "NOT_FOUND");
    const downloads = await listEvidenceActivity(crm, created.evidenceId);
    expect(downloads.filter((e) => e.action === "evidence.downloaded")).toHaveLength(1);
  });

  it("refuses comments on a control, which has no comment thread", async () => {
    await expectError(addComment(crm, { type: "CONTROL", id: controlA.id }, { body: "Comments are not kept on controls." }), "FORBIDDEN", /not available/);
  });
});

describe("review", () => {
  it("records a review by someone other than the uploader, and clears it when a new version arrives", async () => {
    const created = await noteOn(controlOwner, control(controlA.id));
    await expectError(reviewEvidenceVersion(controlOwner, created.evidenceId, { version: 1, status: "ACCEPTED" }), "FORBIDDEN");
    await reviewEvidenceVersion(assessor, created.evidenceId, { version: 1, status: "ACCEPTED", note: "Matches the control design." });
    let detail = await getEvidenceDetail(assessor, created.evidenceNumber);
    expect(detail.evidence).toMatchObject({ reviewStatus: "ACCEPTED", reviewedVersion: 1 });
    expect(detail.evidence.reviews.map((r) => [r.status, r.reviewer.id])).toEqual([["ACCEPTED", assessor.userId]]);
    expect((await listEvidenceActivity(assessor, created.evidenceId)).map((e) => e.action)).toContain("evidence.reviewed");

    await addEvidenceVersion(controlOwner, created.evidenceId, { rowVersion: await rowVersionOf(created.evidenceId), contentKind: "NOTE", body: "Second quarter.", changeNote: "Next quarter." }, undefined, { scope: control(controlA.id) });
    detail = await getEvidenceDetail(assessor, created.evidenceNumber);
    expect(detail.evidence).toMatchObject({ reviewStatus: null, reviewedVersion: null });
    await expectError(reviewEvidenceVersion(assessor, created.evidenceId, { version: 1, status: "ACCEPTED" }), "WORKFLOW", /latest/);
    await expectError(reviewEvidenceVersion(assessor, created.evidenceId, { version: 2, status: "REJECTED", note: "short" }), "WORKFLOW", /10 characters|explain/i);
    await reviewEvidenceVersion(assessor, created.evidenceId, { version: 2, status: "REJECTED", note: "Covers two of the five systems in scope." });
    expect((await getEvidenceDetail(assessor, created.evidenceNumber)).evidence).toMatchObject({ reviewStatus: "REJECTED", reviewedVersion: 2 });
  });

  it("refuses self-review for the uploader even with the review permission, and in the database", async () => {
    const created = await noteOn(crm, control(controlA.id));
    await expectError(reviewEvidenceVersion(crm, created.evidenceId, { version: 1, status: "ACCEPTED" }), "FORBIDDEN", /someone else/);
    await expectError(reviewEvidenceVersion(outsider, created.evidenceId, { version: 1, status: "ACCEPTED" }), "NOT_FOUND");
    const version = await getDb().evidenceVersion.findFirstOrThrow({ where: { evidenceId: created.evidenceId } });
    await expect(
      getDb().evidenceReview.create({
        data: { organizationId: org.organizationId, evidenceId: created.evidenceId, evidenceVersionId: version.id, versionUploadedById: crm.userId, reviewerId: crm.userId, status: "ACCEPTED" },
      }),
    ).rejects.toThrow(/reviewer_not_uploader|check constraint/i);
  });

  it("keeps reviews append-only for the application role", async () => {
    const created = await noteOn(controlOwner, control(controlA.id));
    await reviewEvidenceVersion(assessor, created.evidenceId, { version: 1, status: "ACCEPTED" });
    const review = await getDb().evidenceReview.findFirstOrThrow({ where: { evidenceId: created.evidenceId } });
    await expect(getDb().evidenceReview.update({ where: { id: review.id }, data: { status: "REJECTED" } })).rejects.toThrow(/permission denied/);
    await expect(getDb().evidenceReview.delete({ where: { id: review.id } })).rejects.toThrow(/permission denied/);
  });
});

describe("expiry and coverage", () => {
  it("is valid through the expiry date and expired the day after, in UTC", async () => {
    const now = new Date("2026-12-03T23:30:00Z");
    const today = await noteOn(controlOwner, control(controlB.id), { role: "DESIGN_EVIDENCE", title: "Expires today", expiresOn: iso(now) });
    const yesterday = await noteOn(controlOwner, control(controlB.id), { role: "DESIGN_EVIDENCE", title: "Expired yesterday", expiresOn: iso(new Date(now.getTime() - DAY)) });
    expect((await getEvidenceDetail(controlOwner, today.evidenceNumber, now)).evidence.expiry).toBe("EXPIRING_SOON");
    expect((await getEvidenceDetail(controlOwner, yesterday.evidenceNumber, now)).evidence.expiry).toBe("EXPIRED");
    const expired = await listEvidenceLibrary(controlOwner, { expiry: "EXPIRED", q: "Expire" }, now);
    expect(expired.rows.map((r) => r.evidenceNumber)).toContain(yesterday.evidenceNumber);
    expect(expired.rows.map((r) => r.evidenceNumber)).not.toContain(today.evidenceNumber);
  });

  it("judges a control's coverage by role, treating expired and rejected documents as not covering it", async () => {
    const now = new Date();
    const c = await createControl(crm, { name: "Coverage test control", nature: "DETECTIVE" });
    const empty = await getEvidenceWorkspace(controlOwner, control(c.id), CONTROL_REQUIRED_ROLES, now);
    expect(empty.completeness).toMatchObject({ complete: false, missing: ["DESIGN_EVIDENCE", "OPERATING_EVIDENCE"] });

    await noteOn(controlOwner, control(c.id), { role: "DESIGN_EVIDENCE", title: "Expired design", expiresOn: iso(new Date(now.getTime() - DAY)) });
    const operating = await noteOn(controlOwner, control(c.id), { role: "OPERATING_EVIDENCE", title: "Rejected operating" });
    await reviewEvidenceVersion(assessor, operating.evidenceId, { version: 1, status: "REJECTED", note: "Does not cover the period under review." });
    const flagged = await getEvidenceWorkspace(controlOwner, control(c.id), CONTROL_REQUIRED_ROLES, now);
    expect(flagged.completeness.roles).toEqual([
      { role: "DESIGN_EVIDENCE", state: "EXPIRED" },
      { role: "OPERATING_EVIDENCE", state: "REJECTED" },
    ]);
    expect(flagged.completeness.complete).toBe(false);

    await noteOn(controlOwner, control(c.id), { role: "DESIGN_EVIDENCE", title: "Current design" });
    await noteOn(controlOwner, control(c.id), { role: "OPERATING_EVIDENCE", title: "Current operating" });
    expect((await getEvidenceWorkspace(controlOwner, control(c.id), CONTROL_REQUIRED_ROLES, now)).completeness.complete).toBe(true);
  });
});

describe("assessed controls", () => {
  async function draftAssessment(classification = "INTERNAL") {
    const risk = await createRisk(crm, riskInput(org.category("Ransomware").id, { classification }));
    await assignOwner(crm, risk.id, { ownerId: riskOwner.userId, rationale: "Owns the platform." });
    await identifyRisk(crm, risk.id);
    const assessment = await startAssessment(assessor, risk.id);
    return { risk, assessment };
  }

  it("relies on a library document instead of a reference, links it to the assessed control, and freezes it once approved", async () => {
    const doc = await noteOn(controlOwner, control(controlA.id), { title: "Restore test report" });
    const { risk, assessment } = await draftAssessment();
    const base = completeDraft(assessment.rowVersion, controlA.id, riskOwner.userId);
    const saved = await saveAssessmentDraft(assessor, assessment.id, {
      ...base,
      controls: [{ controlId: controlA.id, designEffectiveness: "EFFECTIVE", operatingEffectiveness: "PARTIALLY_EFFECTIVE", evidenceId: doc.evidenceId }],
    });
    expect(saved.controls[0]).toMatchObject({ evidenceId: doc.evidenceId, evidenceReference: null });
    const assessed = await getDb().assessmentControl.findFirstOrThrow({ where: { assessmentId: assessment.id } });
    const link = await getDb().evidenceLink.findFirstOrThrow({ where: { evidenceId: doc.evidenceId, assessmentControlId: assessed.id } });
    expect(link).toMatchObject({ subjectType: "ASSESSMENT_CONTROL", role: "EFFECTIVENESS_EVIDENCE" });
    const linkedEvent = await getDb().auditEvent.findFirst({ where: { recordType: "AssessmentControl", recordId: assessed.id, action: "assessment_control.evidence_linked" } });
    expect(linkedEvent).not.toBeNull();

    // Saving again updates the row in place and keeps the link.
    const again = await saveAssessmentDraft(assessor, assessment.id, { rowVersion: saved.rowVersion, controls: [{ controlId: controlA.id, designEffectiveness: "EFFECTIVE", operatingEffectiveness: "EFFECTIVE" }] });
    expect((await getDb().assessmentControl.findFirstOrThrow({ where: { assessmentId: assessment.id } })).id).toBe(assessed.id);
    expect(again.controls[0]?.evidenceId).toBe(doc.evidenceId);
    // A control with linked evidence cannot be dropped from the draft.
    await expectError(saveAssessmentDraft(assessor, assessment.id, { rowVersion: again.rowVersion, controls: [] }), "WORKFLOW", /linked/);

    const submitted = await submitAssessment(assessor, assessment.id);
    await decideApproval(approver, submitted.approvalId, { decision: "APPROVE", rationale: "Supported by the restore test." });
    await expectError(
      addEvidenceVersion(controlOwner, doc.evidenceId, { rowVersion: await rowVersionOf(doc.evidenceId), contentKind: "NOTE", body: "Rewritten.", changeNote: "Changed after approval." }, undefined, { scope: control(controlA.id) }),
      "WORKFLOW",
      /closed to changes/,
    );
    const next = await startAssessment(assessor, risk.id);
    const copied = await getDb().assessmentControl.findMany({ where: { assessmentId: next.id } });
    expect(copied.map((c) => c.evidenceId)).toEqual([null]);
  });

  it("refuses a document the assessor cannot see, a superseded one, or one classified below the risk", async () => {
    const { assessment } = await draftAssessment("CONFIDENTIAL");
    const low = await noteOn(controlOwner, control(controlA.id), { title: "Internal note for a confidential risk" });
    const controls = (evidenceId: string) => [{ controlId: controlA.id, designEffectiveness: "EFFECTIVE", operatingEffectiveness: "EFFECTIVE", evidenceId }];
    await expectError(saveAssessmentDraft(assessor, assessment.id, { rowVersion: assessment.rowVersion, controls: controls(low.evidenceId) }), "WORKFLOW", /classified internal/i);

    const ex = await createExceptionDraft(crm, { title: "Restricted exception hiding a document", categoryId });
    await getDb().exception.update({ where: { id: ex.id }, data: { classification: "RESTRICTED" } });
    const hidden = await noteOn(crm, exception(ex.id), { classification: "RESTRICTED" });
    await expectError(saveAssessmentDraft(assessor, assessment.id, { rowVersion: assessment.rowVersion, controls: controls(hidden.evidenceId) }), "NOT_FOUND");

    const old = await noteOn(crm, control(controlA.id), { classification: "CONFIDENTIAL" });
    await supersedeEvidence(crm, old.evidenceId, { rowVersion: await rowVersionOf(old.evidenceId), reason: "Replaced by the current report." }, new Date(), control(controlA.id));
    await expectError(saveAssessmentDraft(assessor, assessment.id, { rowVersion: assessment.rowVersion, controls: controls(old.evidenceId) }), "WORKFLOW", /superseded/);
    expect(await getDb().assessmentControl.count({ where: { assessmentId: assessment.id } })).toBe(0);
  });
});

describe("database protections", () => {
  it("refuses a link between records of different organizations", async () => {
    const created = await noteOn(crm, control(controlA.id));
    await expect(
      getDb().evidenceLink.create({
        data: { organizationId: org.organizationId, evidenceId: created.evidenceId, subjectType: "CONTROL", controlId: outsiderControlId, role: "OPERATING_EVIDENCE", subjectVersion: 1, createdById: crm.userId },
      }),
    ).rejects.toThrow(/organization/i);
    await expect(asApp((c) => c.query(`UPDATE "EvidenceLink" SET "controlId" = $1 WHERE "evidenceId" = $2`, [controlB.id, created.evidenceId]))).rejects.toThrow();
  });
});

describe("migration 20261208000100_evidence_catalog", () => {
  it("rolls back and re-applies keeping every document, version and exception link", async () => {
    const ex = await createExceptionDraft(analyst, { title: "Exception whose evidence survives the rollback", categoryId });
    const kept = await noteOn(analyst, exception(ex.id), { classification: "CONFIDENTIAL", title: "Kept through the rollback" });
    const controlOnly = await noteOn(controlOwner, control(controlA.id), { title: "Linked only to a control" });
    await reviewEvidenceVersion(assessor, controlOnly.evidenceId, { version: 1, status: "ACCEPTED" });

    await asMigrator(async (client) => {
      await client.query("BEGIN");
      try {
        const count = async (sql: string) => (await client.query(sql)).rows[0].n as number;
        const documents = await count(`SELECT count(*)::int AS n FROM "Evidence"`);
        const versions = await count(`SELECT count(*)::int AS n FROM "EvidenceVersion"`);
        const exceptionLinks = await count(`SELECT count(*)::int AS n FROM "EvidenceLink" WHERE "subjectType" = 'EXCEPTION'`);

        await rollBackTo(client, "20261208000100_evidence_catalog");
        const columns = await client.query(
          `SELECT table_name, column_name FROM information_schema.columns WHERE (table_name = 'Evidence' AND column_name IN ('evidenceNumber','expiresOn','reviewStatus')) OR (table_name = 'EvidenceLink' AND column_name IN ('controlId','assessmentControlId')) OR (table_name = 'AssessmentControl' AND column_name = 'evidenceId')`,
        );
        expect(columns.rows).toEqual([]);
        expect((await client.query(`SELECT to_regclass('"EvidenceReview"') AS t`)).rows[0].t).toBeNull();
        expect(await count(`SELECT count(*)::int AS n FROM "Evidence"`)).toBe(documents);
        expect(await count(`SELECT count(*)::int AS n FROM "EvidenceVersion"`)).toBe(versions);
        expect(await count(`SELECT count(*)::int AS n FROM "EvidenceLink" WHERE "subjectType" = 'EXCEPTION'`)).toBe(exceptionLinks);
        expect((await client.query(`SELECT "title" FROM "Evidence" WHERE "id" = $1`, [kept.evidenceId])).rows[0]?.title).toBe("Kept through the rollback");

        await reapplyFrom(client, "20261208000100_evidence_catalog");
        expect(await count(`SELECT count(*)::int AS n FROM "Evidence" WHERE "evidenceNumber" IS NULL`)).toBe(0);
        expect(await count(`SELECT count(*)::int AS n FROM "Evidence"`)).toBe(documents);
        const numbers = await client.query(`SELECT "organizationId", "evidenceNumber" FROM "Evidence" WHERE "organizationId" = $1`, [org.organizationId]);
        expect(new Set(numbers.rows.map((r) => r.evidenceNumber)).size).toBe(numbers.rowCount);
        const counter = await client.query(`SELECT sum("lastValue")::int AS n FROM "IdCounter" WHERE "organizationId" = $1 AND "kind" = 'EVIDENCE'`, [org.organizationId]);
        expect(counter.rows[0]?.n).toBeGreaterThanOrEqual(numbers.rowCount ?? 0);
        const checks = await client.query(
          `SELECT conname FROM pg_constraint WHERE conname IN ('Evidence_number_format','EvidenceLink_subject_matches_type','EvidenceReview_reviewer_not_uploader') AND convalidated`,
        );
        expect(checks.rows).toHaveLength(3);
      } finally {
        await client.query("ROLLBACK");
      }
    });
    expect((await getEvidenceDetail(assessor, controlOnly.evidenceNumber)).evidence.reviewStatus).toBe("ACCEPTED");
  });
});
