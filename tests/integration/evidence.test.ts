import { createHash } from "node:crypto";
import { Client } from "pg";
import { beforeAll, describe, expect, it } from "vitest";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import {
  addEvidenceVersion,
  createEvidence,
  getExceptionEvidenceWorkspace,
  readEvidenceFile,
  supersedeEvidence,
  updateEvidenceControls,
} from "@/server/domains/evidence/service";
import { addComment, listComments } from "@/server/platform/comments/service";
import { createExceptionDraft, listExceptionActivity, withdrawException } from "@/server/domains/exception/service";
import { createControl } from "@/server/domains/control/service";
import type { MalwareScanner } from "@/server/files/scanner";
import { uploadFile } from "@/server/files/upload";
import { createTestOrg } from "./helpers";

const addExceptionComment = (ctx: RequestContext, exceptionId: string, input: Record<string, unknown>) => addComment(ctx, { type: "EXCEPTION", id: exceptionId }, input);
const listExceptionComments = (ctx: RequestContext, exceptionId: string) => listComments(ctx, { type: "EXCEPTION", id: exceptionId });

type Org = Awaited<ReturnType<typeof createTestOrg>>;

let org: Org;
let other: Org;
let requester: RequestContext;
let stranger: RequestContext;
let reader: RequestContext;
let auditor: RequestContext;
let crm: RequestContext;
let ciso: RequestContext;
let outsider: RequestContext;
let endpointCategoryId: string;
let regulatoryCategoryId: string;

const sha = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const text = (content: string) => ({ fileName: "validation-log.txt", bytes: Buffer.from(content, "utf8") });

async function expectError(promise: Promise<unknown>, code: string, message?: RegExp) {
  await expect(promise).rejects.toMatchObject({ code, ...(message ? { message: expect.stringMatching(message) } : {}) });
}

async function newException(categoryId = endpointCategoryId) {
  return createExceptionDraft(requester, { title: "Legacy ticket scanners without EDR", categoryId });
}

const on = (id: string) => ({ type: "EXCEPTION" as const, id });
const note = (overrides: Record<string, unknown> = {}) => ({ role: "MEETING_NOTES", title: "Review meeting notes", contentKind: "NOTE", body: "# Notes\n\nAgreed to **review** monthly.", ...overrides });

async function addNote(exceptionId: string, who = requester, overrides: Record<string, unknown> = {}) {
  return createEvidence(who, on(exceptionId), note(overrides));
}

async function documentOf(exceptionNumber: string, evidenceId: string, who = requester) {
  const workspace = await getExceptionEvidenceWorkspace(who, exceptionNumber);
  const doc = workspace.documents.find((d) => d.id === evidenceId);
  if (!doc) throw new Error("document not listed");
  return doc;
}

const scanner = (outcome: Awaited<ReturnType<MalwareScanner["scan"]>>): MalwareScanner => ({ enabled: true, scan: async () => outcome });

const migrator = async <T>(run: (client: Client) => Promise<T>): Promise<T> => {
  const client = new Client({ connectionString: process.env.TEST_MIGRATION_DATABASE_URL });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
};

beforeAll(async () => {
  org = await createTestOrg("Evidence Org");
  other = await createTestOrg("Other Evidence Org");
  requester = await org.user("requester", ["SECURITY_ANALYST"]);
  stranger = await org.user("stranger", ["SECURITY_ANALYST"]);
  reader = await org.user("reader", ["READ_ONLY_USER"]);
  auditor = await org.user("auditor", ["INTERNAL_AUDITOR"]);
  crm = await org.user("crm", ["CYBER_RISK_MANAGER"]);
  ciso = await org.user("ciso", ["CISO"]);
  outsider = await other.user("outsider", ["CISO", "CYBER_RISK_MANAGER"]);
  await createControl(crm, { name: "Network segmentation of venue devices", nature: "PREVENTIVE" });
  const db = getDb();
  endpointCategoryId = (await db.exceptionCategory.findFirstOrThrow({ where: { organizationId: org.organizationId, code: "ENDPOINT" } })).id;
  regulatoryCategoryId = (await db.exceptionCategory.findFirstOrThrow({ where: { organizationId: org.organizationId, code: "REGULATORY" } })).id;
});

