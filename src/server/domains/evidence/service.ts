import type { Prisma } from "@/generated/prisma/client";
import type { Classification, EvidenceSubjectType, ExceptionDocumentKind } from "@/generated/prisma/enums";
import { recordAudit } from "@/server/audit/audit";
import { canViewEvidence, evidenceVisibilityWhere, type RequestContext } from "@/server/authz/authorize";
import { getDb, type Db, type Tx } from "@/server/db";
import { AppError, conflict, notFound, validation, workflow } from "@/server/errors";
import { parse, toDate, toDateOrNull, todayUtc } from "@/server/validation";
import { downloadFile, latestScanStatus, uploadFile, type StoredFileInfo, type UploadDeps, type UploadedFile } from "@/server/files/upload";
import { sha256Hex } from "@/server/files/store";
import { evidenceCompleteness, requiredKindsOf } from "@/server/domains/exception/evidence-rules";
import type { EvidenceExceptionRecord } from "@/server/domains/exception/service";
import { classificationAtLeast, MAX_VERSIONS_PER_EVIDENCE, supersedeBlocker } from "./rules";
import {
  evidenceControlsSchema,
  evidenceCreateSchema,
  evidenceIdSchema,
  evidenceSupersedeSchema,
  evidenceVersionSchema,
  versionNumberSchema,
} from "./schemas";
import {
  evidenceLink,
  linkWhere,
  findSubject,
  isValidRole,
  lockSubject,
  rolesOf,
  subjectOfLink,
  type EvidenceSubject,
  type EvidenceSubjectRef,
} from "./subjects";

/**
 * The evidence library: documents (files, Markdown notes and links) in append-only versions,
 * links that tie a document to the record it supports. Files are stored by the shared
 * files module (`src/server/files`), which knows nothing about records.
 *
 * Nothing here names a particular module. What a record allows is decided by its adapter in
 * `subjects.ts`: who may attach and manage, whether it is closed, which roles a document can have.
 * Every function takes the caller's RequestContext. Mutations authorize against the record the
 * document is attached to, re-check inside the transaction under a lock, and write their audit
 * event in the same transaction. Nothing is ever deleted.
 */

export type { UploadedFile };

export interface EvidenceDeps extends UploadDeps {
  /** When set, the document must be linked to the record with this label (routes addressed by a record's number). */
  subjectLabel?: string;
}

/** Where a request is addressed: the type of record and its label (for example an exception number). */
export interface EvidenceScope {
  type: EvidenceSubjectType;
  label: string;
}

const PERSON = { select: { id: true, name: true, title: true } } as const;

const VERSION_SELECT = {
  id: true,
  version: true,
  contentKind: true,
  body: true,
  externalUrl: true,
  sha256: true,
  classification: true,
  changeNote: true,
  createdAt: true,
  createdBy: PERSON,
  storedFile: { select: { id: true, fileName: true, mediaType: true, sizeBytes: true, scanResults: { select: { status: true, scannedAt: true } } } },
} satisfies Prisma.EvidenceVersionSelect;

type VersionRow = Prisma.EvidenceVersionGetPayload<{ select: typeof VERSION_SELECT }>;

/** A version flattened for display: file facts and scan status come from the stored file; notes and links are NOT_APPLICABLE. */
function flattenVersion(v: VersionRow) {
  const { storedFile, ...rest } = v;
  return {
    ...rest,
    fileId: storedFile?.id ?? null,
    fileName: storedFile?.fileName ?? null,
    mediaType: storedFile?.mediaType ?? null,
    sizeBytes: storedFile?.sizeBytes ?? null,
    scanStatus: storedFile ? latestScanStatus(storedFile.scanResults) : ("NOT_APPLICABLE" as const),
  };
}

function assertWritable(subject: EvidenceSubject) {
  if (subject.frozen) throw workflow(subject.frozenMessage);
}

function invalidRole(subject: EvidenceSubjectRef) {
  return validation("Select a document type.", [{ path: "role", message: `Choose one of: ${rolesOf(subject.type).join(", ").toLowerCase().replaceAll("_", " ")}.` }]);
}

// ───────────────────────────── Content preparation ─────────────────────────────

