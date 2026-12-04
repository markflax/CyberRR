import { describe, expect, it } from "vitest";
import { CONTROL_TABS, CONTROL_TEST_TABS } from "@/app/(app)/controls/tabs";
import { RoleKey, type EffectivenessState } from "@/generated/prisma/enums";
import { recordTabProblems } from "@/lib/record-tabs";
import { can, type RequestContext } from "@/server/authz/authorize";
import { PERMISSIONS } from "@/server/authz/permissions";
import { submissionIssues as assessmentIssues, testContradictions, type AssessmentFacts } from "@/server/domains/assessment/rules";
import { planInputSchema, testReviewSchema } from "@/server/domains/controltest/schemas";
import {
  addInterval,
  dueState,
  EFFECTIVENESS_RULE_VERSION,
  newestPerControl,
  nextTestDue,
  overallEffectiveness,
  reviewerBlocker,
  submissionIssues,
  testerBlocker,
  testFails,
  testPasses,
  testTransitionAllowed,
  type TestFacts,
} from "@/server/domains/controltest/rules";
import { findingCloseBlocker } from "@/server/domains/finding/rules";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const ctx = (roles: RoleKey[]): RequestContext => ({ userId: "u", organizationId: "o", roles, scope: null, name: "U", email: "u@example.test", correlationId: "c" });
const ALL_ROLES = Object.values(RoleKey);
const holders = (p: (typeof PERMISSIONS)[number]) => ALL_ROLES.filter((r) => can(ctx([r]), p)).sort();

describe("effectiveness roll-up (project default rule)", () => {
  it("keeps design and operation separate and takes the worse of the two for the overall result", () => {
    expect(EFFECTIVENESS_RULE_VERSION).toBe("effectiveness-rollup-v1");
    expect(overallEffectiveness("EFFECTIVE", "EFFECTIVE")).toBe("EFFECTIVE");
    expect(overallEffectiveness("EFFECTIVE", "PARTIALLY_EFFECTIVE")).toBe("PARTIALLY_EFFECTIVE");
    expect(overallEffectiveness("INEFFECTIVE", "EFFECTIVE")).toBe("INEFFECTIVE");
    expect(overallEffectiveness("PARTIALLY_EFFECTIVE", "INEFFECTIVE")).toBe("INEFFECTIVE");
  });

  it("never reports an untested aspect as effective: a missing or untested side makes the overall Not tested", () => {
    for (const missing of [null, undefined, "NOT_TESTED", "INSUFFICIENT_EVIDENCE", "NOT_APPLICABLE"] as (EffectivenessState | null | undefined)[]) {
      expect(overallEffectiveness("EFFECTIVE", missing), String(missing)).toBe("NOT_TESTED");
      expect(overallEffectiveness(missing, "EFFECTIVE"), String(missing)).toBe("NOT_TESTED");
    }
  });

  it("fails a test when either conclusion is ineffective or partially effective", () => {
    expect(testFails("EFFECTIVE", "INEFFECTIVE")).toBe(true);
    expect(testFails("PARTIALLY_EFFECTIVE", "NOT_TESTED")).toBe(true);
    expect(testFails("EFFECTIVE", "EFFECTIVE")).toBe(false);
    expect(testFails("EFFECTIVE", "NOT_TESTED")).toBe(false);
  });

  it("passes a test only when every tested aspect is effective and at least one was tested", () => {
    expect(testPasses("EFFECTIVE", "EFFECTIVE")).toBe(true);
    expect(testPasses("NOT_TESTED", "EFFECTIVE")).toBe(true);
    expect(testPasses("NOT_TESTED", "NOT_TESTED")).toBe(false);
    expect(testPasses("EFFECTIVE", "PARTIALLY_EFFECTIVE")).toBe(false);
  });

  it("keeps the newest reviewed result per control from a newest-first list", () => {
    const newest = newestPerControl([
      { controlId: "a", n: 3 },
      { controlId: "b", n: 2 },
      { controlId: "a", n: 1 },
    ]);
    expect(newest.get("a")?.n).toBe(3);
    expect(newest.get("b")?.n).toBe(2);
    expect(newest.size).toBe(2);
  });
});

