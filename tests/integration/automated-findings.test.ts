import { Client } from "pg";
import { beforeAll, describe, expect, it } from "vitest";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import {
  assignAssessmentWork,
  createAssessment,
  decideAssessmentStep,
  launchAssessment,
  saveAssessmentResponse,
  submitAssessment,
  updateAssessmentSummary,
  withdrawAssessment,
} from "@/server/domains/assessmentrecord/service";
import { addStarterTemplate, decideTemplateStep, getBuilderVersion, submitVersion, updateVersion } from "@/server/domains/assessmenttemplate/service";
import { readCitation } from "@/server/domains/finding/evaluate";
import { getFindingRiskProposal, proposeRiskFromFinding } from "@/server/domains/finding/proposal";
import { closeFinding, createFinding, getFindingDetail, linkFinding, listFindings, listMyFindings, updateFinding } from "@/server/domains/finding/service";
import { acceptProposedFinding, dismissProposedFinding, listFindingsToTriage, listGeneratedFindings, mergeProposedFinding } from "@/server/domains/finding/triage";
import { createRemediationAction } from "@/server/domains/remediation/service";
import { getMyWork } from "@/server/domains/workspace/service";
import { isoDay } from "@/server/validation";
import { asMigrator, reapplyFrom, rollBackTo } from "./migrations";
import { createTestOrg, riskInput } from "./helpers";

type Org = Awaited<ReturnType<typeof createTestOrg>>;

let org: Org;
let other: Org;
let ciso: RequestContext;
let manager: RequestContext;
let managerLead: RequestContext;
let compliance: RequestContext;
let approver: RequestContext;
let lead: RequestContext;
let analyst: RequestContext;
let owner: RequestContext;
let reader: RequestContext;
let auditor: RequestContext;
let outsider: RequestContext;
let templateVersionId: string;
let categoryId: string;

const SUMMARY = "Governance is in place; incident response is exercised only when prompted.";
const RATIONALE = "Reviewed the answers, evidence and score.";
const REASON = "The same gap is already tracked from the last internal audit.";
const DAY = 86_400_000;
const day = (offset: number) => isoDay(new Date(Date.now() + offset * DAY));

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

const rv = async (id: string) => (await getDb().assessment.findUniqueOrThrow({ where: { id } })).rowVersion;
const generated = (assessmentId: string) => getDb().finding.findMany({ where: { assessmentId }, orderBy: { findingNumber: "asc" } });
const only = async (assessmentId: string) => {
  const rows = await generated(assessmentId);
  expect(rows).toHaveLength(1);
  const [f] = rows;
  if (!f) throw new Error("no generated finding");
  return f;
};
const audits = async (recordType: string, recordId: string) => (await getDb().auditEvent.findMany({ where: { recordType, recordId }, orderBy: [{ occurredAt: "asc" }, { id: "asc" }] })).map((e) => e.action);
const evaluations = async (assessmentId: string) =>
  (await getDb().auditEvent.findMany({ where: { recordType: "Assessment", recordId: assessmentId, action: "assessment.findings_evaluated" }, orderBy: [{ occurredAt: "asc" }, { id: "asc" }] })).map((e) => e.newValues as Record<string, unknown>);
const decide = async (by: RequestContext, id: string) => {
  const s = await getDb().approvalStep.findFirstOrThrow({ where: { status: "PENDING", instance: { assessmentId: id, status: "IN_PROGRESS" } } });
  return decideAssessmentStep(by, { stepId: s.id, recordVersionId: s.recordVersionId, contentSha256: s.contentSha256, decision: "APPROVE", rationale: RATIONALE });
};
const answer = (by: RequestContext, id: string, questionKey: string, value: unknown, rowVersion = 0) => saveAssessmentResponse(by, id, { questionKey, value, rowVersion });