type Prepared =
  | { contentKind: "NOTE"; body: string }
  | { contentKind: "LINK"; url: string }
  | { contentKind: "FILE"; file: StoredFileInfo };

/** Notes and links are used as given; a file is uploaded (checked, scanned, stored) and its id kept. */
async function prepare(
  ctx: RequestContext,
  input: { contentKind: "NOTE"; body: string } | { contentKind: "LINK"; url: string } | { contentKind: "FILE" },
  file: UploadedFile | undefined,
  deps: UploadDeps,
): Promise<Prepared> {
  if (input.contentKind === "NOTE") return { contentKind: "NOTE", body: input.body };
  if (input.contentKind === "LINK") return { contentKind: "LINK", url: input.url };
  if (!file) throw validation("Choose a file to upload.", [{ path: "file", message: "Choose a file to upload." }]);
  return { contentKind: "FILE", file: await uploadFile(ctx, file, deps) };
}

function versionData(
  ctx: RequestContext,
  content: Prepared,
  extra: { version: number; classification: Classification; changeNote?: string; now: Date },
): Omit<Prisma.EvidenceVersionUncheckedCreateInput, "evidenceId"> {
  const base = {
    organizationId: ctx.organizationId,
    version: extra.version,
    classification: extra.classification,
    changeNote: extra.changeNote ?? null,
    createdById: ctx.userId,
    createdAt: extra.now,
  };
  if (content.contentKind === "NOTE") return { ...base, contentKind: "NOTE", body: content.body, sha256: sha256Hex(Buffer.from(content.body, "utf8")) };
  if (content.contentKind === "LINK") return { ...base, contentKind: "LINK", externalUrl: content.url, sha256: sha256Hex(Buffer.from(content.url, "utf8")) };
  return { ...base, contentKind: "FILE", storedFileId: content.file.fileId, sha256: content.file.sha256 };
}

function auditContent(content: Prepared) {
  if (content.contentKind === "NOTE") return { contentKind: "NOTE", noteCharacters: content.body.length, scanStatus: "NOT_APPLICABLE" };
  if (content.contentKind === "LINK") return { contentKind: "LINK", linkHost: new URL(content.url).host, scanStatus: "NOT_APPLICABLE" };
  const f = content.file;
  return { contentKind: "FILE", fileId: f.fileId, fileName: f.fileName, mediaType: f.mediaType, sizeBytes: f.sizeBytes, sha256: f.sha256, scanStatus: f.scanStatus };
}

const result = (subject: EvidenceSubject, evidenceId: string, version?: number) => ({
  subjectType: subject.type,
  subjectId: subject.id,
  subjectLabel: subject.label,
  evidenceId,
  ...(version === undefined ? {} : { version }),
});

// ───────────────────────────── Documents ─────────────────────────────

/**
 * Adds a document to a record with its first version and links it. The caller needs the attach
 * permission on the record; marking it required or giving it a retention date needs the manage
 * permission. A file is uploaded first (checked, scanned, stored), then linked here.
 */
