import { Client } from "pg";
import { beforeAll, describe, expect, it } from "vitest";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import {
  assignAssessmentWork,
  cancelAssessment,
  closeAssessment,
  createAssessment,
  decideAssessmentStep,
  delegateAssessmentAssignment,
  exportAssessments,
  getAssessmentDetail,
  getAssessmentSubmission,
  launchAssessment,
  listAssessmentHistory,
  listAssessments,
  listMyAssessmentApprovals,
  listMyAssessmentWork,
  provideAssessmentEvidence,
  requestAssessmentEvidence,
  requestMoreAssessmentEvidence,
  revokeAssessmentAssignment,
  saveAssessmentResponse,
  startAssessmentReview,
  startReassessment,
  submitAssessment,
  updateAssessment,
  updateAssessmentSummary,
  withdrawAssessment,
} from "@/server/domains/assessmentrecord/service";
import { addStarterTemplate, decideTemplateStep, getBuilderVersion, submitVersion, updateVersion } from "@/server/domains/assessmenttemplate/service";
import { listRecordTimeline, addComment } from "@/server/platform/comments/service";
import { searchRecords } from "@/server/platform/records/registry";
import { asMigrator, reapplyFrom, rollBackTo } from "./migrations";
import { createTestOrg } from "./helpers";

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
let analyst2: RequestContext;
let owner: RequestContext;
let reader: RequestContext;
let auditor: RequestContext;
let outsider: RequestContext;
let templateVersionId: string;
let draftTemplateVersionId: string;

const SUMMARY = "Governance is in place; monitoring covers most endpoints.";
const RATIONALE = "Reviewed the answers, evidence and score.";
const COMPLETE: [string, unknown, "lead" | "analyst"][] = [
  ["Q1", true, "lead"],
  ["Q3", "partial", "lead"],
  ["Q5", 86, "analyst"],
  ["Q6", true, "analyst"],
  ["Q8", "annual", "analyst"],
];

async function expectError(promise: Promise<unknown>, code: string, message?: RegExp) {
  await expect(promise).rejects.toMatchObject({ code, ...(message ? { message: expect.stringMatching(message) } : {}) });
}

/** A refusal carrying exactly these field issues: what the shared submission rules report. */
async function expectIssues(promise: Promise<unknown>, paths: string[]) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toMatchObject({ code: "VALIDATION" });
  expect(((error as { issues?: { path: string }[] }).issues ?? []).map((i) => i.path).sort()).toEqual([...paths].sort());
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

const row = (id: string) => getDb().assessment.findUniqueOrThrow({ where: { id } });
const rv = async (id: string) => (await row(id)).rowVersion;
const actions = async (id: string) => (await getDb().auditEvent.findMany({ where: { recordType: "Assessment", recordId: id }, orderBy: [{ occurredAt: "asc" }, { id: "asc" }] })).map((e) => e.action);
const pendingStep = (id: string) =>
  getDb().approvalStep.findFirstOrThrow({ where: { status: "PENDING", instance: { assessmentId: id, status: "IN_PROGRESS" } }, select: { id: true, recordVersionId: true, contentSha256: true, key: true } });
const decide = async (by: RequestContext, id: string, decision: "APPROVE" | "RETURN" = "APPROVE") => {
  const s = await pendingStep(id);
  return decideAssessmentStep(by, { stepId: s.id, recordVersionId: s.recordVersionId, contentSha256: s.contentSha256, decision, rationale: RATIONALE });
};
const answer = async (by: RequestContext, id: string, questionKey: string, value: unknown, rowVersion = 0) => saveAssessmentResponse(by, id, { questionKey, value, rowVersion });

/** Sets up and launches an assessment: `lead` answers S1, `analyst` is assigned S2. */
async function launched(title: string, over: Record<string, unknown> = {}, people: { lead?: RequestContext; analyst?: RequestContext } = {}) {
  const leadCtx = people.lead ?? lead;
  const analystCtx = people.analyst ?? analyst;
  const a = await createAssessment(manager, {
    templateVersionId,
    title,
    scope: "The whole organization, every business unit.",
    ownerId: owner.userId,
    assessorId: leadCtx.userId,
    reviewerIds: [compliance.userId],
    ...over,
  });
  await assignAssessmentWork(manager, a.id, { rowVersion: await rv(a.id), target: "section", key: "S2", assigneeId: analystCtx.userId });
  await launchAssessment(manager, a.id, { rowVersion: await rv(a.id) });
  return { ...a, leadCtx, analystCtx };
}

