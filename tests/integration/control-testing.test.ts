import { Client } from "pg";
import { beforeAll, describe, expect, it } from "vitest";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { saveAssessmentDraft, startAssessment, submitAssessment } from "@/server/domains/assessment/service";
import { addControlCompensation, createControl } from "@/server/domains/control/service";
import {
  cancelControlTest,
  createControlTest,
  createTestPlan,
  exportControlTests,
  getControlTestDetail,
  getControlTesting,
  getTestingOverview,
  listControlTests,
  listMyControlTests,
  retireTestPlan,
  returnControlTest,
  reviewControlTest,
  submitControlTest,
  updateControlTest,
  updateTestPlan,
} from "@/server/domains/controltest/service";
import { createExceptionDraft, getExceptionByNumber, linkExceptionRisk, saveExceptionDraft } from "@/server/domains/exception/service";
import { finalizeDeficiencyClassification, getDeficiencyPanel, listDeficiencies, exportDeficiencies, proposeDeficiencyClassification } from "@/server/domains/finding/deficiency";
import { closeFinding, getFindingDetail, unlinkFinding, updateFinding } from "@/server/domains/finding/service";
import { createMapping, decideMappingStep, submitMapping } from "@/server/domains/framework/mapping";
import { addBuiltInFramework, decideFrameworkVersion } from "@/server/domains/framework/service";
import { progressRemediation } from "@/server/domains/remediation/service";
import { createRisk, identifyRisk } from "@/server/domains/risk/service";
import { isoDay } from "@/server/validation";
import { completeDraft, completeExceptionDraft, createTestOrg, riskInput } from "./helpers";
import { asMigrator, reapplyFrom, rollBackTo } from "./migrations";

type Org = Awaited<ReturnType<typeof createTestOrg>>;

let org: Org;
let other: Org;
let admin: RequestContext;
let ciso: RequestContext;
let crm: RequestContext;
let compliance: RequestContext;
let auditor: RequestContext;
let tester: RequestContext;
let tester2: RequestContext;
let operator: RequestContext;
let owner: RequestContext;
let fixer: RequestContext;
let assessor: RequestContext;
let riskOwner: RequestContext;
let reader: RequestContext;
let external: RequestContext;
let outsider: RequestContext;

const DAY = 86_400_000;
const day = (offset: number) => isoDay(new Date(Date.now() + offset * DAY));
const NOTES = "Reperformed five of the sampled items and agree with the conclusion.";

async function expectError(promise: Promise<unknown>, code: string, message?: RegExp) {
  await expect(promise).rejects.toMatchObject({ code, ...(message ? { message: expect.stringMatching(message) } : {}) });
}

const asApp = async <T>(run: (client: Client) => Promise<T>): Promise<T> => {
  const client = new Client({ connectionString: process.env.TEST_DATABASE_URL });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
};

const testVersion = async (id: string) => (await getDb().controlTest.findUniqueOrThrow({ where: { id } })).rowVersion;
const detailVersion = async (findingId: string) => (await getDb().controlDeficiencyDetail.findUniqueOrThrow({ where: { findingId } })).rowVersion;
const actions = async (recordType: string, recordId: string) =>
  (await getDb().auditEvent.findMany({ where: { recordType, recordId }, orderBy: [{ occurredAt: "asc" }, { id: "asc" }] })).map((e) => e.action);

let controlSeq = 0;
async function control(extra: Record<string, unknown> = {}) {
  controlSeq += 1;
  return createControl(crm, { name: `Tested control ${controlSeq}`, nature: "PREVENTIVE", ownerId: owner.userId, operatorId: operator.userId, ...extra });
}

const passing = (controlCode: string, extra: Record<string, unknown> = {}) => ({
  controlCode,
  periodStart: day(-90),
  periodEnd: day(-1),
  procedurePerformed: "Inspected the signed reviews and reperformed a sample of accounts.",
  sampleSize: 25,
  exceptionsFound: 0,
  expectedResult: "Every sampled account is approved or removed.",
  actualResult: "All sampled accounts were approved or removed.",
  designConclusion: "EFFECTIVE",
  operatingConclusion: "EFFECTIVE",
  evidenceReference: "WP-ACC-01",
  ...extra,
});
const failing = (controlCode: string, extra: Record<string, unknown> = {}) =>
  passing(controlCode, {
    exceptionsFound: 3,
    actualResult: "Three sampled accounts belonged to leavers and were not removed.",
    operatingConclusion: "INEFFECTIVE",
    deficiencySeverity: "HIGH",
    deficiencyRootCause: "Leaver tickets are not linked to the access review.",
    deficiencyImpact: "Former staff could keep access to finance systems.",
    proposedClassification: "SIGNIFICANT_DEFICIENCY",
    ...extra,
  });

