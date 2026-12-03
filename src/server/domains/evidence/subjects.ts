import type { Prisma } from "@/generated/prisma/client";
import type { Classification, EvidenceSubjectType } from "@/generated/prisma/enums";
import type { RequestContext } from "@/server/authz/authorize";
import type { Db, Tx } from "@/server/db";
import { evidenceAdapter } from "@/server/platform/records/registry";

/**
 * The seam between the evidence library and the modules whose records it supports.
 *
 * Evidence itself knows nothing about exceptions, controls or vendors. The module that owns a
 * record type supplies an evidence adapter as part of its record adapter in the record registry
 * (`src/server/platform/records/registry.ts`): how to find a record the caller may see, lock it,
 * say what the caller may do with its evidence, whether it is closed to changes, and which roles a
 * document can have on it. Adding a module means a new `EvidenceSubjectType` value, one nullable
 * foreign key on `EvidenceLink`, and an `evidence` adapter on that module's record adapter. The
 * evidence service does not change, and there is one registry rather than two.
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

/** The link columns of `EvidenceLink`: the subject type and one nullable foreign key per type. */
export type EvidenceLinkColumns = Pick<Prisma.EvidenceLinkUncheckedCreateInput, "subjectType" | "exceptionId">;

/** The evidence part of a record adapter. */
export interface EvidenceSubjectAdapter {
  find(db: Db | Tx, ctx: RequestContext, where: { id: string } | { label: string }): Promise<EvidenceSubject>;
  lock(tx: Tx, ctx: RequestContext, id: string): Promise<EvidenceSubject>;
  /** The link columns that point at a record. */
  link(id: string): EvidenceLinkColumns;
  /** The record a stored link points at, or null when the link's column for this type is empty. */
  idOfLink(link: { exceptionId: string | null }): string | null;
  /** Whether a role is valid for this kind of record. */
  validRole(role: string): boolean;
  roles: readonly string[];
}

export const findSubject = (db: Db | Tx, ctx: RequestContext, type: EvidenceSubjectType, where: { id: string } | { label: string }) =>
  evidenceAdapter(type).find(db, ctx, where);

export const lockSubject = (tx: Tx, ctx: RequestContext, ref: EvidenceSubjectRef) => evidenceAdapter(ref.type).lock(tx, ctx, ref.id);

export const evidenceLink = (ref: EvidenceSubjectRef) => evidenceAdapter(ref.type).link(ref.id);

export const isValidRole = (type: EvidenceSubjectType, role: string) => evidenceAdapter(type).validRole(role);

export const rolesOf = (type: EvidenceSubjectType) => evidenceAdapter(type).roles;

/** The Prisma filter for links that point at a record. */
export function linkWhere(ref: EvidenceSubjectRef): Prisma.EvidenceLinkWhereInput {
  const link = evidenceAdapter(ref.type).link(ref.id);
  return { subjectType: link.subjectType, exceptionId: link.exceptionId };
}

/** The record a link points at, as the adapter sees it. */
export function subjectOfLink(
  db: Db | Tx,
  ctx: RequestContext,
  link: { subjectType: EvidenceSubjectType; exceptionId: string | null },
): Promise<EvidenceSubject> {
  const id = evidenceAdapter(link.subjectType).idOfLink(link);
  if (!id) throw new Error("Evidence link has no record.");
  return findSubject(db, ctx, link.subjectType, { id });
}