describe("adding documents", () => {
  it("stores a note with its hash, links it to the exception with its role, and audits it", async () => {
    const ex = await newException();
    const created = await addNote(ex.id);
    expect(created).toMatchObject({ subjectType: "EXCEPTION", subjectId: ex.id, subjectLabel: ex.exceptionNumber, version: 1 });

    const doc = await documentOf(ex.exceptionNumber, created.evidenceId);
    expect(doc).toMatchObject({ role: "MEETING_NOTES", required: false, classification: "CONFIDENTIAL", title: "Review meeting notes", legalHold: false });
    expect(doc.versions[0]).toMatchObject({ version: 1, contentKind: "NOTE", scanStatus: "NOT_APPLICABLE", fileName: null });
    expect(doc.versions[0]?.sha256).toBe(sha("# Notes\n\nAgreed to **review** monthly."));

    const events = await listExceptionActivity(requester, ex.id);
    const added = events.find((e) => e.action === "exception.evidence_added");
    expect(added).toMatchObject({ recordType: "Exception", recordLabel: ex.exceptionNumber });
    expect(added?.newValues).toMatchObject({ evidenceId: created.evidenceId, role: "MEETING_NOTES", contentKind: "NOTE", version: 1 });
  });

  it("stores a link and refuses addresses that are not http or https", async () => {
    const ex = await newException();
    const created = await createEvidence(requester, on(ex.id), { role: "VENDOR_CORRESPONDENCE", title: "Vendor advisory", contentKind: "LINK", url: "https://vendor.example.com/advisory/42" });
    expect((await documentOf(ex.exceptionNumber, created.evidenceId)).versions[0]).toMatchObject({ contentKind: "LINK", externalUrl: "https://vendor.example.com/advisory/42" });
    for (const url of ["javascript:alert(1)", "ftp://vendor.example.com/x", "https://user:pw@vendor.example.com", "not a url"]) {
      await expectError(createEvidence(requester, on(ex.id), { role: "VENDOR_CORRESPONDENCE", title: "Bad link", contentKind: "LINK", url }), "VALIDATION");
    }
  });

  it("refuses a role the exception does not define, a short title and an unknown content kind", async () => {
    const ex = await newException();
    await expectError(addNote(ex.id, requester, { role: "NOT_A_ROLE" }), "VALIDATION", /document type/i);
    await expectError(addNote(ex.id, requester, { title: "ab" }), "VALIDATION");
    await expectError(createEvidence(requester, on(ex.id), { ...note(), contentKind: "VIDEO" }), "VALIDATION");
    await expectError(addNote(ex.id, requester, { body: "" }), "VALIDATION");
  });

  it("refuses a classification below the exception's own", async () => {
    const ex = await newException();
    await expectError(addNote(ex.id, requester, { classification: "INTERNAL" }), "VALIDATION", /lower/);
  });

  it("refuses a past retention date, and a required flag or retention date from someone who cannot manage evidence", async () => {
    const ex = await newException();
    await expectError(addNote(ex.id, crm, { retainUntil: "2020-01-01" }), "VALIDATION", /past/);
    await expectError(addNote(ex.id, requester, { required: true }), "FORBIDDEN");
    await expectError(addNote(ex.id, requester, { retainUntil: "2099-01-01" }), "FORBIDDEN");
    const created = await addNote(ex.id, crm, { required: true, retainUntil: "2099-01-01" });
    expect(await documentOf(ex.exceptionNumber, created.evidenceId, crm)).toMatchObject({ required: true });
  });
});

