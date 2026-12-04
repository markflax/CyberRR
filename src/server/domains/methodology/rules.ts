import { z } from "zod";
import type { ChangeStatus } from "@/generated/prisma/enums";
import { evaluateAppetite, selectStatement, type AppetiteStatementDef } from "@/server/domains/appetite/evaluate";
import { maxScore, validateDefinition, type ScoringDefinition, type ScoringLevelDef } from "@/server/domains/scoring/engine";
import { text } from "@/server/validation";

/**
 * Pure rules for changing the methodology: what may be proposed, how a proposal becomes a
 * scoring definition, who may decide it, and what a proposed appetite statement would change.
 *
 * Nothing here writes. Persisted versions are never edited in place; a change is a new version
 * that is proposed, decided by someone else, and only then takes effect.
 */

export const ENTERPRISE_SCOPE = "ENTERPRISE";

// ───────────────────────────── Scoring ─────────────────────────────

const levelInput = z.object({
  value: z.number().int(),
  label: text(2, 60),
  definition: text(10, 300),
});

/**
 * A scoring change edits level labels and definitions, and the three rating thresholds. The
 * number of levels and their values are fixed for the active model, so the matrix shape never
 * changes under an assessor's feet. The top rating always ends at the maximum score.
 */
export function scoringProposalSchemaForLevels(levelCount: number) {
  return z.object({
    likelihoodLevels: z.array(levelInput).length(levelCount, `${levelCount} likelihood levels are required.`),
    impactLevels: z.array(levelInput).length(levelCount, `${levelCount} impact levels are required.`),
    thresholds: z.object({
      lowMax: z.number().int(),
      moderateMax: z.number().int(),
      highMax: z.number().int(),
    }),
    changeSummary: text(10, 500),
    rationale: text(20, 1000),
  });
}

/** @deprecated use scoringProposalSchemaForLevels; kept for tests that target the default 5×5 model. */
export const scoringProposalSchema = scoringProposalSchemaForLevels(5);

export type ScoringProposal = z.infer<typeof scoringProposalSchema>;

/** Builds the definition the proposal would produce, starting from the version in force. */
export function applyScoringProposal(active: ScoringDefinition, proposal: ScoringProposal): ScoringDefinition {
  const { lowMax, moderateMax, highMax } = proposal.thresholds;
  const top = proposal.likelihoodLevels.length * proposal.impactLevels.length;
  return {
    ...active,
    versionId: "proposed",
    version: active.version + 1,
    likelihoodLevels: proposal.likelihoodLevels.map(toLevel),
    impactLevels: proposal.impactLevels.map(toLevel),
    bands: [
      { rating: "LOW", minScore: 1, maxScore: lowMax },
      { rating: "MODERATE", minScore: lowMax + 1, maxScore: moderateMax },
      { rating: "HIGH", minScore: moderateMax + 1, maxScore: highMax },
      { rating: "CRITICAL", minScore: highMax + 1, maxScore: top },
    ],
  };
}

function toLevel(l: { value: number; label: string; definition: string }): ScoringLevelDef {
  return { value: l.value, label: l.label, definition: l.definition };
}

/** Problems with a proposed definition beyond the field-level schema. An empty list means valid. */
export function scoringProposalProblems(proposal: ScoringProposal, proposed: ScoringDefinition): string[] {
  const problems = validateDefinition(proposed);
  const { lowMax, moderateMax, highMax } = proposal.thresholds;
  const top = maxScore(proposed);
  if (lowMax < 1) problems.push("The LOW band must cover at least one score.");
  if (moderateMax <= lowMax) problems.push("The MODERATE band must cover at least one score.");
  if (highMax <= moderateMax) problems.push("The HIGH band must cover at least one score.");
  if (highMax >= top) problems.push(`The CRITICAL band must cover at least one score; HIGH must end below ${top}.`);
  return problems;
}

/** Plain-language list of what a proposed definition changes against the active one. */
export function describeScoringChanges(active: ScoringDefinition, proposed: ScoringDefinition): string[] {
  const changes: string[] = [];
  const compareLevels = (name: string, before: ScoringLevelDef[], after: ScoringLevelDef[]) => {
    for (const next of after) {
      const prev = before.find((l) => l.value === next.value);
      if (!prev) continue;
      if (prev.label !== next.label) changes.push(`${name} ${next.value}: label "${prev.label}" → "${next.label}"`);
      if (prev.definition !== next.definition) changes.push(`${name} ${next.value} (${next.label}): definition edited`);
    }
  };
  compareLevels("Likelihood", active.likelihoodLevels, proposed.likelihoodLevels);
  compareLevels("Impact", active.impactLevels, proposed.impactLevels);
  for (const rating of ["LOW", "MODERATE", "HIGH", "CRITICAL"] as const) {
    const prev = active.bands.find((b) => b.rating === rating);
    const next = proposed.bands.find((b) => b.rating === rating);
    if (prev && next && (prev.minScore !== next.minScore || prev.maxScore !== next.maxScore)) {
      changes.push(`${rating} band: ${prev.minScore}–${prev.maxScore} → ${next.minScore}–${next.maxScore}`);
    }
  }
  return changes;
}