/** Answers every required question, writes the summary and submits. */
async function submitted(title: string, over: Record<string, unknown> = {}, people: { lead?: RequestContext; analyst?: RequestContext } = {}) {
  const a = await launched(title, over, people);
  for (const [key, value, who] of COMPLETE) await answer(who === "lead" ? a.leadCtx : a.analystCtx, a.id, key, value);
  await updateAssessmentSummary(a.leadCtx, a.id, { rowVersion: await rv(a.id), executiveSummary: SUMMARY });
  await submitAssessment(a.leadCtx, a.id, { rowVersion: await rv(a.id) });
  return a;
}

beforeAll(async () => {
  org = await createTestOrg("Assessment Record Org");
  other = await createTestOrg("Other Assessment Org");
  ciso = await org.user("ciso", ["CISO"]);
  manager = await org.user("manager", ["CYBER_RISK_MANAGER"]);
  managerLead = await org.user("manager-lead", ["CYBER_RISK_MANAGER"]);
  compliance = await org.user("compliance", ["COMPLIANCE_MANAGER"]);
  approver = await org.user("approver", ["RISK_APPROVER"]);
  lead = await org.user("lead", ["RISK_ASSESSOR"]);
  analyst = await org.user("analyst", ["SECURITY_ANALYST"]);
  analyst2 = await org.user("analyst-2", ["SECURITY_ANALYST"]);
  owner = await org.user("owner", ["BUSINESS_RISK_OWNER"]);
  reader = await org.user("reader", ["READ_ONLY_USER"]);
  auditor = await org.user("auditor", ["INTERNAL_AUDITOR"]);
  outsider = await other.user("outsider", ["CISO", "CYBER_RISK_MANAGER"]);

  const t = await addStarterTemplate(manager, { key: "enterprise-cybersecurity" });
  const draft = await getBuilderVersion(manager, t.versionId);
  await updateVersion(manager, t.versionId, { introduction: draft.version.introduction ?? "", changeSummary: "First version, adopted from the starter template.", rowVersion: draft.version.rowVersion });
  const b = await getBuilderVersion(manager, t.versionId);
  await submitVersion(manager, t.versionId, { rowVersion: b.version.rowVersion, contentSha256: b.contentSha256 });
  const step = await getDb().approvalStep.findFirstOrThrow({ where: { instance: { templateVersionId: t.versionId }, status: "PENDING" } });
  await decideTemplateStep(ciso, { stepId: step.id, recordVersionId: step.recordVersionId, contentSha256: step.contentSha256, decision: "APPROVE", rationale: "Reviewed the template for the tests." });
  templateVersionId = t.versionId;
  draftTemplateVersionId = (await addStarterTemplate(manager, { key: "ransomware-readiness" })).versionId;
}, 120_000);

