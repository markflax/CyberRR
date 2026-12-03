import { describe, expect, it } from "vitest";
import { evaluateAppetite, selectStatement, type AppetiteStatementDef } from "@/server/domains/appetite/evaluate";
import { hasRiskReducingControl, submissionIssues, type AssessmentFacts } from "@/server/domains/assessment/rules";
import { buildRiskStatement } from "@/server/domains/risk/schemas";
import { LIFECYCLE_ORDER, allowedTransitions, canTransition, transitionBlocker } from "@/server/domains/workflow/lifecycle";

const enterprise: AppetiteStatementDef = { id: "e", name: "Enterprise", categoryId: null, appetiteMaxScore: 9, toleranceMaxScore: 14, version: 1 };
const ransomware: AppetiteStatementDef = { id: "r", name: "Ransomware", categoryId: "cat-r", appetiteMaxScore: 4, toleranceMaxScore: 8, version: 1 };

describe("risk appetite", () => {
  it.each([
    [9, "WITHIN_APPETITE"],
    [10, "OUTSIDE_APPETITE"],
    [14, "OUTSIDE_APPETITE"],
    [15, "OUTSIDE_TOLERANCE"],
    [25, "OUTSIDE_TOLERANCE"],
  ])("residual %i is %s under the enterprise statement", (score, status) => {
    expect(evaluateAppetite(score, enterprise).status).toBe(status);
  });

  it("does not evaluate an unassessed risk, and says it is not low risk", () => {
    const result = evaluateAppetite(null, enterprise);
    expect(result.status).toBe("NOT_EVALUATED");
    expect(result.explanation).toMatch(/not a statement of low risk/);
  });

  it("does not evaluate when no statement applies", () => {
    expect(evaluateAppetite(12, null).status).toBe("NOT_EVALUATED");
  });

  it("gives a category statement precedence over the enterprise statement", () => {
    expect(selectStatement([enterprise, ransomware], "cat-r")?.id).toBe("r");
    expect(selectStatement([enterprise, ransomware], "cat-other")?.id).toBe("e");
    expect(evaluateAppetite(9, selectStatement([enterprise, ransomware], "cat-r")).status).toBe("OUTSIDE_TOLERANCE");
  });

  it("uses the newest version when several statements share a scope", () => {
    const v2 = { ...enterprise, id: "e2", version: 2, appetiteMaxScore: 6 };
    expect(selectStatement([enterprise, v2], "x")?.id).toBe("e2");
  });
});

describe("risk lifecycle", () => {
  it("follows the default path from Draft to Closed", () => {
    const path = ["DRAFT", "IDENTIFIED", "TRIAGE", "ASSESSMENT", "REVIEW", "TREATMENT_PLANNING", "APPROVAL", "TREATMENT_IN_PROGRESS", "VALIDATION", "MONITORING", "CLOSED"] as const;
    for (let i = 0; i < path.length - 1; i++) expect(canTransition(path[i]!, path[i + 1]!)).toBe(true);
  });

  it("does not allow skipping assessment and approval", () => {
    expect(canTransition("DRAFT", "MONITORING")).toBe(false);
    expect(canTransition("IDENTIFIED", "APPROVAL")).toBe(false);
    expect(canTransition("ASSESSMENT", "TREATMENT_IN_PROGRESS")).toBe(false);
    expect(canTransition("ASSESSMENT", "CLOSED")).toBe(false);
  });

  it("supports return, reassessment and reopening branches", () => {
    expect(canTransition("APPROVAL", "ASSESSMENT")).toBe(true);
    expect(canTransition("MONITORING", "ASSESSMENT")).toBe(true);
    expect(canTransition("CLOSED", "ASSESSMENT")).toBe(true);
  });

  it("requires an owner to leave Draft", () => {
    expect(transitionBlocker("DRAFT", "IDENTIFIED", { hasOwner: false })).toMatch(/owner/);
    expect(transitionBlocker("DRAFT", "IDENTIFIED", { hasOwner: true })).toBeNull();
  });

  it("defines transitions for every state", () => {
    for (const s of LIFECYCLE_ORDER) expect(allowedTransitions(s).length).toBeGreaterThan(0);
  });
});

describe("risk statement", () => {
  it("uses the standardized wording and trims trailing punctuation", () => {
    expect(
      buildRiskStatement({
        threatOrCondition: "weak MFA enforcement. ",
        riskEvent: "an administrator account is compromised",
        affectedAssetOrProcess: "corporate identity services",
        businessConsequence: "enterprise-wide outage.",
      }),
    ).toBe(
      "Due to weak MFA enforcement, there is a risk that an administrator account is compromised may occur, affecting corporate identity services, resulting in enterprise-wide outage.",
    );
  });
});

const today = new Date("2026-12-02T00:00:00Z");
const future = new Date("2027-06-30T00:00:00Z");

function facts(overrides: Partial<AssessmentFacts> = {}): AssessmentFacts {
  return {
    scenario: "Ransomware encrypts the event operations platform through exposed remote access.",
    inherentLikelihood: 4,
    inherentLikelihoodRationale: "Sector incidents.",
    inherentImpactRatingCount: 2,
    inherentImpactRationale: "Halts event delivery.",
    inherentScore: 20,
    controls: [{ controlCode: "CTL-1", designEffectiveness: "EFFECTIVE", operatingEffectiveness: "PARTIALLY_EFFECTIVE", evidenceReference: "Restore test Q3" }],
    residualLikelihood: 3,
    residualImpact: 4,
    residualScore: 12,
    residualRationale: "Backups reduce impact.",
    overrideRationale: null,
    treatmentStrategy: "MITIGATE",
    treatmentRationale: "Above appetite.",
    treatmentAction: "Retire gateways.",
    treatmentOwnerId: "u1",
    treatmentTargetDate: future,
    targetLikelihood: 2,
    targetImpact: 4,
    targetScore: 8,
    targetRationale: "Entry path removed.",
    confidence: "MEDIUM",
    rationale: "Based on exposure data and restore test evidence.",
    nextAssessmentDate: future,
    ...overrides,
  };
}