async function submitted(input: Record<string, unknown>, by: RequestContext = tester) {
  const t = await createControlTest(by, input);
  await submitControlTest(by, t.id, { rowVersion: t.rowVersion });
  return t;
}
const remediation = { remediationOwnerId: "", remediationDueDate: day(30), remediationTitle: "Link leaver tickets to the access review" };

async function reviewedFailure(controlCode: string, extra: Record<string, unknown> = {}) {
  const t = await submitted(failing(controlCode));
  const outcome = await reviewControlTest(auditor, t.id, { rowVersion: await testVersion(t.id), reviewNotes: NOTES, ...remediation, remediationOwnerId: fixer.userId, ...extra });
  const finding = await getDb().finding.findFirstOrThrow({ where: { organizationId: org.organizationId, findingNumber: outcome.deficiency?.findingNumber ?? "none" } });
  return { test: t, outcome, finding };
}

beforeAll(async () => {
  org = await createTestOrg("Control Testing Org");
  other = await createTestOrg("Other Control Testing Org");
  admin = await org.user("admin", ["SYSTEM_ADMINISTRATOR"]);
  ciso = await org.user("ciso", ["CISO"]);
  crm = await org.user("crm", ["CYBER_RISK_MANAGER"]);
  compliance = await org.user("compliance", ["COMPLIANCE_MANAGER"]);
  auditor = await org.user("auditor", ["INTERNAL_AUDITOR"]);
  tester = await org.user("tester", ["CONTROL_TESTER"]);
  tester2 = await org.user("tester2", ["CONTROL_TESTER"]);
  operator = await org.user("operator", ["CONTROL_TESTER", "CONTROL_OWNER"]);
  owner = await org.user("owner", ["CONTROL_OWNER"]);
  fixer = await org.user("fixer", ["CONTROL_OWNER"]);
  assessor = await org.user("assessor", ["RISK_ASSESSOR"]);
  riskOwner = await org.user("risk-owner", ["BUSINESS_RISK_OWNER"]);
  reader = await org.user("reader", ["READ_ONLY_USER"]);
  external = await org.user("external", ["EXTERNAL_AUDITOR"]);
  outsider = await other.user("outsider", ["CISO", "INTERNAL_AUDITOR"]);
});

describe("control testing migration", () => {
  it("keeps controls, findings, exceptions and audit history through rollback and re-apply", async () => {
    const c = await control();
    await reviewedFailure(c.controlCode);
    await asMigrator(async (client) => {
      await client.query("BEGIN");
      try {
        const count = async (table: string) => (await client.query(`SELECT count(*)::int AS n FROM "${table}"`)).rows[0].n as number;
        const controlRow = async () => (await client.query(`SELECT "id", "controlCode", "name", "ownerId", "operatorId", "rowVersion" FROM "Control" WHERE "id" = $1`, [c.id])).rows[0];
        const before = await controlRow();
        const kept = { controls: await count("Control"), findings: await count("Finding"), actions: await count("RemediationAction"), exceptions: await count("Exception"), audit: await count("AuditEvent") };

        await rollBackTo(client, "20261215000100_control_testing");
        for (const table of ["ControlTestPlan", "ControlTest", "ControlTestResult", "ControlDeficiencyDetail"]) {
          expect((await client.query(`SELECT to_regclass($1) AS t`, [`"${table}"`])).rows[0].t, table).toBeNull();
        }
        const columns = await client.query(
          `SELECT table_name || '.' || column_name AS c FROM information_schema.columns WHERE column_name IN ('testOverrideRationale', 'controlTestCheck', 'failedTestId', 'testFailureFlaggedAt')`,
        );
        expect(columns.rows).toEqual([]);
        expect(await controlRow()).toEqual(before);
        expect({ controls: await count("Control"), findings: await count("Finding"), actions: await count("RemediationAction"), exceptions: await count("Exception"), audit: await count("AuditEvent") }).toEqual(kept);

        await reapplyFrom(client, "20261215000100_control_testing");
        expect(await controlRow()).toEqual(before);
        expect(await count("ControlTest")).toBe(0);
        expect(await count("Finding")).toBe(kept.findings);
      } finally {
        await client.query("ROLLBACK");
      }
    });
    expect((await getControlTesting(crm, c.id)).tests).toHaveLength(1);
  }, 120_000);
});

