import type { Coverage } from "@/lib/frameworks";
import type { FieldIssue } from "@/server/errors";
import { missingRequiredFields, type WorkflowDefinition } from "@/server/platform/workflow/definition";

/**
 * Framework library rules as pure functions (G10, ADR-031): requirement succession between
 * versions, when a mapping may be submitted, who may activate a version, and when an obligation
 * deadline falls due. The service and the pages call these; nothing here touches the database.
 */

// ───────────────────────────── Succession ─────────────────────────────

export type SuccessionRelation = "UNCHANGED" | "CHANGED" | "REPLACED" | "WITHDRAWN";

export interface SuccessionSource {
  identifier: string;
  title: string | null;
  description: string | null;
}

export interface SuccessionTarget extends SuccessionSource {
  /** Identifiers of the previous version this requirement replaces, from the import file. */
  replaces: readonly string[];
}

export interface SuccessionLink {
  from: string;
  /** Null when the requirement was withdrawn. */
  to: string | null;
  relation: SuccessionRelation;
}

const norm = (s: string | null) => (s ?? "").replace(/\s+/g, " ").trim();
const keyOf = (identifier: string) => identifier.trim().toUpperCase();

/**
 * What became of each requirement of the previous version in the next one:
 * - the same identifier with the same title and text is UNCHANGED, with different ones CHANGED;
 * - a requirement of the next version that names it in `replaces` REPLACED it (one or more);
 * - a requirement with neither was WITHDRAWN.
 * Identifiers match without regard to case. Mappings are never carried forward automatically: the
 * links tell a mapper where to look, and the mapping is made again and approved again.
 */
export function computeSuccession(previous: readonly SuccessionSource[], next: readonly SuccessionTarget[]): SuccessionLink[] {
  const nextByKey = new Map(next.map((n) => [keyOf(n.identifier), n]));
  const replacedBy = new Map<string, string[]>();
  for (const n of next) {
    for (const r of n.replaces) {
      const k = keyOf(r);
      replacedBy.set(k, [...(replacedBy.get(k) ?? []), n.identifier]);
    }
  }
  const links: SuccessionLink[] = [];
  for (const p of previous) {
    const k = keyOf(p.identifier);
    const same = nextByKey.get(k);
    if (same) {
      const unchanged = norm(same.title) === norm(p.title) && norm(same.description) === norm(p.description);
      links.push({ from: p.identifier, to: same.identifier, relation: unchanged ? "UNCHANGED" : "CHANGED" });
    }
    for (const to of replacedBy.get(k) ?? []) {
      if (same && keyOf(to) === keyOf(same.identifier)) continue;
      links.push({ from: p.identifier, to, relation: "REPLACED" });
    }
    if (!same && !replacedBy.has(k)) links.push({ from: p.identifier, to: null, relation: "WITHDRAWN" });
  }
  return links;
}

/** Identifiers named in `replaces` that are not in the previous version. Reported at import. */
export function unknownReplacements(previous: readonly SuccessionSource[], next: readonly SuccessionTarget[]): string[] {
  const known = new Set(previous.map((p) => keyOf(p.identifier)));
  return [...new Set(next.flatMap((n) => n.replaces).filter((r) => !known.has(keyOf(r))))];
}

export function successionSummary(links: readonly SuccessionLink[]): Record<SuccessionRelation, number> {
  const counts: Record<SuccessionRelation, number> = { UNCHANGED: 0, CHANGED: 0, REPLACED: 0, WITHDRAWN: 0 };
  const seen = new Map<string, SuccessionRelation>();
  for (const l of links) {
    const prior = seen.get(l.from);
    if (prior === undefined || (prior === "REPLACED" && l.relation !== "REPLACED")) seen.set(l.from, l.relation);
  }
  for (const r of seen.values()) counts[r]++;
  return counts;
}

// ───────────────────────────── Versions ─────────────────────────────

