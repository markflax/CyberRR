import { z } from "zod";
import { DEFAULT_PRIORITIZATION_WEIGHTS, parsePrioritizationWeights, validatePrioritizationWeights } from "@/server/domains/prioritization/engine";
import { text } from "@/server/validation";
import { decisionSchema, nextVersion } from "@/server/domains/methodology/rules";

export { decisionSchema, nextVersion };

export const scoringModelSelectionSchema = z.object({
  scoringModelId: z.string().min(1).max(64),
  changeSummary: text(10, 500),
  rationale: text(20, 1000),
});

export const prioritizationProposalSchema = z.object({
  weights: z.record(z.string(), z.number()),
  changeSummary: text(10, 500),
  rationale: text(20, 1000),
});

export const findingDefaultProposalSchema = z.object({
  defaultSeverity: z.enum(["LOW", "MODERATE", "HIGH", "CRITICAL"]),
  changeSummary: text(10, 500),
  rationale: text(20, 1000),
});

export function normalizedPrioritizationWeights(raw: Record<string, number>) {
  const merged = parsePrioritizationWeights({ ...DEFAULT_PRIORITIZATION_WEIGHTS, ...raw });
  return { merged, problems: validatePrioritizationWeights(merged) };
}

export function prioritizationChanged(before: Record<string, number>, after: Record<string, number>): boolean {
  return JSON.stringify(before) !== JSON.stringify(after);
}