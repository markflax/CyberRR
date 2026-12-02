import { describe, expect, it } from "vitest";
import {
  ENTERPRISE_SCOPE,
  appetiteChanged,
  appetiteDraftProblems,
  appetiteDraftSchema,
  appetiteProposalSchema,
  applyScoringProposal,
  decisionProblem,
  decisionSchema,
  describeScoringChanges,
  nextVersion,
  scoringProposalProblems,
  scoringProposalSchema,
  simulateAppetiteImpact,
  type ScoringProposal,
} from "@/server/domains/methodology/rules";
import { DEFAULT_BANDS, DEFAULT_IMPACT_LEVELS, DEFAULT_LIKELIHOOD_LEVELS, validateDefinition, type ScoringDefinition } from "@/server/domains/scoring/engine";

const active: ScoringDefinition = {
  versionId: "v1",
  modelName: "Qualitative 5x5",
  version: 1,
  calculationRule: "LIKELIHOOD_X_IMPACT",
  impactAggregation: "MAX",
  likelihoodLevels: DEFAULT_LIKELIHOOD_LEVELS,
  impactLevels: DEFAULT_IMPACT_LEVELS,
  bands: DEFAULT_BANDS,
};

function proposal(overrides: Partial<ScoringProposal> = {}): ScoringProposal {
  return {
    likelihoodLevels: DEFAULT_LIKELIHOOD_LEVELS,
    impactLevels: DEFAULT_IMPACT_LEVELS,
    thresholds: { lowMax: 4, moderateMax: 11, highMax: 19 },
    changeSummary: "Keep the defaults with a clearer wording.",
    rationale: "Reviewed against the quarterly residual positions.",
    ...overrides,
  };
}

describe("scoring proposals", () => {
  it("builds four contiguous bands ending at the maximum score from three thresholds", () => {
    const built = applyScoringProposal(active, proposal({ thresholds: { lowMax: 3, moderateMax: 7, highMax: 11 } }));
    expect(built.version).toBe(2);
    expect(built.bands).toEqual([
      { rating: "LOW", minScore: 1, maxScore: 3 },
      { rating: "MODERATE", minScore: 4, maxScore: 7 },
      { rating: "HIGH", minScore: 8, maxScore: 11 },
      { rating: "CRITICAL", minScore: 12, maxScore: 25 },
    ]);
    expect(validateDefinition(built)).toEqual([]);
  });

  it("accepts the defaults unchanged", () => {
    const built = applyScoringProposal(active, proposal());
    expect(scoringProposalProblems(proposal(), built)).toEqual([]);
  });

  it("refuses a band that would cover no score, or a CRITICAL band that would be empty", () => {
    const zeroLow = proposal({ thresholds: { lowMax: 0, moderateMax: 11, highMax: 19 } });
    expect(scoringProposalProblems(zeroLow, applyScoringProposal(active, zeroLow))).toEqual(
      expect.arrayContaining([expect.stringMatching(/LOW band/)]),
    );
    const emptyModerate = proposal({ thresholds: { lowMax: 11, moderateMax: 11, highMax: 19 } });
    expect(scoringProposalProblems(emptyModerate, applyScoringProposal(active, emptyModerate))).toEqual(
      expect.arrayContaining([expect.stringMatching(/MODERATE band/)]),
    );
    const emptyCritical = proposal({ thresholds: { lowMax: 4, moderateMax: 11, highMax: 25 } });
    expect(scoringProposalProblems(emptyCritical, applyScoringProposal(active, emptyCritical))).toEqual(
      expect.arrayContaining([expect.stringMatching(/CRITICAL band/)]),
    );
  });

  it("rejects a proposal with the wrong number of levels, a short rationale, or a missing summary", () => {
    expect(scoringProposalSchema.safeParse(proposal({ likelihoodLevels: DEFAULT_LIKELIHOOD_LEVELS.slice(0, 4) })).success).toBe(false);
    expect(scoringProposalSchema.safeParse(proposal({ rationale: "too short" })).success).toBe(false);
    expect(scoringProposalSchema.safeParse({ ...proposal(), changeSummary: "" }).success).toBe(false);
    expect(scoringProposalSchema.safeParse(proposal()).success).toBe(true);
  });

  it("describes what changes against the version in force, and nothing when nothing changes", () => {
    const edited = proposal({
      likelihoodLevels: DEFAULT_LIKELIHOOD_LEVELS.map((l) => (l.value === 3 ? { ...l, label: "Plausible" } : l)),
      thresholds: { lowMax: 3, moderateMax: 11, highMax: 19 },
    });
    const changes = describeScoringChanges(active, applyScoringProposal(active, edited));
    expect(changes).toEqual([
      'Likelihood 3: label "Possible" → "Plausible"',
      "LOW band: 1–4 → 1–3",
      "MODERATE band: 5–11 → 4–11",
    ]);
    expect(describeScoringChanges(active, applyScoringProposal(active, proposal()))).toEqual([]);
  });

  it("keeps the level values fixed and the version in force untouched", () => {
    const built = applyScoringProposal(active, proposal({ thresholds: { lowMax: 2, moderateMax: 9, highMax: 17 } }));
    expect(built.likelihoodLevels.map((l) => l.value)).toEqual([1, 2, 3, 4, 5]);
    expect(active.bands).toEqual(DEFAULT_BANDS);
  });
});