describe("test due dates", () => {
  it("adds one frequency interval in UTC calendar days and clamps month ends", () => {
    expect(iso(addInterval(day("2026-03-31"), "DAILY"))).toBe("2026-04-01");
    expect(iso(addInterval(day("2026-12-29"), "WEEKLY"))).toBe("2027-01-05");
    expect(iso(addInterval(day("2026-01-31"), "MONTHLY"))).toBe("2026-02-28");
    expect(iso(addInterval(day("2028-01-31"), "MONTHLY"))).toBe("2028-02-29");
    expect(iso(addInterval(day("2026-11-30"), "QUARTERLY"))).toBe("2027-02-28");
    expect(iso(addInterval(day("2026-08-31"), "SEMI_ANNUALLY"))).toBe("2027-02-28");
    expect(iso(addInterval(day("2028-02-29"), "ANNUALLY"))).toBe("2029-02-28");
  });

  it("is due on the plan's first due date until a test is reviewed, then one interval after its period", () => {
    const plan = { frequency: "QUARTERLY" as const, firstDueOn: day("2026-10-01") };
    expect(iso(nextTestDue(plan, null))).toBe("2026-10-01");
    expect(iso(nextTestDue(plan, day("2026-09-30")))).toBe("2026-12-30");
    expect(iso(nextTestDue({ frequency: "CONTINUOUS", firstDueOn: day("2026-10-01") }, day("2026-09-30")))).toBe("2026-10-01");
  });

  it("marks a test overdue after its due day, due soon within 30 days, and scheduled otherwise", () => {
    const today = day("2026-12-03");
    expect(dueState(day("2026-12-02"), today)).toBe("OVERDUE");
    expect(dueState(day("2026-12-03"), today)).toBe("DUE_SOON");
    expect(dueState(day("2027-01-02"), today)).toBe("DUE_SOON");
    expect(dueState(day("2027-01-03"), today)).toBe("SCHEDULED");
  });

  it("refuses a plan that tests neither design nor operation, or a frequency that cannot be scheduled", () => {
    const base = { frequency: "QUARTERLY", procedure: "Reperform the review for a sample.", firstDueOn: "2026-12-31" };
    expect(planInputSchema.safeParse({ ...base, testsDesign: "on" }).success).toBe(true);
    expect(planInputSchema.safeParse({ ...base }).success).toBe(false);
    expect(planInputSchema.safeParse({ ...base, frequency: "CONTINUOUS", testsDesign: "on" }).success).toBe(false);
  });
});

describe("test workflow and independence", () => {
  it("moves a draft to review or cancels it, returns or concludes a submitted test, and freezes reviewed and cancelled tests", () => {
    expect(testTransitionAllowed("DRAFT", "PENDING_REVIEW")).toBe(true);
    expect(testTransitionAllowed("DRAFT", "CANCELLED")).toBe(true);
    expect(testTransitionAllowed("PENDING_REVIEW", "DRAFT")).toBe(true);
    expect(testTransitionAllowed("PENDING_REVIEW", "REVIEWED")).toBe(true);
    expect(testTransitionAllowed("DRAFT", "REVIEWED")).toBe(false);
    expect(testTransitionAllowed("PENDING_REVIEW", "CANCELLED")).toBe(false);
    for (const to of ["DRAFT", "PENDING_REVIEW", "REVIEWED", "CANCELLED"] as const) {
      expect(testTransitionAllowed("REVIEWED", to)).toBe(false);
      expect(testTransitionAllowed("CANCELLED", to)).toBe(false);
    }
  });

  it("never lets the operator test their control, nor the tester or the operator review the test", () => {
    expect(testerBlocker("op", "op")).toMatch(/operator/);
    expect(testerBlocker("t", "op")).toBeNull();
    expect(testerBlocker("t", null)).toBeNull();
    expect(reviewerBlocker("t", { testerId: "t" }, "op")).toMatch(/tester cannot review/);
    expect(reviewerBlocker("op", { testerId: "t" }, "op")).toMatch(/operator/);
    expect(reviewerBlocker("r", { testerId: "t" }, "op")).toBeNull();
  });

  it("asks a reviewer for a retest by default", () => {
    expect(testReviewSchema.parse({ rowVersion: 1, reviewNotes: "Reperformed five samples." }).retestRequired).toBe(true);
    expect(testReviewSchema.parse({ rowVersion: 1, reviewNotes: "Reperformed five samples.", retestRequired: "false" }).retestRequired).toBe(false);
  });
});