describe("test plans", () => {
  it("keeps one active plan per control, audited on the control, and derives the next due date", async () => {
    const c = await control();
    const plan = await createTestPlan(auditor, c.id, { frequency: "QUARTERLY", procedure: "Reperform the review for a sample.", testsDesign: "on", testsOperating: "on", firstDueOn: day(-5), testerId: tester.userId });
    await expectError(createTestPlan(crm, c.id, { frequency: "MONTHLY", procedure: "A second plan for the same control.", testsOperating: "on", firstDueOn: day(5) }), "WORKFLOW", /already has an active test plan/);
    let testing = await getControlTesting(reader, c.id);
    expect(testing.schedule?.state).toBe("OVERDUE");
    expect(isoDay(testing.schedule?.due ?? new Date(0))).toBe(day(-5));
    expect(await actions("Control", c.id)).toContain("control.test_plan_created");

    const t = await submitted(passing(c.controlCode, { periodEnd: day(-2) }));
    expect((await getDb().controlTest.findUniqueOrThrow({ where: { id: t.id } })).planId).toBe(plan.id);
    await reviewControlTest(auditor, t.id, { rowVersion: await testVersion(t.id), reviewNotes: NOTES });
    testing = await getControlTesting(reader, c.id);
    expect(testing.schedule?.state).not.toBe("OVERDUE");
    expect(testing.latest).toMatchObject({ testNumber: t.testNumber, design: "EFFECTIVE", operating: "EFFECTIVE", overall: "EFFECTIVE", ruleVersion: "effectiveness-rollup-v1" });

    await expectError(updateTestPlan(auditor, plan.id, { frequency: "MONTHLY", procedure: "Reperform monthly.", testsOperating: "on", firstDueOn: day(-5), rowVersion: plan.rowVersion + 5 }), "CONFLICT");
    await updateTestPlan(auditor, plan.id, { frequency: "MONTHLY", procedure: "Reperform monthly.", testsOperating: "on", firstDueOn: day(-5), rowVersion: plan.rowVersion });
    await retireTestPlan(auditor, plan.id, { rowVersion: plan.rowVersion + 1, reason: "Control moves to continuous monitoring." });
    expect((await getControlTesting(reader, c.id)).schedule).toBeNull();
    expect(await actions("Control", c.id)).toEqual(expect.arrayContaining(["control.test_plan_updated", "control.test_plan_retired"]));
  });

  it("refuses plans from roles without control.planTests, an operator as planned tester, and another organization", async () => {
    const c = await control();
    const input = { frequency: "QUARTERLY", procedure: "Reperform the review for a sample.", testsOperating: "on", firstDueOn: day(10) };
    await expectError(createTestPlan(tester, c.id, input), "FORBIDDEN");
    await expectError(createTestPlan(owner, c.id, input), "FORBIDDEN");
    await expectError(createTestPlan(reader, c.id, input), "FORBIDDEN");
    await expectError(createTestPlan(outsider, c.id, input), "NOT_FOUND");
    await expectError(createTestPlan(auditor, c.id, { ...input, testerId: operator.userId }), "VALIDATION");
    await expectError(createTestPlan(auditor, c.id, { ...input, testsOperating: undefined }), "VALIDATION");
  });
});