describe("appetite proposals", () => {
  const draft = {
    scope: ENTERPRISE_SCOPE,
    name: "Enterprise cyber risk appetite",
    statement: "We retain residual risk up to a score of six without further treatment.",
    appetiteMaxScore: 6,
    toleranceMaxScore: 12,
  };

  it("requires tolerance not to sit below appetite", () => {
    expect(appetiteDraftProblems({ appetiteMaxScore: 9, toleranceMaxScore: 14 })).toEqual([]);
    expect(appetiteDraftProblems({ appetiteMaxScore: 9, toleranceMaxScore: 9 })).toEqual([]);
    expect(appetiteDraftProblems({ appetiteMaxScore: 9, toleranceMaxScore: 8 })).toEqual(["Tolerance cannot be below appetite."]);
  });

  it("keeps scores within the matrix and requires a summary and rationale on a proposal", () => {
    expect(appetiteDraftSchema.safeParse({ ...draft, appetiteMaxScore: 26 }).success).toBe(false);
    expect(appetiteDraftSchema.safeParse({ ...draft, toleranceMaxScore: 0 }).success).toBe(false);
    expect(appetiteProposalSchema.safeParse(draft).success).toBe(false);
    expect(
      appetiteProposalSchema.safeParse({ ...draft, changeSummary: "Tighten after the review.", rationale: "Board asked for a tighter enterprise limit." }).success,
    ).toBe(true);
  });

  it("detects a real change, and treats an identical statement as no change", () => {
    const current = { name: draft.name, statement: draft.statement, appetiteMaxScore: 9, toleranceMaxScore: 14 };
    expect(appetiteChanged(current, draft)).toBe(true);
    expect(appetiteChanged({ ...current, appetiteMaxScore: 6, toleranceMaxScore: 12 }, draft)).toBe(false);
    expect(appetiteChanged(null, draft)).toBe(true);
  });
});