describe("assessments: set-up", () => {
  it("sets up a numbered draft on a published template under the active scoring model version, audited", async () => {
    const bu = await getDb().businessUnit.create({ data: { organizationId: org.organizationId, name: `Unit ${Date.now()}` } });
    const a = await createAssessment(manager, {
      templateVersionId,
      title: "Annual enterprise assessment",
      scope: "The whole organization, every business unit.",
      assumptions: "Weakest business unit answered.",
      businessUnitId: bu.id,
      ownerId: owner.userId,
      assessorId: lead.userId,
      reviewerIds: [compliance.userId],
      classification: "CONFIDENTIAL",
      crownJewel: true,
      startDate: "2026-11-01",
      dueDate: "2026-12-31",
    });
    expect(a.assessmentNumber).toMatch(/^ASM-\d{4}-\d{4}$/);
    const stored = await row(a.id);
    const scoring = await getDb().scoringModelVersion.findFirstOrThrow({ where: { organizationId: org.organizationId, isActive: true } });
    expect(stored).toMatchObject({ status: "DRAFT", templateVersionId, scoringModelVersionId: scoring.id, assessmentType: "ENTERPRISE_CYBERSECURITY", crownJewel: true, classification: "CONFIDENTIAL", ownerId: owner.userId, createdById: manager.userId });
    expect(await getDb().assessmentReviewer.count({ where: { assessmentId: a.id } })).toBe(1);
    expect(await actions(a.id)).toEqual(["assessment.created"]);
  });

  it("refuses set-up to those without assessment.manage, and limits a risk assessor to assessments they are named on", async () => {
    const input = { templateVersionId, title: "Not allowed here", scope: "The whole organization.", ownerId: owner.userId, assessorId: analyst.userId };
    await expectError(createAssessment(reader, input), "FORBIDDEN");
    await expectError(createAssessment(analyst, input), "FORBIDDEN");
    await expectError(createAssessment(lead, input), "FORBIDDEN");
    const own = await createAssessment(lead, { ...input, title: "Risk assessor's own", assessorId: lead.userId });
    expect((await row(own.id)).assessorId).toBe(lead.userId);
  });

  it("checks people and references: reviewer is never the lead assessor, reviewers review, the template is published, frameworks are applicable", async () => {
    const base = { templateVersionId, title: "Checked set-up", scope: "The whole organization.", ownerId: owner.userId, assessorId: lead.userId };
    await expectError(createAssessment(manager, { ...base, reviewerIds: [lead.userId] }), "VALIDATION");
    await expectError(createAssessment(manager, { ...base, reviewerIds: [analyst.userId] }), "VALIDATION");
    await expectError(createAssessment(manager, { ...base, assessorId: reader.userId }), "VALIDATION");
    await expectError(createAssessment(manager, { ...base, ownerId: outsider.userId }), "VALIDATION");
    await expectError(createAssessment(manager, { ...base, frameworkIds: ["not-applicable"] }), "VALIDATION");
    await expectError(createAssessment(manager, { ...base, templateVersionId: draftTemplateVersionId }), "VALIDATION", /published template/);
    await expectError(createAssessment(manager, { ...base, startDate: "2026-12-01", dueDate: "2026-11-01" }), "VALIDATION");
  });

  it("keeps the set-up editable until submission, with the row version checked and the changed fields audited", async () => {
    const a = await launched("Editable set-up");
    const before = await rv(a.id);
    await updateAssessment(manager, a.id, { title: "Edited set-up", scope: "The whole organization, every business unit.", ownerId: owner.userId, assessorId: lead.userId, reviewerIds: [compliance.userId, approver.userId], rowVersion: before });
    await expectError(updateAssessment(manager, a.id, { title: "Stale edit", scope: "The whole organization.", ownerId: owner.userId, assessorId: lead.userId, rowVersion: before }), "CONFLICT");
    const audit = await getDb().auditEvent.findFirstOrThrow({ where: { recordId: a.id, action: "assessment.updated" } });
    expect(Object.keys(audit.newValues as object).sort()).toEqual(["reviewers", "title"]);
    await expectError(launchAssessment(manager, a.id, { rowVersion: await rv(a.id) }), "WORKFLOW");
  });

  it("needs a lead assessor who can answer before launch", async () => {
    const a = await createAssessment(manager, { templateVersionId, title: "No lead yet", scope: "The whole organization.", ownerId: owner.userId });
    await expectError(launchAssessment(manager, a.id, { rowVersion: await rv(a.id) }), "VALIDATION");
    await expectError(answer(manager, a.id, "Q1", true), "WORKFLOW");
  });

  it("hides another organization's assessments as not found, everywhere", async () => {
    const a = await launched("Private to this organization");
    await expectError(getAssessmentDetail(outsider, a.assessmentNumber), "NOT_FOUND");
    await expectError(answer(outsider, a.id, "Q1", true), "NOT_FOUND");
    await expectError(updateAssessment(outsider, a.id, { title: "Injected title", scope: "Injected scope.", ownerId: outsider.userId, rowVersion: await rv(a.id) }), "NOT_FOUND");
    await expectError(getAssessmentSubmission(outsider, a.assessmentNumber, 1), "NOT_FOUND");
    expect((await listAssessments(outsider)).rows.map((r) => r.id)).not.toContain(a.id);
    await expectError(getAssessmentDetail(manager, "ASM-0000-0000; drop"), "NOT_FOUND");
  });

  it("hides an assessment above the caller's clearance as not found", async () => {
    const a = await createAssessment(manager, { templateVersionId, title: "Restricted assessment", scope: "Identity platform.", ownerId: owner.userId, classification: "RESTRICTED" });
    await expectError(getAssessmentDetail(reader, a.assessmentNumber), "NOT_FOUND");
    expect((await listAssessments(reader)).rows.map((r) => r.id)).not.toContain(a.id);
    expect((await getAssessmentDetail(ciso, a.assessmentNumber)).assessment.id).toBe(a.id);
  });
});