describe("test submission rules", () => {
  const facts = (o: Partial<TestFacts> = {}): TestFacts => ({
    actualResult: "All 25 sampled accounts were approved.",
    evidenceReference: "WP-1",
    designConclusion: "EFFECTIVE",
    operatingConclusion: "EFFECTIVE",
    deficiencySeverity: null,
    deficiencyRootCause: null,
    deficiencyImpact: null,
    exceptionsFound: 0,
    sampleSize: 25,
    ...o,
  });
  const paths = (o: Partial<TestFacts>) => submissionIssues(facts(o)).map((i) => i.path);

  it("accepts a complete passing test", () => {
    expect(submissionIssues(facts())).toEqual([]);
  });

  it("requires the actual result, the working papers and a conclusion on at least one aspect", () => {
    expect(paths({ actualResult: " ", evidenceReference: null, designConclusion: "NOT_TESTED", operatingConclusion: "NOT_TESTED" })).toEqual(["actualResult", "evidenceReference", "designConclusion"]);
  });

  it("refuses more exceptions than samples", () => {
    expect(paths({ exceptionsFound: 26 })).toEqual(["exceptionsFound"]);
  });

  it("requires a failing test to document the deficiency's severity, root cause and impact", () => {
    expect(paths({ operatingConclusion: "INEFFECTIVE" })).toEqual(["deficiencySeverity", "deficiencyRootCause", "deficiencyImpact"]);
    expect(paths({ operatingConclusion: "INEFFECTIVE", deficiencySeverity: "HIGH", deficiencyRootCause: "Missed schedule.", deficiencyImpact: "Backups untested." })).toEqual([]);
  });
});

describe("deficiency retest", () => {
  it("keeps a deficiency open while a required retest is pending, whatever its actions", () => {
    expect(findingCloseBlocker("IN_REMEDIATION", ["VALIDATED"], true)).toMatch(/requires a retest/);
    expect(findingCloseBlocker("IN_REMEDIATION", ["VALIDATED"], false)).toBeNull();
    expect(findingCloseBlocker("IN_REMEDIATION", ["VALIDATED"])).toBeNull();
  });
});