describe("decisions", () => {
  it("lets someone other than the proposer decide a pending change", () => {
    expect(decisionProblem({ status: "PENDING_APPROVAL", createdById: "proposer" }, "approver")).toBeNull();
  });

  it("never lets the proposer approve or reject their own change", () => {
    expect(decisionProblem({ status: "PENDING_APPROVAL", createdById: "same" }, "same")).toBe("SELF");
  });

  it("refuses any decision on a change that is no longer pending", () => {
    for (const status of ["ACTIVE", "SUPERSEDED", "REJECTED", "DRAFT"] as const) {
      expect(decisionProblem({ status, createdById: "proposer" }, "approver")).toBe("NOT_PENDING");
    }
  });

  it("accepts only approve or reject, with a rationale", () => {
    expect(decisionSchema.safeParse({ decision: "MAYBE", rationale: "A reasonable rationale." }).success).toBe(false);
    expect(decisionSchema.safeParse({ decision: "APPROVE", rationale: "short" }).success).toBe(false);
    expect(decisionSchema.safeParse({ decision: "REJECT", rationale: "Thresholds do not match the appetite." }).success).toBe(true);
  });

  it("numbers new versions after the highest existing one", () => {
    expect(nextVersion([])).toBe(1);
    expect(nextVersion([1, 3, 2])).toBe(4);
  });
});

describe("appetite impact simulation", () => {
  const enterprise = {
    id: "enterprise-v1",
    name: "Enterprise",
    categoryId: null,
    appetiteMaxScore: 9,
    toleranceMaxScore: 14,
    version: 1,
  };
  const ransomware = {
    id: "ransomware-v1",
    name: "Ransomware",
    categoryId: "cat-ransomware",
    appetiteMaxScore: 4,
    toleranceMaxScore: 8,
    version: 1,
  };
  const risk = (riskNumber: string, categoryId: string, residualScore: number | null) => ({
    id: riskNumber,
    riskNumber,
    title: `Risk ${riskNumber}`,
    categoryId,
    residualScore,
  });

  it("counts only scored risks and reports the ones whose appetite status would move", () => {
    const proposed = { ...enterprise, id: "proposed", appetiteMaxScore: 6, toleranceMaxScore: 12, version: 2 };
    const result = simulateAppetiteImpact({
      risks: [risk("CYB-1", "cat-a", 8), risk("CYB-2", "cat-a", 5), risk("CYB-3", "cat-a", null)],
      inForce: [enterprise],
      proposed,
    });
    expect(result.consideredCount).toBe(2);
    expect(result.wouldChangeCount).toBe(1);
    expect(result.changes).toEqual([
      { riskNumber: "CYB-1", title: "Risk CYB-1", residualScore: 8, from: "WITHIN_APPETITE", to: "OUTSIDE_APPETITE" },
    ]);
  });

  it("does not move a risk that has its own category statement, because that statement takes precedence", () => {
    const proposed = { ...enterprise, id: "proposed", appetiteMaxScore: 3, toleranceMaxScore: 5, version: 2 };
    const result = simulateAppetiteImpact({
      risks: [risk("CYB-1", "cat-ransomware", 6)],
      inForce: [enterprise, ransomware],
      proposed,
    });
    expect(result.wouldChangeCount).toBe(0);
  });

  it("a category proposal affects only risks in that category", () => {
    const proposed = { ...ransomware, id: "proposed", appetiteMaxScore: 9, toleranceMaxScore: 14, version: 2 };
    const result = simulateAppetiteImpact({
      risks: [risk("CYB-1", "cat-ransomware", 6), risk("CYB-2", "cat-other", 6)],
      inForce: [enterprise, ransomware],
      proposed,
    });
    expect(result.changes.map((c) => c.riskNumber)).toEqual(["CYB-1"]);
    expect(result.changes[0]).toMatchObject({ from: "OUTSIDE_APPETITE", to: "WITHIN_APPETITE" });
  });

  it("limits the list it returns but still counts every change", () => {
    const risks = Array.from({ length: 5 }, (_, i) => risk(`CYB-${i}`, "cat-a", 8));
    const result = simulateAppetiteImpact({
      risks,
      inForce: [enterprise],
      proposed: { ...enterprise, id: "proposed", appetiteMaxScore: 6, toleranceMaxScore: 12, version: 2 },
      listLimit: 2,
    });
    expect(result.wouldChangeCount).toBe(5);
    expect(result.changes).toHaveLength(2);
  });
});