const messages = (f: AssessmentFacts) => submissionIssues(f, today).map((i) => `${i.path}: ${i.message}`).join("\n");

describe("assessment submission rules", () => {
  it("accepts a complete assessment", () => {
    expect(submissionIssues(facts(), today)).toEqual([]);
  });

  it("requires a documented rationale", () => {
    expect(messages(facts({ rationale: null }))).toMatch(/step12: Document the overall assessment rationale/);
    expect(messages(facts({ residualRationale: " " }))).toMatch(/step8: Document the rationale for the residual/);
  });

  it("requires evidence for every control asserted as effective", () => {
    const f = facts({ controls: [{ controlCode: "CTL-9", designEffectiveness: "EFFECTIVE", operatingEffectiveness: "NOT_TESTED", evidenceReference: null }] });
    expect(messages(f)).toMatch(/step7: Control CTL-9 .* identify the supporting evidence/);
  });

  it("accepts a library evidence item in place of a reference for an asserted control", () => {
    const f = facts({ controls: [{ controlCode: "CTL-9", designEffectiveness: "EFFECTIVE", operatingEffectiveness: "EFFECTIVE", evidenceReference: null, evidenceId: "evidence-1" }] });
    expect(submissionIssues(f, today)).toEqual([]);
    const blank = facts({ controls: [{ controlCode: "CTL-9", designEffectiveness: "EFFECTIVE", operatingEffectiveness: "EFFECTIVE", evidenceReference: "  ", evidenceId: null }] });
    expect(messages(blank)).toMatch(/step7: Control CTL-9 .* \(a library item or a reference\)/);
  });

  it("does not require evidence for a control that is not asserted as effective", () => {
    const f = facts({
      controls: [{ controlCode: "CTL-9", designEffectiveness: "NOT_TESTED", operatingEffectiveness: "INSUFFICIENT_EVIDENCE", evidenceReference: null }],
      overrideRationale: "Exposure reduced by decommissioning the affected system last quarter.",
    });
    expect(submissionIssues(f, today)).toEqual([]);
  });

  it("does not let residual fall below inherent without an effective control or an override rationale", () => {
    const untested = [{ controlCode: "CTL-1", designEffectiveness: "NOT_TESTED" as const, operatingEffectiveness: "NOT_TESTED" as const, evidenceReference: null }];
    expect(messages(facts({ controls: untested }))).toMatch(/step8: Residual risk is rated below inherent/);
    expect(messages(facts({ controls: [] }))).toMatch(/step8: Residual risk is rated below inherent/);
    expect(submissionIssues(facts({ controls: [], overrideRationale: "Asset decommissioned." }), today)).toEqual([]);
  });

  it("does not count a control that is effective in design only", () => {
    expect(hasRiskReducingControl([{ controlCode: "c", designEffectiveness: "EFFECTIVE", operatingEffectiveness: "INEFFECTIVE", evidenceReference: "x" }])).toBe(false);
    expect(hasRiskReducingControl([{ controlCode: "c", designEffectiveness: "PARTIALLY_EFFECTIVE", operatingEffectiveness: "EFFECTIVE", evidenceReference: "x" }])).toBe(true);
  });

  it("rejects residual above inherent and target above residual", () => {
    expect(messages(facts({ residualScore: 25 }))).toMatch(/Residual risk cannot exceed inherent/);
    expect(messages(facts({ targetScore: 16 }))).toMatch(/Target risk cannot exceed current residual/);
  });

  it("requires an owner and a future date for treatments", () => {
    expect(messages(facts({ treatmentOwnerId: null }))).toMatch(/step10: Assign a treatment owner/);
    expect(messages(facts({ treatmentTargetDate: null }))).toMatch(/step10: Set a target completion date/);
    expect(messages(facts({ treatmentTargetDate: today }))).toMatch(/must be in the future/);
  });

  it("does not require a treatment plan or target when the strategy is Accept", () => {
    const f = facts({ treatmentStrategy: "ACCEPT", treatmentAction: null, treatmentOwnerId: null, treatmentTargetDate: null, targetLikelihood: null, targetImpact: null, targetScore: null, targetRationale: null });
    expect(submissionIssues(f, today)).toEqual([]);
  });

  it("reports every missing element of an empty draft", () => {
    const empty = facts({
      scenario: null, inherentLikelihood: null, inherentLikelihoodRationale: null, inherentImpactRatingCount: 0, inherentImpactRationale: null, inherentScore: null,
      controls: [], residualLikelihood: null, residualImpact: null, residualScore: null, residualRationale: null,
      treatmentStrategy: null, treatmentRationale: null, confidence: null, rationale: null, nextAssessmentDate: null,
    });
    const steps = new Set(submissionIssues(empty, today).map((i) => i.path));
    expect([...steps].sort()).toEqual(["step1", "step10", "step12", "step4", "step5", "step8"]);
  });
});