export async function createEvidence(ctx: RequestContext, ref: EvidenceSubjectRef, raw: unknown, file?: UploadedFile, deps: EvidenceDeps = {}) {
  const input = parse(evidenceCreateSchema, raw);
  const db = getDb();
  const subject = await findSubject(db, ctx, ref.type, { id: ref.id });
  subject.require(ctx, "attach");
  assertWritable(subject);
  if (!isValidRole(subject.type, input.role)) throw invalidRole(subject);
  if (input.required || input.retainUntil) subject.require(ctx, "manage");
  const classification = input.classification ?? subject.classification;
  if (!classificationAtLeast(classification, subject.classification)) {
    throw validation("A document cannot be classified lower than the record it supports.", [
      { path: "classification", message: `Choose ${subject.classification.toLowerCase()} or higher.` },
    ]);
  }
  if (input.contentKind !== "FILE" && file) throw validation("A file was sent with a note or link.", [{ path: "file", message: "Send a file or text, not both." }]);
  const now = deps.now ?? new Date();
  if (input.retainUntil && toDate(input.retainUntil).getTime() < todayUtc(now).getTime()) {
    throw validation("The retention date cannot be in the past.", [{ path: "retainUntil", message: "Choose today or a later date." }]);
  }

  const content = await prepare(ctx, input, file, deps);

  return db.$transaction(async (tx) => {
    const locked = await lockSubject(tx, ctx, subject);
    locked.require(ctx, "attach");
    assertWritable(locked);
    if ((await tx.evidenceLink.count({ where: linkWhere(subject) })) >= locked.maxDocuments) {
      throw workflow(`This record can hold at most ${locked.maxDocuments} documents.`);
    }
    const evidence = await tx.evidence.create({
      data: {
        organizationId: ctx.organizationId,
        title: input.title,
        description: input.description ?? null,
        labels: input.labels,
        retainUntil: input.retainUntil ? toDate(input.retainUntil) : null,
        createdById: ctx.userId,
        createdAt: now,
        versions: { create: versionData(ctx, content, { version: 1, classification, now }) },
        links: {
          create: {
            organizationId: ctx.organizationId,
            ...evidenceLink(subject),
            role: input.role,
            required: input.required ?? false,
            subjectVersion: locked.version,
            createdById: ctx.userId,
            createdAt: now,
          },
        },
      },
      select: { id: true },
    });
    await recordAudit(tx, ctx, {
      action: `${subject.audit.prefix}.evidence_added`,
      recordType: subject.audit.recordType,
      recordId: subject.id,
      recordLabel: subject.label,
      newValues: {
        evidenceId: evidence.id,
        role: input.role,
        title: input.title,
        classification,
        required: input.required ?? false,
        retainUntil: input.retainUntil ?? null,
        version: 1,
        subjectVersion: locked.version,
        ...auditContent(content),
      },
    });
    return result(subject, evidence.id, 1);
  });
}

/**
 * Loads a document, and the record it is linked to that the caller can see. A document or record
 * the caller cannot see is reported as not found. When the request is addressed by a record's
 * label, only that record's link is considered.
 */
async function loadEvidence(db: Db | Tx, ctx: RequestContext, evidenceId: string, scope?: EvidenceScope) {
  const id = evidenceIdSchema.safeParse(evidenceId);
  if (!id.success) throw notFound("Document");
  const evidence = await db.evidence.findFirst({
    where: { id: id.data, organizationId: ctx.organizationId },
    include: {
      versions: { orderBy: { version: "desc" }, take: 1, select: { version: true, classification: true } },
      links: { orderBy: { createdAt: "asc" } },
    },
  });
  const latest = evidence?.versions[0];
  if (!evidence || !latest || !canViewEvidence(ctx, { classification: latest.classification, createdById: evidence.createdById })) throw notFound("Document");
  for (const link of evidence.links) {
    let subject: EvidenceSubject;
    try {
      subject = await subjectOfLink(db, ctx, link);
    } catch (error) {
      if (error instanceof AppError && error.code === "NOT_FOUND") continue;
      throw error;
    }
    if (scope && (scope.type !== subject.type || scope.label !== subject.label)) continue;
    return { evidence, latest, link, subject };
  }
  throw notFound("Document");
}

async function lockEvidence(tx: Tx, ctx: RequestContext, evidenceId: string, expectedRowVersion: number, scope?: EvidenceScope) {
  await tx.$queryRaw`SELECT "id" FROM "Evidence" WHERE "id" = ${evidenceId} AND "organizationId" = ${ctx.organizationId} FOR UPDATE`;
  const loaded = await loadEvidence(tx, ctx, evidenceId, scope);
  if (loaded.evidence.rowVersion !== expectedRowVersion) {
    throw conflict("This document was changed by someone else since you opened it. Reload and try again.");
  }
  return loaded;
}

const anyRequired = (links: readonly { required: boolean }[]) => links.some((l) => l.required);

const scopeOf = (deps: { subjectLabel?: string }, type: EvidenceSubjectType = "EXCEPTION"): EvidenceScope | undefined =>
  deps.subjectLabel === undefined ? undefined : { type, label: deps.subjectLabel };

/**
 * Adds a version to a document. Needs the attach permission; says what changed (the reason the
 * previous version is superseded); refused once the document is superseded. Classification can
 * rise but never fall.
 */