describe("assessments: assignments and answers", () => {
  it("lets only the person a question falls to save its answer", async () => {
    const a = await launched("Assignee-only editing");
    await answer(analyst, a.id, "Q5", 80);
    expect((await row(a.id)).status).toBe("IN_PROGRESS");
    await expectError(answer(lead, a.id, "Q5", 90), "FORBIDDEN");
    await expectError(answer(analyst, a.id, "Q1", true), "FORBIDDEN");
    await expectError(answer(analyst2, a.id, "Q6", true), "FORBIDDEN");
    await expectError(answer(manager, a.id, "Q1", true), "FORBIDDEN");
    await expectError(answer(reader, a.id, "Q1", true), "FORBIDDEN");
    await answer(lead, a.id, "Q1", true);
    await expectError(answer(lead, a.id, "Q99", true), "VALIDATION");
    await expectError(answer(lead, a.id, "Q3", "not-an-option"), "VALIDATION");
    const detail = await getAssessmentDetail(analyst, a.assessmentNumber);
    const can = new Map(detail.sections.flatMap((s) => s.questions.map((q) => [q.key, q.canAnswer])));
    expect([can.get("Q1"), can.get("Q5")]).toEqual([false, true]);
    expect(await actions(a.id)).toEqual(expect.arrayContaining(["assessment.launched", "assessment.assigned", "assessment.answer_saved"]));
  });

  it("moves an answer with its assignment: question beats section, delegation hands it on, revocation returns it to the lead", async () => {
    const a = await launched("Delegation and revocation");
    await assignAssessmentWork(lead, a.id, { rowVersion: await rv(a.id), target: "question", key: "Q6", assigneeId: analyst2.userId });
    await expectError(answer(analyst, a.id, "Q6", true), "FORBIDDEN");
    await answer(analyst2, a.id, "Q6", true);
    const section = await getDb().assessmentAssignment.findFirstOrThrow({ where: { assessmentId: a.id, sectionKey: "S2", status: "ACTIVE" } });
    await expectError(delegateAssessmentAssignment(analyst2, { assignmentId: section.id, assigneeId: analyst2.userId, reason: "Not mine to hand on." }), "FORBIDDEN");
    await delegateAssessmentAssignment(analyst, { assignmentId: section.id, assigneeId: analyst2.userId, reason: "On leave for two weeks." });
    await expectError(answer(analyst, a.id, "Q5", 70), "FORBIDDEN");
    await answer(analyst2, a.id, "Q5", 70);
    const delegated = await getDb().assessmentAssignment.findFirstOrThrow({ where: { assessmentId: a.id, sectionKey: "S2", status: "ACTIVE" } });
    expect(delegated).toMatchObject({ assigneeId: analyst2.userId, delegatedFromId: section.id });
    await revokeAssessmentAssignment(manager, { assignmentId: delegated.id, reason: "The lead assessor will answer these." });
    await answer(lead, a.id, "Q8", "annual");
    await expectError(revokeAssessmentAssignment(analyst, { assignmentId: delegated.id, reason: "Trying to revoke again." }), "FORBIDDEN");
  });

  it("refuses to assign a named reviewer or someone who cannot answer, and to name an assignee as a reviewer", async () => {
    const a = await launched("Reviewer is not an assignee");
    await expectError(assignAssessmentWork(manager, a.id, { rowVersion: await rv(a.id), target: "section", key: "S1", assigneeId: compliance.userId }), "VALIDATION");
    await expectError(assignAssessmentWork(manager, a.id, { rowVersion: await rv(a.id), target: "section", key: "S1", assigneeId: reader.userId }), "VALIDATION");
    await expectError(assignAssessmentWork(manager, a.id, { rowVersion: await rv(a.id), target: "section", key: "S9", assigneeId: analyst2.userId }), "VALIDATION");
    await expectError(assignAssessmentWork(analyst, a.id, { rowVersion: await rv(a.id), target: "section", key: "S1", assigneeId: analyst2.userId }), "FORBIDDEN");
    const assignedManager = await org.user("assigned-manager", ["CYBER_RISK_MANAGER"]);
    await assignAssessmentWork(manager, a.id, { rowVersion: await rv(a.id), target: "question", key: "Q3", assigneeId: assignedManager.userId });
    await expectIssues(
      updateAssessment(manager, a.id, { title: "Reviewer is not an assignee", scope: "The whole organization, every business unit.", ownerId: owner.userId, assessorId: lead.userId, reviewerIds: [compliance.userId, assignedManager.userId], rowVersion: await rv(a.id) }),
      ["reviewerIds"],
    );
  });

  it("refuses a stale answer instead of overwriting it", async () => {
    const a = await launched("Stale answers");
    const first = await answer(analyst, a.id, "Q5", 60);
    expect(first.rowVersion).toBe(1);
    await expectError(answer(analyst, a.id, "Q5", 61, 0), "CONFLICT");
    const second = await answer(analyst, a.id, "Q5", 62, 1);
    expect(second.rowVersion).toBe(2);
    await expectError(answer(analyst, a.id, "Q5", 63, 1), "CONFLICT");
    expect((await getDb().assessmentResponse.findFirstOrThrow({ where: { assessmentId: a.id, questionKey: "Q5" } })).value).toBe(62);
  });

  it("keeps answers, assignments and scope behind the database's own checks too", async () => {
    const a = await submitted("Database checks");
    await asApp(async (c) => {
      await expect(c.query(`UPDATE "AssessmentResponse" SET "value" = '0'::jsonb, "rowVersion" = "rowVersion" + 1 WHERE "assessmentId" = $1`, [a.id])).rejects.toThrow();
      await expect(c.query(`DELETE FROM "AssessmentResponse" WHERE "assessmentId" = $1`, [a.id])).rejects.toThrow();
      await expect(c.query(`DELETE FROM "Assessment" WHERE "id" = $1`, [a.id])).rejects.toThrow();
      await expect(c.query(`UPDATE "Assessment" SET "status" = 'APPROVED' WHERE "id" = $1`, [a.id])).rejects.toThrow();
      await expect(c.query(`DELETE FROM "AssessmentReviewer" WHERE "assessmentId" = $1`, [a.id])).rejects.toThrow();
      await expect(c.query(`UPDATE "Assessment" SET "title" = 'Changed in review' WHERE "id" = $1`, [a.id])).rejects.toThrow();
    });
  });
});

