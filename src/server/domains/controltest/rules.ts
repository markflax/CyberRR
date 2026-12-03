import type { ControlFrequency, ControlTestStatus, EffectivenessState } from "@/generated/prisma/enums";
import type { FieldIssue } from "@/server/errors";

/**
 * Control testing rules (G12, plan sections 4.3 and 5.6). Pure, so they are unit tested.
 *
 * - Design and operating results are kept separately. The overall result is a project default
 *   rule, versioned as `EFFECTIVENESS_RULE_VERSION`: the worse of the two, and Not tested when
 *   either is missing or not tested. It is never merged into one compliance figure.
 * - A test fails when either conclusion is Ineffective or Partially effective.
 * - The next test is due one frequency interval after the end of the period of the newest reviewed
 *   test under the plan, or on the plan's first due date before there is one.
 */

export const EFFECTIVENESS_RULE_VERSION = "effectiveness-rollup-v1";

export const CONCLUSIONS = ["EFFECTIVE", "PARTIALLY_EFFECTIVE", "INEFFECTIVE", "NOT_TESTED"] as const satisfies readonly EffectivenessState[];
export type Conclusion = (typeof CONCLUSIONS)[number];

export const SCHEDULABLE_FREQUENCIES = ["DAILY", "WEEKLY", "MONTHLY", "QUARTERLY", "SEMI_ANNUALLY", "ANNUALLY"] as const satisfies readonly ControlFrequency[];
export type SchedulableFrequency = (typeof SCHEDULABLE_FREQUENCIES)[number];

const RANK: Partial<Record<EffectivenessState, number>> = { EFFECTIVE: 0, PARTIALLY_EFFECTIVE: 1, INEFFECTIVE: 2 };
const FAILING: readonly EffectivenessState[] = ["INEFFECTIVE", "PARTIALLY_EFFECTIVE"];

/** The overall effectiveness of a control from its design and operating results (project default rule). */
export function overallEffectiveness(design: EffectivenessState | null | undefined, operating: EffectivenessState | null | undefined): EffectivenessState {
  const d = design ? RANK[design] : undefined;
  const o = operating ? RANK[operating] : undefined;
  if (d === undefined || o === undefined) return "NOT_TESTED";
  const worst = Math.max(d, o);
  return worst === 2 ? "INEFFECTIVE" : worst === 1 ? "PARTIALLY_EFFECTIVE" : "EFFECTIVE";
}

/** A test fails, and creates a control deficiency when reviewed, if either conclusion is not effective. */
export function testFails(design: EffectivenessState, operating: EffectivenessState): boolean {
  return FAILING.includes(design) || FAILING.includes(operating);
}

/** A test passes, and satisfies a pending retest, when every tested aspect is effective. */
export function testPasses(design: EffectivenessState, operating: EffectivenessState): boolean {
  const tested = [design, operating].filter((c) => c !== "NOT_TESTED");
  return tested.length > 0 && tested.every((c) => c === "EFFECTIVE");
}

const MONTHS: Partial<Record<SchedulableFrequency, number>> = { MONTHLY: 1, QUARTERLY: 3, SEMI_ANNUALLY: 6, ANNUALLY: 12 };

/** A calendar day plus one frequency interval, in UTC. Month ends clamp (31 January + 1 month is 28 or 29 February). */
export function addInterval(day: Date, frequency: SchedulableFrequency): Date {
  const y = day.getUTCFullYear();
  const m = day.getUTCMonth();
  const d = day.getUTCDate();
  if (frequency === "DAILY") return new Date(Date.UTC(y, m, d + 1));
  if (frequency === "WEEKLY") return new Date(Date.UTC(y, m, d + 7));
  const months = MONTHS[frequency] ?? 12;
  const lastDay = new Date(Date.UTC(y, m + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m + months, Math.min(d, lastDay)));
}

export function isSchedulable(frequency: ControlFrequency): frequency is SchedulableFrequency {
  return (SCHEDULABLE_FREQUENCIES as readonly ControlFrequency[]).includes(frequency);
}