/** Answers every required question with the incident response plan exercised "occasionally", which matches the starter's rule F1, and submits. */
async function submitted(title: string, q8 = "adhoc", leadCtx: RequestContext = lead) {
  const a = await createAssessment(manager, { templateVersionId, title, scope: "The whole organization, every business unit.", ownerId: owner.userId, assessorId: leadCtx.userId, reviewerIds: [compliance.userId], classification: "CONFIDENTIAL" });
  await assignAssessmentWork(manager, a.id, { rowVersion: await rv(a.id), target: "section", key: "S2", assigneeId: analyst.userId });
  await launchAssessment(manager, a.id, { rowVersion: await rv(a.id) });
  await answer(leadCtx, a.id, "Q1", true);
  await answer(leadCtx, a.id, "Q3", "partial");
  await answer(analyst, a.id, "Q5", 86);
  await answer(analyst, a.id, "Q6", true);
  await answer(analyst, a.id, "Q8", q8);
  await updateAssessmentSummary(leadCtx, a.id, { rowVersion: await rv(a.id), executiveSummary: SUMMARY });
  await submitAssessment(leadCtx, a.id, { rowVersion: await rv(a.id) });
  return a;
}

/** Withdraws the submission, changes the incident response answer and resubmits. */
async function resubmitWith(a: { id: string }, q8: string, responseVersion: number) {
  await withdrawAssessment(lead, a.id, { rowVersion: await rv(a.id), reason: "The incident response answer needs correcting." });
  await answer(analyst, a.id, "Q8", q8, responseVersion);
  await submitAssessment(lead, a.id, { rowVersion: await rv(a.id) });
}

beforeAll(async () => {
  org = await createTestOrg("Automated Findings Org");
  other = await createTestOrg("Other Automated Findings Org");
  ciso = await org.user("ciso", ["CISO"]);
  manager = await org.user("manager", ["CYBER_RISK_MANAGER"]);
  managerLead = await org.user("manager-lead", ["CYBER_RISK_MANAGER"]);
  compliance = await org.user("compliance", ["COMPLIANCE_MANAGER"]);
  approver = await org.user("approver", ["RISK_APPROVER"]);
  lead = await org.user("lead", ["RISK_ASSESSOR"]);
  analyst = await org.user("analyst", ["SECURITY_ANALYST"]);
  owner = await org.user("owner", ["BUSINESS_RISK_OWNER"]);
  reader = await org.user("reader", ["READ_ONLY_USER"]);
  auditor = await org.user("auditor", ["INTERNAL_AUDITOR"]);
  outsider = await other.user("outsider", ["CISO", "CYBER_RISK_MANAGER"]);
  categoryId = org.category("Endpoint security").id;

  const t = await addStarterTemplate(manager, { key: "enterprise-cybersecurity" });
  const draft = await getBuilderVersion(manager, t.versionId);
  await updateVersion(manager, t.versionId, { introduction: draft.version.introduction ?? "", changeSummary: "First version, adopted from the starter template.", rowVersion: draft.version.rowVersion });
  const b = await getBuilderVersion(manager, t.versionId);
  await submitVersion(manager, t.versionId, { rowVersion: b.version.rowVersion, contentSha256: b.contentSha256 });
  const step = await getDb().approvalStep.findFirstOrThrow({ where: { instance: { templateVersionId: t.versionId }, status: "PENDING" } });
  await decideTemplateStep(ciso, { stepId: step.id, recordVersionId: step.recordVersionId, contentSha256: step.contentSha256, decision: "APPROVE", rationale: "Reviewed the template for the tests." });
  templateVersionId = t.versionId;
}, 120_000);