describe("assessments: review and approval", () => {
  it("submits only when the shared rules pass, and binds the submission to a record version", async () => {
    const a = await launched("Submission rules");
    await expectError(submitAssessment(lead, a.id, { rowVersion: await rv(a.id) }), "WORKFLOW");
    for (const [key, value, who] of COMPLETE) await answer(who === "lead" ? lead : analyst, a.id, key, value);
    await expectIssues(submitAssessment(lead, a.id, { rowVersion: await rv(a.id) }), ["executiveSummary"]);
    await updateAssessmentSummary(lead, a.id, { rowVersion: await rv(a.id), executiveSummary: SUMMARY });
    await expectError(submitAssessment(analyst, a.id, { rowVersion: await rv(a.id) }), "FORBIDDEN");
    await submitAssessment(lead, a.id, { rowVersion: await rv(a.id) });
    const stored = await row(a.id);
    expect(stored.status).toBe("SUBMITTED");
    const version = await getDb().recordVersion.findFirstOrThrow({ where: { assessmentId: a.id } });
    expect(version.version).toBe(1);
    const run = await getDb().workflowInstance.findFirstOrThrow({ where: { assessmentId: a.id }, include: { steps: true } });
    expect([...new Set(run.excludedPartyIds)].sort()).toEqual([lead.userId, analyst.userId, owner.userId].sort());
    await expectError(answer(lead, a.id, "Q1", false, 1), "WORKFLOW");
  });

  it("never lets someone who answered or submitted decide a step, even with the reviewing role", async () => {
    const a = await submitted("Reviewer is not the assessor", {}, { lead: managerLead });
    await expectError(decide(managerLead, a.id), "FORBIDDEN");
    await expectError(decide(owner, a.id), "FORBIDDEN");
    await expectError(decide(lead, a.id), "FORBIDDEN");
    await expectError(decide(approver, a.id), "FORBIDDEN");
    const r = await decide(compliance, a.id);
    expect(r.outcome).toBe("ADVANCED");
    expect((await row(a.id)).status).toBe("UNDER_REVIEW");
    await expectError(decide(compliance, a.id), "FORBIDDEN");
  });

  it("binds approval to the submitted version: the score comes from it and nothing recalculates it", async () => {
    const a = await submitted("Approval binds the version");
    await startAssessmentReview(compliance, a.id, { rowVersion: await rv(a.id) });
    expect((await row(a.id)).status).toBe("UNDER_REVIEW");
    const step = await pendingStep(a.id);
    await expectError(
      decideAssessmentStep(compliance, { stepId: step.id, recordVersionId: step.recordVersionId, contentSha256: "0".repeat(64), decision: "APPROVE", rationale: RATIONALE }),
      "CONFLICT",
    );
    await decide(compliance, a.id);
    const r = await decide(approver, a.id);
    expect(r.outcome).toBe("APPROVED");
    const stored = await row(a.id);
    const version = await getDb().recordVersion.findFirstOrThrow({ where: { assessmentId: a.id } });
    expect(stored).toMatchObject({ status: "APPROVED", approvedRecordVersionId: version.id, contentSha256: version.contentSha256, approvedById: approver.userId });
    const submission = await getAssessmentSubmission(manager, a.assessmentNumber, 1);
    expect(submission.content.evaluation.score.value).not.toBeNull();
    expect(Number(stored.score)).toBeCloseTo(submission.content.evaluation.score.value ?? Number.NaN, 2);
    expect(stored.scoreRule).toBe(submission.content.methodology.scoringRule);
    expect(submission).toMatchObject({ approved: true, integrity: "intact" });
    await expectError(answer(lead, a.id, "Q1", false, 1), "WORKFLOW");
    await asApp(async (c) => {
      await expect(c.query(`UPDATE "Assessment" SET "score" = 1 WHERE "id" = $1`, [a.id])).rejects.toThrow();
      await expect(c.query(`UPDATE "Assessment" SET "approvedRecordVersionId" = NULL WHERE "id" = $1`, [a.id])).rejects.toThrow();
    });
    expect(await actions(a.id)).toEqual(expect.arrayContaining(["assessment.submitted", "assessment.review_started", "assessment.step_approved", "assessment.approved"]));
  });

  it("sends a crown jewel assessment to the CISO alone for approval", async () => {
    const a = await submitted("Crown jewel approval", { crownJewel: true });
    await decide(compliance, a.id);
    expect((await pendingStep(a.id)).key).toBe("crown_jewel_approval");
    await expectError(decide(approver, a.id), "FORBIDDEN");
    expect((await decide(ciso, a.id)).outcome).toBe("APPROVED");
  });

  it("requests more evidence, which returns the submission; the answerer provides it and the lead resubmits", async () => {
    const a = await submitted("Request more evidence");
    const step = await pendingStep(a.id);
    await expectError(
      requestMoreAssessmentEvidence(analyst, { stepId: step.id, recordVersionId: step.recordVersionId, contentSha256: step.contentSha256, rationale: RATIONALE, requests: [{ description: "Not a reviewer." }] }),
      "FORBIDDEN",
    );
    await requestMoreAssessmentEvidence(compliance, {
      stepId: step.id,
      recordVersionId: step.recordVersionId,
      contentSha256: step.contentSha256,
      rationale: "The monitoring coverage needs support.",
      requests: [{ questionKey: "Q5", description: "The monitoring coverage report for last month." }],
    });
    expect((await row(a.id)).status).toBe("IN_PROGRESS");
    const request = await getDb().assessmentEvidenceRequest.findFirstOrThrow({ where: { assessmentId: a.id } });
    expect(request).toMatchObject({ status: "OPEN", questionKey: "Q5", recordVersion: 1, requestedById: compliance.userId });
    await expectIssues(submitAssessment(lead, a.id, { rowVersion: await rv(a.id) }), ["evidenceRequests"]);
    await expectError(provideAssessmentEvidence(analyst2, { requestId: request.id, responseNote: "Not my question." }), "FORBIDDEN");
    await provideAssessmentEvidence(analyst, { requestId: request.id, responseNote: "Coverage report attached to the evidence library." });
    await expectError(provideAssessmentEvidence(analyst, { requestId: request.id, responseNote: "Again." }), "CONFLICT");
    await answer(analyst, a.id, "Q5", 91, 1);
    await submitAssessment(lead, a.id, { rowVersion: await rv(a.id) });
    expect(await getDb().recordVersion.count({ where: { assessmentId: a.id } })).toBe(2);
    await decide(compliance, a.id);
    await decide(approver, a.id);
    const versions = await getDb().recordVersion.findMany({ where: { assessmentId: a.id }, orderBy: { version: "asc" } });
    expect((await row(a.id)).approvedRecordVersionId).toBe(versions[1]?.id);
    expect(await actions(a.id)).toEqual(expect.arrayContaining(["assessment.more_evidence_requested", "assessment.evidence_provided", "assessment.returned"]));
  });

  it("reconstructs each submission's answers from its record version", async () => {
    const a = await submitted("History reconstruction");
    await decide(compliance, a.id, "RETURN");
    expect((await row(a.id)).status).toBe("IN_PROGRESS");
    await answer(lead, a.id, "Q3", "full", 1);
    await submitAssessment(lead, a.id, { rowVersion: await rv(a.id) });
    const first = await getAssessmentSubmission(reader, a.assessmentNumber, 1);
    const second = await getAssessmentSubmission(reader, a.assessmentNumber, 2);
    const answerOf = (s: typeof first, key: string) => s.content.sections.flatMap((x) => x.questions).find((q) => q.key === key)?.answer;
    expect([answerOf(first, "Q3"), answerOf(second, "Q3")]).toEqual(["partial", "full"]);
    expect([answerOf(first, "Q5"), answerOf(second, "Q5")]).toEqual([86, 86]);
    expect(first.integrity).toBe("intact");
    expect(first.content.methodology.template.version).toBe(1);
    expect(first.runs[0]?.status).toBe("RETURNED");
    const history = await listAssessmentHistory(reader);
    expect(history.filter((h) => h.assessment.assessmentNumber === a.assessmentNumber).map((h) => h.version)).toEqual([2, 1]);
    await expectError(getAssessmentSubmission(reader, a.assessmentNumber, 3), "NOT_FOUND");
    await expectError(getAssessmentSubmission(reader, a.assessmentNumber, "1; drop"), "NOT_FOUND");
  });

  it("lets the submitter withdraw, ending the run", async () => {
    const a = await submitted("Withdrawal");
    await expectError(withdrawAssessment(analyst, a.id, { rowVersion: await rv(a.id), reason: "Not my submission to withdraw." }), "FORBIDDEN");
    await withdrawAssessment(lead, a.id, { rowVersion: await rv(a.id), reason: "One answer needs correcting first." });
    expect((await row(a.id)).status).toBe("IN_PROGRESS");
    expect((await getDb().workflowInstance.findFirstOrThrow({ where: { assessmentId: a.id } })).status).not.toBe("IN_PROGRESS");
  });

  it("lists review steps for the people who may decide them, and open work for the people answering", async () => {
    const a = await submitted("My Work");
    expect((await listMyAssessmentApprovals(compliance)).map((s) => s.assessmentNumber)).toContain(a.assessmentNumber);
    expect((await listMyAssessmentApprovals(lead)).map((s) => s.assessmentNumber)).not.toContain(a.assessmentNumber);
    const b = await launched("My Work, open");
    await requestAssessmentEvidence(manager, b.id, { questionKey: "Q6", description: "The out-of-hours review rota." });
    const work = await listMyAssessmentWork(analyst);
    expect(work?.toAnswer.map((w) => w.assessmentNumber)).toContain(b.assessmentNumber);
    expect(work?.requests.map((r) => r.assessmentNumber)).toContain(b.assessmentNumber);
    expect(await listMyAssessmentWork(await other.user("nobody", ["READ_ONLY_USER"]))).toEqual({ toAnswer: [], requests: [], reviewing: [] });
  });
});

