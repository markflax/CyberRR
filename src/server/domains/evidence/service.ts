import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { Classification, ExceptionDocumentKind, type EvidenceSubjectType } from "@/generated/prisma/enums";
import { recordAudit } from "@/server/audit/audit";
import {
  can,
  canManageEvidence,
  canViewEvidence,
  evidenceOwnedBy,
  evidenceVisibilityWhere,
  isEvidenceParty,
  requirePermission,
  rolesCleared,
  type RequestContext,
} from "@/server/authz/authorize";
import { visibleClassifications } from "@/server/authz/permissions";
import { getDb, type Db, type Tx } from "@/server/db";
import { AppError, conflict, forbidden, notFound, validation, workflow } from "@/server/errors";
import { parse, toDate, toDateOrNull, todayUtc } from "@/server/validation";
import { downloadFile, latestScanStatus, uploadFile, type StoredFileInfo, type UploadDeps, type UploadedFile } from "@/server/files/upload";
import { sha256Hex } from "@/server/files/store";
import { allocateIdentifier } from "@/server/domains/ids";
import { evidenceCompleteness, requiredKindsOf } from "@/server/domains/exception/evidence-rules";
import type { EvidenceExceptionRecord } from "@/server/domains/exception/service";
import { CONTROL_EVIDENCE_ROLES } from "@/server/domains/control/evidence-rules";
import { listControlsForEvidence } from "@/server/domains/control/service";
import { listExceptionsForEvidence } from "@/server/domains/exception/service";
import { EVIDENCE_SUBJECT_TYPES, evidenceAdapter } from "@/server/platform/records/registry";
import {
  classificationAtLeast,
  expiryBounds,
  expiryState,
  linkClassificationBlocker,
  MAX_VERSIONS_PER_EVIDENCE,
  reviewBlocker,
  roleCompleteness,
  supersedeBlocker,
  type RoleDocument,
} from "./rules";
import {
  evidenceCatalogSchema,
  evidenceControlsSchema,
  evidenceCreateSchema,
  evidenceFilterSchema,
  evidenceIdSchema,
  evidenceLinkSchema,
  evidenceListQuerySchema,
  evidenceNumberSchema,
  evidenceReviewSchema,
  evidenceSupersedeSchema,
  evidenceVersionSchema,
  subjectTypeSchema,
  versionNumberSchema,
  type EvidenceFilters,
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
 * The evidence library: documents (files, Markdown notes and links) in append-only versions, with
 * catalog fields and an EVD number, links that tie a document to each record it supports, and
 * append-only reviews of a version. Files are stored by the shared files module
 * (`src/server/files`), which knows nothing about records.
 *
 * Nothing here names a particular module. What a record allows is decided by its adapter in the
 * record registry: who may attach and manage, whether it is closed, which roles a document can
 * have, and which links a caller may see. One document can be linked to several records (reuse);
 * each link has its own role and required flag. Every function takes the caller's RequestContext.
 * Mutations authorize against the record or the document, re-check inside the transaction under a
 * lock, and write their audit events in the same transaction: on the record the change concerns
 * (`<record>.evidence_*`) and on the document itself (`evidence.*`, recordType "Evidence", which
 * holds record ids but never another record's label). Nothing is ever deleted.
 */

export type { UploadedFile };

/** Where a request is addressed: a type of record and its label (for example an exception number) or id. */
export type EvidenceScope = { type: EvidenceSubjectType } & ({ label: string } | { id: string });

export interface EvidenceDeps extends UploadDeps {
  /** When set, the document must be linked to the exception with this number (routes addressed by an exception's number). */
  subjectLabel?: string;
  /** When set, the document must be linked to this record (untrusted: validated here). */
  scope?: unknown;
  /** G26: vendor portal upload — caller already scoped the respondent to the vendor. */
  portalAttach?: boolean;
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

function invalidRole(subject: { type: EvidenceSubjectType }) {
  return validation("Select a document type.", [{ path: "role", message: `Choose one of: ${rolesOf(subject.type).join(", ").toLowerCase().replaceAll("_", " ")}.` }]);
}

const FROZEN_ELSEWHERE =
  "This document supports a record that is closed to changes, so it can no longer get new versions or be superseded. Add a new document instead.";

/** Whether any record the document is linked to is closed to changes, whoever is asking. Says nothing about which. */
async function linkedToFrozenRecord(db: Db | Tx, evidenceId: string): Promise<boolean> {
  const frozen = await db.evidenceLink.count({ where: { evidenceId, OR: EVIDENCE_SUBJECT_TYPES.map((t) => evidenceAdapter(t).frozenLinkWhere()) } });
  return frozen > 0;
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

const result = (subject: EvidenceSubject | null, evidence: { id: string; evidenceNumber: string }, version?: number) => ({
  subjectType: subject?.type ?? null,
  subjectId: subject?.id ?? null,
  subjectLabel: subject?.label ?? null,
  subjectHref: subject?.href ?? null,
  evidenceId: evidence.id,
  evidenceNumber: evidence.evidenceNumber,
  ...(version === undefined ? {} : { version }),
});

/** The document's own history: events filed under recordType "Evidence". */
function auditOnEvidence(tx: Tx, ctx: RequestContext, evidence: { id: string; evidenceNumber: string }, event: { action: string; previousValues?: Record<string, unknown>; newValues?: Record<string, unknown>; rationale?: string }) {
  return recordAudit(tx, ctx, { ...event, recordType: "Evidence", recordId: evidence.id, recordLabel: evidence.evidenceNumber });
}

// ───────────────────────────── Catalog ─────────────────────────────

const isoDay = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

/** An owner is an active person in the organization who is cleared for the document's classification. */
async function assertOwner(db: Db | Tx, ctx: RequestContext, ownerId: string, classification: Classification) {
  const owner = await db.user.findFirst({ where: { id: ownerId, organizationId: ctx.organizationId, isActive: true }, select: { roles: { select: { role: true } } } });
  if (!owner) throw validation("Some fields need attention.", [{ path: "ownerId", message: "Select an active person in your organization." }]);
  if (!rolesCleared(owner.roles.map((r) => r.role), classification)) {
    throw validation("Some fields need attention.", [{ path: "ownerId", message: `This person is not cleared for ${classification.toLowerCase()} documents. Choose someone who is.` }]);
  }
}

function assertPeriod(start: Date | null | undefined, end: Date | null | undefined) {
  if (start && end && end.getTime() < start.getTime()) {
    throw validation("Some fields need attention.", [{ path: "reportingPeriodEnd", message: "The reporting period cannot end before it starts." }]);
  }
}

// ───────────────────────────── Loading ─────────────────────────────

const LOAD_INCLUDE = {
  versions: { orderBy: { version: "desc" }, take: 1, select: { version: true, classification: true, createdById: true } },
  links: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
} satisfies Prisma.EvidenceInclude;

type Loaded = Prisma.EvidenceGetPayload<{ include: typeof LOAD_INCLUDE }>;
type LinkRow = Loaded["links"][number];

function matchesScope(link: LinkRow, scope: EvidenceScope | undefined): boolean {
  if (!scope) return true;
  if (link.subjectType !== scope.type) return false;
  return !("id" in scope) || evidenceAdapter(link.subjectType).idOfLink(link) === scope.id;
}

async function visibleSubject(db: Db | Tx, ctx: RequestContext, link: LinkRow): Promise<EvidenceSubject | null> {
  try {
    return await subjectOfLink(db, ctx, link);
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") return null;
    throw error;
  }
}

/**
 * Loads a document, and the record it is linked to that the caller can see. A document or record
 * the caller cannot see is reported as not found. When the request is addressed to a record, only
 * that record's link is considered.
 */
async function loadEvidence(db: Db | Tx, ctx: RequestContext, evidenceId: string, scope?: EvidenceScope) {
  const id = evidenceIdSchema.safeParse(evidenceId);
  if (!id.success) throw notFound("Document");
  const evidence = await db.evidence.findFirst({ where: { id: id.data, organizationId: ctx.organizationId }, include: LOAD_INCLUDE });
  const latest = evidence?.versions[0];
  if (!evidence || !latest || !canViewEvidence(ctx, { classification: latest.classification, createdById: evidence.createdById, ownerId: evidence.ownerId })) {
    throw notFound("Document");
  }
  for (const link of evidence.links) {
    if (!matchesScope(link, scope)) continue;
    const subject = await visibleSubject(db, ctx, link);
    if (!subject) continue;
    if (scope && "label" in scope && scope.label !== subject.label) continue;
    return { evidence, latest, link, subject };
  }
  throw notFound("Document");
}

/**
 * Loads a document as the library sees it (plan section 5.4): the caller holds `evidence.view` and
 * is a party of the document (uploaded it or owns it), or is cleared for it and can see at least one
 * record it is linked to. Anything else is not found. Every link is resolved: those whose record the
 * caller cannot see come back without a subject, so they can be counted and never described.
 */
async function loadLibraryEvidence(db: Db | Tx, ctx: RequestContext, where: { id: string } | { evidenceNumber: string }) {
  if (!can(ctx, "evidence.view")) throw notFound("Document");
  const valid = "id" in where ? evidenceIdSchema.safeParse(where.id).success : evidenceNumberSchema.safeParse(where.evidenceNumber).success;
  if (!valid) throw notFound("Document");
  const evidence = await db.evidence.findFirst({ where: { organizationId: ctx.organizationId, ...where }, include: LOAD_INCLUDE });
  const latest = evidence?.versions[0];
  if (!evidence || !latest) throw notFound("Document");
  const party = isEvidenceParty(ctx, evidence);
  if (!party && !visibleClassifications(ctx.roles).includes(latest.classification)) throw notFound("Document");
  const links = await Promise.all(evidence.links.map(async (link) => ({ link, subject: await visibleSubject(db, ctx, link) })));
  if (!party && !links.some((l) => l.subject)) throw notFound("Document");
  return { evidence, latest, links };
}

async function lockEvidenceRow(tx: Tx, ctx: RequestContext, evidenceId: string) {
  await tx.$queryRaw`SELECT "id" FROM "Evidence" WHERE "id" = ${evidenceId} AND "organizationId" = ${ctx.organizationId} FOR UPDATE`;
}

async function lockEvidence(tx: Tx, ctx: RequestContext, evidenceId: string, expectedRowVersion: number, scope?: EvidenceScope) {
  await lockEvidenceRow(tx, ctx, evidenceId);
  const loaded = await loadEvidence(tx, ctx, evidenceId, scope);
  if (loaded.evidence.rowVersion !== expectedRowVersion) throw stale();
  return loaded;
}

const stale = () => conflict("This document was changed by someone else since you opened it. Reload and try again.");

const anyRequired = (links: readonly { required: boolean }[]) => links.some((l) => l.required);

const scopeSchema = z.object({ type: subjectTypeSchema, id: evidenceIdSchema }).optional();

/** A record named by the caller (a form or route) to address a document through. Malformed is not found. */
function parseScope(raw: unknown): EvidenceScope | undefined {
  if (raw === undefined || raw === null) return undefined;
  const parsed = scopeSchema.safeParse(raw);
  if (!parsed.success) throw notFound("Document");
  return parsed.data;
}

const scopeOf = (deps: EvidenceDeps): EvidenceScope | undefined =>
  parseScope(deps.scope) ?? (deps.subjectLabel === undefined ? undefined : { type: "EXCEPTION", label: deps.subjectLabel });

// ───────────────────────────── Documents ─────────────────────────────

const uploadSubjectSchema = z.object({ subjectType: subjectTypeSchema, subjectId: evidenceIdSchema });

/** createEvidence for the generic upload route, which names the record in untrusted form fields. A malformed record is not found. */
export async function createEvidenceForRecord(ctx: RequestContext, fields: Record<string, unknown>, file?: UploadedFile, deps: EvidenceDeps = {}) {
  const subject = uploadSubjectSchema.safeParse(fields);
  if (!subject.success) throw notFound("Record");
  return createEvidence(ctx, { type: subject.data.subjectType, id: subject.data.subjectId }, fields, file, deps);
}

/**
 * Adds a document to a record with its first version and links it, and gives it the next EVD
 * number. The caller needs the attach permission on the record; marking it required or giving it a
 * retention date needs the manage permission. Catalog fields are optional. A file is uploaded first
 * (checked, scanned, stored), then linked here.
 */
export async function createEvidence(ctx: RequestContext, ref: EvidenceSubjectRef, raw: unknown, file?: UploadedFile, deps: EvidenceDeps = {}) {
  const input = parse(evidenceCreateSchema, raw);
  const db = getDb();
  const subject = await findSubject(db, ctx, ref.type, { id: ref.id });
  if (deps.portalAttach) {
    if (!can(ctx, "vendorPortal.upload")) throw forbidden();
  } else {
    subject.require(ctx, "attach");
  }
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
  const period = { start: input.reportingPeriodStart ? toDate(input.reportingPeriodStart) : null, end: input.reportingPeriodEnd ? toDate(input.reportingPeriodEnd) : null };
  assertPeriod(period.start, period.end);
  if (input.ownerId) await assertOwner(db, ctx, input.ownerId, classification);

  const content = await prepare(ctx, input, file, deps);

  return db.$transaction(async (tx) => {
    const locked = await lockSubject(tx, ctx, subject);
    if (deps.portalAttach) {
      if (!can(ctx, "vendorPortal.upload")) throw forbidden();
    } else {
      locked.require(ctx, "attach");
    }
    assertWritable(locked);
    if ((await tx.evidenceLink.count({ where: linkWhere(subject) })) >= locked.maxDocuments) {
      throw workflow(`This record can hold at most ${locked.maxDocuments} documents.`);
    }
    const evidenceNumber = await allocateIdentifier(tx, ctx.organizationId, "EVIDENCE", now);
    const catalog = {
      evidenceType: input.evidenceType ?? null,
      sourceSystem: input.sourceSystem ?? null,
      collectionMethod: input.collectionMethod ?? null,
      collectedAt: input.collectedAt ? toDate(input.collectedAt) : null,
      ownerId: input.ownerId ?? null,
      reportingPeriodStart: period.start,
      reportingPeriodEnd: period.end,
      expiresOn: input.expiresOn ? toDate(input.expiresOn) : null,
    };
    const evidence = await tx.evidence.create({
      data: {
        organizationId: ctx.organizationId,
        evidenceNumber,
        title: input.title,
        description: input.description ?? null,
        labels: input.labels,
        retainUntil: input.retainUntil ? toDate(input.retainUntil) : null,
        createdById: ctx.userId,
        createdAt: now,
        ...catalog,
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
      select: { id: true, evidenceNumber: true },
    });
    await recordAudit(tx, ctx, {
      action: `${subject.audit.prefix}.evidence_added`,
      recordType: subject.audit.recordType,
      recordId: subject.id,
      recordLabel: subject.label,
      newValues: {
        evidenceId: evidence.id,
        evidenceNumber,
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
    await auditOnEvidence(tx, ctx, evidence, {
      action: "evidence.created",
      newValues: {
        title: input.title,
        classification,
        version: 1,
        subjectType: subject.type,
        subjectId: subject.id,
        role: input.role,
        ...catalog,
        collectedAt: isoDay(catalog.collectedAt),
        reportingPeriodStart: isoDay(catalog.reportingPeriodStart),
        reportingPeriodEnd: isoDay(catalog.reportingPeriodEnd),
        expiresOn: isoDay(catalog.expiresOn),
        ...auditContent(content),
      },
    });
    return result(subject, evidence, 1);
  });
}

/**
 * Who may add a version: anyone who may attach evidence to a record the document is linked to and
 * that they can see (that record's own permission), or a holder of `evidence.manage` on the
 * document. Returns the record the version is added through, or null for the library route.
 */
async function versionAuthority(db: Db, ctx: RequestContext, evidenceId: string, scope: EvidenceScope | undefined) {
  if (scope) {
    const loaded = await loadEvidence(db, ctx, evidenceId, scope);
    loaded.subject.require(ctx, "attach");
    assertWritable(loaded.subject);
    return { evidence: loaded.evidence, latest: loaded.latest, subject: loaded.subject as EvidenceSubject | null };
  }
  const library = await loadLibraryEvidence(db, ctx, { id: evidenceId });
  const through = library.links.find((l) => l.subject?.can(ctx, "attach"))?.subject ?? null;
  if (through) {
    assertWritable(through);
    return { evidence: library.evidence, latest: library.latest, subject: through as EvidenceSubject | null };
  }
  if (!canManageEvidence(ctx, library.evidence)) throw forbidden();
  return { evidence: library.evidence, latest: library.latest, subject: null };
}

/**
 * Adds a version to a document. Says what changed (the reason the previous version is superseded);
 * refused once the document is superseded, or while any record it supports is closed to changes.
 * Classification can rise but never fall; a named owner must be cleared for the new classification.
 * A new version starts unreviewed.
 */
export async function addEvidenceVersion(ctx: RequestContext, evidenceId: string, raw: unknown, file?: UploadedFile, deps: EvidenceDeps = {}) {
  const input = parse(evidenceVersionSchema, raw);
  const db = getDb();
  const scope = scopeOf(deps);
  const { evidence, latest, subject } = await versionAuthority(db, ctx, evidenceId, scope);
  if (evidence.supersededAt) throw workflow("This document has been superseded. Add a new document instead.");
  if (evidence.rowVersion !== input.rowVersion) throw stale();
  if (await linkedToFrozenRecord(db, evidence.id)) throw workflow(FROZEN_ELSEWHERE);
  if (input.contentKind !== "FILE" && file) throw validation("A file was sent with a note or link.", [{ path: "file", message: "Send a file or text, not both." }]);
  const classification = input.classification ?? latest.classification;
  if (!classificationAtLeast(classification, latest.classification) || (subject && !classificationAtLeast(classification, subject.classification))) {
    throw validation("A new version cannot be classified lower than the document or the record it supports.", [
      { path: "classification", message: `Choose ${latest.classification.toLowerCase()} or higher.` },
    ]);
  }
  if (evidence.ownerId && classification !== latest.classification) await assertOwner(db, ctx, evidence.ownerId, classification);
  const now = deps.now ?? new Date();

  const content = await prepare(ctx, input, file, deps);

  return db.$transaction(async (tx) => {
    let locked: EvidenceSubject | null = null;
    if (subject) {
      locked = await lockSubject(tx, ctx, subject);
      locked.require(ctx, "attach");
      assertWritable(locked);
    }
    await lockEvidenceRow(tx, ctx, evidence.id);
    const current = await tx.evidence.findFirstOrThrow({ where: { id: evidence.id }, include: LOAD_INCLUDE });
    if (current.rowVersion !== input.rowVersion) throw stale();
    if (current.supersededAt) throw workflow("This document has been superseded. Add a new document instead.");
    if (await linkedToFrozenRecord(tx, evidence.id)) throw workflow(FROZEN_ELSEWHERE);
    const previous = current.versions[0]?.version ?? 0;
    if (previous >= MAX_VERSIONS_PER_EVIDENCE) throw workflow(`A document can have at most ${MAX_VERSIONS_PER_EVIDENCE} versions.`);
    const version = previous + 1;
    await tx.evidenceVersion.create({
      data: { ...versionData(ctx, content, { version, classification, changeNote: input.changeNote, now }), evidenceId: evidence.id },
    });
    await tx.evidence.update({ where: { id: evidence.id }, data: { rowVersion: { increment: 1 } } });
    if (subject && locked) {
      await recordAudit(tx, ctx, {
        action: `${subject.audit.prefix}.evidence_version_added`,
        recordType: subject.audit.recordType,
        recordId: subject.id,
        recordLabel: subject.label,
        previousValues: { version: previous },
        newValues: { evidenceId: evidence.id, evidenceNumber: evidence.evidenceNumber, title: evidence.title, version, classification, subjectVersion: locked.version, ...auditContent(content) },
        rationale: input.changeNote,
      });
    }
    await auditOnEvidence(tx, ctx, evidence, {
      action: "evidence.version_added",
      previousValues: { version: previous, reviewStatus: current.reviewStatus },
      newValues: { version, classification, reviewStatus: null, through: subject ? { subjectType: subject.type, subjectId: subject.id } : "library", ...auditContent(content) },
      rationale: input.changeNote,
    });
    return result(subject, evidence, version);
  });
}

/**
 * Sets the required flag (on the link to one record), the legal hold and the retention date. Needs
 * the manage permission on that record and a reason. Holds and retention can be changed on a closed
 * record; the required flag only while the record is still open to changes. When the document
 * supports more than one record, the required flag is changed only through a named record.
 */
export async function updateEvidenceControls(ctx: RequestContext, evidenceId: string, raw: unknown, now: Date = new Date(), rawScope?: unknown) {
  const input = parse(evidenceControlsSchema, raw);
  const scope = parseScope(rawScope);
  const db = getDb();
  const { subject: seenSubject, evidence: seen } = await loadEvidence(db, ctx, evidenceId, scope);
  seenSubject.require(ctx, "manage");
  if (input.required !== undefined && !scope && seen.links.length > 1) {
    throw validation("This document supports more than one record. Change its required flag from the record it is required for.", [
      { path: "required", message: "Open the document from that record." },
    ]);
  }

  return db.$transaction(async (tx) => {
    const { evidence, link, subject } = await lockEvidence(tx, ctx, seen.id, input.rowVersion, scope ?? { type: seenSubject.type, id: seenSubject.id });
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
        previous.retainUntil = isoDay(evidence.retainUntil);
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
    await auditOnEvidence(tx, ctx, evidence, {
      action: "evidence.controls_changed",
      previousValues: previous,
      newValues: { ...next, ...(required !== undefined ? { subjectType: subject.type, subjectId: subject.id } : {}) },
      rationale: input.reason,
    });
    return result(subject, evidence);
  });
}

/**
 * Marks a document as no longer current. Nothing is deleted: the document and every version stay
 * and are listed as superseded. Needs the manage permission on a record it supports and a reason;
 * refused for required or held documents, and while any record it supports is closed to changes.
 */
export async function supersedeEvidence(ctx: RequestContext, evidenceId: string, raw: unknown, now: Date = new Date(), rawScope?: unknown) {
  const input = parse(evidenceSupersedeSchema, raw);
  const scope = parseScope(rawScope);
  const db = getDb();
  const { evidence: seen, subject: seenSubject } = await loadEvidence(db, ctx, evidenceId, scope);
  seenSubject.require(ctx, "manage");
  const early = supersedeBlocker({ ...seen, required: anyRequired(seen.links) }, seenSubject);
  if (early) throw workflow(early);
  if (await linkedToFrozenRecord(db, seen.id)) throw workflow(FROZEN_ELSEWHERE);

  return db.$transaction(async (tx) => {
    const { evidence, latest, subject } = await lockEvidence(tx, ctx, seen.id, input.rowVersion, scope ?? { type: seenSubject.type, id: seenSubject.id });
    subject.require(ctx, "manage");
    const blocker = supersedeBlocker({ ...evidence, required: anyRequired(evidence.links) }, subject);
    if (blocker) throw workflow(blocker);
    if (await linkedToFrozenRecord(tx, evidence.id)) throw workflow(FROZEN_ELSEWHERE);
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
    await auditOnEvidence(tx, ctx, evidence, {
      action: "evidence.superseded",
      previousValues: { superseded: false },
      newValues: { superseded: true, versions: latest.version, subjectType: subject.type, subjectId: subject.id },
      rationale: input.reason,
    });
    return result(subject, evidence);
  });
}

// ───────────────────────────── Reuse, catalog and review ─────────────────────────────

/**
 * Links an existing document to another record: one item supports several controls, or a control
 * and an exception. Needs view access to both sides (the document through the library, the record
 * through its own module) and the attach permission on the record; marking it required needs the
 * manage permission. Refused for a superseded document, a record closed to changes, a role the
 * record does not use, a document already linked, and a document classified below the record (the
 * classification floor: add a version at the record's classification first; it is never raised
 * silently).
 */
export async function linkExistingEvidence(ctx: RequestContext, evidenceId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(evidenceLinkSchema, raw);
  const db = getDb();
  const { evidence, latest } = await loadLibraryEvidence(db, ctx, { id: evidenceId });
  const subject = await findSubject(db, ctx, input.subjectType, { id: input.subjectId });
  subject.require(ctx, "attach");
  assertWritable(subject);
  if (!isValidRole(subject.type, input.role)) throw invalidRole(subject);
  if (input.required) subject.require(ctx, "manage");
  if (evidence.supersededAt) throw workflow("This document has been superseded and cannot be linked to another record.");
  const floor = linkClassificationBlocker(latest.classification, subject.classification);
  if (floor) throw workflow(floor);

  return db.$transaction(async (tx) => {
    if (await tx.evidenceLink.count({ where: { evidenceId: evidence.id, ...linkWhere(subject) } })) {
      throw conflict("This document is already linked to this record.");
    }
    await linkInTransaction(tx, ctx, evidence, subject, { role: input.role, required: input.required ?? false, now });
    return result(subject, evidence);
  });
}

type LibraryEvidence = Awaited<ReturnType<typeof loadLibraryEvidence>>["evidence"];

/** Links a document to a record under the record's and the document's locks, rechecking what may have changed since they were read. */
async function linkInTransaction(tx: Tx, ctx: RequestContext, evidence: LibraryEvidence, subject: EvidenceSubject, input: { role: string; required: boolean; now: Date }) {
  const locked = await lockSubject(tx, ctx, subject);
  locked.require(ctx, "attach");
  assertWritable(locked);
  await lockEvidenceRow(tx, ctx, evidence.id);
  const current = await tx.evidence.findFirstOrThrow({ where: { id: evidence.id }, include: LOAD_INCLUDE });
  if (current.supersededAt) throw workflow("This document has been superseded and cannot be linked to another record.");
  const currentClassification = current.versions[0]?.classification;
  if (!currentClassification) throw notFound("Document");
  const recheck = linkClassificationBlocker(currentClassification, locked.classification);
  if (recheck) throw workflow(recheck);
  if ((await tx.evidenceLink.count({ where: linkWhere(subject) })) >= locked.maxDocuments) {
    throw workflow(`This record can hold at most ${locked.maxDocuments} documents.`);
  }
  const link = await tx.evidenceLink.create({
    data: {
      organizationId: ctx.organizationId,
      evidenceId: evidence.id,
      ...evidenceLink(subject),
      role: input.role,
      required: input.required,
      subjectVersion: locked.version,
      createdById: ctx.userId,
      createdAt: input.now,
    },
    select: { id: true },
  });
  await recordAudit(tx, ctx, {
    action: `${subject.audit.prefix}.evidence_linked`,
    recordType: subject.audit.recordType,
    recordId: subject.id,
    recordLabel: subject.label,
    newValues: {
      evidenceId: evidence.id,
      evidenceNumber: evidence.evidenceNumber,
      title: evidence.title,
      role: input.role,
      required: input.required,
      classification: currentClassification,
      version: current.versions[0]?.version ?? null,
      subjectVersion: locked.version,
    },
  });
  await auditOnEvidence(tx, ctx, evidence, {
    action: "evidence.linked",
    newValues: { linkId: link.id, subjectType: subject.type, subjectId: subject.id, role: input.role, required: input.required },
  });
}

/**
 * For the assessment domain, inside its transaction: checks that a library document selected for an
 * assessed control is visible to the assessor, current and classified at or above the risk, and
 * links it to the assessed control as its effectiveness evidence unless it is already linked.
 */
export async function relyOnLibraryEvidence(tx: Tx, ctx: RequestContext, evidenceId: string, ref: EvidenceSubjectRef, now: Date = new Date()) {
  const { evidence, latest } = await loadLibraryEvidence(tx, ctx, { id: evidenceId });
  if (evidence.supersededAt) throw workflow(`${evidence.evidenceNumber} has been superseded; select its replacement.`);
  const subject = await findSubject(tx, ctx, ref.type, { id: ref.id });
  const floor = linkClassificationBlocker(latest.classification, subject.classification);
  if (floor) throw workflow(floor);
  if (await tx.evidenceLink.count({ where: { evidenceId: evidence.id, ...linkWhere(subject) } })) return;
  await linkInTransaction(tx, ctx, evidence, subject, { role: "EFFECTIVENESS_EVIDENCE", required: false, now });
}

/**
 * Changes a document's catalog fields: type, source system, collection method and date, owner,
 * reporting period, expiry date, description and labels. Needs `evidence.manage` on the document
 * (any document for the risk office and compliance, documents they uploaded or own for
 * practitioners) and the rowVersion read when the form was opened.
 */
export async function updateEvidenceCatalog(ctx: RequestContext, evidenceId: string, raw: unknown) {
  const input = parse(evidenceCatalogSchema, raw);
  const db = getDb();
  const { evidence: seen, latest } = await loadLibraryEvidence(db, ctx, { id: evidenceId });
  if (!canManageEvidence(ctx, seen)) throw forbidden();
  if (seen.rowVersion !== input.rowVersion) throw stale();

  const dates = {
    collectedAt: toDateOrNull(input.collectedAt),
    reportingPeriodStart: toDateOrNull(input.reportingPeriodStart),
    reportingPeriodEnd: toDateOrNull(input.reportingPeriodEnd),
    expiresOn: toDateOrNull(input.expiresOn),
  };
  const patch: Prisma.EvidenceUncheckedUpdateInput = {};
  const previous: Record<string, unknown> = {};
  const next: Record<string, unknown> = {};
  const set = (key: string, before: unknown, after: unknown, shownBefore: unknown = before, shownAfter: unknown = after) => {
    if (after === undefined) return;
    const same = before instanceof Date || after instanceof Date ? (before as Date | null)?.getTime() === (after as Date | null)?.getTime() : JSON.stringify(before) === JSON.stringify(after);
    if (same) return;
    (patch as Record<string, unknown>)[key] = after;
    previous[key] = shownBefore;
    next[key] = shownAfter;
  };
  set("description", seen.description, input.description);
  set("labels", seen.labels, input.labels);
  set("evidenceType", seen.evidenceType, input.evidenceType);
  set("sourceSystem", seen.sourceSystem, input.sourceSystem);
  set("collectionMethod", seen.collectionMethod, input.collectionMethod);
  set("ownerId", seen.ownerId, input.ownerId);
  for (const key of ["collectedAt", "reportingPeriodStart", "reportingPeriodEnd", "expiresOn"] as const) {
    set(key, seen[key], dates[key], isoDay(seen[key]), dates[key] === undefined ? undefined : isoDay(dates[key]));
  }
  if (Object.keys(next).length === 0) throw validation("Nothing was changed.", []);
  assertPeriod(dates.reportingPeriodStart === undefined ? seen.reportingPeriodStart : dates.reportingPeriodStart, dates.reportingPeriodEnd === undefined ? seen.reportingPeriodEnd : dates.reportingPeriodEnd);
  if (typeof input.ownerId === "string" && input.ownerId !== seen.ownerId) await assertOwner(db, ctx, input.ownerId, latest.classification);

  return db.$transaction(async (tx) => {
    await lockEvidenceRow(tx, ctx, seen.id);
    const updated = await tx.evidence.updateMany({ where: { id: seen.id, rowVersion: input.rowVersion }, data: { ...(patch as Prisma.EvidenceUncheckedUpdateManyInput), rowVersion: { increment: 1 } } });
    if (updated.count !== 1) throw stale();
    await auditOnEvidence(tx, ctx, seen, { action: "evidence.catalog_updated", previousValues: previous, newValues: next });
    return result(null, seen);
  });
}

/**
 * Records a review of the latest version of a document: accepted, or rejected with a reason.
 * Needs `evidence.review`. The reviewer is never the person who uploaded the version (segregation
 * of duties, also enforced by a database check). Reviews are append-only; a new version starts
 * unreviewed and a later review of the same version replaces the shown outcome without removing
 * the earlier one.
 */
export async function reviewEvidenceVersion(ctx: RequestContext, evidenceId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(evidenceReviewSchema, raw);
  const db = getDb();
  const { evidence } = await loadLibraryEvidence(db, ctx, { id: evidenceId });
  requirePermission(ctx, "evidence.review");

  return db.$transaction(async (tx) => {
    await lockEvidenceRow(tx, ctx, evidence.id);
    const current = await tx.evidence.findFirstOrThrow({ where: { id: evidence.id }, include: LOAD_INCLUDE });
    const version = await tx.evidenceVersion.findFirst({ where: { evidenceId: evidence.id, version: input.version }, select: { id: true, version: true, createdById: true } });
    if (!version) throw notFound("Version");
    const blocker = reviewBlocker({
      reviewerId: ctx.userId,
      versionUploadedById: version.createdById,
      version: version.version,
      latestVersion: current.versions[0]?.version ?? version.version,
      supersededAt: current.supersededAt,
      status: input.status,
      note: input.note,
    });
    if (blocker && version.createdById === ctx.userId) throw forbidden(blocker);
    if (blocker) throw workflow(blocker, input.status === "REJECTED" ? [{ path: "note", message: blocker }] : []);
    const review = await tx.evidenceReview.create({
      data: {
        organizationId: ctx.organizationId,
        evidenceId: evidence.id,
        evidenceVersionId: version.id,
        versionUploadedById: version.createdById,
        reviewerId: ctx.userId,
        status: input.status,
        note: input.note ?? null,
        reviewedAt: now,
      },
      select: { id: true },
    });
    await auditOnEvidence(tx, ctx, evidence, {
      action: "evidence.reviewed",
      previousValues: { reviewStatus: current.reviewStatus, reviewedVersion: current.reviewedVersion },
      newValues: { reviewId: review.id, version: version.version, reviewStatus: input.status, noteCharacters: input.note?.length ?? 0 },
      rationale: input.note,
    });
    return { ...result(null, evidence, version.version), reviewId: review.id, status: input.status };
  });
}

// ───────────────────────────── Reading on a record ─────────────────────────────

const DOCUMENT_INCLUDE = {
  createdBy: PERSON,
  supersededBy: PERSON,
  owner: PERSON,
  links: { select: { required: true } },
  versions: { orderBy: { version: "desc" }, select: VERSION_SELECT },
} satisfies Prisma.EvidenceInclude;

/**
 * The documents linked to a record that the caller may see, with their versions, how many linked
 * documents are above the caller's clearance, and what the caller may do. Each document is
 * flattened with its link: the role it plays on the record and whether it is required.
 */
export async function listEvidence(ctx: RequestContext, ref: EvidenceSubjectRef, now: Date = new Date()) {
  const db = getDb();
  const subject = await findSubject(db, ctx, ref.type, { id: ref.id });
  const where = { organizationId: ctx.organizationId, ...linkWhere(subject) } satisfies Prisma.EvidenceLinkWhereInput;
  const [links, hiddenCount] = await Promise.all([
    db.evidenceLink.findMany({
      where: { ...where, evidence: evidenceVisibilityWhere(ctx) },
      include: { evidence: { include: DOCUMENT_INCLUDE } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
    db.evidenceLink.count({ where: { ...where, NOT: { evidence: evidenceVisibilityWhere(ctx) } } }),
  ]);
  const frozenIds = new Set(
    (
      await db.evidenceLink.findMany({
        where: { evidenceId: { in: links.map((l) => l.evidenceId) }, OR: EVIDENCE_SUBJECT_TYPES.map((t) => evidenceAdapter(t).frozenLinkWhere()) },
        select: { evidenceId: true },
      })
    ).map((l) => l.evidenceId),
  );
  const documents = links.map(({ evidence, ...link }) => ({
    ...evidence,
    /** The classification of the latest version, which never falls from one version to the next. */
    classification: evidence.versions[0]?.classification ?? ("CONFIDENTIAL" as const),
    versions: evidence.versions.map(flattenVersion),
    linkId: link.id,
    role: link.role,
    required: link.required,
    subjectVersion: link.subjectVersion,
    /** Records this document supports, including this one and any the caller cannot see. */
    linkCount: evidence.links.length,
    /** Some record this document supports is closed to changes, so it takes no new versions. */
    lockedElsewhere: frozenIds.has(evidence.id),
    expiry: expiryState(evidence.expiresOn, now),
  }));
  return {
    subject,
    documents,
    hiddenCount,
    can: { add: subject.can(ctx, "attach") && !subject.frozen, manage: subject.can(ctx, "manage") },
  };
}

export type EvidenceDocumentView = Awaited<ReturnType<typeof listEvidence>>["documents"][number];

async function completenessDocuments(db: Db, ctx: RequestContext, subject: EvidenceSubject): Promise<RoleDocument[]> {
  const all = await db.evidenceLink.findMany({
    where: { organizationId: ctx.organizationId, ...linkWhere(subject) },
    select: {
      role: true,
      evidence: {
        select: {
          supersededAt: true,
          expiresOn: true,
          reviewStatus: true,
          versions: { orderBy: { version: "desc" }, take: 1, select: { storedFile: { select: { scanResults: { select: { status: true, scannedAt: true } } } } } },
        },
      },
    },
  });
  return all.map((l) => {
    const latest = l.evidence.versions[0];
    return {
      role: l.role,
      supersededAt: l.evidence.supersededAt,
      expiresOn: l.evidence.expiresOn,
      reviewStatus: l.evidence.reviewStatus,
      latestScanStatus: latest ? (latest.storedFile ? latestScanStatus(latest.storedFile.scanResults) : ("NOT_APPLICABLE" as const)) : null,
    };
  });
}

/**
 * Everything a record's evidence tab shows: the documents, and whether the roles the record
 * requires are covered. Completeness is judged over all documents, so a document above the
 * caller's clearance still counts.
 */
export async function getEvidenceWorkspace(ctx: RequestContext, ref: EvidenceSubjectRef, requiredRoles: readonly string[], now: Date = new Date()) {
  const db = getDb();
  const listing = await listEvidence(ctx, ref, now);
  const completeness = roleCompleteness({ requiredRoles, documents: await completenessDocuments(db, ctx, listing.subject), today: now });
  return { subject: listing.subject, documents: listing.documents, hiddenCount: listing.hiddenCount, completeness, can: listing.can };
}

/**
 * Everything the exception's Documentation and Evidence tab shows: the documents, and whether the
 * document kinds the category requires are present.
 */
export async function getExceptionEvidenceWorkspace(ctx: RequestContext, exceptionNumber: string, now: Date = new Date()) {
  const db = getDb();
  const subject = await findSubject(db, ctx, "EXCEPTION", { label: exceptionNumber });
  const ex = subject.record as EvidenceExceptionRecord;
  const [listing, documents] = await Promise.all([listEvidence(ctx, subject, now), completenessDocuments(db, ctx, subject)]);
  const completeness = evidenceCompleteness({
    requiredKinds: requiredKindsOf(ex.category.requirements),
    referenceKinds: ex.documents.map((d) => d.kind),
    documents: documents.map(({ role, ...d }) => ({ ...d, kind: role as ExceptionDocumentKind })),
    today: now,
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
 * Library documents the caller could link to a record: visible in the library, current, not
 * already linked to it, and classified at or above the record (the floor). Capped.
 */
export async function listLinkableEvidence(ctx: RequestContext, ref: EvidenceSubjectRef, limit = 200) {
  if (!can(ctx, "evidence.view")) return [];
  const db = getDb();
  const subject = await findSubject(db, ctx, ref.type, { id: ref.id });
  if (!subject.can(ctx, "attach") || subject.frozen) return [];
  const floor = Object.values(Classification).filter((c) => classificationAtLeast(c, subject.classification));
  const rows = await db.evidence.findMany({
    where: {
      AND: [
        libraryVisibilityWhere(ctx),
        { supersededAt: null, NOT: { links: { some: linkWhere(subject) } } },
        { versions: { none: { classification: { notIn: floor } } } },
      ],
    },
    select: { id: true, evidenceNumber: true, title: true, versions: { orderBy: { version: "desc" }, take: 1, select: { classification: true } } },
    orderBy: { evidenceNumber: "desc" },
    take: limit,
  });
  return rows.map((r) => ({ id: r.id, evidenceNumber: r.evidenceNumber, title: r.title, classification: r.versions[0]?.classification ?? subject.classification }));
}

/**
 * Library documents an assessor may rely on for each control in an assessment: current, visible to
 * them, linked to the control in the library, and classified at or above the risk.
 */
export async function listControlEvidenceChoices(ctx: RequestContext, controlIds: readonly string[], floor: Classification) {
  const choices: Record<string, { id: string; evidenceNumber: string; title: string }[]> = {};
  if (!can(ctx, "evidence.view") || controlIds.length === 0) return choices;
  const allowed = Object.values(Classification).filter((c) => classificationAtLeast(c, floor));
  const rows = await getDb().evidence.findMany({
    where: {
      AND: [
        libraryVisibilityWhere(ctx),
        { supersededAt: null, versions: { none: { classification: { notIn: allowed } } } },
        { links: { some: { subjectType: "CONTROL", controlId: { in: [...controlIds] } } } },
      ],
    },
    select: { id: true, evidenceNumber: true, title: true, links: { where: { subjectType: "CONTROL", controlId: { in: [...controlIds] } }, select: { controlId: true } } },
    orderBy: { evidenceNumber: "desc" },
    take: 500,
  });
  for (const r of rows) {
    for (const l of r.links) {
      if (!l.controlId) continue;
      (choices[l.controlId] ??= []).push({ id: r.id, evidenceNumber: r.evidenceNumber, title: r.title });
    }
  }
  return choices;
}

/**
 * The bytes of one file version, for download from a record's page. The document must be linked to
 * the addressed record and visible to the caller; anything else is not found. The file module
 * checks the bytes against the recorded SHA-256 and audits `file.downloaded`; the record's own
 * history gets an evidence download event too.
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

// ───────────────────────────── The library ─────────────────────────────

/**
 * Prisma filter equivalent of the library rule in `loadLibraryEvidence`: a party of the document,
 * or cleared for every version and able to see at least one linked record.
 */
/** The library's visibility as a query filter: what the Evidence Library register lists to the caller. */
export function libraryVisibilityWhere(ctx: RequestContext): Prisma.EvidenceWhereInput {
  if (!can(ctx, "evidence.view")) return { id: "__none__" };
  return {
    organizationId: ctx.organizationId,
    OR: [
      { createdById: ctx.userId },
      evidenceOwnedBy(ctx.userId),
      {
        AND: [
          { versions: { none: { classification: { notIn: visibleClassifications(ctx.roles) } } } },
          { links: { some: { OR: EVIDENCE_SUBJECT_TYPES.map((t) => evidenceAdapter(t).linkVisibilityWhere(ctx)) } } },
        ],
      },
    ],
  };
}

const visibleLinksWhere = (ctx: RequestContext): Prisma.EvidenceLinkWhereInput => ({ OR: EVIDENCE_SUBJECT_TYPES.map((t) => evidenceAdapter(t).linkVisibilityWhere(ctx)) });

function libraryWhere(ctx: RequestContext, f: EvidenceFilters, now: Date): Prisma.EvidenceWhereInput {
  const and: Prisma.EvidenceWhereInput[] = [libraryVisibilityWhere(ctx)];
  if (f.q) {
    and.push({
      OR: [
        { evidenceNumber: { contains: f.q, mode: "insensitive" } },
        { title: { contains: f.q, mode: "insensitive" } },
        { sourceSystem: { contains: f.q, mode: "insensitive" } },
        { labels: { has: f.q } },
      ],
    });
  }
  if (f.evidenceType) and.push({ evidenceType: f.evidenceType });
  if (f.review) and.push({ reviewStatus: f.review === "NOT_REVIEWED" ? null : f.review });
  if (f.expiry) {
    const { today, soon } = expiryBounds(now);
    if (f.expiry === "EXPIRED") and.push({ expiresOn: { lt: today } });
    if (f.expiry === "EXPIRING_SOON") and.push({ expiresOn: { gte: today, lte: soon } });
    if (f.expiry === "VALID") and.push({ expiresOn: { gt: soon } });
    if (f.expiry === "NO_EXPIRY") and.push({ expiresOn: null });
  }
  if (f.ownerId) and.push({ ownerId: f.ownerId });
  // Only links the caller can see count for this filter, so it never reveals the type of a hidden record.
  if (f.subjectType) and.push({ links: { some: evidenceAdapter(f.subjectType).linkVisibilityWhere(ctx) } });
  if (f.status === "CURRENT") and.push({ supersededAt: null });
  if (f.status === "SUPERSEDED") and.push({ supersededAt: { not: null } });
  return { AND: and };
}

const LIBRARY_ROW_SELECT = (ctx: RequestContext) =>
  ({
    id: true,
    evidenceNumber: true,
    title: true,
    evidenceType: true,
    sourceSystem: true,
    collectionMethod: true,
    collectedAt: true,
    reportingPeriodStart: true,
    reportingPeriodEnd: true,
    expiresOn: true,
    reviewStatus: true,
    reviewedVersion: true,
    supersededAt: true,
    createdAt: true,
    owner: { select: { id: true, name: true } },
    createdBy: { select: { id: true, name: true } },
    versions: { orderBy: { version: "desc" }, take: 1, select: { version: true, classification: true, contentKind: true } },
    _count: { select: { links: { where: visibleLinksWhere(ctx) } } },
  }) satisfies Prisma.EvidenceSelect;

function flattenRow<T extends { versions: { version: number; classification: Classification; contentKind: string }[]; _count: { links: number }; expiresOn: Date | null }>(row: T, now: Date) {
  const { versions, _count, ...rest } = row;
  return {
    ...rest,
    version: versions[0]?.version ?? null,
    classification: versions[0]?.classification ?? null,
    contentKind: versions[0]?.contentKind ?? null,
    visibleLinks: _count.links,
    expiry: expiryState(row.expiresOn, now),
  };
}

function libraryOrderBy(sort: (typeof evidenceListQuerySchema)["_output"]["sort"], dir: "asc" | "desc"): Prisma.EvidenceOrderByWithRelationInput[] {
  if (sort === "expiresOn" || sort === "collectedAt") return [{ [sort]: { sort: dir, nulls: "last" } }, { evidenceNumber: "desc" }];
  return [{ [sort]: dir }, { id: "asc" }];
}

/** The Evidence Library register: documents the caller may see in the library, filtered, sorted and paged. */
export async function listEvidenceLibrary(ctx: RequestContext, rawQuery: unknown, now: Date = new Date()) {
  requirePermission(ctx, "evidence.view");
  const query = parse(evidenceListQuerySchema, rawQuery);
  const where = libraryWhere(ctx, query, now);
  const db = getDb();
  const [total, rows] = await Promise.all([
    db.evidence.count({ where }),
    db.evidence.findMany({ where, select: LIBRARY_ROW_SELECT(ctx), orderBy: libraryOrderBy(query.sort, query.dir), skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
  ]);
  return { rows: rows.map((r) => flattenRow(r, now)), total, page: query.page, pageSize: query.pageSize, sort: query.sort, dir: query.dir, query };
}

export type EvidenceLibraryRow = Awaited<ReturnType<typeof listEvidenceLibrary>>["rows"][number];

/** How long after expiry an expired document stays in My Work and the reminders. */
export const EVIDENCE_EXPIRED_LOOKBACK_DAYS = 30;

/**
 * Current documents the caller is responsible for that expire soon or expired in the last 30 days:
 * documents they own, and documents with no owner that they uploaded. For My Work and the
 * reminders; read under the same library visibility as the register.
 */
export async function listMyEvidenceDeadlines(ctx: RequestContext, now: Date = new Date(), take = 100) {
  if (!can(ctx, "evidence.view")) return [];
  const { today, soon } = expiryBounds(now);
  const rows = await getDb().evidence.findMany({
    where: {
      AND: [
        libraryVisibilityWhere(ctx),
        { supersededAt: null },
        { expiresOn: { gte: new Date(today.getTime() - EVIDENCE_EXPIRED_LOOKBACK_DAYS * 86_400_000), lte: soon } },
        { OR: [evidenceOwnedBy(ctx.userId), { ownerId: null, createdById: ctx.userId }] },
      ],
    },
    select: { id: true, evidenceNumber: true, title: true, expiresOn: true, ownerId: true },
    orderBy: [{ expiresOn: "asc" }, { evidenceNumber: "asc" }],
    take,
  });
  return rows.map((r) => ({ ...r, expiry: expiryState(r.expiresOn, now), yours: r.ownerId === ctx.userId ? ("OWNER" as const) : ("UPLOADER" as const) }));
}

/** All matching rows for export, capped, through the same filter as the register. Metadata only, never file contents. Audited. */
export async function exportEvidenceLibrary(ctx: RequestContext, rawFilters: unknown, limit = 10_000, now: Date = new Date()) {
  requirePermission(ctx, "evidence.view");
  requirePermission(ctx, "evidence.export");
  const filters = parse(evidenceFilterSchema, rawFilters);
  const db = getDb();
  const rows = await db.evidence.findMany({ where: libraryWhere(ctx, filters, now), select: LIBRARY_ROW_SELECT(ctx), orderBy: { evidenceNumber: "asc" }, take: limit });
  await db.$transaction((tx) =>
    recordAudit(tx, ctx, { action: "evidence.exported", recordType: "EvidenceLibrary", recordId: ctx.organizationId, newValues: { format: "csv", rowCount: rows.length, filters } }),
  );
  return rows.map((r) => flattenRow(r, now));
}

/**
 * One document as the library shows it: catalog, versions, reviews, the links whose records the
 * caller can see, a count of those they cannot, and what the caller may do. A document the caller
 * may not see in the library is not found.
 */
export async function getEvidenceDetail(ctx: RequestContext, evidenceNumber: string, now: Date = new Date()) {
  const db = getDb();
  const { evidence: loaded, links } = await loadLibraryEvidence(db, ctx, { evidenceNumber });
  const evidence = await db.evidence.findFirstOrThrow({
    where: { id: loaded.id },
    include: {
      ...DOCUMENT_INCLUDE,
      reviews: { orderBy: [{ reviewedAt: "desc" }, { id: "desc" }], include: { reviewer: PERSON, evidenceVersion: { select: { version: true } } } },
    },
  });
  const versions = evidence.versions.map(flattenVersion);
  const latest = versions[0];
  const visible = links
    .filter((l): l is { link: LinkRow; subject: EvidenceSubject } => l.subject !== null)
    .map(({ link, subject }) => ({ linkId: link.id, type: subject.type, label: subject.label, title: subject.title, href: subject.href, role: link.role, required: link.required, createdAt: link.createdAt }));
  const lockedElsewhere = await linkedToFrozenRecord(db, evidence.id);
  const manage = canManageEvidence(ctx, evidence);
  const reviewNow = latest
    ? reviewBlocker({ reviewerId: ctx.userId, versionUploadedById: latest.createdBy.id, version: latest.version, latestVersion: latest.version, supersededAt: evidence.supersededAt, status: "ACCEPTED", note: null })
    : "This document has no version.";
  const attachThrough = links.find((l) => l.subject?.can(ctx, "attach") && !l.subject.frozen)?.subject ?? null;
  return {
    evidence: { ...evidence, versions, classification: latest?.classification ?? ("CONFIDENTIAL" as const), expiry: expiryState(evidence.expiresOn, now) },
    links: { rows: visible, hidden: links.length - visible.length },
    lockedElsewhere,
    can: {
      manage,
      review: can(ctx, "evidence.review"),
      reviewBlocker: reviewNow,
      addVersion: !evidence.supersededAt && !lockedElsewhere && (manage || attachThrough !== null),
      link: !evidence.supersededAt,
    },
  };
}

export type EvidenceDetail = Awaited<ReturnType<typeof getEvidenceDetail>>;

/** A library document as a record for the record registry, or not found when the caller may not see it in the library. */
export async function findLibraryEvidenceRecord(db: Db | Tx, ctx: RequestContext, evidenceId: string) {
  const { evidence, latest, links } = await loadLibraryEvidence(db, ctx, { id: evidenceId });
  return {
    id: evidence.id,
    evidenceNumber: evidence.evidenceNumber,
    title: evidence.title,
    classification: latest.classification,
    links: links.map(({ link, subject }) => ({ role: link.role, subject })),
  };
}

/** The document's own audit history, newest first. Its events hold record ids, never another record's label. */
export async function listEvidenceActivity(ctx: RequestContext, evidenceId: string, take = 200) {
  const db = getDb();
  await loadLibraryEvidence(db, ctx, { id: evidenceId });
  return db.auditEvent.findMany({ where: { organizationId: ctx.organizationId, recordType: "Evidence", recordId: evidenceId }, orderBy: [{ occurredAt: "desc" }, { id: "desc" }], take });
}

/**
 * Records the caller may link a library document to from its page, by type: controls (for someone
 * who maintains the controls library) and open exceptions they may attach to. Records the document
 * is already linked to, and records classified above it, are left out. Assessed controls are linked
 * from the assessment wizard instead.
 */
export async function listEvidenceLinkTargets(ctx: RequestContext, evidenceId: string) {
  const db = getDb();
  const { evidence, latest } = await loadLibraryEvidence(db, ctx, { id: evidenceId });
  if (evidence.supersededAt) return [];
  const linked = new Set(evidence.links.flatMap((l) => [l.controlId, l.exceptionId].filter((id): id is string => id !== null)));
  const [controls, exceptions] = await Promise.all([listControlsForEvidence(ctx), listExceptionsForEvidence(ctx)]);
  const targets: { type: EvidenceSubjectType; options: { value: string; label: string }[]; roles: readonly string[] }[] = [];
  if (classificationAtLeast(latest.classification, "INTERNAL")) {
    const options = controls.filter((c) => !linked.has(c.id)).map((c) => ({ value: c.id, label: `${c.controlCode} · ${c.name}` }));
    if (options.length > 0) targets.push({ type: "CONTROL", options, roles: CONTROL_EVIDENCE_ROLES });
  }
  const openExceptions = exceptions
    .filter((x) => !linked.has(x.id) && classificationAtLeast(latest.classification, x.classification))
    .map((x) => ({ value: x.id, label: `${x.exceptionNumber} · ${x.title}` }));
  if (openExceptions.length > 0) targets.push({ type: "EXCEPTION", options: openExceptions, roles: Object.values(ExceptionDocumentKind) });
  return targets;
}

/**
 * The bytes of one file version, for download from the library. The document must be visible in
 * the library; the file module verifies the bytes and audits `file.downloaded`, and the document's
 * history gets `evidence.downloaded`.
 */
export async function readLibraryEvidenceFile(ctx: RequestContext, input: { evidenceId: string; version: string | number }) {
  const db = getDb();
  const version = versionNumberSchema.safeParse(input.version);
  if (!version.success) throw notFound("File");
  let evidence: Loaded;
  try {
    evidence = (await loadLibraryEvidence(db, ctx, { id: input.evidenceId })).evidence;
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") throw notFound("File");
    throw error;
  }
  const row = await db.evidenceVersion.findFirst({
    where: { evidenceId: evidence.id, version: version.data, organizationId: ctx.organizationId },
    select: { contentKind: true, storedFileId: true },
  });
  if (!row || row.contentKind !== "FILE" || !row.storedFileId) throw notFound("File");
  const file = await downloadFile(ctx, row.storedFileId, { evidenceId: evidence.id, version: version.data }, db);
  await db.$transaction((tx) =>
    auditOnEvidence(tx, ctx, evidence, {
      action: "evidence.downloaded",
      newValues: { version: version.data, fileName: file.fileName, sha256: file.sha256, scanStatus: file.scanStatus },
    }),
  );
  return file;
}

/** Lookups for library filters and forms: active people in the organization. */
export async function getEvidenceFormOptions(ctx: RequestContext) {
  requirePermission(ctx, "evidence.view");
  const people = await getDb().user.findMany({ where: { organizationId: ctx.organizationId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  return { people };
}