describe("automated findings: generation", () => {
  it("proposes one finding per matching rule on submission, citing the rule, question and answer, unowned and with no risk", async () => {
    const risks = await getDb().risk.count({ where: { organizationId: org.organizationId } });
    const a = await submitted("Generation on submission");
    const f = await only(a.id);
    expect(f).toMatchObject({
      status: "PROPOSED",
      source: "ASSESSMENT",
      severity: "HIGH",
      kind: "FINDING",
      title: "Incident response plan not exercised regularly",
      classification: "CONFIDENTIAL",
      ownerId: null,
      assessmentRuleKey: "F1",
      assessmentQuestionKey: "Q8",
      generatedFromVersion: 1,
      lastEvaluatedVersion: 1,
      ruleStillMatches: true,
      createdById: lead.userId,
      triagedAt: null,
    });
    expect(f.sourceReference).toBe(`${a.assessmentNumber} rule F1`);
    expect(f.recommendation).toMatch(/tabletop exercise/);
    expect([...f.triageExcludedIds].sort()).toEqual([lead.userId, analyst.userId, owner.userId].sort());
    const c = readCitation(f.generation);
    expect(c).toMatchObject({ rule: { key: "F1", severity: "HIGH" }, question: { key: "Q8", answer: "adhoc", shown: "Occasionally, when prompted" }, submission: { recordVersion: 1, trigger: "SUBMISSION" } });
    expect(f.description).toContain("Answer: Occasionally, when prompted");
    expect(await getDb().findingLink.count({ where: { findingId: f.id, relation: "PROPOSED_RISK" } })).toBe(0);
    expect(await getDb().risk.count({ where: { organizationId: org.organizationId } })).toBe(risks);
    expect(await audits("Finding", f.id)).toEqual(["finding.generated"]);
    expect(await evaluations(a.id)).toEqual([expect.objectContaining({ trigger: "SUBMISSION", recordVersion: 1, created: [f.findingNumber], matchedRules: ["F1"] })]);
  });

  it("proposes nothing when no rule matches", async () => {
    const a = await submitted("No rule matches", "annual");
    expect(await generated(a.id)).toEqual([]);
    expect(await evaluations(a.id)).toEqual([expect.objectContaining({ created: [], matchedRules: [] })]);
  });

  it("re-evaluates at approval against the approved version without creating a second finding", async () => {
    const a = await submitted("Approval re-evaluation");
    const before = await only(a.id);
    await decide(compliance, a.id);
    expect((await decide(approver, a.id)).outcome).toBe("APPROVED");
    const after = await only(a.id);
    expect(after).toMatchObject({ id: before.id, status: "PROPOSED", lastEvaluatedVersion: 1, ruleStillMatches: true, rowVersion: before.rowVersion });
    expect(await evaluations(a.id)).toEqual([
      expect.objectContaining({ trigger: "SUBMISSION", created: [before.findingNumber] }),
      expect.objectContaining({ trigger: "APPROVAL", recordVersion: 1, created: [], stillMatching: [before.findingNumber] }),
    ]);
  });

  it("never duplicates on resubmission: a rule that stops matching marks its finding, and matching again clears the mark", async () => {
    const a = await submitted("Resubmission");
    const first = await only(a.id);
    await resubmitWith(a, "annual", 1);
    expect(await only(a.id)).toMatchObject({ id: first.id, status: "PROPOSED", ruleStillMatches: false, lastEvaluatedVersion: 2, generatedFromVersion: 1 });
    await resubmitWith(a, "never", 2);
    expect(await only(a.id)).toMatchObject({ id: first.id, status: "PROPOSED", ruleStillMatches: true, lastEvaluatedVersion: 3 });
    expect(await audits("Finding", first.id)).toEqual(["finding.generated", "finding.rule_no_longer_matches", "finding.rule_matches_again"]);
    expect((await evaluations(a.id)).map((e) => [e.recordVersion, e.created, e.stillMatching, e.noLongerMatching])).toEqual([
      [1, [first.findingNumber], [], []],
      [2, [], [], [first.findingNumber]],
      [3, [], [first.findingNumber], []],
    ]);
  });

  it("refuses a second finding for the same assessment and rule in the database", async () => {
    const a = await submitted("Database uniqueness");
    const f = await only(a.id);
    await asApp(async (c) => {
      await expect(
        c.query(
          `INSERT INTO "Finding" ("id", "organizationId", "findingNumber", "title", "description", "source", "severity", "status", "identifiedOn", "createdById", "updatedAt", "assessmentId", "assessmentRuleKey", "assessmentQuestionKey", "generation", "generatedFromVersion", "lastEvaluatedVersion", "ruleStillMatches")
           VALUES ('dup-' || md5(random()::text), $1, 'FND-2099-9999', 'Duplicate', 'A duplicate proposal for the same rule.', 'ASSESSMENT', 'HIGH', 'PROPOSED', CURRENT_DATE, $2, now(), $3, 'F1', 'Q8', '{}'::jsonb, 1, 1, true)`,
          [org.organizationId, f.createdById, a.id],
        ),
      ).rejects.toThrow(/Finding_one_per_assessment_rule/);
    });
  });
});

