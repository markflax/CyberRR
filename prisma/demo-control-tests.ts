/**
 * DEMONSTRATION CONTROL TESTING (G12). Fictional, labelled as demo.
 *
 * Recorded through the domain services as the personas: internal audit keeps the test plans, the
 * IT controls tester performs the tests, and internal audit or the compliance manager, who
 * neither performed the test nor operates the control, concludes the review. One control passes
 * its quarterly test, one fails on operation (recording a deficiency finding and a remediation
 * action owned by the control owner), one test waits for review, and one plan is overdue with
 * no test yet.
 */
import type { Db } from "@/server/db";
import type { RequestContext } from "@/server/authz/authorize";
import { createControlTest, createTestPlan, reviewControlTest, submitControlTest } from "@/server/domains/controltest/service";
import { isoDay } from "@/server/validation";

export async function seedDemoControlTests(db: Db, as: (key: string) => RequestContext, refs: { controls: Map<string, string> }) {
  const now = new Date();
  const day = (offset: number) => isoDay(new Date(now.getTime() + offset * 86_400_000));
  const org = as("olivia").organizationId;
  const control = async (key: string) => {
    const id = refs.controls.get(key);
    const c = id ? await db.control.findFirst({ where: { id, organizationId: org }, select: { id: true, controlCode: true } }) : null;
    if (!c) throw new Error(`demo control ${key} not found`);
    return c;
  };
  const rowVersion = async (testId: string) => (await db.controlTest.findUniqueOrThrow({ where: { id: testId }, select: { rowVersion: true } })).rowVersion;
  const counts = { plans: 0, tests: 0, reviewed: 0, deficiencies: 0 };
  const tester = as("noor");

  const plan = (c: { id: string }, input: { frequency: string; procedure: string; population?: string; samplingMethod?: string; sampleSize?: number; firstDueOn: string }) =>
    createTestPlan(as("olivia"), c.id, { ...input, testsDesign: true, testsOperating: true, testerId: tester.userId }).then(() => (counts.plans += 1));

  const access = await control("C10");
  await plan(access, {
    frequency: "QUARTERLY",
    procedure: "Inspect the signed quarterly access review for each in-scope system and reperform it for a sample of accounts (demo).",
    population: "Accounts in the finance, HR and ticketing systems at quarter end (demo).",
    samplingMethod: "Random selection (demo)",
    sampleSize: 25,
    firstDueOn: day(-95),
  });
  const passing = await createControlTest(tester, {
    controlCode: access.controlCode,
    periodStart: day(-120),
    periodEnd: day(-30),
    procedurePerformed: "Obtained the signed reviews for the quarter and reperformed the review for 25 sampled accounts (demo).",
    populationDescription: "1,240 accounts across the three systems (demo).",
    sampleSize: 25,
    sampleSelection: "Random, seeded from the review export (demo).",
    exceptionsFound: 0,
    expectedResult: "Every sampled account is approved by its manager or removed (demo).",
    actualResult: "All 25 accounts were approved or removed as recorded (demo).",
    designConclusion: "EFFECTIVE",
    operatingConclusion: "EFFECTIVE",
    evidenceReference: "Working papers WP-ACC-Q3 (demo)",
  });
  await submitControlTest(tester, passing.id, { rowVersion: await rowVersion(passing.id) });
  await reviewControlTest(as("olivia"), passing.id, { rowVersion: await rowVersion(passing.id), reviewNotes: "Working papers support the conclusion; sample reperformed for five accounts (demo)." });
  counts.tests += 1;
  counts.reviewed += 1;

  const backups = await control("C3");
  await plan(backups, {
    frequency: "QUARTERLY",
    procedure: "Select restore tests performed in the period and confirm each restored data within the recovery time objective (demo).",
    firstDueOn: day(-80),
  });
  const failing = await createControlTest(tester, {
    controlCode: backups.controlCode,
    periodStart: day(-110),
    periodEnd: day(-20),
    procedurePerformed: "Inspected the restore test log and the ticket for each scheduled restore test in the quarter (demo).",
    populationDescription: "Six scheduled restore tests (demo).",
    sampleSize: 6,
    exceptionsFound: 2,
    expectedResult: "Every scheduled restore test is performed and completes within four hours (demo).",
    actualResult: "Two of six scheduled restore tests were not performed; no ticket records why (demo).",
    designConclusion: "EFFECTIVE",
    operatingConclusion: "INEFFECTIVE",
    evidenceReference: "Working papers WP-BKP-Q3 (demo)",
    deficiencySeverity: "HIGH",
    deficiencyRootCause: "Restore tests are scheduled by hand and were missed during a staff change (demo).",
    deficiencyImpact: "Backups for two systems may not restore when needed (demo).",
    proposedClassification: "SIGNIFICANT_DEFICIENCY",
  });
  await submitControlTest(tester, failing.id, { rowVersion: await rowVersion(failing.id) });
  await reviewControlTest(as("andre"), failing.id, {
    rowVersion: await rowVersion(failing.id),
    reviewNotes: "Agree with the tester: the control is designed well but did not operate in the period (demo).",
    remediationTitle: "Automate the restore test schedule and perform the two missed tests (demo)",
    remediationOwnerId: as("lucia").userId,
    remediationDueDate: day(30),
  });
  counts.tests += 1;
  counts.reviewed += 1;
  counts.deficiencies += 1;

  const vulnerabilities = await control("C6");
  const pending = await createControlTest(tester, {
    controlCode: vulnerabilities.controlCode,
    periodStart: day(-60),
    periodEnd: day(-5),
    procedurePerformed: "Compared the vulnerability ageing report with the agreed patch timelines for a sample of critical findings (demo).",
    sampleSize: 15,
    exceptionsFound: 0,
    expectedResult: "Critical vulnerabilities are patched within 14 days (demo).",
    actualResult: "All 15 sampled critical vulnerabilities were patched within 14 days (demo).",
    designConclusion: "EFFECTIVE",
    operatingConclusion: "EFFECTIVE",
    evidenceReference: "Working papers WP-VUL-M2 (demo)",
  });
  await submitControlTest(tester, pending.id, { rowVersion: await rowVersion(pending.id) });
  counts.tests += 1;

  await plan(await control("C8"), {
    frequency: "QUARTERLY",
    procedure: "Reconcile training completion with the HR roster and inspect the phishing simulation results (demo).",
    firstDueOn: day(-20),
  });

  return counts;
}