/** When the next test under a plan is due. */
export function nextTestDue(plan: { frequency: ControlFrequency; firstDueOn: Date }, newestReviewedPeriodEnd: Date | null): Date {
  if (!newestReviewedPeriodEnd || !isSchedulable(plan.frequency)) return plan.firstDueOn;
  return addInterval(newestReviewedPeriodEnd, plan.frequency);
}

export const DUE_SOON_DAYS = 30;
export type DueState = "OVERDUE" | "DUE_SOON" | "SCHEDULED";

export function dueState(due: Date, today: Date): DueState {
  if (due < today) return "OVERDUE";
  const soon = new Date(today);
  soon.setUTCDate(soon.getUTCDate() + DUE_SOON_DAYS);
  return due <= soon ? "DUE_SOON" : "SCHEDULED";
}

export const TEST_TRANSITIONS: Readonly<Record<ControlTestStatus, readonly ControlTestStatus[]>> = {
  DRAFT: ["PENDING_REVIEW", "CANCELLED"],
  PENDING_REVIEW: ["DRAFT", "REVIEWED"],
  REVIEWED: [],
  CANCELLED: [],
};

export function testTransitionAllowed(from: ControlTestStatus, to: ControlTestStatus): boolean {
  return TEST_TRANSITIONS[from].includes(to);
}

/** Why the person cannot test this control, or null. The control's operator never tests it. */
export function testerBlocker(testerId: string, operatorId: string | null): string | null {
  return operatorId === testerId ? "The operator of a control cannot test it. Ask an independent tester." : null;
}

/** Why the person cannot review this test, or null. The reviewer is neither the tester nor the control's operator. */
export function reviewerBlocker(reviewerId: string, test: { testerId: string }, operatorId: string | null): string | null {
  if (reviewerId === test.testerId) return "The tester cannot review their own test. An independent reviewer concludes it.";
  if (operatorId === reviewerId) return "The operator of a control cannot review its test.";
  return null;
}

export interface TestFacts {
  actualResult: string | null;
  evidenceReference: string | null;
  designConclusion: EffectivenessState;
  operatingConclusion: EffectivenessState;
  deficiencySeverity: string | null;
  deficiencyRootCause: string | null;
  deficiencyImpact: string | null;
  exceptionsFound: number | null;
  sampleSize: number | null;
}

const filled = (s: string | null) => !!s && s.trim().length > 0;

/** What must be completed before a test can be submitted for review. The same rule is enforced by check constraints. */
export function submissionIssues(t: TestFacts): FieldIssue[] {
  const issues: FieldIssue[] = [];
  if (!filled(t.actualResult)) issues.push({ path: "actualResult", message: "Record the actual result." });
  if (!filled(t.evidenceReference)) issues.push({ path: "evidenceReference", message: "Reference the working papers or evidence." });
  if (t.designConclusion === "NOT_TESTED" && t.operatingConclusion === "NOT_TESTED") {
    issues.push({ path: "designConclusion", message: "Conclude on design, operation or both." });
  }
  if (t.exceptionsFound != null && t.sampleSize != null && t.exceptionsFound > t.sampleSize) {
    issues.push({ path: "exceptionsFound", message: "Exceptions found cannot exceed the sample size." });
  }
  if (testFails(t.designConclusion, t.operatingConclusion)) {
    if (!t.deficiencySeverity) issues.push({ path: "deficiencySeverity", message: "Rate the severity of the deficiency." });
    if (!filled(t.deficiencyRootCause)) issues.push({ path: "deficiencyRootCause", message: "Describe the root cause of the deficiency." });
    if (!filled(t.deficiencyImpact)) issues.push({ path: "deficiencyImpact", message: "Describe the impact of the deficiency." });
  }
  return issues;
}

/** The newest reviewed result per control, from results ordered newest first. */
export function newestPerControl<T extends { controlId: string }>(resultsNewestFirst: readonly T[]): Map<string, T> {
  const out = new Map<string, T>();
  for (const r of resultsNewestFirst) if (!out.has(r.controlId)) out.set(r.controlId, r);
  return out;
}
