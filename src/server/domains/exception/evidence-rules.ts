import type { ExceptionDocumentKind, ExceptionStatus } from "@/generated/prisma/enums";

/**
 * Pure exception-side rules for evidence: when an exception stops accepting evidence changes, and
 * whether the documents its category requires are present. The evidence library itself knows
 * neither; the exception adapter in `evidence/subjects.ts` supplies them.
 */

export const MAX_EVIDENCE_PER_EXCEPTION = 100;

/** Records that are finished: nothing is added to or removed from their evidence. Holds still work. */
export const EVIDENCE_FROZEN_STATUSES: readonly ExceptionStatus[] = ["REJECTED", "WITHDRAWN", "REVOKED", "CLOSED"];

export function evidenceFrozen(status: ExceptionStatus): boolean {
  return EVIDENCE_FROZEN_STATUSES.includes(status);
}

export const FROZEN_MESSAGE = "This exception is closed to changes, so evidence can no longer be added or superseded.";

export type KindState = "PRESENT" | "UNSCANNED" | "REFERENCE_ONLY" | "MISSING";

export interface CompletenessDocument {
  kind: ExceptionDocumentKind;
  supersededAt: Date | null;
  /** Scan status of the latest version; null when the document has no version. */
  latestScanStatus: "NOT_APPLICABLE" | "NOT_SCANNED" | "CLEAN" | null;
}

export interface Completeness {
  kinds: { kind: ExceptionDocumentKind; state: KindState }[];
  missing: ExceptionDocumentKind[];
  unscanned: number;
  complete: boolean;
}

/**
 * Whether the documents the category requires are present.
 * - A current document with a clean or not-applicable (note or link) latest version satisfies a kind.
 * - A current file that was not scanned satisfies it too, but the state says so ("UNSCANNED").
 * - A typed reference from the request (no content held here) satisfies it as "REFERENCE_ONLY".
 * Superseded documents never count. The state shown for a kind is the strongest available.
 */
export function evidenceCompleteness(input: {
  requiredKinds: readonly ExceptionDocumentKind[];
  referenceKinds: readonly ExceptionDocumentKind[];
  documents: readonly CompletenessDocument[];
}): Completeness {
  const current = input.documents.filter((d) => d.supersededAt === null && d.latestScanStatus !== null);
  const kinds = [...new Set(input.requiredKinds)].map((kind) => {
    const docs = current.filter((d) => d.kind === kind);
    let state: KindState = "MISSING";
    if (docs.some((d) => d.latestScanStatus === "CLEAN" || d.latestScanStatus === "NOT_APPLICABLE")) state = "PRESENT";
    else if (docs.length > 0) state = "UNSCANNED";
    else if (input.referenceKinds.includes(kind)) state = "REFERENCE_ONLY";
    return { kind, state };
  });
  return {
    kinds,
    missing: kinds.filter((k) => k.state === "MISSING").map((k) => k.kind),
    unscanned: kinds.filter((k) => k.state === "UNSCANNED").length,
    complete: kinds.every((k) => k.state !== "MISSING"),
  };
}

/** The document kinds a category requires, from its `doc:KIND` requirement keys. */
export function requiredKindsOf(requirements: readonly string[]): ExceptionDocumentKind[] {
  return requirements.filter((k) => k.startsWith("doc:")).map((k) => k.slice("doc:".length) as ExceptionDocumentKind);
}