/** Why the person may not activate or reject a version, or null when they may. */
export function versionDecisionBlocker(userId: string, version: { status: string; importedById: string }): string | null {
  if (version.status !== "PENDING_APPROVAL") return "Only a version awaiting activation can be activated or rejected.";
  if (version.importedById === userId) return "You imported this version, so someone else must activate or reject it.";
  return null;
}

// ───────────────────────────── Mappings ─────────────────────────────

export const MIN_RATIONALE = 10;

export interface MappingSubmissionSource {
  coverage: Coverage;
  rationale: string | null;
  versionStatus: string;
}

/**
 * What stops a draft mapping from going to review. The fields the definition requires, a judged
 * coverage (pending validation is not a judgment), a rationale long enough to be one, and an active
 * framework version. The mapping page shows these and the service refuses on the same list.
 */
export function mappingSubmissionProblems(definition: WorkflowDefinition, m: MappingSubmissionSource): FieldIssue[] {
  const rationale = (m.rationale ?? "").trim();
  const issues: FieldIssue[] = missingRequiredFields(definition, "SUBMIT", { rationale: rationale.length > 0 }).map((f) => ({
    path: f,
    message: f === "rationale" ? "Explain why the control covers the requirement before submitting." : `${f} is required before submitting.`,
  }));
  if (rationale.length > 0 && rationale.length < MIN_RATIONALE) {
    issues.push({ path: "rationale", message: `The rationale needs at least ${MIN_RATIONALE} characters.` });
  }
  if (m.coverage === "PENDING_VALIDATION") issues.push({ path: "coverage", message: "Judge the coverage before submitting." });
  if (m.versionStatus !== "ACTIVE") issues.push({ path: "requirement", message: "The requirement belongs to a version that is not active. Map the current version instead." });
  return issues;
}

/** The judged coverages, strongest first. Pending validation and not applicable are not ranked. */
const COVERAGE_RANK: Partial<Record<Coverage, number>> = { FULL: 4, PARTIAL: 3, SUPPORTING: 2, NONE: 1 };

/**
 * The strongest approved coverage among a requirement's (or a cell's) mappings, or null when none is
 * approved. Null means "not mapped", never "not covered": unmapped is shown as unmapped.
 */
export function strongestCoverage(mappings: readonly { coverage: Coverage; status: string }[]): Coverage | null {
  let best: Coverage | null = null;
  for (const m of mappings) {
    if (m.status !== "APPROVED") continue;
    const rank = COVERAGE_RANK[m.coverage] ?? 0;
    if (best === null || rank > (COVERAGE_RANK[best] ?? 0)) best = m.coverage;
  }
  return best;
}

// ───────────────────────────── Obligation deadlines ─────────────────────────────

export const DUE_SOON_DAYS = 30;

export type DeadlineState = "OVERDUE" | "DUE_SOON" | "SCHEDULED" | "NOT_SCHEDULED" | "ON_EVENT" | "RETENTION";

/**
 * The state of a deadline on a calendar day (UTC). Event-driven deadlines run from an event and
 * retention periods from when a record is made, so neither has a due date of its own. A recurring
 * deadline without a next due date is not scheduled; it is never shown as met.
 */
export function deadlineState(d: { kind: string; nextDueOn: Date | null; retiredAt: Date | null }, today: Date): DeadlineState | null {
  if (d.retiredAt) return null;
  if (d.kind === "EVENT_DRIVEN") return "ON_EVENT";
  if (d.kind === "RETENTION") return "RETENTION";
  if (!d.nextDueOn) return "NOT_SCHEDULED";
  if (d.nextDueOn < today) return "OVERDUE";
  const soon = new Date(today.getTime() + DUE_SOON_DAYS * 86_400_000);
  return d.nextDueOn <= soon ? "DUE_SOON" : "SCHEDULED";
}

/** The same day `months` months later (UTC), clamped to the end of a shorter month. */
export function addMonthsUtc(day: Date, months: number): Date {
  const y = day.getUTCFullYear();
  const m = day.getUTCMonth() + months;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(day.getUTCDate(), last)));
}