describe("automated findings: triage", () => {
  it("is refused to roles without finding.triage, and reported as not found in another organization", async () => {
    const a = await submitted("Triage permission");
    const f = await only(a.id);
    const input = { rowVersion: f.rowVersion, ownerId: owner.userId };
    await expectError(acceptProposedFinding(reader, f.id, input), "FORBIDDEN");
    await expectError(acceptProposedFinding(auditor, f.id, input), "FORBIDDEN");
    await expectError(acceptProposedFinding(analyst, f.id, input), "FORBIDDEN");
    await expectError(dismissProposedFinding(lead, f.id, { rowVersion: f.rowVersion, rationale: REASON }), "FORBIDDEN");
    await expectError(acceptProposedFinding(outsider, f.id, input), "NOT_FOUND");
    expect((await only(a.id)).status).toBe("PROPOSED");
  });

  it("is refused to a triager who submitted or answered the assessment, in the service and in the database", async () => {
    const a = await submitted("Self-triage", "adhoc", managerLead);
    const f = await only(a.id);
    expect(f.triageExcludedIds).toContain(managerLead.userId);
    await expectError(acceptProposedFinding(managerLead, f.id, { rowVersion: f.rowVersion, ownerId: owner.userId }), "FORBIDDEN", /someone else triages it/);
    await expectError(dismissProposedFinding(managerLead, f.id, { rowVersion: f.rowVersion, rationale: REASON }), "FORBIDDEN");
    expect((await listFindingsToTriage(managerLead, 50)).rows.map((r) => r.id)).not.toContain(f.id);
    expect((await listFindingsToTriage(manager, 50)).rows.map((r) => r.id)).toContain(f.id);
    await asApp(async (c) => {
      await expect(
        c.query(`UPDATE "Finding" SET "status" = 'DISMISSED', "triagedAt" = now(), "triagedById" = $2, "triageReason" = 'Not an issue at all.' WHERE "id" = $1`, [f.id, managerLead.userId]),
      ).rejects.toThrow(/Finding_triager_not_excluded/);
    });
  });

  it("keeps a proposed finding out of editing, linking, remediation, closure and risk proposals until it is accepted", async () => {
    const a = await submitted("Gated until accepted");
    const f = await only(a.id);
    await expectError(updateFinding(manager, f.id, { title: f.title, description: f.description, source: "ASSESSMENT", severity: "HIGH", identifiedOn: isoDay(f.identifiedOn), rowVersion: f.rowVersion }), "WORKFLOW", /Accept it/);
    await expectError(linkFinding(manager, f.id, { targetType: "RISK", reference: "CYB-2026-0001" }), "WORKFLOW", /Accept it/);
    await expectError(closeFinding(manager, f.id, { rowVersion: f.rowVersion, rationale: "Nothing to do here at all." }), "WORKFLOW", /Accept it/);
    await expectError(createRemediationAction(manager, { findingId: f.id }, { title: "Run a tabletop exercise", ownerId: owner.userId, dueDate: day(30) }), "WORKFLOW", /Accept it/);
    await expectError(getFindingRiskProposal(manager, f.findingNumber), "WORKFLOW", /Accept it/);
    await expectError(proposeRiskFromFinding(manager, f.id, riskInput(categoryId)), "WORKFLOW", /Accept it/);
    const detail = await getFindingDetail(manager, f.findingNumber);
    expect(detail.can).toMatchObject({ manage: false, proposeRisk: false, addRemediation: false, triage: true, triageBlocker: null });
    await asApp(async (c) => {
      await expect(
        c.query(`INSERT INTO "RemediationAction" ("id", "organizationId", "actionNumber", "findingId", "title", "ownerId", "originalDueDate", "currentDueDate", "createdById", "updatedAt") VALUES ('ra-' || md5(random()::text), $1, 'REM-2099-9999', $2, 'Sneaked in', $3, CURRENT_DATE + 30, CURRENT_DATE + 30, $3, now())`, [
          org.organizationId,
          f.id,
          manager.userId,
        ]),
      ).rejects.toThrow(/accepted finding/);
    });
  });

  it("accepts a finding with an owner; the risk proposed from it is a Draft, unassessed, unscored and not approved", async () => {
    const a = await submitted("Accept and propose");
    const f = await only(a.id);
    await expectError(acceptProposedFinding(manager, f.id, { rowVersion: f.rowVersion + 1, ownerId: owner.userId }), "CONFLICT");
    await expectError(acceptProposedFinding(manager, f.id, { rowVersion: f.rowVersion }), "VALIDATION");
    await expectError(acceptProposedFinding(manager, f.id, { rowVersion: f.rowVersion, ownerId: outsider.userId }), "VALIDATION");
    await acceptProposedFinding(manager, f.id, { rowVersion: f.rowVersion, ownerId: owner.userId, targetDate: day(60), rationale: "Agreed at the risk committee." });
    const accepted = await getDb().finding.findUniqueOrThrow({ where: { id: f.id } });
    expect(accepted).toMatchObject({ status: "OPEN", ownerId: owner.userId, triagedById: manager.userId, triageReason: "Agreed at the risk committee.", severity: "HIGH" });
    expect(await audits("Finding", f.id)).toEqual(["finding.generated", "finding.accepted"]);
    await expectError(acceptProposedFinding(ciso, f.id, { rowVersion: accepted.rowVersion, ownerId: owner.userId }), "WORKFLOW", /already been triaged/);

    const proposal = await getFindingRiskProposal(manager, f.findingNumber);
    const { riskNumber } = await proposeRiskFromFinding(manager, f.id, { ...proposal.prefill, ...riskInput(categoryId, { title: "Incident response failure during a live event" }) });
    const risk = await getDb().risk.findFirstOrThrow({ where: { organizationId: org.organizationId, riskNumber } });
    expect(risk).toMatchObject({ lifecycleStatus: "DRAFT", assessmentState: "UNASSESSED", inherentScore: null, residualScore: null, targetScore: null, currentAssessmentId: null });
    expect(await getDb().riskAssessment.count({ where: { riskId: risk.id } })).toBe(0);
    expect(await getDb().approvalRequest.count({ where: { riskId: risk.id } })).toBe(0);
    expect(await getDb().findingLink.count({ where: { findingId: f.id, riskId: risk.id, relation: "PROPOSED_RISK" } })).toBe(1);
    const tab = await listGeneratedFindings(manager, a.id);
    expect(tab.rows.map((r) => [r.findingNumber, r.status, r._count.links])).toEqual([[f.findingNumber, "OPEN", 1]]);
  });

  it("merges into an open finding the triager can see, with a reason; the merged finding is final", async () => {
    const target = await createFinding(manager, { title: "Incident response exercises lapsed", description: "Found by the last internal audit of incident response.", source: "AUDIT", severity: "HIGH", identifiedOn: day(-10) });
    const a = await submitted("Merge");
    const f = await only(a.id);
    const closed = await createFinding(manager, { title: "A closed finding", description: "Already resolved some time ago.", source: "AUDIT", severity: "LOW", identifiedOn: day(-10) });
    await closeFinding(manager, closed.id, { rowVersion: 1, rationale: "Resolved by the new runbook." });
    await expectError(mergeProposedFinding(manager, f.id, { rowVersion: f.rowVersion, into: closed.findingNumber, rationale: REASON }), "VALIDATION", /open finding/);
    await expectError(mergeProposedFinding(manager, f.id, { rowVersion: f.rowVersion, into: f.findingNumber, rationale: REASON }), "VALIDATION", /different finding/);
    await expectError(mergeProposedFinding(manager, f.id, { rowVersion: f.rowVersion, into: target.findingNumber, rationale: "short" }), "VALIDATION");
    await expectError(mergeProposedFinding(manager, f.id, { rowVersion: f.rowVersion, into: "FND-2099-0001", rationale: REASON }), "NOT_FOUND");

    await mergeProposedFinding(manager, f.id, { rowVersion: f.rowVersion, into: target.findingNumber, rationale: REASON });
    const merged = await getDb().finding.findUniqueOrThrow({ where: { id: f.id } });
    expect(merged).toMatchObject({ status: "MERGED", mergedIntoId: target.id, triagedById: manager.userId, triageReason: REASON });
    expect(await audits("Finding", f.id)).toEqual(["finding.generated", "finding.merged"]);
    expect(await audits("Finding", target.id)).toEqual(["finding.created", "finding.merge_received"]);
    const targetDetail = await getFindingDetail(manager, target.findingNumber);
    expect(targetDetail.mergedFrom.rows.map((m) => m.findingNumber)).toEqual([f.findingNumber]);
    expect((await getFindingDetail(manager, f.findingNumber)).mergedInto).toMatchObject({ visible: true, findingNumber: target.findingNumber });
    await expectError(acceptProposedFinding(ciso, f.id, { rowVersion: merged.rowVersion, ownerId: owner.userId }), "WORKFLOW");
    await asApp(async (c) => {
      await expect(c.query(`UPDATE "Finding" SET "title" = 'Changed after the merge' WHERE "id" = $1`, [f.id])).rejects.toThrow(/final/);
    });
  });

  it("dismisses with a reason; a resubmission leaves the dismissed finding as it is", async () => {
    const a = await submitted("Dismiss");
    const f = await only(a.id);
    await expectError(dismissProposedFinding(compliance, f.id, { rowVersion: f.rowVersion, rationale: "no" }), "VALIDATION");
    await dismissProposedFinding(compliance, f.id, { rowVersion: f.rowVersion, rationale: "The tabletop was run last week; the answer predates it." });
    const dismissed = await getDb().finding.findUniqueOrThrow({ where: { id: f.id } });
    expect(dismissed).toMatchObject({ status: "DISMISSED", triagedById: compliance.userId });
    await resubmitWith(a, "never", 1);
    expect(await only(a.id)).toMatchObject({ id: f.id, status: "DISMISSED", rowVersion: dismissed.rowVersion, lastEvaluatedVersion: 1 });
    expect((await evaluations(a.id)).at(-1)).toMatchObject({ recordVersion: 2, created: [], final: [f.findingNumber] });
  });

  it("enforces the generation and triage rules in the database", async () => {
    const a = await submitted("Database rules");
    const f = await only(a.id);
    await asApp(async (c) => {
      await expect(c.query(`UPDATE "Finding" SET "assessmentRuleKey" = 'F9' WHERE "id" = $1`, [f.id])).rejects.toThrow(/never changed/);
      await expect(c.query(`UPDATE "Finding" SET "status" = 'IN_REMEDIATION', "triagedAt" = now(), "triagedById" = $2 WHERE "id" = $1`, [f.id, manager.userId])).rejects.toThrow(/accepted, merged or dismissed/);
      await expect(c.query(`UPDATE "Finding" SET "status" = 'DISMISSED', "triagedAt" = now(), "triagedById" = $2 WHERE "id" = $1`, [f.id, manager.userId])).rejects.toThrow(/Finding_triage_matches_status/);
      await expect(c.query(`UPDATE "Finding" SET "status" = 'OPEN' WHERE "id" = $1`, [f.id])).rejects.toThrow(/Finding_triage_matches_status/);
      await expect(
        c.query(`INSERT INTO "FindingLink" ("id", "organizationId", "findingId", "targetType", "relation", "riskId", "createdById") SELECT 'fl-' || md5(random()::text), $1, $2, 'RISK', 'PROPOSED_RISK', r."id", $3 FROM "Risk" r WHERE r."organizationId" = $1 LIMIT 1`, [
          org.organizationId,
          f.id,
          manager.userId,
        ]),
      ).rejects.toThrow(/accepted finding/);
    });
    const manual = await createFinding(manager, { title: "Recorded by hand", description: "A finding recorded by hand, not generated.", source: "AUDIT", severity: "LOW", identifiedOn: day(-1) });
    await asApp(async (c) => {
      await expect(c.query(`UPDATE "Finding" SET "status" = 'DISMISSED' WHERE "id" = $1`, [manual.id])).rejects.toThrow(/proposed/);
      await expect(
        c.query(`INSERT INTO "Finding" ("id", "organizationId", "findingNumber", "title", "description", "source", "severity", "status", "identifiedOn", "createdById", "updatedAt") VALUES ('p-' || md5(random()::text), $1, 'FND-2099-9998', 'Proposed by hand', 'Only rules propose findings.', 'MANUAL', 'LOW', 'PROPOSED', CURRENT_DATE, $2, now())`, [
          org.organizationId,
          manager.userId,
        ]),
      ).rejects.toThrow(/starts open|Finding_triage_matches_status/);
    });
  });
});