describe("assessment check against the newest reviewed test (new drafts only)", () => {
  const today = new Date("2026-12-02T00:00:00Z");
  const future = new Date("2027-06-30T00:00:00Z");
  const control = (o: Partial<AssessmentFacts["controls"][number]> = {}): AssessmentFacts["controls"][number] => ({
    controlCode: "CTL-2026-0001",
    designEffectiveness: "EFFECTIVE",
    operatingEffectiveness: "EFFECTIVE",
    evidenceReference: "Restore test Q3",
    latestTest: { testNumber: "TST-2026-0001", design: "EFFECTIVE", operating: "INEFFECTIVE" },
    ...o,
  });
  const facts = (o: Partial<AssessmentFacts> = {}): AssessmentFacts => ({
    scenario: "Ransomware encrypts the event operations platform.",
    inherentLikelihood: 4,
    inherentLikelihoodRationale: "Sector incidents.",
    inherentImpactRatingCount: 2,
    inherentImpactRationale: "Halts event delivery.",
    inherentScore: 20,
    controls: [control()],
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
    rationale: "Based on exposure data.",
    nextAssessmentDate: future,
    controlTestCheck: true,
    ...o,
  });
  const step7 = (f: AssessmentFacts) => assessmentIssues(f, today).filter((i) => i.path === "step7").map((i) => i.message);

  it("finds where an assertion of effective contradicts an ineffective newest test", () => {
    expect(testContradictions(control())).toEqual(["operation"]);
    expect(testContradictions(control({ latestTest: { testNumber: "T", design: "INEFFECTIVE", operating: "INEFFECTIVE" } }))).toEqual(["design", "operation"]);
    expect(testContradictions(control({ operatingEffectiveness: "PARTIALLY_EFFECTIVE" }))).toEqual([]);
    expect(testContradictions(control({ latestTest: { testNumber: "T", design: "EFFECTIVE", operating: "PARTIALLY_EFFECTIVE" } }))).toEqual([]);
    expect(testContradictions(control({ latestTest: null }))).toEqual([]);
  });

  it("blocks submission of a new draft until the assertion is revised or explained in at least 10 characters", () => {
    expect(step7(facts())).toEqual([expect.stringMatching(/CTL-2026-0001 .* in operation, but its newest reviewed test TST-2026-0001 concluded ineffective/)]);
    expect(step7(facts({ controls: [control({ testOverrideRationale: "Too short" })] }))).toHaveLength(1);
    expect(step7(facts({ controls: [control({ testOverrideRationale: "Fixed and retested by the owner since." })] }))).toEqual([]);
    expect(step7(facts({ controls: [control({ operatingEffectiveness: "INEFFECTIVE" })] }))).toEqual([]);
  });

  it("does not apply to drafts started before the check existed", () => {
    expect(step7(facts({ controlTestCheck: false }))).toEqual([]);
    expect(step7(facts({ controlTestCheck: undefined }))).toEqual([]);
  });
});

describe("control testing permissions", () => {
  it("adds four permissions, 72 in total then 76 since G13 added four Statement of Applicability permissions 79 since G14 added three template permissions 84 since G15 added five assessment permissions and 85 since G16 added finding triage", () => {
    expect(PERMISSIONS.filter((p) => ["control.planTests", "control.test", "control.reviewTest", "control.classifyDeficiency"].includes(p))).toHaveLength(4);
    expect(PERMISSIONS).toHaveLength(85);
  });

  it("lets internal audit and the CISO alone finalize a deficiency classification (decision M3)", () => {
    expect(holders("control.classifyDeficiency")).toEqual(["CISO", "INTERNAL_AUDITOR"]);
  });

  it("gives testing to control testers, assurance and risk leads, and review and planning to the leads only", () => {
    expect(holders("control.test")).toEqual(["CISO", "COMPLIANCE_MANAGER", "CONTROL_TESTER", "CYBER_RISK_MANAGER", "INTERNAL_AUDITOR"]);
    expect(holders("control.reviewTest")).toEqual(["CISO", "COMPLIANCE_MANAGER", "CYBER_RISK_MANAGER", "INTERNAL_AUDITOR"]);
    expect(holders("control.planTests")).toEqual(["CISO", "COMPLIANCE_MANAGER", "CYBER_RISK_MANAGER", "INTERNAL_AUDITOR"]);
  });

  it("gives control owners and external roles no testing permission", () => {
    for (const role of ["CONTROL_OWNER", "EXTERNAL_AUDITOR", "VENDOR_RESPONDENT", "BUSINESS_RISK_OWNER"] as RoleKey[]) {
      for (const p of ["control.planTests", "control.test", "control.reviewTest", "control.classifyDeficiency"] as const) expect(can(ctx([role]), p), `${role} ${p}`).toBe(false);
    }
  });
});

describe("control record tabs", () => {
  it("open on the overview and end with the history", () => {
    expect(recordTabProblems(CONTROL_TABS)).toEqual([]);
    expect(recordTabProblems(CONTROL_TEST_TABS)).toEqual([]);
    expect(CONTROL_TABS.map((t) => t.key)).toEqual(["overview", "relationships", "evidence", "testing", "deficiencies", "history"]);
    expect(CONTROL_TEST_TABS.map((t) => t.key)).toEqual(["overview", "review", "history"]);
  });
});
