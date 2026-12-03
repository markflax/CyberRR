import type { Prisma } from "@/generated/prisma/client";
import type { Classification, EvidenceSubjectType } from "@/generated/prisma/enums";
import { ExceptionDocumentKind } from "@/generated/prisma/enums";
import { canOnException, requireOnException, type RequestContext } from "@/server/authz/authorize";
import type { Db, Tx } from "@/server/db";
import {
  findExceptionForEvidence,
  lockExceptionForEvidence,
  type EvidenceExceptionRecord,
} from "@/server/domains/exception/service";
import { evidenceFrozen, FROZEN_MESSAGE, MAX_EVIDENCE_PER_EXCEPTION } from "@/server/domains/exception/evidence-rules";

/**
 * The seam between the evidence library and the modules whose records it supports.
 *
 * Evidence itself knows nothing about exceptions, controls or vendors. A module that attaches
 * evidence supplies one adapter here: how to find a record the caller may see, lock it, say what
 * the caller may do with its evidence, whether it is closed to changes, and which roles a
 * document can have on it. Adding a module means a new `EvidenceSubjectType` value, one nullable
 * foreign key on `EvidenceLink`, and one adapter. The evidence service does not change.
 */

export interface EvidenceSubjectRef {
  type: EvidenceSubjectType;
  id: string;
}

/** What the evidence service needs to know about the record a document is attached to. */
export interface EvidenceSubject extends EvidenceSubjectRef {
  /** The record's human identifier, for audit labels and messages. */
  label: string;
  /** A document attached to this record is never classified lower than this. */
  classification: Classification;
  /** The record no longer accepts changes to its evidence. */
  frozen: boolean;
  frozenMessage: string;
  /** The record's version number now, where the record is versioned. */
  version: number | null;
  /** Audit trail identity: the audit action prefix and record type that evidence events are filed under. */
  audit: { prefix: string; recordType: string };
  /** Whether the caller may attach and add versions, or manage the flags, holds and superseding. */
  can(ctx: RequestContext, action: "attach" | "manage"): boolean;
  require(ctx: RequestContext, action: "attach" | "manage"): void;
  /** Maximum documents the record can hold. */
  maxDocuments: number;
  /** The raw record, for the owning module's own queries (completeness, for example). */
  record: unknown;
}

interface Adapter {
  find(db: Db | Tx, ctx: RequestContext, where: { id: string } | { label: string }): Promise<EvidenceSubject>;
  lock(tx: Tx, ctx: RequestContext, id: string): Promise<EvidenceSubject>;
  /** The link columns that point at a record. */
  link(id: string): Pick<Prisma.EvidenceLinkUncheckedCreateInput, "subjectType" | "exceptionId">;
  /** Whether a role is valid for this kind of record. */
  validRole(role: string): boolean;
  roles: readonly string[];
}

function exceptionSubject(ex: EvidenceExceptionRecord): EvidenceSubject {
  return {
    type: "EXCEPTION",
    id: ex.id,
    label: ex.exceptionNumber,
    classification: ex.classification,
    frozen: evidenceFrozen(ex.status),
    frozenMessage: FROZEN_MESSAGE,
    version: ex.currentVersion?.version ?? null,
    audit: { prefix: "exception", recordType: "Exception" },
    can: (ctx, action) => canOnException(ctx, action === "attach" ? "exception.edit" : "exception.evidenceManage", ex),
    require: (ctx, action) => requireOnException(ctx, action === "attach" ? "exception.edit" : "exception.evidenceManage", ex),
    maxDocuments: MAX_EVIDENCE_PER_EXCEPTION,
    record: ex,
  };
}

const EXCEPTION_ROLES: readonly string[] = Object.values(ExceptionDocumentKind);

const ADAPTERS: Record<EvidenceSubjectType, Adapter> = {
  EXCEPTION: {
    async find(db, ctx, where) {
      return exceptionSubject(await findExceptionForEvidence(db, ctx, "label" in where ? { exceptionNumber: where.label } : where));
    },
    async lock(tx, ctx, id) {
      return exceptionSubject(await lockExceptionForEvidence(tx, ctx, id));
    },
    link: (id) => ({ subjectType: "EXCEPTION", exceptionId: id }),
    validRole: (role) => EXCEPTION_ROLES.includes(role),
    roles: EXCEPTION_ROLES,
  },
};

export const findSubject = (db: Db | Tx, ctx: RequestContext, type: EvidenceSubjectType, where: { id: string } | { label: string }) =>
  ADAPTERS[type].find(db, ctx, where);

export const lockSubject = (tx: Tx, ctx: RequestContext, ref: EvidenceSubjectRef) => ADAPTERS[ref.type].lock(tx, ctx, ref.id);

export const evidenceLink = (ref: EvidenceSubjectRef) => ADAPTERS[ref.type].link(ref.id);

export const isValidRole = (type: EvidenceSubjectType, role: string) => ADAPTERS[type].validRole(role);

export const rolesOf = (type: EvidenceSubjectType) => ADAPTERS[type].roles;

/** The Prisma filter for links that point at a record. */
export function linkWhere(ref: EvidenceSubjectRef): Prisma.EvidenceLinkWhereInput {
  const link = ADAPTERS[ref.type].link(ref.id);
  return { subjectType: link.subjectType, exceptionId: link.exceptionId };
}

/** The record a link points at, as the adapter sees it. */
export function subjectOfLink(
  db: Db | Tx,
  ctx: RequestContext,
  link: { subjectType: EvidenceSubjectType; exceptionId: string | null },
): Promise<EvidenceSubject> {
  if (link.subjectType === "EXCEPTION" && link.exceptionId) return findSubject(db, ctx, "EXCEPTION", { id: link.exceptionId });
  throw new Error("Evidence link has no record.");
}