describe("files", () => {
  it("stores the bytes behind the file store, scans nothing when no scanner is set, and records the upload and download", async () => {
    const ex = await newException();
    const created = await createEvidence(requester, on(ex.id), { role: "CONTROL_VALIDATION", title: "Validation log", contentKind: "FILE" }, text("Control validated on 2026-11-03.\n"));
    const doc = await documentOf(ex.exceptionNumber, created.evidenceId);
    const version = doc.versions[0];
    expect(version).toMatchObject({ contentKind: "FILE", fileName: "validation-log.txt", mediaType: "text/plain", scanStatus: "NOT_SCANNED", sizeBytes: Buffer.byteLength("Control validated on 2026-11-03.\n") });
    expect(version?.sha256).toBe(sha("Control validated on 2026-11-03.\n"));

    const db = getDb();
    const stored = await db.storedFile.findFirstOrThrow({ where: { id: version?.fileId ?? "" }, include: { scanResults: true } });
    expect(stored).toMatchObject({ organizationId: org.organizationId, storageBackend: "POSTGRES", createdById: requester.userId, mediaType: "text/plain", sha256: version?.sha256 });
    expect(stored.storageKey).not.toContain(ex.exceptionNumber);
    expect(stored.storageKey).not.toContain("validation");
    expect(stored.scanResults.map((s) => s.status)).toEqual(["NOT_SCANNED"]);
    const blob = await db.fileBlob.findFirstOrThrow({ where: { id: stored.storageKey } });
    expect(Buffer.from(blob.content).toString("utf8")).toBe("Control validated on 2026-11-03.\n");

    const file = await readEvidenceFile(requester, { scope: { type: "EXCEPTION", label: ex.exceptionNumber }, evidenceId: created.evidenceId, version: 1 });
    expect(file.bytes.toString("utf8")).toBe("Control validated on 2026-11-03.\n");
    expect(file).toMatchObject({ fileName: "validation-log.txt", mediaType: "text/plain", scanStatus: "NOT_SCANNED" });

    const fileEvents = await db.auditEvent.findMany({ where: { organizationId: org.organizationId, recordType: "File", recordId: stored.id }, orderBy: { occurredAt: "asc" } });
    expect(fileEvents.map((e) => e.action)).toEqual(["file.uploaded", "file.downloaded"]);
    expect(fileEvents[0]?.newValues).toMatchObject({ sha256: version?.sha256, scanStatus: "NOT_SCANNED", storageBackend: "POSTGRES" });
    expect(fileEvents[1]?.newValues).toMatchObject({ evidenceId: created.evidenceId, version: 1 });
    expect((await listExceptionActivity(requester, ex.id)).map((e) => e.action)).toEqual(expect.arrayContaining(["exception.evidence_added", "exception.evidence_downloaded"]));
  });

  it("refuses a file whose content does not match its name, records the refusal, and stores nothing", async () => {
    const ex = await newException();
    const before = await getDb().storedFile.count({ where: { organizationId: org.organizationId } });
    const exe = { fileName: "notes.txt", bytes: Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]) };
    await expectError(createEvidence(requester, on(ex.id), { role: "CONTROL_VALIDATION", title: "Disguised program", contentKind: "FILE" }, exe), "VALIDATION");
    await expectError(createEvidence(requester, on(ex.id), { role: "CONTROL_VALIDATION", title: "Page", contentKind: "FILE" }, { fileName: "page.html", bytes: Buffer.from("<html></html>") }), "VALIDATION", /not accepted/);
    await expectError(createEvidence(requester, on(ex.id), { role: "CONTROL_VALIDATION", title: "Nothing", contentKind: "FILE" }), "VALIDATION", /Choose a file/);
    expect(await getDb().storedFile.count({ where: { organizationId: org.organizationId } })).toBe(before);
    expect(await getDb().evidenceLink.count({ where: { exceptionId: ex.id } })).toBe(0);
    const refused = await getDb().auditEvent.findMany({ where: { organizationId: org.organizationId, action: "file.upload_refused" } });
    expect(refused.length).toBeGreaterThanOrEqual(2);
    expect(refused[0]?.newValues).toMatchObject({ sha256: expect.stringMatching(/^[0-9a-f]{64}$/) });
  });

  it("refuses a file and a note sent together", async () => {
    const ex = await newException();
    await expectError(createEvidence(requester, on(ex.id), note(), text("x")), "VALIDATION", /note or link/);
  });

  it("records a clean scan, and refuses infected files and scans that cannot finish (fail closed)", async () => {
    const ex = await newException();
    const clean = await createEvidence(requester, on(ex.id), { role: "CONTROL_VALIDATION", title: "Scanned log", contentKind: "FILE" }, text("clean content"), {
      scanner: scanner({ status: "CLEAN", engine: "TestAV" }),
    });
    expect((await documentOf(ex.exceptionNumber, clean.evidenceId)).versions[0]).toMatchObject({ scanStatus: "CLEAN" });
    const result = await getDb().fileScanResult.findFirstOrThrow({ where: { storedFileId: (await documentOf(ex.exceptionNumber, clean.evidenceId)).versions[0]?.fileId ?? "" } });
    expect(result).toMatchObject({ status: "CLEAN", engine: "TestAV" });

    const before = await getDb().storedFile.count({ where: { organizationId: org.organizationId } });
    await expectError(
      createEvidence(requester, on(ex.id), { role: "CONTROL_VALIDATION", title: "Bad file", contentKind: "FILE" }, text("infected"), { scanner: scanner({ status: "INFECTED", engine: "TestAV", signature: "Test.Sig" }) }),
      "WORKFLOW",
      /malware scan found a problem/,
    );
    await expectError(
      createEvidence(requester, on(ex.id), { role: "CONTROL_VALIDATION", title: "Unscannable", contentKind: "FILE" }, text("unknown"), { scanner: scanner({ status: "ERROR", engine: "TestAV", message: "down" }) }),
      "WORKFLOW",
      /could not be scanned/,
    );
    expect(await getDb().storedFile.count({ where: { organizationId: org.organizationId } })).toBe(before);
    const events = await getDb().auditEvent.findMany({ where: { organizationId: org.organizationId, action: "file.upload_refused" } });
    expect(events.map((e) => e.rationale)).toEqual(expect.arrayContaining(["Refused by the malware scan.", expect.stringMatching(/could not complete/)]));
  });

  it("uploads without knowing what the file is for, and the id can then be attached by a domain", async () => {
    const info = await uploadFile(requester, text("standalone upload"));
    expect(info).toMatchObject({ fileName: "validation-log.txt", mediaType: "text/plain", sizeBytes: 17, scanStatus: "NOT_SCANNED" });
    const stored = await getDb().storedFile.findFirstOrThrow({ where: { id: info.fileId } });
    expect(stored.organizationId).toBe(org.organizationId);
    expect(Object.keys(stored)).not.toContain("exceptionId");
  });

  it("detects stored bytes that no longer match their hash", async () => {
    const ex = await newException();
    const created = await createEvidence(requester, on(ex.id), { role: "CONTROL_VALIDATION", title: "Tampered log", contentKind: "FILE" }, text("original bytes"));
    const stored = await getDb().storedFile.findFirstOrThrow({ where: { id: (await documentOf(ex.exceptionNumber, created.evidenceId)).versions[0]?.fileId ?? "" } });
    await migrator((client) => client.query(`UPDATE "FileBlob" SET "content" = $1 WHERE "id" = $2`, [Buffer.from("tampered bytes"), stored.storageKey]));
    await expect(readEvidenceFile(requester, { scope: { type: "EXCEPTION", label: ex.exceptionNumber }, evidenceId: created.evidenceId, version: 1 })).rejects.toThrow(/does not match/);
  });
});