describe("automated findings: lists", () => {
  it("counts proposed findings apart from open ones, and offers them to the people who may triage them", async () => {
    const a = await submitted("Lists");
    const f = await only(a.id);
    const byAssessment = await listFindings(manager, { assessment: a.assessmentNumber });
    expect(byAssessment.rows.map((r) => r.id)).toEqual([f.id]);
    expect((await listFindings(manager, { assessment: a.assessmentNumber, status: "PROPOSED" })).total).toBe(1);
    expect((await listFindings(manager, { assessment: a.assessmentNumber, notClosed: "1" })).total).toBe(0);
    await expectError(listFindings(manager, { assessment: "not-a-number" }), "VALIDATION");
    expect((await listMyFindings(owner, 50)).rows.map((r) => r.id)).not.toContain(f.id);
    expect((await getMyWork(manager)).findingsToTriage?.rows.map((r) => r.id)).toContain(f.id);
    expect((await getMyWork(reader)).findingsToTriage).toBeNull();
    const tab = await listGeneratedFindings(reader, a.id);
    expect(tab).toMatchObject({ canView: true, hidden: 1, rows: [] });
    expect((await listGeneratedFindings(manager, a.id)).rows.map((r) => [r.findingNumber, r.answer])).toEqual([[f.findingNumber, "Occasionally, when prompted"]]);
  });
});