describe("recording and submitting tests", () => {
  it("records a draft, lets only its tester edit and submit it, and checks submission rules", async () => {
    const c = await control();
    const t = await createControlTest(tester, passing(c.controlCode, { actualResult: "", evidenceReference: "" }));
    expect(t.testNumber).toMatch(/^TST-\d{4}-\d{4}$/);
    expect(t.status).toBe("DRAFT");
    await expectError(submitControlTest(tester, t.id, { rowVersion: t.rowVersion }), "VALIDATION");
    await expectError(updateControlTest(tester2, t.id, { ...passing(c.controlCode), rowVersion: t.rowVersion }), "FORBIDDEN");
    await expectError(updateControlTest(tester, t.id, { ...passing(c.controlCode), rowVersion: t.rowVersion + 1 }), "CONFLICT");
    await updateControlTest(tester, t.id, { ...passing(c.controlCode), rowVersion: t.rowVersion });
    await expectError(submitControlTest(tester2, t.id, { rowVersion: t.rowVersion + 1 }), "FORBIDDEN");
    await submitControlTest(tester, t.id, { rowVersion: t.rowVersion + 1 });
    await expectError(updateControlTest(tester, t.id, { ...passing(c.controlCode), rowVersion: t.rowVersion + 2 }), "WORKFLOW");
    expect(await actions("ControlTest", t.id)).toEqual(["control_test.created", "control_test.updated", "control_test.submitted"]);
  });

  it("requires a failing test to document the deficiency, and refuses more exceptions than samples", async () => {
    const c = await control();
    const t = await createControlTest(tester, failing(c.controlCode, { deficiencyRootCause: "", deficiencyImpact: "" }));
    await expectError(submitControlTest(tester, t.id, { rowVersion: t.rowVersion }), "VALIDATION");
    await expectError(createControlTest(tester, passing(c.controlCode, { exceptionsFound: 30 })), "VALIDATION");
    await expectError(createControlTest(tester, passing(c.controlCode, { periodStart: day(-1), periodEnd: day(-10) })), "VALIDATION");
  });

  it("never lets the control's operator test it, in the service and in the database", async () => {
    const c = await control();
    await expectError(createControlTest(operator, passing(c.controlCode)), "FORBIDDEN", /operator/);
    const t = await createControlTest(tester, passing(c.controlCode));
    await expect(asApp((db) => db.query(`UPDATE "ControlTest" SET "testerId" = $1 WHERE "id" = $2`, [operator.userId, t.id]))).rejects.toThrow();
  });

  it("refuses roles without control.test, other organizations and unknown controls", async () => {
    const c = await control();
    await expectError(createControlTest(owner, passing(c.controlCode)), "FORBIDDEN");
    await expectError(createControlTest(reader, passing(c.controlCode)), "FORBIDDEN");
    await expectError(createControlTest(external, passing(c.controlCode)), "NOT_FOUND");
    await expectError(createControlTest(outsider, passing(c.controlCode)), "NOT_FOUND");
    const t = await createControlTest(tester, passing(c.controlCode));
    await expectError(getControlTestDetail(outsider, t.testNumber), "NOT_FOUND");
    await expectError(getControlTestDetail(external, t.testNumber), "NOT_FOUND");
  });

  it("cancels a draft with a reason, by its tester or a planner, never a submitted test", async () => {
    const c = await control();
    const t = await createControlTest(tester, passing(c.controlCode));
    await expectError(cancelControlTest(tester2, t.id, { rowVersion: t.rowVersion, reason: "Not my test to cancel." }), "FORBIDDEN");
    await cancelControlTest(auditor, t.id, { rowVersion: t.rowVersion, reason: "Duplicate of an earlier test." });
    const s = await submitted(passing(c.controlCode));
    await expectError(cancelControlTest(tester, s.id, { rowVersion: await testVersion(s.id), reason: "Changed my mind about it." }), "WORKFLOW");
  });
});