describe("assessments: outcome, register and records", () => {
  it("records remediation, closes with a future reassessment date and starts one reassessment", async () => {
    const a = await submitted("Outcome and reassessment");
    await decide(compliance, a.id);
    await decide(approver, a.id);
    await expectError(closeAssessment(analyst, a.id, { rowVersion: await rv(a.id) }), "FORBIDDEN");
    await expectError(closeAssessment(manager, a.id, { rowVersion: await rv(a.id), reassessmentDueOn: "2020-01-01" }), "VALIDATION");
    await closeAssessment(manager, a.id, { rowVersion: await rv(a.id), note: "Accepted by the owner.", reassessmentDueOn: "2099-01-01" });
    expect((await row(a.id)).status).toBe("CLOSED");
    const next = await startReassessment(manager, a.id, { rowVersion: await rv(a.id) });
    expect(await row(next.id)).toMatchObject({ status: "DRAFT", previousAssessmentId: a.id, templateVersionId, ownerId: owner.userId });
    expect(await getDb().assessmentResponse.count({ where: { assessmentId: next.id } })).toBe(0);
    await expectError(startReassessment(manager, a.id, { rowVersion: await rv(a.id) }), "WORKFLOW");
    expect(await actions(a.id)).toEqual(expect.arrayContaining(["assessment.closed", "assessment.reassessment_started"]));
  });

  it("cancels an open assessment with a reason, cancelling its requests", async () => {
    const a = await launched("Cancellation");
    await requestAssessmentEvidence(manager, a.id, { description: "Any governance paper from this year." });
    await expectError(cancelAssessment(analyst, a.id, { rowVersion: await rv(a.id), reason: "Assignees do not cancel." }), "FORBIDDEN");
    await expectError(cancelAssessment(manager, a.id, { rowVersion: (await rv(a.id)) - 1, reason: "Superseded by the group assessment." }), "CONFLICT");
    await cancelAssessment(manager, a.id, { rowVersion: await rv(a.id), reason: "Superseded by the group assessment." });
    expect((await row(a.id)).status).toBe("CANCELLED");
    expect(await getDb().assessmentEvidenceRequest.count({ where: { assessmentId: a.id, status: "OPEN" } })).toBe(0);
    await expectError(answer(lead, a.id, "Q1", true), "WORKFLOW");
  });

  it("filters the register by visibility and exports it only with assessment.export, audited", async () => {
    const a = await launched("Register and export");
    expect((await listAssessments(reader, { q: "Register and export" })).rows.map((r) => r.id)).toContain(a.id);
    expect((await listAssessments(analyst, { mine: "1" })).rows.map((r) => r.id)).toContain(a.id);
    expect((await listAssessments(analyst2, { mine: "1" })).rows.map((r) => r.id)).not.toContain(a.id);
    await expectError(listAssessments(reader, { status: "NOT_A_STATUS" }), "VALIDATION");
    await expectError(exportAssessments(reader, {}), "FORBIDDEN");
    const rows = await exportAssessments(auditor, { q: "Register and export" });
    expect(rows.map((r) => r.id)).toContain(a.id);
    const event = await getDb().auditEvent.findFirstOrThrow({ where: { organizationId: org.organizationId, action: "assessment.exported", actorId: auditor.userId } });
    expect(event.recordType).toBe("AssessmentRegister");
  });

  it("takes reviewer comments from people involved, and finds assessments in global search under the same visibility", async () => {
    const a = await launched("Searchable governance review");
    await addComment(compliance, { type: "ASSESSMENT", id: a.id }, { body: "Please cover the APAC venues too." });
    await expectError(addComment(reader, { type: "ASSESSMENT", id: a.id }, { body: "Readers do not comment." }), "FORBIDDEN");
    const timeline = await listRecordTimeline(reader, { type: "ASSESSMENT", id: a.id });
    expect(timeline.entries.some((e) => e.kind === "comment")).toBe(true);
    expect(timeline.canComment).toBe(false);
    expect((await searchRecords(reader, "Searchable governance", ["ASSESSMENT"], 5)).map((r) => r.id)).toContain(a.id);
    expect((await searchRecords(reader, a.assessmentNumber, ["ASSESSMENT"], 5)).map((r) => r.id)).toContain(a.id);
    expect((await searchRecords(outsider, "Searchable governance", ["ASSESSMENT"], 5)).map((r) => r.id)).not.toContain(a.id);
  });
});