describe("versions", () => {
  it("adds versions with a change note, keeps earlier versions, and refuses a stale row version", async () => {
    const ex = await newException();
    const created = await addNote(ex.id);
    const doc = await documentOf(ex.exceptionNumber, created.evidenceId);
    await expectError(addEvidenceVersion(requester, created.evidenceId, { rowVersion: doc.rowVersion, contentKind: "NOTE", body: "Second", changeNote: "short" }), "VALIDATION");
    const second = await addEvidenceVersion(requester, created.evidenceId, { rowVersion: doc.rowVersion, contentKind: "NOTE", body: "Second version text", changeNote: "Corrected the meeting date." });
    expect(second.version).toBe(2);
    await expectError(addEvidenceVersion(requester, created.evidenceId, { rowVersion: doc.rowVersion, contentKind: "NOTE", body: "Third", changeNote: "Based on a stale copy." }), "CONFLICT");

    const after = await documentOf(ex.exceptionNumber, created.evidenceId);
    expect(after.rowVersion).toBe(doc.rowVersion + 1);
    expect(after.versions.map((v) => [v.version, v.changeNote])).toEqual([[2, "Corrected the meeting date."], [1, null]]);
    expect(after.versions[1]?.body).toContain("Agreed to **review**");
    const event = (await listExceptionActivity(requester, ex.id)).find((e) => e.action === "exception.evidence_version_added");
    expect(event).toMatchObject({ rationale: "Corrected the meeting date." });
  });

  it("serializes two concurrent versions: one wins, the other is told to reload", async () => {
    const ex = await newException();
    const created = await addNote(ex.id);
    const doc = await documentOf(ex.exceptionNumber, created.evidenceId);
    const attempt = (body: string) => addEvidenceVersion(requester, created.evidenceId, { rowVersion: doc.rowVersion, contentKind: "NOTE", body, changeNote: "Concurrent edit attempt." });
    const outcomes = await Promise.allSettled([attempt("One"), attempt("Two")]);
    expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
    const rejected = outcomes.find((o) => o.status === "rejected");
    expect(rejected && (rejected as PromiseRejectedResult).reason).toMatchObject({ code: "CONFLICT" });
    expect((await documentOf(ex.exceptionNumber, created.evidenceId)).versions).toHaveLength(2);
  });

  it("lets classification rise but never fall between versions", async () => {
    const ex = await newException();
    const created = await addNote(ex.id, requester, { classification: "CONFIDENTIAL" });
    let doc = await documentOf(ex.exceptionNumber, created.evidenceId);
    await addEvidenceVersion(requester, created.evidenceId, { rowVersion: doc.rowVersion, contentKind: "NOTE", body: "Now restricted", changeNote: "Added restricted detail.", classification: "RESTRICTED" });
    doc = await documentOf(ex.exceptionNumber, created.evidenceId, ciso);
    expect(doc.classification).toBe("RESTRICTED");
    await expectError(
      addEvidenceVersion(ciso, created.evidenceId, { rowVersion: doc.rowVersion, contentKind: "NOTE", body: "Lowered", changeNote: "Trying to lower it.", classification: "CONFIDENTIAL" }),
      "VALIDATION",
      /lower/,
    );
    const inherited = await addEvidenceVersion(ciso, created.evidenceId, { rowVersion: doc.rowVersion, contentKind: "NOTE", body: "Inherits", changeNote: "No classification stated." });
    expect((await documentOf(ex.exceptionNumber, created.evidenceId, ciso)).versions[0]).toMatchObject({ version: inherited.version, classification: "RESTRICTED" });
  });

  it("refuses to scope a version to another exception", async () => {
    const a = await newException();
    const b = await newException();
    const created = await addNote(a.id);
    const doc = await documentOf(a.exceptionNumber, created.evidenceId);
    await expectError(
      addEvidenceVersion(requester, created.evidenceId, { rowVersion: doc.rowVersion, contentKind: "NOTE", body: "Wrong place", changeNote: "Addressed to the wrong exception." }, undefined, { subjectLabel: b.exceptionNumber }),
      "NOT_FOUND",
    );
    await expectError(readEvidenceFile(requester, { scope: { type: "EXCEPTION", label: b.exceptionNumber }, evidenceId: created.evidenceId, version: 1 }), "NOT_FOUND");
  });
});