describe("independent review", () => {
  it("never lets the tester or the control's operator review, in the service and in the database", async () => {
    const c = await control();
    const t = await submitted(passing(c.controlCode));
    await expectError(reviewControlTest(tester, t.id, { rowVersion: await testVersion(t.id), reviewNotes: NOTES }), "FORBIDDEN");
    const own = await submitted(passing(c.controlCode), auditor);
    await expectError(reviewControlTest(auditor, own.id, { rowVersion: await testVersion(own.id), reviewNotes: NOTES }), "FORBIDDEN", /tester cannot review/);
    const opCtl = await control({ operatorId: compliance.userId });
    const op = await submitted(passing(opCtl.controlCode));
    await expectError(reviewControlTest(compliance, op.id, { rowVersion: await testVersion(op.id), reviewNotes: NOTES }), "FORBIDDEN", /operator/);
    await expect(
      asApp((db) => db.query(`UPDATE "ControlTest" SET "status" = 'REVIEWED', "reviewerId" = "testerId", "reviewedAt" = now(), "reviewNotes" = 'Self review attempt.' WHERE "id" = $1`, [own.id])),
    ).rejects.toThrow();
    await expect(
      asApp((db) => db.query(`UPDATE "ControlTest" SET "status" = 'REVIEWED', "reviewerId" = $1, "reviewedAt" = now(), "reviewNotes" = 'Operator review attempt.' WHERE "id" = $2`, [compliance.userId, op.id])),
    ).rejects.toThrow();
    await expectError(reviewControlTest(owner, t.id, { rowVersion: await testVersion(t.id), reviewNotes: NOTES }), "FORBIDDEN");
    await expectError(reviewControlTest(outsider, t.id, { rowVersion: await testVersion(t.id), reviewNotes: NOTES }), "NOT_FOUND");
    await expectError(reviewControlTest(auditor, t.id, { rowVersion: (await testVersion(t.id)) + 1, reviewNotes: NOTES }), "CONFLICT");
  });

  it("returns a submitted test to its tester with a reason", async () => {
    const c = await control();
    const t = await submitted(passing(c.controlCode));
    await returnControlTest(compliance, t.id, { rowVersion: await testVersion(t.id), reason: "Attach the sample selection export." });
    const d = await getControlTestDetail(tester, t.testNumber);
    expect(d.test.status).toBe("DRAFT");
    expect(d.test.returnReason).toBe("Attach the sample selection export.");
    expect(d.can.edit).toBe(true);
  });

  it("records an append-only result, which the application role cannot change or delete", async () => {
    const c = await control();
    const t = await submitted(passing(c.controlCode));
    await reviewControlTest(compliance, t.id, { rowVersion: await testVersion(t.id), reviewNotes: NOTES });
    const result = await getDb().controlTestResult.findUniqueOrThrow({ where: { testId: t.id } });
    expect(result).toMatchObject({ designResult: "EFFECTIVE", operatingResult: "EFFECTIVE", overallResult: "EFFECTIVE", reviewerId: compliance.userId, testerId: tester.userId, deficiencyFindingId: null });
    await expect(asApp((db) => db.query(`UPDATE "ControlTestResult" SET "overallResult" = 'INEFFECTIVE' WHERE "id" = $1`, [result.id]))).rejects.toThrow(/permission denied/);
    await expect(asApp((db) => db.query(`DELETE FROM "ControlTestResult" WHERE "id" = $1`, [result.id]))).rejects.toThrow(/permission denied/);
    await expect(asApp((db) => db.query(`DELETE FROM "ControlTest" WHERE "id" = $1`, [t.id]))).rejects.toThrow(/permission denied/);
    await expect(asApp((db) => db.query(`UPDATE "ControlTest" SET "actualResult" = 'Rewritten' WHERE "id" = $1`, [t.id]))).rejects.toThrow();
    expect(await actions("ControlTest", t.id)).toEqual(["control_test.created", "control_test.submitted", "control_test.reviewed"]);
    expect(await actions("Control", c.id)).toContain("control.tested");
  });
});

