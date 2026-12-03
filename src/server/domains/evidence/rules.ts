import type { Classification } from "@/generated/prisma/enums";
import { classificationRank } from "@/server/authz/permissions";

/**
 * Pure, module-neutral rules for the evidence library: limits, classification and when a
 * document may be superseded. Rules that depend on a kind of record live with that record's
 * domain. No database access, so each rule is unit tested.
 */

export const MAX_NOTE_CHARS = 20_000;
export const MAX_LABELS = 10;
export const MAX_VERSIONS_PER_EVIDENCE = 25;

/** A document's classification is never lower than that of the record it supports. */
export function classificationAtLeast(candidate: Classification, floor: Classification): boolean {
  return classificationRank(candidate) >= classificationRank(floor);
}

/** Why a document cannot be superseded now, or null when it can. */
export function supersedeBlocker(
  doc: { required: boolean; legalHold: boolean; supersededAt: Date | null },
  subject: { frozen: boolean; frozenMessage: string },
): string | null {
  if (doc.supersededAt) return "This document has already been superseded.";
  if (subject.frozen) return subject.frozenMessage;
  if (doc.legalHold) return "This document is under legal hold and cannot be superseded. Release the hold first, with a reason.";
  if (doc.required) return "This document is marked as required and cannot be superseded. Clear the requirement first, with a reason, or add a new version.";
  return null;
}
