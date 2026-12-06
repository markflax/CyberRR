import type { Coverage } from "@/lib/frameworks";
import type { EffectivenessState } from "@/generated/prisma/enums";

/**
 * Framework compliance posture for one requirement (G29). Each posture is counted separately on the
 * dashboard: a requirement may appear in several figures at once. Mapping coverage, control testing,
 * evidence and deficiencies are kept apart; nothing here is a compliance percentage.
 */

export const COMPLIANCE_POSTURES = [
  "applicable",
  "notApplicable",
  "mapped",
  "validatedCoverage",
  "effectiveControl",
  "insufficientEvidence",
  "deficiency",
  "notAssessed",
  "gap",
] as const;

export type CompliancePosture = (typeof COMPLIANCE_POSTURES)[number];

export const COMPLIANCE_POSTURE_LABEL: Record<CompliancePosture, string> = {
  applicable: "Applicable requirements",
  notApplicable: "Not applicable",
  mapped: "Mapped requirements",
  validatedCoverage: "Validated coverage",
  effectiveControl: "Effective controls",
  insufficientEvidence: "Insufficient evidence",
  deficiency: "Deficiencies",
  notAssessed: "Not assessed",
  gap: "Compliance gaps",
};

/** Approved mappings that address the requirement (full, partial or supporting). */
export const ADDRESSING_COVERAGES: readonly Coverage[] = ["FULL", "PARTIAL", "SUPPORTING"];

export type MappedControlInput = {
  coverage: Coverage;
  overallEffectiveness: EffectivenessState | "NOT_TESTED";
  evidenceComplete: boolean;
  openDeficiency: boolean;
};

export type RequirementComplianceInput = {
  /** True when the organization recorded that the framework applies; false when excluded; null when undecided. */
  frameworkApplies: boolean | null;
  /** Approved mappings for the requirement. */
  mappedControls: readonly MappedControlInput[];
};

/** Whether an approved mapping is judged to address the requirement. */
export function mappingAddresses(coverage: Coverage): boolean {
  return (ADDRESSING_COVERAGES as readonly string[]).includes(coverage);
}

/**
 * Every compliance posture that applies to a requirement. Postures are independent: a requirement
 * with a mapped control that has an open deficiency is both mapped and deficiency.
 */
export function requirementCompliancePostures(input: RequirementComplianceInput): Set<CompliancePosture> {
  const postures = new Set<CompliancePosture>();
  const addressing = input.mappedControls.filter((m) => mappingAddresses(m.coverage));

  if (input.frameworkApplies === true) postures.add("applicable");
  if (input.frameworkApplies === false) postures.add("notApplicable");
  if (addressing.length > 0) {
    postures.add("mapped");
    postures.add("validatedCoverage");
  }
  if (input.frameworkApplies === true && addressing.length === 0) postures.add("gap");

  for (const m of addressing) {
    if (m.overallEffectiveness === "EFFECTIVE") postures.add("effectiveControl");
    if (!m.evidenceComplete) postures.add("insufficientEvidence");
    if (m.openDeficiency) postures.add("deficiency");
    if (m.overallEffectiveness === "NOT_TESTED") postures.add("notAssessed");
  }

  return postures;
}

/** True when a requirement should appear in a posture filter. */
export function requirementMatchesPosture(input: RequirementComplianceInput, posture: CompliancePosture): boolean {
  return requirementCompliancePostures(input).has(posture);
}