// ───────────────────────────── Appetite ─────────────────────────────

/** A proposed or existing appetite statement, before it is persisted. `scope` is ENTERPRISE or a category id. */
export const appetiteDraftSchema = z.object({
  scope: text(1, 64),
  name: text(3, 200),
  statement: text(20, 2000),
  appetiteMaxScore: z.number().int().min(1).max(25),
  toleranceMaxScore: z.number().int().min(1).max(25),
});

export const appetiteProposalSchema = appetiteDraftSchema.extend({
  changeSummary: text(10, 500),
  rationale: text(20, 1000),
});

export type AppetiteDraft = z.infer<typeof appetiteDraftSchema>;

/** Problems a draft has beyond field shape. Tolerance can never sit below appetite. */
export function appetiteDraftProblems(draft: Pick<AppetiteDraft, "appetiteMaxScore" | "toleranceMaxScore">): string[] {
  if (draft.toleranceMaxScore < draft.appetiteMaxScore) return ["Tolerance cannot be below appetite."];
  return [];
}

/** Whether a proposal differs from the statement it would replace. */
export function appetiteChanged(
  current: Omit<AppetiteDraft, "scope"> | null,
  proposed: Omit<AppetiteDraft, "scope">,
): boolean {
  if (!current) return true;
  return (
    current.name !== proposed.name ||
    current.statement !== proposed.statement ||
    current.appetiteMaxScore !== proposed.appetiteMaxScore ||
    current.toleranceMaxScore !== proposed.toleranceMaxScore
  );
}

export interface PreviewRisk {
  id: string;
  riskNumber: string;
  title: string;
  categoryId: string;
  residualScore: number | null;
}

export interface AppetiteImpactChange {
  riskNumber: string;
  title: string;
  residualScore: number;
  from: string;
  to: string;
}

export interface AppetiteImpact {
  /** Scored, open risks the caller could see and that the proposal's scope could affect. */
  consideredCount: number;
  wouldChangeCount: number;
  changes: AppetiteImpactChange[];
}

/**
 * Simulated effect of putting a statement in force now. Each scored risk's appetite status is
 * evaluated under the statements currently in force and again with the proposal in place of the
 * statement it would replace. Nothing is persisted, and approved positions keep the status they
 * were recorded with until they are reassessed.
 */
export function simulateAppetiteImpact(input: {
  risks: PreviewRisk[];
  inForce: AppetiteStatementDef[];
  proposed: AppetiteStatementDef;
  listLimit?: number;
}): AppetiteImpact {
  const proposedCategory = input.proposed.categoryId ?? null;
  const withProposal = [
    ...input.inForce.filter((s) => (s.categoryId ?? null) !== proposedCategory),
    input.proposed,
  ];
  const changes: AppetiteImpactChange[] = [];
  let consideredCount = 0;
  let wouldChangeCount = 0;
  for (const risk of input.risks) {
    if (risk.residualScore == null) continue;
    consideredCount += 1;
    const before = evaluateAppetite(risk.residualScore, selectStatement(input.inForce, risk.categoryId));
    const after = evaluateAppetite(risk.residualScore, selectStatement(withProposal, risk.categoryId));
    if (before.status === after.status) continue;
    wouldChangeCount += 1;
    if (changes.length < (input.listLimit ?? 25)) {
      changes.push({ riskNumber: risk.riskNumber, title: risk.title, residualScore: risk.residualScore, from: before.status, to: after.status });
    }
  }
  return { consideredCount, wouldChangeCount, changes };
}

// ───────────────────────────── Decisions ─────────────────────────────

export const decisionSchema = z.object({
  decision: z.enum(["APPROVE", "REJECT"]),
  rationale: text(20, 1000),
});

export type DecisionInput = z.infer<typeof decisionSchema>;

/**
 * Whether a proposal can be decided by this person. Only a pending proposal can be decided, and
 * the person who proposed it can never approve or reject it.
 */
export function decisionProblem(
  change: { status: ChangeStatus; createdById: string | null },
  userId: string,
): "NOT_PENDING" | "SELF" | null {
  if (change.status !== "PENDING_APPROVAL") return "NOT_PENDING";
  if (change.createdById !== null && change.createdById === userId) return "SELF";
  return null;
}

/** The next version number after the ones already recorded. */
export function nextVersion(existing: number[]): number {
  return existing.length === 0 ? 1 : Math.max(...existing) + 1;
}