export async function addEvidenceVersion(ctx: RequestContext, evidenceId: string, raw: unknown, file?: UploadedFile, deps: EvidenceDeps = {}) {
  const input = parse(evidenceVersionSchema, raw);
  const db = getDb();
  const scope = scopeOf(deps);
  const { evidence, latest, subject } = await loadEvidence(db, ctx, evidenceId, scope);
  subject.require(ctx, "attach");
  assertWritable(subject);
  if (evidence.supersededAt) throw workflow("This document has been superseded. Add a new document instead.");
  if (evidence.rowVersion !== input.rowVersion) {
    throw conflict("This document was changed by someone else since you opened it. Reload and try again.");
  }
  if (input.contentKind !== "FILE" && file) throw validation("A file was sent with a note or link.", [{ path: "file", message: "Send a file or text, not both." }]);
  const classification = input.classification ?? latest.classification;
  if (!classificationAtLeast(classification, latest.classification) || !classificationAtLeast(classification, subject.classification)) {
    throw validation("A new version cannot be classified lower than the document or the record it supports.", [
      { path: "classification", message: `Choose ${latest.classification.toLowerCase()} or higher.` },
    ]);
  }
  const now = deps.now ?? new Date();

  const content = await prepare(ctx, input, file, deps);

  return db.$transaction(async (tx) => {
    const locked = await lockSubject(tx, ctx, subject);
    locked.require(ctx, "attach");
    assertWritable(locked);
    const current = await lockEvidence(tx, ctx, evidence.id, input.rowVersion, scope);
    if (current.evidence.supersededAt) throw workflow("This document has been superseded. Add a new document instead.");
    const previous = current.latest.version;
    if (previous >= MAX_VERSIONS_PER_EVIDENCE) throw workflow(`A document can have at most ${MAX_VERSIONS_PER_EVIDENCE} versions.`);
    const version = previous + 1;
    await tx.evidenceVersion.create({
      data: { ...versionData(ctx, content, { version, classification, changeNote: input.changeNote, now }), evidenceId: evidence.id },
    });
    await tx.evidence.update({ where: { id: evidence.id }, data: { rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, {
      action: `${subject.audit.prefix}.evidence_version_added`,
      recordType: subject.audit.recordType,
      recordId: subject.id,
      recordLabel: subject.label,
      previousValues: { version: previous },
      newValues: {
        evidenceId: evidence.id,
        title: evidence.title,
        version,
        classification,
        subjectVersion: locked.version,
        ...auditContent(content),
      },
      rationale: input.changeNote,
    });
    return result(subject, evidence.id, version);
  });
}

/**
 * Sets the required flag (on the link), the legal hold and the retention date. Needs the manage
 * permission and a reason. Holds and retention can be changed on a closed record; the required
 * flag only while the record is still open to changes.
 */
export async function updateEvidenceControls(ctx: RequestContext, evidenceId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(evidenceControlsSchema, raw);
  const db = getDb();
  const { subject: seenSubject, evidence: seen } = await loadEvidence(db, ctx, evidenceId);
  seenSubject.require(ctx, "manage");

  return db.$transaction(async (tx) => {
    const { evidence, link, subject } = await lockEvidence(tx, ctx, seen.id, input.rowVersion);
    subject.require(ctx, "manage");
    const data: Prisma.EvidenceUpdateInput = {};
    const previous: Record<string, unknown> = {};
    const next: Record<string, unknown> = {};
    let required: boolean | undefined;

    if (input.required !== undefined && input.required !== link.required) {
      assertWritable(subject);
      if (evidence.supersededAt && input.required) throw workflow("A superseded document cannot be marked as required.");
      required = input.required;
      previous.required = link.required;
      next.required = input.required;
    }
    if (input.legalHold !== undefined && input.legalHold !== evidence.legalHold) {
      data.legalHold = input.legalHold;
      data.legalHoldReason = input.legalHold ? input.reason : null;
      previous.legalHold = evidence.legalHold;
      next.legalHold = input.legalHold;
    }
    if (input.retainUntil !== undefined) {
      const date = toDateOrNull(input.retainUntil) ?? null;
      if (date && date.getTime() < todayUtc(now).getTime()) {
        throw validation("The retention date cannot be in the past.", [{ path: "retainUntil", message: "Choose today or a later date." }]);
      }
      if ((date?.getTime() ?? null) !== (evidence.retainUntil?.getTime() ?? null)) {
        data.retainUntil = date;
        previous.retainUntil = evidence.retainUntil ? evidence.retainUntil.toISOString().slice(0, 10) : null;
        next.retainUntil = input.retainUntil;
      }
    }
    if (Object.keys(next).length === 0) throw validation("Nothing was changed.", [{ path: "reason", message: "Change the flag, the hold or the date first." }]);

    if (required !== undefined) await tx.evidenceLink.update({ where: { id: link.id }, data: { required } });
    await tx.evidence.update({ where: { id: evidence.id }, data: { ...data, rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, {
      action: `${subject.audit.prefix}.evidence_controls_changed`,
      recordType: subject.audit.recordType,
      recordId: subject.id,
      recordLabel: subject.label,
      previousValues: { evidenceId: evidence.id, title: evidence.title, ...previous },
      newValues: { evidenceId: evidence.id, title: evidence.title, ...next },
      rationale: input.reason,
    });
    return result(subject, evidence.id);
  });
}

/**
 * Marks a document as no longer current. Nothing is deleted: the document and every version stay
 * and are listed as superseded. Needs the manage permission and a reason; refused for required
 * or held documents.
 */
export async function supersedeEvidence(ctx: RequestContext, evidenceId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(evidenceSupersedeSchema, raw);
  const db = getDb();
  const { evidence: seen, subject: seenSubject } = await loadEvidence(db, ctx, evidenceId);
  seenSubject.require(ctx, "manage");
  const early = supersedeBlocker({ ...seen, required: anyRequired(seen.links) }, seenSubject);
  if (early) throw workflow(early);

  return db.$transaction(async (tx) => {
    const { evidence, latest, subject } = await lockEvidence(tx, ctx, seen.id, input.rowVersion);
    subject.require(ctx, "manage");
    const blocker = supersedeBlocker({ ...evidence, required: anyRequired(evidence.links) }, subject);
    if (blocker) throw workflow(blocker);
    await tx.evidence.update({
      where: { id: evidence.id },
      data: { supersededAt: now, supersededById: ctx.userId, supersededReason: input.reason, rowVersion: { increment: 1 } },
    });
    await recordAudit(tx, ctx, {
      action: `${subject.audit.prefix}.evidence_superseded`,
      recordType: subject.audit.recordType,
      recordId: subject.id,
      recordLabel: subject.label,
      previousValues: { evidenceId: evidence.id, title: evidence.title, superseded: false },
      newValues: { evidenceId: evidence.id, title: evidence.title, superseded: true, versions: latest.version },
      rationale: input.reason,
    });
    return result(subject, evidence.id);
  });
}

// ───────────────────────────── Reading ─────────────────────────────

/**
 * The documents linked to a record that the caller may see, with their versions, how many linked
 * documents are above the caller's clearance, and what the caller may do. Each document is
 * flattened with its link: the role it plays on the record and whether it is required.
 */
export async function listEvidence(ctx: RequestContext, ref: EvidenceSubjectRef) {
  const db = getDb();
  const subject = await findSubject(db, ctx, ref.type, { id: ref.id });
  const where = { organizationId: ctx.organizationId, ...linkWhere(subject) } satisfies Prisma.EvidenceLinkWhereInput;
  const [links, hiddenCount] = await Promise.all([
    db.evidenceLink.findMany({
      where: { ...where, evidence: evidenceVisibilityWhere(ctx) },
      include: {
        evidence: { include: { createdBy: PERSON, supersededBy: PERSON, links: { select: { required: true } }, versions: { orderBy: { version: "desc" }, select: VERSION_SELECT } } },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
    db.evidenceLink.count({ where: { ...where, NOT: { evidence: evidenceVisibilityWhere(ctx) } } }),
  ]);
  const documents = links.map(({ evidence, ...link }) => ({
    ...evidence,
    /** The classification of the latest version, which never falls from one version to the next. */
    classification: evidence.versions[0]?.classification ?? ("CONFIDENTIAL" as const),
    versions: evidence.versions.map(flattenVersion),
    linkId: link.id,
    role: link.role,
    required: link.required,
    subjectVersion: link.subjectVersion,
  }));
  return {
    subject,
    documents,
    hiddenCount,
    can: { add: subject.can(ctx, "attach") && !subject.frozen, manage: subject.can(ctx, "manage") },
  };
}

export type EvidenceDocumentView = Awaited<ReturnType<typeof listEvidence>>["documents"][number];

/**
 * Everything the exception's Documentation and Evidence tab shows: the documents, and whether the
 * document kinds the category requires are present. Completeness is judged over all documents,
 * so a document above the caller's clearance still counts.
 */
export async function getExceptionEvidenceWorkspace(ctx: RequestContext, exceptionNumber: string) {
  const db = getDb();
  const subject = await findSubject(db, ctx, "EXCEPTION", { label: exceptionNumber });
  const ex = subject.record as EvidenceExceptionRecord;
  const [listing, all] = await Promise.all([
    listEvidence(ctx, subject),
    db.evidenceLink.findMany({
      where: { organizationId: ctx.organizationId, ...linkWhere(subject) },
      select: {
        role: true,
        evidence: {
          select: {
            supersededAt: true,
            versions: { orderBy: { version: "desc" }, take: 1, select: { storedFile: { select: { scanResults: { select: { status: true, scannedAt: true } } } } } },
          },
        },
      },
    }),
  ]);
  const completeness = evidenceCompleteness({
    requiredKinds: requiredKindsOf(ex.category.requirements),
    referenceKinds: ex.documents.map((d) => d.kind),
    documents: all.map((l) => {
      const latest = l.evidence.versions[0];
      return {
        kind: l.role as ExceptionDocumentKind,
        supersededAt: l.evidence.supersededAt,
        latestScanStatus: latest ? (latest.storedFile ? latestScanStatus(latest.storedFile.scanResults) : ("NOT_APPLICABLE" as const)) : null,
      };
    }),
  });
  return {
    exception: { id: ex.id, exceptionNumber: ex.exceptionNumber, status: ex.status, classification: ex.classification },
    documents: listing.documents,
    hiddenCount: listing.hiddenCount,
    completeness,
    can: listing.can,
  };
}

export type EvidenceWorkspace = Awaited<ReturnType<typeof getExceptionEvidenceWorkspace>>;

/**
 * The bytes of one file version, for download. The document must be linked to the addressed
 * record and visible to the caller; anything else is not found. The file module checks the bytes
 * against the recorded SHA-256 and audits `file.downloaded`; the record's own history gets an
 * evidence download event too.
 */
export async function readEvidenceFile(ctx: RequestContext, input: { scope: EvidenceScope; evidenceId: string; version: string | number }) {
  const db = getDb();
  const version = versionNumberSchema.safeParse(input.version);
  if (!version.success) throw notFound("File");
  let loaded: Awaited<ReturnType<typeof loadEvidence>>;
  try {
    loaded = await loadEvidence(db, ctx, input.evidenceId, input.scope);
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") throw notFound("File");
    throw error;
  }
  const { evidence, subject } = loaded;
  const row = await db.evidenceVersion.findFirst({
    where: { evidenceId: evidence.id, version: version.data, organizationId: ctx.organizationId },
    select: { contentKind: true, storedFileId: true },
  });
  if (!row || row.contentKind !== "FILE" || !row.storedFileId) throw notFound("File");

  const file = await downloadFile(ctx, row.storedFileId, { evidenceId: evidence.id, version: version.data }, db);
  await db.$transaction((tx) =>
    recordAudit(tx, ctx, {
      action: `${subject.audit.prefix}.evidence_downloaded`,
      recordType: subject.audit.recordType,
      recordId: subject.id,
      recordLabel: subject.label,
      newValues: { evidenceId: evidence.id, title: evidence.title, version: version.data, fileName: file.fileName, sha256: file.sha256, scanStatus: file.scanStatus },
    }),
  );
  return file;
}
