import type { EffectivenessState, TreatmentStrategy } from "@/generated/prisma/enums";
import type { FieldIssue } from "@/server/errors";

/**
 * Submission rules for a risk assessment. Pure, so they are unit-tested exhaustively
 * and shown to the assessor before submission using exactly the logic the server enforces.
 */

export interface AssessmentFacts {
  scenario: string | null;
  inherentLikelihood: number | null;
  inherentLikelihoodRationale: string | null;
  inherentImpactRatingCount: number;
  inherentImpactRationale: string | null;
  inherentScore: number | null;
  /**
   * True for assessments started from G12 on. Only these are checked against reviewed control tests,
   * so a draft started earlier keeps the rules it started under and no past assertion changes.
   */
  controlTestCheck?: boolean;
  controls: {
    controlCode: string;
    designEffectiveness: EffectivenessState;
    operatingEffectiveness: EffectivenessState;
    evidenceReference: string | null;
    /** The evidence library item relied on, when one is selected. Either this or the reference identifies the evidence. */
    evidenceId?: string | null;
    /** The newest reviewed test of the control, when it has one. */
    latestTest?: { testNumber: string; design: EffectivenessState; operating: EffectivenessState } | null;
    /** Why an assertion of Effective stands although the newest reviewed test concluded Ineffective. */
    testOverrideRationale?: string | null;
  }[];
  residualLikelihood: number | null;
  residualImpact: number | null;
  residualScore: number | null;
  residualRationale: string | null;
  overrideRationale: string | null;
  treatmentStrategy: TreatmentStrategy | null;
  treatmentRationale: string | null;
  treatmentAction: string | null;
  treatmentOwnerId: string | null;
  treatmentTargetDate: Date | null;
  targetLikelihood: number | null;
  targetImpact: number | null;
  targetScore: number | null;
  targetRationale: string | null;
  confidence: string | null;
  rationale: string | null;
  nextAssessmentDate: Date | null;
}

const POSITIVE: EffectivenessState[] = ["EFFECTIVE", "PARTIALLY_EFFECTIVE"];
const filled = (s: string | null, min = 1) => !!s && s.trim().length >= min;

/** A control reduces risk only when both its design and its operation are assessed as at least partially effective. */
export function hasRiskReducingControl(controls: AssessmentFacts["controls"]): boolean {
  return controls.some((c) => POSITIVE.includes(c.designEffectiveness) && POSITIVE.includes(c.operatingEffectiveness));
}

/**
 * The aspects ("design", "operation") in which a control is asserted Effective while its newest
 * reviewed test concluded Ineffective (plan section 4.3).
 */
export function testContradictions(c: AssessmentFacts["controls"][number]): ("design" | "operation")[] {
  const t = c.latestTest;
  if (!t) return [];
  const out: ("design" | "operation")[] = [];
  if (c.designEffectiveness === "EFFECTIVE" && t.design === "INEFFECTIVE") out.push("design");
  if (c.operatingEffectiveness === "EFFECTIVE" && t.operating === "INEFFECTIVE") out.push("operation");
  return out;
}

/** Problems preventing submission, each tagged with the wizard step that resolves it. An empty list means ready. */
export function submissionIssues(a: AssessmentFacts, today: Date): FieldIssue[] {
  const issues: FieldIssue[] = [];
  const add = (step: number, message: string) => issues.push({ path: `step${step}`, message });

  if (!filled(a.scenario, 20)) add(1, "Describe the risk scenario being assessed (at least 20 characters).");

  if (a.inherentLikelihood == null) add(4, "Select an inherent likelihood.");
  if (!filled(a.inherentLikelihoodRationale)) add(4, "Document the rationale for the inherent likelihood.");
  if (a.inherentImpactRatingCount === 0) add(5, "Rate at least one impact dimension.");
  if (!filled(a.inherentImpactRationale)) add(5, "Document the rationale for the inherent impact.");

  for (const c of a.controls) {
    const asserted = POSITIVE.includes(c.designEffectiveness) || POSITIVE.includes(c.operatingEffectiveness);
    if (asserted && !filled(c.evidenceReference) && !c.evidenceId) {
      add(7, `Control ${c.controlCode} is asserted as effective or partially effective; identify the supporting evidence (a library item or a reference).`);
    }
    const contradicted = a.controlTestCheck ? testContradictions(c) : [];
    if (contradicted.length > 0 && !filled(c.testOverrideRationale ?? null, 10)) {
      add(
        7,
        `Control ${c.controlCode} is asserted as effective in ${contradicted.join(" and ")}, but its newest reviewed test ${c.latestTest?.testNumber ?? ""} concluded ineffective. Revise the assertion or explain why it stands (at least 10 characters).`,
      );
    }
  }

  if (a.residualLikelihood == null || a.residualImpact == null) add(8, "Select the residual likelihood and impact.");
  if (!filled(a.residualRationale)) add(8, "Document the rationale for the residual assessment.");
  if (a.residualScore != null && a.inherentScore != null) {
    if (a.residualScore > a.inherentScore) {
      add(8, "Residual risk cannot exceed inherent risk. Revisit the inherent assessment if exposure before controls was understated.");
    }
    if (a.residualScore < a.inherentScore && !hasRiskReducingControl(a.controls) && !filled(a.overrideRationale)) {
      add(
        8,
        "Residual risk is rated below inherent risk, but no control is assessed as effective or partially effective in both design and operation. Provide an override rationale or revise the assessment.",
      );
    }
  }

  if (!a.treatmentStrategy) add(10, "Select a treatment strategy.");
  if (!filled(a.treatmentRationale)) add(10, "Document the rationale for the treatment strategy.");
  if (a.treatmentStrategy && a.treatmentStrategy !== "ACCEPT") {
    if (!filled(a.treatmentAction)) add(10, "Describe the planned treatment action.");
    if (!a.treatmentOwnerId) add(10, "Assign a treatment owner.");
    if (!a.treatmentTargetDate) add(10, "Set a target completion date for the treatment.");
    else if (a.treatmentTargetDate <= today) add(10, "The treatment target completion date must be in the future.");

    if (a.targetLikelihood == null || a.targetImpact == null) add(11, "Estimate the target likelihood and impact after treatment.");
    if (!filled(a.targetRationale)) add(11, "Document the basis for the target risk estimate.");
    if (a.targetScore != null && a.residualScore != null && a.targetScore > a.residualScore) {
      add(11, "Target risk cannot exceed current residual risk.");
    }
  }

  if (!a.confidence) add(12, "State your confidence in this assessment.");
  if (!filled(a.rationale, 20)) add(12, "Document the overall assessment rationale (at least 20 characters).");
  if (!a.nextAssessmentDate) add(12, "Set the next assessment date.");
  else if (a.nextAssessmentDate <= today) add(12, "The next assessment date must be in the future.");

  return issues;
}