describe("a failed test generates a deficiency and remediation (criterion 6)", () => {
  it("creates the deficiency finding, its action, and flags the exception and its risks that rely on the control", async () => {
    await addBuiltInFramework(admin, { file: "nist-csf-2.0.json" });
    const csf = await getDb().frameworkVersion.findFirstOrThrow({ where: { organizationId: org.organizationId, framework: { key: "nist-csf" } } });
    await decideFrameworkVersion(compliance, { versionId: csf.id, decision: "ACTIVATE", rationale: "Checked against the publisher's release notes." });
    const c = await control({ name: "Quarterly access reviews for finance" });
    const backup = await control({ name: "Monthly privileged access recertification" });
    await addControlCompensation(crm, c.id, { compensatingControlId: backup.id, rationale: "Recertification catches most stale privileged access." });
    const requirement = await getDb().frameworkRequirement.findFirstOrThrow({ where: { frameworkVersionId: csf.id, identifier: "PR.AA-05" } });
    const mapping = await createMapping(crm, { controlId: c.id, requirementId: requirement.id, coverage: "FULL", rationale: "The review removes access that is no longer needed." });
    await submitMapping(crm, mapping.id, { rowVersion: 1 });
    const step = await getDb().approvalStep.findFirstOrThrow({ where: { status: "PENDING", instance: { mappingId: mapping.id, status: "IN_PROGRESS" } } });
    await decideMappingStep(compliance, { stepId: step.id, recordVersionId: step.recordVersionId, contentSha256: step.contentSha256, decision: "APPROVE", rationale: "Coverage and rationale reviewed." });

    const risk = await createRisk(crm, riskInput(org.category("Ransomware").id, { title: "Stale finance access" }));
    const draft = await createExceptionDraft(crm, { title: "Legacy finance app without SSO", categoryId: (await getDb().exceptionCategory.findFirstOrThrow({ where: { organizationId: org.organizationId, code: "ENDPOINT" } })).id });
    await saveExceptionDraft(crm, draft.id, completeExceptionDraft(1, { controlId: c.id, exceptionOwnerId: crm.userId, riskOwnerId: owner.userId }));
    await linkExceptionRisk(crm, draft.id, { riskNumber: risk.riskNumber, rationale: "The exception sits within this risk." });

    const t = await submitted(failing(c.controlCode));
    await expectError(reviewControlTest(auditor, t.id, { rowVersion: await testVersion(t.id), reviewNotes: NOTES }), "VALIDATION", /remediation action/);
    const outcome = await reviewControlTest(auditor, t.id, { rowVersion: await testVersion(t.id), reviewNotes: NOTES, ...remediation, remediationOwnerId: fixer.userId });
    expect(outcome.deficiency).toMatchObject({ findingNumber: expect.stringMatching(/^FND-/), actionNumber: expect.stringMatching(/^RA-|^REM-|^[A-Z]+-/), exceptions: 1 });

    const finding = await getDb().finding.findFirstOrThrow({ where: { organizationId: org.organizationId, findingNumber: outcome.deficiency?.findingNumber }, include: { links: true, remediation: true } });
    expect(finding).toMatchObject({ kind: "DEFICIENCY", source: "CONTROL_TEST", sourceReference: t.testNumber, severity: "HIGH", status: "IN_REMEDIATION", ownerId: owner.userId, classification: "INTERNAL" });
    expect(finding.links.map((l) => l.controlId)).toEqual([c.id]);
    expect(finding.remediation.map((a) => [a.ownerId, a.title])).toEqual([[fixer.userId, remediation.remediationTitle]]);
    const panel = await getDeficiencyPanel(auditor, finding);
    expect(panel?.detail).toMatchObject({
      retestRequired: true,
      proposedClassification: "SIGNIFICANT_DEFICIENCY",
      finalClassification: null,
      affectedRequirements: [expect.objectContaining({ identifier: "PR.AA-05", frameworkKey: "nist-csf" })],
      compensatingControls: [{ controlCode: backup.controlCode, name: backup.name }],
    });
    expect((await getDb().controlTestResult.findUniqueOrThrow({ where: { testId: t.id } })).deficiencyFindingId).toBe(finding.id);
    expect(await actions("Finding", finding.id)).toEqual(expect.arrayContaining(["finding.created", "finding.linked", "finding.deficiency_recorded"]));

    const ex = await getExceptionByNumber(crm, (await getDb().exception.findUniqueOrThrow({ where: { id: draft.id } })).exceptionNumber);
    expect(ex.controls.find((x) => x.controlId === c.id)?.failedTest?.testNumber).toBe(t.testNumber);
    const link = await getDb().exceptionRiskLink.findFirstOrThrow({ where: { exceptionId: draft.id, riskId: risk.id } });
    expect(link).toMatchObject({ reassessmentRequired: true, reassessmentReason: expect.stringContaining(t.testNumber) });
    expect(await actions("Exception", draft.id)).toEqual(expect.arrayContaining(["exception.control_test_failed", "exception.reassessment_flagged"]));
    expect(await actions("Risk", risk.id)).toContain("risk.reassessment_flagged");

    const listed = await listDeficiencies(reader, { controlCode: c.controlCode });
    expect(listed.rows.map((r) => r.findingNumber)).toEqual([finding.findingNumber]);
    expect((await listControlTests(reader, { failed: "1", controlCode: c.controlCode })).rows.map((r) => r.testNumber)).toEqual([t.testNumber]);
  });

  it("keeps the deficiency's kind, source and control link", async () => {
    const c = await control();
    const { finding } = await reviewedFailure(c.controlCode);
    await expectError(updateFinding(crm, finding.id, { title: finding.title, description: finding.description, source: "AUDIT", severity: "HIGH", identifiedOn: isoDay(finding.identifiedOn), rowVersion: finding.rowVersion }), "VALIDATION", /keeps its kind/);
    const link = await getDb().findingLink.findFirstOrThrow({ where: { findingId: finding.id, controlId: c.id } });
    await expectError(unlinkFinding(crm, finding.id, { linkId: link.id, rationale: "Trying to drop the control link." }), "WORKFLOW", /keeps its link/);
    await expect(asApp((db) => db.query(`DELETE FROM "FindingLink" WHERE "id" = $1`, [link.id]))).rejects.toThrow();
    await expect(asApp((db) => db.query(`UPDATE "Finding" SET "kind" = 'FINDING' WHERE "id" = $1`, [finding.id]))).rejects.toThrow();
  });

  it("keeps a deficiency that requires a retest open until a later reviewed test passes", async () => {
    const c = await control();
    const { finding } = await reviewedFailure(c.controlCode);
    const action = await getDb().remediationAction.findFirstOrThrow({ where: { findingId: finding.id } });
    await progressRemediation(fixer, action.id, { action: "COMPLETE", rowVersion: action.rowVersion, summary: "Leaver tickets now feed the review.", evidence: "CHG-2201" });
    await progressRemediation(compliance, action.id, { action: "VALIDATE", rowVersion: action.rowVersion + 1, rationale: "Checked the change and a sample." });
    const version = async () => (await getDb().finding.findUniqueOrThrow({ where: { id: finding.id } })).rowVersion;
    await expectError(closeFinding(crm, finding.id, { rowVersion: await version(), rationale: "Remediated and validated." }), "WORKFLOW", /retest/);

    const retest = await submitted(passing(c.controlCode));
    await reviewControlTest(compliance, retest.id, { rowVersion: await testVersion(retest.id), reviewNotes: NOTES });
    const detail = await getDb().controlDeficiencyDetail.findUniqueOrThrow({ where: { findingId: finding.id } });
    expect(detail.retestTestId).toBe(retest.id);
    expect(await actions("Finding", finding.id)).toContain("finding.retest_satisfied");
    await closeFinding(crm, finding.id, { rowVersion: await version(), rationale: "Remediated, validated and retested." });
    expect((await getFindingDetail(crm, finding.findingNumber)).finding.status).toBe("CLOSED");
  });

  it("does not ask for a retest when the reviewer says none is needed", async () => {
    const c = await control();
    const { finding } = await reviewedFailure(c.controlCode, { retestRequired: "false" });
    expect((await getDb().controlDeficiencyDetail.findUniqueOrThrow({ where: { findingId: finding.id } })).retestRequired).toBe(false);
  });
});

