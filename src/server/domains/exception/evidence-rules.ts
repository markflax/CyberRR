import type { ExceptionDocumentKind, ExceptionStatus } from "@/generated/prisma/enums";
import { roleCompleteness, type RoleDocument, type RoleState } from "@/server/domains/evidence/rules";

/**
 * Pure exception-side rules for evidence: when an exception stops accepting evidence changes, and
 * whether the documents its category requires are present. The evidence library itself knows
 * neither; the exception adapter in `exception/record.ts` supplies them.
 */

export const MAX_EVIDENCE_PER_EXCEPTION = 100;

/** Records that are finished: nothing is added to or removed from their evidence. Holds still work. */
export const EVIDENCE_FROZEN_STATUSES: readonly ExceptionStatus[] = ["REJECTED", "WITHDRAWN", "REVOKED", "CLOSED"];

export function evidenceFrozen(status: ExceptionStatus): boolean {
  return EVIDENCE_FROZEN_STATUSES.includes(status);
}

export const FROZEN_MESSAGE = "This exception is closed to changes, so evidence can no longer be added or superseded.";

export type KindState = RoleState;

export interface CompletenessDocument extends Omit<RoleDocument<ExceptionDocumentKind>, "role"> {
  kind: ExceptionDocumentKind;
}

export interface Completeness {
  kinds: { kind: ExceptionDocumentKind; state: KindState }[];
  missing: ExceptionDocumentKind[];
  unscanned: number;
  complete: boolean;
}

/**
 * Whether the documents the category requires are present: the evidence library's required-roles
 * rule (`roleCompleteness`), with the exception's document kinds as the roles and the typed
 * references from the request as reference-only evidence.
 */
export function evidenceCompleteness(input: {
  requiredKinds: readonly ExceptionDocumentKind[];
  referenceKinds: readonly ExceptionDocumentKind[];
  documents: readonly CompletenessDocument[];
  today?: Date;
}): Completeness {
  const result = roleCompleteness({
    requiredRoles: input.requiredKinds,
    referenceRoles: input.referenceKinds,
    documents: input.documents.map(({ kind, ...d }) => ({ ...d, role: kind })),
    today: input.today ?? new Date(),
  });
  return {
    kinds: result.roles.map((r) => ({ kind: r.role, state: r.state })),
    missing: result.missing,
    unscanned: result.unscanned,
    complete: result.complete,
  };
}

/** The document kinds a category requires, from its `doc:KIND` requirement keys. */
export function requiredKindsOf(requirements: readonly string[]): ExceptionDocumentKind[] {
  return requirements.filter((k) => k.startsWith("doc:")).map((k) => k.slice("doc:".length) as ExceptionDocumentKind);
}