describe("authorization and isolation", () => {
  it("refuses a viewer without the permission, and hides the exception from people without clearance and from other organizations", async () => {
    const ex = await newException();
    await expectError(addNote(ex.id, auditor), "FORBIDDEN");
    await expectError(addNote(ex.id, reader), "NOT_FOUND");
    await expectError(addNote(ex.id, stranger), "FORBIDDEN");
    await expectError(addNote(ex.id, outsider), "NOT_FOUND");
    await expectError(getExceptionEvidenceWorkspace(outsider, ex.exceptionNumber), "NOT_FOUND");
    expect(await getDb().evidence.count({ where: { organizationId: org.organizationId, links: { some: { exceptionId: ex.id } } } })).toBe(0);
  });

  it("does not let another organization find, version, supersede or download a document", async () => {
    const ex = await newException();
    const created = await addNote(ex.id);
    const doc = await documentOf(ex.exceptionNumber, created.evidenceId);
    await expectError(addEvidenceVersion(outsider, created.evidenceId, { rowVersion: doc.rowVersion, contentKind: "NOTE", body: "x", changeNote: "From another organization." }), "NOT_FOUND");
    await expectError(updateEvidenceControls(outsider, created.evidenceId, { rowVersion: doc.rowVersion, reason: "Not mine to hold.", legalHold: true }), "NOT_FOUND");
    await expectError(supersedeEvidence(outsider, created.evidenceId, { rowVersion: doc.rowVersion, reason: "Not mine to supersede." }), "NOT_FOUND");
    await expectError(readEvidenceFile(outsider, { scope: { type: "EXCEPTION", label: ex.exceptionNumber }, evidenceId: created.evidenceId, version: 1 }), "NOT_FOUND");
  });

  it("hides documents above a person's clearance, but still counts them toward required documentation", async () => {
    const ex = await newException(regulatoryCategoryId);
    const before = await getExceptionEvidenceWorkspace(requester, ex.exceptionNumber);
    expect(before.completeness.kinds).toEqual([{ kind: "LEGAL_COMPLIANCE_ASSESSMENT", state: "MISSING" }]);

    const restricted = await createEvidence(ciso, on(ex.id), {
      role: "LEGAL_COMPLIANCE_ASSESSMENT",
      title: "Privileged legal assessment",
      contentKind: "NOTE",
      body: "Privileged and restricted.",
      classification: "RESTRICTED",
    });
    const asRequester = await getExceptionEvidenceWorkspace(requester, ex.exceptionNumber);
    expect(asRequester.documents).toHaveLength(0);
    expect(asRequester.hiddenCount).toBe(1);
    expect(asRequester.completeness.kinds).toEqual([{ kind: "LEGAL_COMPLIANCE_ASSESSMENT", state: "PRESENT" }]);
    const asCiso = await getExceptionEvidenceWorkspace(ciso, ex.exceptionNumber);
    expect(asCiso.documents.map((d) => d.id)).toEqual([restricted.evidenceId]);
    expect(asCiso.hiddenCount).toBe(0);

    await expectError(readEvidenceFile(requester, { scope: { type: "EXCEPTION", label: ex.exceptionNumber }, evidenceId: restricted.evidenceId, version: 1 }), "NOT_FOUND");
    await expectError(
      addEvidenceVersion(requester, restricted.evidenceId, { rowVersion: 1, contentKind: "NOTE", body: "x", changeNote: "Not cleared for it." }),
      "NOT_FOUND",
    );
    await expectError(supersedeEvidence(stranger, restricted.evidenceId, { rowVersion: 1, reason: "Not cleared for it either." }), "NOT_FOUND");
  });

  it("lets the person who added a document see it even above their clearance", async () => {
    const ex = await newException();
    const own = await addNote(ex.id, requester, { classification: "RESTRICTED" });
    expect((await getExceptionEvidenceWorkspace(requester, ex.exceptionNumber)).documents.map((d) => d.id)).toEqual([own.evidenceId]);
    expect((await getExceptionEvidenceWorkspace(crm, ex.exceptionNumber)).documents.map((d) => d.id)).toEqual([own.evidenceId]);
  });
});