describe("deficiency classification (decision M3)", () => {
  it("is proposed by testers and finalized only by internal audit or the CISO, never by the tester who found it", async () => {
    const c = await control();
    const { finding } = await reviewedFailure(c.controlCode);
    await proposeDeficiencyClassification(tester2, finding.id, { rowVersion: await detailVersion(finding.id), classification: "MATERIAL_WEAKNESS" });
    await expectError(proposeDeficiencyClassification(owner, finding.id, { rowVersion: await detailVersion(finding.id), classification: "DEFICIENCY" }), "FORBIDDEN");
    const final = { classification: "SIGNIFICANT_DEFICIENCY", rationale: "Compensating recertification limits the exposure." };
    await expectError(finalizeDeficiencyClassification(tester, finding.id, { rowVersion: await detailVersion(finding.id), ...final }), "FORBIDDEN");
    await expectError(finalizeDeficiencyClassification(compliance, finding.id, { rowVersion: await detailVersion(finding.id), ...final }), "FORBIDDEN");
    await expectError(finalizeDeficiencyClassification(crm, finding.id, { rowVersion: await detailVersion(finding.id), ...final }), "FORBIDDEN");
    await expectError(finalizeDeficiencyClassification(outsider, finding.id, { rowVersion: await detailVersion(finding.id), ...final }), "NOT_FOUND");
    await expectError(finalizeDeficiencyClassification(auditor, finding.id, { rowVersion: (await detailVersion(finding.id)) + 1, ...final }), "CONFLICT");
    await finalizeDeficiencyClassification(auditor, finding.id, { rowVersion: await detailVersion(finding.id), ...final });
    await expectError(finalizeDeficiencyClassification(ciso, finding.id, { rowVersion: await detailVersion(finding.id), ...final, classification: "DEFICIENCY" }), "WORKFLOW");
    expect(await getDb().controlDeficiencyDetail.findUniqueOrThrow({ where: { findingId: finding.id } })).toMatchObject({ proposedClassification: "MATERIAL_WEAKNESS", finalClassification: "SIGNIFICANT_DEFICIENCY", finalizedById: auditor.userId });
    expect(await actions("Finding", finding.id)).toEqual(expect.arrayContaining(["finding.classification_proposed", "finding.classification_finalized"]));
    await expect(asApp((db) => db.query(`UPDATE "ControlDeficiencyDetail" SET "finalClassification" = 'DEFICIENCY' WHERE "findingId" = $1`, [finding.id]))).rejects.toThrow();
  });

  it("refuses a tester as finalizer in the database too", async () => {
    const c = await control();
    const t = await submitted(failing(c.controlCode), ciso);
    const outcome = await reviewControlTest(auditor, t.id, { rowVersion: await testVersion(t.id), reviewNotes: NOTES, ...remediation, remediationOwnerId: fixer.userId });
    const finding = await getDb().finding.findFirstOrThrow({ where: { organizationId: org.organizationId, findingNumber: outcome.deficiency?.findingNumber } });
    await expectError(finalizeDeficiencyClassification(ciso, finding.id, { rowVersion: await detailVersion(finding.id), classification: "DEFICIENCY", rationale: "The tester tries to finalize." }), "FORBIDDEN");
    await expect(
      asApp((db) => db.query(`UPDATE "ControlDeficiencyDetail" SET "finalClassification" = 'DEFICIENCY', "finalizedById" = $1, "finalizedAt" = now(), "finalRationale" = 'Self classified.' WHERE "findingId" = $2`, [ciso.userId, finding.id])),
    ).rejects.toThrow();
  });
});

