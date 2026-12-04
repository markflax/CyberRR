import type { RiskTrend } from "@/generated/prisma/enums";

/** Residual scores from approved assessments, oldest first. */
export function computeRiskTrend(residualScoresOldestFirst: number[]): RiskTrend {
  const approved = residualScoresOldestFirst.filter((s) => s != null);
  if (approved.length < 2) return "INSUFFICIENT_HISTORY";
  const prev = approved[approved.length - 2]!;
  const latest = approved[approved.length - 1]!;
  if (latest < prev) return "IMPROVING";
  if (latest > prev) return "WORSENING";
  return "STABLE";
}