describe("required, hold and superseding", () => {
  it("lets only evidence managers change flags, holds and retention, and each needs a reason", async () => {
    const ex = await newException();
    const created = await addNote(ex.id);
    const doc = await documentOf(ex.exceptionNumber, created.evidenceId);
    await expectError(updateEvidenceControls(requester, created.evidenceId, { rowVersion: doc.rowVersion, reason: "Marking it required.", required: true }), "FORBIDDEN");
    await expectError(updateEvidenceControls(crm, created.evidenceId, { rowVersion: doc.rowVersion, reason: "short", required: true }), "VALIDATION");
    await expectError(updateEvidenceControls(crm, created.evidenceId, { rowVersion: doc.rowVersion, reason: "Nothing to change here." }), "VALIDATION");
    await expectError(updateEvidenceControls(crm, created.evidenceId, { rowVersion: doc.rowVersion + 7, reason: "Based on a stale copy.", required: true }), "CONFLICT");
    await updateEvidenceControls(crm, created.evidenceId, { rowVersion: doc.rowVersion, reason: "Needed for the approval file.", required: true });
    const after = await documentOf(ex.exceptionNumber, created.evidenceId);
    expect(after).toMatchObject({ required: true, rowVersion: doc.rowVersion + 1 });
    const event = (await listExceptionActivity(requester, ex.id)).find((e) => e.action === "exception.evidence_controls_changed");
    expect(event).toMatchObject({ rationale: "Needed for the approval file." });
    expect(event?.previousValues).toMatchObject({ required: false });
    expect(event?.newValues).toMatchObject({ required: true });
  });

  it("does not let required or held evidence be superseded, and releases it again with a reason", async () => {
    const ex = await newException();
    const created = await addNote(ex.id, crm, { required: true });
    let doc = await documentOf(ex.exceptionNumber, created.evidenceId, crm);
    await expectError(supersedeEvidence(crm, created.evidenceId, { rowVersion: doc.rowVersion, reason: "Replacing the document." }), "WORKFLOW", /required/);
    await updateEvidenceControls(crm, created.evidenceId, { rowVersion: doc.rowVersion, reason: "No longer needed for approval.", required: false });
    doc = await documentOf(ex.exceptionNumber, created.evidenceId, crm);
    await updateEvidenceControls(crm, created.evidenceId, { rowVersion: doc.rowVersion, reason: "Preserved for the audit inquiry.", legalHold: true });
    doc = await documentOf(ex.exceptionNumber, created.evidenceId, crm);
    expect(doc.legalHold).toBe(true);
    await expectError(supersedeEvidence(crm, created.evidenceId, { rowVersion: doc.rowVersion, reason: "Replacing the document." }), "WORKFLOW", /legal hold/);
    await updateEvidenceControls(crm, created.evidenceId, { rowVersion: doc.rowVersion, reason: "Inquiry closed, hold lifted.", legalHold: false });
    doc = await documentOf(ex.exceptionNumber, created.evidenceId, crm);
    await supersedeEvidence(crm, created.evidenceId, { rowVersion: doc.rowVersion, reason: "Replaced by the signed version." });
    expect(await documentOf(ex.exceptionNumber, created.evidenceId, crm)).toMatchObject({ supersededReason: "Replaced by the signed version.", supersededById: crm.userId });
  });

  it("keeps a superseded document and all its versions, and accepts no further versions or flags on it", async () => {
    const ex = await newException();
    const created = await addNote(ex.id);
    const doc = await documentOf(ex.exceptionNumber, created.evidenceId);
    await expectError(supersedeEvidence(requester, created.evidenceId, { rowVersion: doc.rowVersion, reason: "Replaced by a newer one." }), "FORBIDDEN");
    await expectError(supersedeEvidence(crm, created.evidenceId, { rowVersion: doc.rowVersion, reason: "short" }), "VALIDATION");
    await supersedeEvidence(crm, created.evidenceId, { rowVersion: doc.rowVersion, reason: "Replaced by a newer one." });
    const after = await documentOf(ex.exceptionNumber, created.evidenceId);
    expect(after.supersededAt).not.toBeNull();
    expect(after.versions).toHaveLength(1);
    await expectError(addEvidenceVersion(requester, created.evidenceId, { rowVersion: after.rowVersion, contentKind: "NOTE", body: "x", changeNote: "Adding to a superseded one." }), "WORKFLOW", /superseded/);
    await expectError(supersedeEvidence(crm, created.evidenceId, { rowVersion: after.rowVersion, reason: "Superseding it twice." }), "WORKFLOW", /already/);
    await expectError(updateEvidenceControls(crm, created.evidenceId, { rowVersion: after.rowVersion, reason: "Marking superseded as required.", required: true }), "WORKFLOW");
    const workspace = await getExceptionEvidenceWorkspace(requester, ex.exceptionNumber);
    expect(workspace.documents.map((d) => d.id)).toContain(created.evidenceId);
  });

  it("stops accepting evidence once the exception is withdrawn, but still allows a legal hold", async () => {
    const ex = await newException();
    const created = await addNote(ex.id);
    await withdrawException(requester, ex.id, { rowVersion: (await getDb().exception.findUniqueOrThrow({ where: { id: ex.id } })).rowVersion, rationale: "Withdrawn: no longer needed." });
    await expectError(addNote(ex.id), "WORKFLOW", /closed to changes/);
    const doc = await documentOf(ex.exceptionNumber, created.evidenceId);
    await expectError(addEvidenceVersion(requester, created.evidenceId, { rowVersion: doc.rowVersion, contentKind: "NOTE", body: "x", changeNote: "Adding after withdrawal." }), "WORKFLOW", /closed to changes/);
    await expectError(supersedeEvidence(crm, created.evidenceId, { rowVersion: doc.rowVersion, reason: "Superseding after withdrawal." }), "WORKFLOW", /closed to changes/);
    await updateEvidenceControls(crm, created.evidenceId, { rowVersion: doc.rowVersion, reason: "Preserved for the audit inquiry.", legalHold: true });
    expect((await documentOf(ex.exceptionNumber, created.evidenceId, crm)).legalHold).toBe(true);
  });
});