describe("assessments: migration", () => {
  it("rolls back and re-applies, keeping the audit history and other workflow runs", async () => {
    await asMigrator(async (client) => {
      await client.query("BEGIN");
      try {
        const count = async (table: string, where = "") => Number((await client.query(`SELECT count(*)::int AS n FROM "${table}" ${where}`)).rows[0].n);
        const audit = await count("AuditEvent");
        const templateRuns = await count("WorkflowInstance", `WHERE "subjectType" = 'TEMPLATE_VERSION'`);
        const orgs = await count("Organization");
        expect(await count("Assessment")).toBeGreaterThan(0);

        await rollBackTo(client, "20261218000100_assessments");
        for (const table of ["Assessment", "AssessmentReviewer", "AssessmentAsset", "AssessmentProcess", "AssessmentFramework", "AssessmentAssignment", "AssessmentResponse", "AssessmentEvidenceRequest"]) {
          expect((await client.query(`SELECT to_regclass($1) AS t`, [`"${table}"`])).rows[0].t, table).toBeNull();
        }
        expect((await client.query(`SELECT table_name FROM information_schema.columns WHERE table_name IN ('RecordVersion', 'WorkflowInstance', 'EvidenceLink', 'Comment') AND column_name = 'assessmentId'`)).rows).toEqual([]);
        expect(await count("WorkflowDefinitionVersion", `WHERE "recordType" = 'ASSESSMENT'`)).toBe(0);
        expect(await count("WorkflowInstance", `WHERE "subjectType" = 'TEMPLATE_VERSION'`)).toBe(templateRuns);
        expect(await count("AuditEvent")).toBe(audit);

        await reapplyFrom(client, "20261218000100_assessments");
        expect(await count("Assessment")).toBe(0);
        expect(await count("WorkflowDefinitionVersion", `WHERE "recordType" = 'ASSESSMENT' AND "status" = 'ACTIVE'`)).toBe(orgs);
        expect((await client.query(`SELECT DISTINCT "definitionSha256" FROM "WorkflowDefinitionVersion" WHERE "recordType" = 'ASSESSMENT'`)).rows).toEqual([
          { definitionSha256: "8dca551aab04f0bb2a6807346efb088bc81fb4616855bc764004039302cfd2e0" },
        ]);
      } finally {
        await client.query("ROLLBACK");
      }
    });
    expect((await listAssessments(reader)).rows.length).toBeGreaterThan(0);
  }, 120_000);
});