describe("the assessment check against reviewed tests", () => {
  it("blocks a new draft that asserts effective against a newer ineffective test, until explained, and leaves older drafts alone", async () => {
    const c = await control();
    const { test } = await reviewedFailure(c.controlCode);
    const effective = (rowVersion: number, override: Record<string, unknown> = {}) =>
      completeDraft(rowVersion, c.id, owner.userId, { controls: [{ controlId: c.id, designEffectiveness: "EFFECTIVE", operatingEffectiveness: "EFFECTIVE", evidenceReference: "Access review Q3", ...override }] });

    const risk = await createRisk(crm, riskInput(org.category("Ransomware").id, { title: "Checked against tests", ownerId: riskOwner.userId }));
    await identifyRisk(crm, risk.id);
    const a = await startAssessment(assessor, risk.id);
    expect((await getDb().riskAssessment.findUniqueOrThrow({ where: { id: a.id } })).controlTestCheck).toBe(true);
    const saved = await saveAssessmentDraft(assessor, a.id, effective(1));
    await expect(submitAssessment(assessor, a.id)).rejects.toMatchObject({
      code: "WORKFLOW",
      issues: [{ path: "step7", message: expect.stringContaining(`newest reviewed test ${test.testNumber} concluded ineffective`) }],
    });
    await saveAssessmentDraft(assessor, a.id, effective(saved.rowVersion, { testOverrideRationale: "Leaver tickets were linked last week; retest is booked." }));
    await submitAssessment(assessor, a.id);

    const older = await createRisk(crm, riskInput(org.category("Ransomware").id, { title: "Draft started before G12", ownerId: riskOwner.userId }));
    await identifyRisk(crm, older.id);
    const b = await startAssessment(assessor, older.id);
    await getDb().riskAssessment.update({ where: { id: b.id }, data: { controlTestCheck: false } });
    await saveAssessmentDraft(assessor, b.id, effective(1));
    await submitAssessment(assessor, b.id);
  });
});

describe("registers, overview and My Work", () => {
  it("lists tests awaiting the caller's review, never their own, and exports with an audit event", async () => {
    const c = await control();
    const t = await submitted(passing(c.controlCode), tester2);
    const mine = await listMyControlTests(tester2, 50);
    expect(mine.rows.map((r) => r.testNumber)).not.toContain(t.testNumber);
    expect((await listMyControlTests(compliance, 200)).rows.map((r) => r.testNumber)).toContain(t.testNumber);
    expect((await listControlTests(compliance, { awaitingMyReview: "1" })).rows.map((r) => r.testNumber)).toContain(t.testNumber);

    await expectError(exportControlTests(tester, {}), "FORBIDDEN");
    const rows = await exportControlTests(auditor, { controlCode: c.controlCode });
    expect(rows.map((r) => r.testNumber)).toEqual([t.testNumber]);
    const exported = await getDb().auditEvent.findFirstOrThrow({ where: { organizationId: org.organizationId, action: "control_test.exported" }, orderBy: { occurredAt: "desc" } });
    expect(exported).toMatchObject({ recordType: "ControlTestRegister" });
    await expectError(exportDeficiencies(tester, {}), "FORBIDDEN");
    await exportDeficiencies(auditor, {});
    expect(await getDb().auditEvent.count({ where: { organizationId: org.organizationId, action: "finding.deficiencies_exported" } })).toBe(1);
  });

  it("counts a never-tested control as not tested, never as effective", async () => {
    const c = await control();
    const overview = await getTestingOverview(reader);
    const row = overview.rows.find((r) => r.id === c.id);
    expect(row?.latest).toBeNull();
    expect(overview.counts.neverTested).toBeGreaterThan(0);
    expect(overview.counts.designNotTested).toBeGreaterThanOrEqual(overview.counts.neverTested);
    await expectError(getTestingOverview(external), "FORBIDDEN");
    expect((await getTestingOverview(outsider)).rows.find((r) => r.id === c.id)).toBeUndefined();
  });
});