describe("comments", () => {
  it("lets a party comment, shows it newest first, audits it, and lets a correction point at an earlier comment", async () => {
    const ex = await newException();
    const first = await addExceptionComment(requester, ex.id, { body: "The vendor confirmed the firmware limit." });
    const correction = await addExceptionComment(crm, ex.id, { body: "Correction: the vendor confirmed it in writing.", correctsId: first.commentId });
    const comments = await listExceptionComments(requester, ex.id);
    expect(comments.map((c) => c.id)).toEqual([correction.commentId, first.commentId]);
    expect(comments[0]).toMatchObject({ correctsId: first.commentId, exceptionId: ex.id, author: { id: crm.userId } });
    expect((await listExceptionActivity(requester, ex.id)).filter((e) => e.action === "exception.comment_added")).toHaveLength(2);
  });

  it("refuses an empty or oversized comment, a correction of a comment elsewhere, and people who may not comment", async () => {
    const ex = await newException();
    const elsewhere = await addExceptionComment(requester, (await newException()).id, { body: "A comment on another exception." });
    await expectError(addExceptionComment(requester, ex.id, { body: "   " }), "VALIDATION");
    await expectError(addExceptionComment(requester, ex.id, { body: "x".repeat(4001) }), "VALIDATION");
    await expectError(addExceptionComment(requester, ex.id, { body: "Correcting something else.", correctsId: elsewhere.commentId }), "VALIDATION", /correcting/);
    await expectError(addExceptionComment(auditor, ex.id, { body: "Auditors can view but not comment." }), "FORBIDDEN");
    await expectError(addExceptionComment(reader, ex.id, { body: "Read-only users cannot see this exception." }), "NOT_FOUND");
    await expectError(addExceptionComment(stranger, ex.id, { body: "Not a party to this exception." }), "FORBIDDEN");
    await expectError(addExceptionComment(outsider, ex.id, { body: "Another organization." }), "NOT_FOUND");
    await expectError(listExceptionComments(outsider, ex.id), "NOT_FOUND");
  });
});