describe("automated findings: migration", () => {
  it("rolls back keeping every finding, closing untriaged, dismissed and merged ones with a reason, and re-applies", async () => {
    const statuses = await getDb().finding.groupBy({ by: ["status"], where: { organizationId: org.organizationId }, _count: true });
    expect(statuses.map((s) => s.status)).toEqual(expect.arrayContaining(["PROPOSED", "DISMISSED", "MERGED", "OPEN"]));
    await asMigrator(async (client) => {
      await client.query("BEGIN");
      try {
        const count = async (where = "") => Number((await client.query(`SELECT count(*)::int AS n FROM "Finding" ${where}`)).rows[0].n);
        const auditCount = async () => Number((await client.query(`SELECT count(*)::int AS n FROM "AuditEvent"`)).rows[0].n);
        const findings = await count();
        const untriaged = await count(`WHERE "status" IN ('PROPOSED', 'DISMISSED', 'MERGED')`);
        const closed = await count(`WHERE "status" = 'CLOSED'`);
        const audit = await auditCount();

        await rollBackTo(client, "20261219000100_finding_rules_runtime");
        expect((await client.query(`SELECT column_name FROM information_schema.columns WHERE table_name = 'Finding' AND column_name IN ('assessmentId', 'generation', 'triagedById', 'mergedIntoId')`)).rows).toEqual([]);
        expect(await count()).toBe(findings);
        expect(await count(`WHERE "status" IN ('PROPOSED', 'DISMISSED', 'MERGED')`)).toBe(0);
        expect(await count(`WHERE "status" = 'CLOSED'`)).toBe(closed + untriaged);
        expect(await count(`WHERE "closureReason" LIKE 'Merged in triage into FND-%'`)).toBeGreaterThan(0);
        expect(await count(`WHERE "closureReason" LIKE 'Dismissed in triage: %'`)).toBeGreaterThan(0);
        expect(await count(`WHERE "closureReason" LIKE 'Generated by assessment finding rule F1 %'`)).toBeGreaterThan(0);
        expect(await auditCount()).toBe(audit);

        await reapplyFrom(client, "20261219000100_finding_rules_runtime");
        expect((await client.query(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'Finding' AND column_name IN ('assessmentId', 'generation', 'triagedById', 'mergedIntoId')`)).rows[0].n).toBe(4);
        expect((await client.query(`SELECT enum_range(NULL::"FindingStatus")::text AS r`)).rows[0].r).toBe("{OPEN,IN_REMEDIATION,CLOSED,PROPOSED,DISMISSED,MERGED}");
      } finally {
        await client.query("ROLLBACK");
      }
    });
  }, 120_000);
});
