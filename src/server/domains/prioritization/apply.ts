import type { AppetiteStatus, AssessmentFactorKind, Confidence, RiskRating } from "@/generated/prisma/enums";
import type { Db, Tx } from "@/server/db";
import { maxScore, type ScoringDefinition } from "@/server/domains/scoring/engine";
import { computeTreatmentPriority, parsePrioritizationWeights, type PrioritizationResult } from "./engine";

export async function riskHasCrownJewelExposure(db: Db | Tx, organizationId: string, riskId: string): Promise<boolean> {
  const [assets, processes] = await Promise.all([
    db.riskAsset.count({ where: { riskId, organizationId, asset: { crownJewel: true } } }),
    db.riskProcess.count({ where: { riskId, organizationId, process: { crownJewel: true } } }),
  ]);
  return assets + processes > 0;
}

export function factorMapFromRows(rows: { kind: AssessmentFactorKind; level: number }[]): Partial<Record<AssessmentFactorKind, number>> {
  return Object.fromEntries(rows.map((r) => [r.kind, r.level])) as Partial<Record<AssessmentFactorKind, number>>;
}

export function computePriorityFromAssessment(
  definition: ScoringDefinition,
  weightsJson: unknown,
  input: {
    residualScore: number | null;
    residualRating: RiskRating | null;
    appetiteStatus: AppetiteStatus;
    crownJewelExposure: boolean;
    factorRatings: Partial<Record<AssessmentFactorKind, number>>;
    confidence: Confidence | null;
  },
): PrioritizationResult {
  const weights = parsePrioritizationWeights(weightsJson);
  return computeTreatmentPriority(
    {
      residualScore: input.residualScore,
      residualRating: input.residualRating,
      maxScore: maxScore(definition),
      appetiteStatus: input.appetiteStatus,
      crownJewelExposure: input.crownJewelExposure,
      factorRatings: input.factorRatings,
      confidence: input.confidence,
    },
    weights,
  );
}