describe("what the database enforces", () => {
  const denied = /permission denied/i;

  it("does not let the runtime role change or remove files, scan results, versions or comments, and never deletes documents", async () => {
    const ex = await newException();
    const created = await createEvidence(requester, on(ex.id), { role: "CONTROL_VALIDATION", title: "Protected log", contentKind: "FILE" }, text("protected"));
    const comment = await addExceptionComment(requester, ex.id, { body: "A comment that stays." });
    const db = getDb();
    const version = await db.evidenceVersion.findFirstOrThrow({ where: { evidenceId: created.evidenceId } });
    const file = await db.storedFile.findFirstOrThrow({ where: { id: version.storedFileId ?? "" } });
    const scan = await db.fileScanResult.findFirstOrThrow({ where: { storedFileId: file.id } });

    await expect(db.storedFile.update({ where: { id: file.id }, data: { fileName: "renamed.txt" } })).rejects.toThrow(denied);
    await expect(db.storedFile.delete({ where: { id: file.id } })).rejects.toThrow(denied);
    await expect(db.fileBlob.update({ where: { id: file.storageKey }, data: { content: new Uint8Array([1]) } })).rejects.toThrow(denied);
    await expect(db.fileBlob.delete({ where: { id: file.storageKey } })).rejects.toThrow(denied);
    await expect(db.fileScanResult.update({ where: { id: scan.id }, data: { status: "CLEAN", engine: "Forged" } })).rejects.toThrow(denied);
    await expect(db.evidenceVersion.update({ where: { id: version.id }, data: { changeNote: "rewritten history" } })).rejects.toThrow(denied);
    await expect(db.evidenceVersion.delete({ where: { id: version.id } })).rejects.toThrow(denied);
    await expect(db.comment.update({ where: { id: comment.commentId }, data: { body: "edited" } })).rejects.toThrow(denied);
    await expect(db.comment.delete({ where: { id: comment.commentId } })).rejects.toThrow(denied);
    await expect(db.evidence.delete({ where: { id: created.evidenceId } })).rejects.toThrow(denied);
    await expect(db.evidenceLink.deleteMany({ where: { evidenceId: created.evidenceId } })).rejects.toThrow(denied);
    await expect(db.$executeRawUnsafe(`TRUNCATE "Evidence" CASCADE`)).rejects.toThrow(denied);
  });

  it("refuses to change a document's identity, a link's purpose, or to restore a superseded document", async () => {
    const ex = await newException();
    const created = await addNote(ex.id);
    const db = getDb();
    await expect(db.evidence.update({ where: { id: created.evidenceId }, data: { title: "Renamed after the fact" } })).rejects.toThrow(/identity/);
    const link = await db.evidenceLink.findFirstOrThrow({ where: { evidenceId: created.evidenceId } });
    await expect(db.evidenceLink.update({ where: { id: link.id }, data: { role: "MANAGEMENT_DECISION" } })).rejects.toThrow(/cannot be changed/);
    const doc = await documentOf(ex.exceptionNumber, created.evidenceId);
    await supersedeEvidence(crm, created.evidenceId, { rowVersion: doc.rowVersion, reason: "Replaced by the signed copy." });
    await expect(db.evidence.update({ where: { id: created.evidenceId }, data: { supersededAt: null, supersededById: null, supersededReason: null } })).rejects.toThrow();
    await expect(db.evidenceLink.update({ where: { id: link.id }, data: { required: true } })).rejects.toThrow(/Superseded/);
  });

  it("refuses supersession of held or required evidence even if the service were bypassed", async () => {
    const ex = await newException();
    const created = await addNote(ex.id, crm, { required: true });
    await expect(
      getDb().evidence.update({ where: { id: created.evidenceId }, data: { supersededAt: new Date(), supersededById: crm.userId, supersededReason: "Bypassing the service layer." } }),
    ).rejects.toThrow(/cannot be superseded/);
  });

  it("enforces the content, comment and classification rules for every writer, including the schema owner", async () => {
    const ex = await newException();
    const created = await addNote(ex.id);
    const other = await newException();
    const first = await addExceptionComment(requester, ex.id, { body: "On the first exception." });
    const version = await getDb().evidenceVersion.findFirstOrThrow({ where: { evidenceId: created.evidenceId } });

    await migrator(async (client) => {
      const v = (columns: string, values: unknown[]) =>
        client.query(
          `INSERT INTO "EvidenceVersion" ("id","organizationId","evidenceId","version","contentKind","sha256","classification","changeNote","createdById",${columns}) VALUES ($1,$2,$3,2,'NOTE',$4,'CONFIDENTIAL','A change note that is long enough.',$5,${values.map((_, i) => `$${i + 6}`).join(",")})`,
          [`ev-${Math.random()}`, org.organizationId, created.evidenceId, sha("x"), requester.userId, ...values],
        );
      await expect(v(`"body","externalUrl"`, ["text", "https://example.com"])).rejects.toThrow(/exactly_one_content/);
      await expect(v(`"externalUrl"`, ["https://example.com"])).rejects.toThrow(/exactly_one_content/);
      await expect(v(`"body"`, ["   "])).rejects.toThrow(/exactly_one_content/);
      await expect(
        client.query(
          `INSERT INTO "EvidenceVersion" ("id","organizationId","evidenceId","version","contentKind","sha256","classification","changeNote","createdById","body") VALUES ($1,$2,$3,2,'NOTE','not-a-hash','CONFIDENTIAL','A change note that is long enough.',$4,'text')`,
          [`ev-${Math.random()}`, org.organizationId, created.evidenceId, requester.userId],
        ),
      ).rejects.toThrow(/exactly_one_content/);
      await expect(
        client.query(
          `INSERT INTO "EvidenceVersion" ("id","organizationId","evidenceId","version","contentKind","sha256","classification","createdById","body") VALUES ($1,$2,$3,2,'NOTE',$4,'CONFIDENTIAL',$5,'text')`,
          [`ev-${Math.random()}`, org.organizationId, created.evidenceId, sha("x"), requester.userId],
        ),
      ).rejects.toThrow(/change_note_required/);
      await expect(
        client.query(
          `INSERT INTO "EvidenceVersion" ("id","organizationId","evidenceId","version","contentKind","sha256","classification","changeNote","createdById","body") VALUES ($1,$2,$3,2,'NOTE',$4,'INTERNAL','A change note that is long enough.',$5,'text')`,
          [`ev-${Math.random()}`, org.organizationId, created.evidenceId, sha("x"), requester.userId],
        ),
      ).rejects.toThrow(/classified lower/);

      const comment = (exceptionId: string | null, correctsId: string | null) =>
        client.query(`INSERT INTO "Comment" ("id","organizationId","exceptionId","correctsId","body","authorId") VALUES ($1,$2,$3,$4,'text',$5)`, [`cm-${Math.random()}`, org.organizationId, exceptionId, correctsId, requester.userId]);
      await expect(comment(null, null)).rejects.toThrow(/exactly_one_subject/);
      await expect(comment(other.id, first.commentId)).rejects.toThrow(/same record/);
      await comment(ex.id, first.commentId);

      await expect(
        client.query(
          `INSERT INTO "EvidenceLink" ("id","organizationId","evidenceId","subjectType","role","createdById") VALUES ($1,$2,$3,'EXCEPTION','MEETING_NOTES',$4)`,
          [`ln-${Math.random()}`, org.organizationId, created.evidenceId, requester.userId],
        ),
      ).rejects.toThrow(/subject_matches_type/);
      await expect(client.query(`UPDATE "Evidence" SET "legalHold" = true WHERE "id" = $1`, [created.evidenceId])).rejects.toThrow(/legal_hold_reason/);
      await expect(
        client.query(`INSERT INTO "StoredFile" ("id","organizationId","sha256","sizeBytes","mediaType","fileName","storageKey","createdById") VALUES ('sf-big',$1,$2,10485761,'text/plain','big.txt','k',$3)`, [org.organizationId, sha("x"), requester.userId]),
      ).rejects.toThrow(/size_and_hash/);
      await expect(client.query(`INSERT INTO "FileBlob" ("id","organizationId","content") VALUES ('fb-empty',$1,''::bytea)`, [org.organizationId])).rejects.toThrow(/FileBlob_size/);
      await expect(
        client.query(`INSERT INTO "FileScanResult" ("id","organizationId","storedFileId","status") SELECT 'sr-x', $1, "id", 'CLEAN' FROM "StoredFile" LIMIT 1`, [org.organizationId]),
      ).rejects.toThrow(/clean_names_engine/);
    });
    expect(version.version).toBe(1);
  });
});
