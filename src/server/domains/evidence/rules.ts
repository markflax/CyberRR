import type { Classification, EvidenceReviewStatus } from "@/generated/prisma/enums";
import { classificationRank } from "@/server/authz/permissions";

/**
 * Pure, module-neutral rules for the evidence library: limits, classification, when a document may
 * be superseded, linked, reviewed, whether it has expired, and whether a record holds the evidence
 * its roles require. Rules that depend on a kind of record live with that record's domain. No
 * database access, so each rule is unit tested.
 */

export const MAX_NOTE_CHARS = 20_000;
export const MAX_LABELS = 10;
export const MAX_VERSIONS_PER_EVIDENCE = 25;
/** Evidence expiring within this many days is shown as expiring soon. A project default, not a framework rule. */
export const EXPIRING_SOON_DAYS = 30;

/** A document's classification is never lower than that of the record it supports. */
export function classificationAtLeast(candidate: Classification, floor: Classification): boolean {
  return classificationRank(candidate) >= classificationRank(floor);
}

/**
 * The classification floor when an existing document is linked to another record (plan section
 * 6.2). A document classified lower than the record would put the record's information under a
 * weaker label, so the link is refused with a clear message, and the classification is never raised
 * silently: the person adds a version at the record's classification first, which is recorded and
 * audited like any other version. Classification never falls from one version to the next, so the
 * latest version is the document's classification.
 */
export function linkClassificationBlocker(documentClassification: Classification, recordClassification: Classification): string | null {
  if (classificationAtLeast(documentClassification, recordClassification)) return null;
  const doc = documentClassification.toLowerCase();
  const rec = recordClassification.toLowerCase();
  return `This document is classified ${doc} and the record is ${rec}. Add a version classified ${rec} or higher first, then link it.`;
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

export type ExpiryState = "NO_EXPIRY" | "VALID" | "EXPIRING_SOON" | "EXPIRED";

const DAY_MS = 86_400_000;
const utcDay = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());

/**
 * Expiry is derived when read; nothing changes in the database on the day. `expiresOn` is the last
 * calendar day (UTC) on which the evidence is valid: it is valid through that day and expired from
 * the next one. Within EXPIRING_SOON_DAYS of that day it is expiring soon.
 */
export function expiryState(expiresOn: Date | null, today: Date): ExpiryState {
  if (!expiresOn) return "NO_EXPIRY";
  const days = (utcDay(expiresOn) - utcDay(today)) / DAY_MS;
  if (days < 0) return "EXPIRED";
  if (days <= EXPIRING_SOON_DAYS) return "EXPIRING_SOON";
  return "VALID";
}

/** The calendar-day boundaries of each expiry state, for list filters (UTC midnight dates). */
export function expiryBounds(today: Date): { today: Date; soon: Date } {
  const start = new Date(utcDay(today));
  return { today: start, soon: new Date(start.getTime() + EXPIRING_SOON_DAYS * DAY_MS) };
}

/**
 * Why a version cannot be reviewed by this person now, or null when it can. The reviewer is never
 * the person who uploaded the version (also enforced by a database check). Only the latest version
 * of a current document is reviewed, and a rejection says why.
 */
export function reviewBlocker(input: {
  reviewerId: string;
  versionUploadedById: string;
  version: number;
  latestVersion: number;
  supersededAt: Date | null;
  status: EvidenceReviewStatus;
  note: string | null | undefined;
}): string | null {
  if (input.reviewerId === input.versionUploadedById) return "You uploaded this version, so someone else must review it.";
  if (input.supersededAt) return "This document has been superseded and is no longer reviewed.";
  if (input.version !== input.latestVersion) return "Only the latest version can be reviewed.";
  if (input.status === "REJECTED" && (input.note ?? "").trim().length < 10) return "Say why the version is rejected, in at least 10 characters.";
  return null;
}

export type RoleState = "PRESENT" | "UNSCANNED" | "EXPIRED" | "REJECTED" | "REFERENCE_ONLY" | "MISSING";

export interface RoleDocument<R extends string = string> {
  role: R;
  supersededAt: Date | null;
  /** Scan status of the latest version; null when the document has no version. */
  latestScanStatus: "NOT_APPLICABLE" | "NOT_SCANNED" | "CLEAN" | null;
  expiresOn?: Date | null;
  /** Outcome of the review of the latest version; null or absent when it is not reviewed. */
  reviewStatus?: EvidenceReviewStatus | null;
}

export interface RoleCompleteness<R extends string = string> {
  roles: { role: R; state: RoleState }[];
  missing: R[];
  unscanned: number;
  expired: number;
  rejected: number;
  complete: boolean;
}

const STRENGTH: Record<RoleState, number> = { PRESENT: 5, UNSCANNED: 4, REFERENCE_ONLY: 3, EXPIRED: 2, REJECTED: 1, MISSING: 0 };

function documentState(d: RoleDocument, today: Date): RoleState {
  if (d.reviewStatus === "REJECTED") return "REJECTED";
  if (expiryState(d.expiresOn ?? null, today) === "EXPIRED") return "EXPIRED";
  if (d.latestScanStatus === "CLEAN" || d.latestScanStatus === "NOT_APPLICABLE") return "PRESENT";
  return "UNSCANNED";
}

/**
 * Whether a record holds the evidence its required roles call for ("required roles on a subject").
 * - A current document with a clean or not-applicable (note or link) latest version satisfies a role.
 * - A current file that was not scanned satisfies it too, but the state says so ("UNSCANNED").
 * - A typed reference with no content held here satisfies it as "REFERENCE_ONLY".
 * - A document that has expired, or whose latest version was rejected, does not satisfy it; the
 *   state says which, so the gap is explained rather than shown as missing.
 * Superseded documents never count. The state shown for a role is the strongest available.
 */
export function roleCompleteness<R extends string>(input: {
  requiredRoles: readonly R[];
  referenceRoles?: readonly R[];
  documents: readonly RoleDocument<R>[];
  today: Date;
}): RoleCompleteness<R> {
  const current = input.documents.filter((d) => d.supersededAt === null && d.latestScanStatus !== null);
  const roles = [...new Set(input.requiredRoles)].map((role) => {
    let state: RoleState = (input.referenceRoles ?? []).includes(role) ? "REFERENCE_ONLY" : "MISSING";
    for (const d of current) {
      if (d.role !== role) continue;
      const s = documentState(d, input.today);
      if (STRENGTH[s] > STRENGTH[state]) state = s;
    }
    return { role, state };
  });
  const satisfied = (s: RoleState) => s === "PRESENT" || s === "UNSCANNED" || s === "REFERENCE_ONLY";
  return {
    roles,
    missing: roles.filter((r) => r.state === "MISSING").map((r) => r.role),
    unscanned: roles.filter((r) => r.state === "UNSCANNED").length,
    expired: roles.filter((r) => r.state === "EXPIRED").length,
    rejected: roles.filter((r) => r.state === "REJECTED").length,
    complete: roles.every((r) => satisfied(r.state)),
  };
}
