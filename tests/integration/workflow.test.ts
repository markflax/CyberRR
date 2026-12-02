import { beforeAll, describe, expect, it } from "vitest";
import type { RequestContext } from "@/server/authz/authorize";
import { listRiskActivity } from "@/server/audit/query";
import { getDb } from "@/server/db";
import { decideApproval, saveAssessmentDraft, startAssessment, submitAssessment } from "@/server/domains/assessment/service";
import { createControl } from "@/server/domains/control/service";
import { getDashboard } from "@/server/domains/dashboard/metrics";
import { decideScoringChange, proposeScoringChange } from "@/server/domains/methodology/service";
import { DEFAULT_IMPACT_LEVELS, DEFAULT_LIKELIHOOD_LEVELS } from "@/server/domains/scoring/engine";
import { assignOwner, createRisk, getRiskByNumber, identifyRisk, listRisks, updateRisk } from "@/server/domains/risk/service";
import { completeDraft, createTestOrg, riskInput } from "./helpers";

type Org = Awaited<ReturnType<typeof createTestOrg>>;

let org: Org;
let manager: RequestContext;
let assessor: RequestContext;
let owner: RequestContext;
let approver: RequestContext;
let ciso: RequestContext;
let controlId: string;

beforeAll(async () => {
  org = await createTestOrg("Workflow Org");
  manager = await org.user("manager", ["CYBER_RISK_MANAGER"]);
  assessor = await org.user("assessor", ["RISK_ASSESSOR"]);
  owner = await org.user("owner", ["BUSINESS_RISK_OWNER"]);
  approver = await org.user("approver", ["RISK_APPROVER"]);
  ciso = await org.user("ciso", ["CISO"]);
  controlId = (await createControl(manager, { name: "Immutable backups with tested restore", nature: "CORRECTIVE", automation: "AUTOMATED" })).id;
});

async function expectError(promise: Promise<unknown>, code: string, pattern?: RegExp) {
  await expect(promise).rejects.toMatchObject({ code, ...(pattern ? { message: expect.stringMatching(pattern) } : {}) });
}

describe("end-to-end risk workflow", () => {
  let riskId: string;
  let riskNumber: string;
  let assessmentId: string;
  let approvalId: string;

  it("creates a draft risk with a permanent identifier and a standardized statement", async () => {
    const risk = await createRisk(manager, riskInput(org.category("Ransomware").id));
    riskId = risk.id;
    riskNumber = risk.riskNumber;
    expect(risk.riskNumber).toMatch(/^CYB-\d{4}-0001$/);
    expect(risk.lifecycleStatus).toBe("DRAFT");
    expect(risk.ownerId).toBeNull();
    expect(risk.riskStatement).toMatch(/^Due to unpatched remote access .* there is a risk that .* affecting .* resulting in .*\.$/);
    expect(risk.residualScore).toBeNull();
    expect(risk.appetiteStatus).toBe("NOT_EVALUATED");
  });

  it("does not let a risk become active or be assessed without an accountable owner", async () => {
    await expectError(identifyRisk(manager, riskId), "WORKFLOW", /owner/);
    await expectError(startAssessment(assessor, riskId), "WORKFLOW", /owner/);
  });

  it("enforces the owner rule in the database as well", async () => {
    await expect(getDb().risk.update({ where: { id: riskId }, data: { lifecycleStatus: "IDENTIFIED" } })).rejects.toThrow(/Risk_active_requires_owner|check constraint/i);
  });

  it("assigns an eligible business owner, not the CISO by default", async () => {
    await expectError(assignOwner(manager, riskId, { ownerId: assessor.userId }), "VALIDATION");
    const risk = await assignOwner(manager, riskId, { ownerId: owner.userId, rationale: "Owns event operations." });
    expect(risk.ownerId).toBe(owner.userId);
    expect(risk.ownerId).not.toBe(ciso.userId);
  });

  it("moves to Identified, then starts an assessment pinned to the active methodology version", async () => {
    expect((await identifyRisk(manager, riskId)).lifecycleStatus).toBe("IDENTIFIED");
    const assessment = await startAssessment(assessor, riskId);
    assessmentId = assessment.id;
    expect(assessment).toMatchObject({ version: 1, status: "DRAFT", scoringModelVersionId: org.scoringVersion.id });
    const again = await startAssessment(assessor, riskId);
    expect(again.id).toBe(assessmentId);
    const risk = await getDb().risk.findUniqueOrThrow({ where: { id: riskId } });
    expect(risk).toMatchObject({ lifecycleStatus: "ASSESSMENT", assessmentState: "IN_PROGRESS", assessorId: assessor.userId });
  });

  it("saves an incomplete draft and refuses to submit it, listing what is missing", async () => {
    const draft = await saveAssessmentDraft(assessor, assessmentId, { rowVersion: 1, inherentLikelihood: 4, wizardStep: 4 });
    expect(draft.inherentLikelihood).toBe(4);
    expect(draft.inherentScore).toBeNull();
    await expect(submitAssessment(assessor, assessmentId)).rejects.toMatchObject({
      code: "WORKFLOW",
      issues: expect.arrayContaining([expect.objectContaining({ path: "step8" }), expect.objectContaining({ path: "step12" })]),
    });
  });

  it("rejects a stale draft save (optimistic concurrency)", async () => {
    await expectError(saveAssessmentDraft(assessor, assessmentId, { rowVersion: 1, scenario: "stale write" }), "CONFLICT");
  });

  it("scores inherent, residual and target independently with the engine", async () => {
    const current = await getDb().riskAssessment.findUniqueOrThrow({ where: { id: assessmentId } });
    const draft = await saveAssessmentDraft(assessor, assessmentId, completeDraft(current.rowVersion, controlId, owner.userId));
    expect(draft).toMatchObject({
      inherentImpact: 5,
      inherentScore: 20,
      inherentRating: "CRITICAL",
      residualScore: 12,
      residualRating: "HIGH",
      targetScore: 8,
      targetRating: "MODERATE",
    });
    expect(draft.controls).toHaveLength(1);
    const link = await getDb().riskControl.findUnique({ where: { riskId_controlId: { riskId, controlId } } });
    expect(link).not.toBeNull();
  });

  it("submits for approval, capturing the appetite comparison", async () => {
    const result = await submitAssessment(assessor, assessmentId);
    approvalId = result.approvalId;
    expect(result.appetite.status).toBe("OUTSIDE_APPETITE");
    const assessment = await getDb().riskAssessment.findUniqueOrThrow({ where: { id: assessmentId } });
    expect(assessment).toMatchObject({ status: "SUBMITTED", appetiteStatus: "OUTSIDE_APPETITE", appetiteMaxScore: 9, toleranceMaxScore: 14, appetiteStatementId: org.appetite.id });
    const risk = await getDb().risk.findUniqueOrThrow({ where: { id: riskId } });
    expect(risk).toMatchObject({ lifecycleStatus: "APPROVAL", assessmentState: "PENDING_APPROVAL", approvalStatus: "PENDING" });
    // Submitted values are not yet the official position.
    expect(risk.residualScore).toBeNull();
  });

  it("locks the submitted assessment and the risk definition while approval is pending", async () => {
    const a = await getDb().riskAssessment.findUniqueOrThrow({ where: { id: assessmentId } });
    await expectError(saveAssessmentDraft(assessor, assessmentId, { rowVersion: a.rowVersion, residualLikelihood: 1 }), "WORKFLOW");
    const risk = await getDb().risk.findUniqueOrThrow({ where: { id: riskId } });
    await expectError(
      updateRisk(manager, riskId, { ...riskInput(risk.categoryId), title: "A materially different risk title", rowVersion: risk.rowVersion }),
      "WORKFLOW",
      /awaiting approval/,
    );
  });

  it("enforces approval authority and segregation of duties", async () => {
    await expectError(decideApproval(manager, approvalId, { decision: "APPROVE" }), "FORBIDDEN", /approval authority/);
    await expectError(decideApproval(assessor, approvalId, { decision: "APPROVE" }), "FORBIDDEN");
    const assessorWithAuthority = { ...assessor, roles: ["RISK_ASSESSOR", "CISO"] as const };
    await expectError(decideApproval(assessorWithAuthority, approvalId, { decision: "APPROVE" }), "FORBIDDEN", /Segregation of duties/);
    const ownerWithAuthority = { ...owner, roles: ["BUSINESS_RISK_OWNER", "CISO"] as const };
    await expectError(decideApproval(ownerWithAuthority, approvalId, { decision: "APPROVE" }), "FORBIDDEN", /accountable owner/);
  });

  it("enforces segregation of duties in the database even if application checks were bypassed", async () => {
    await expect(
      getDb().riskAssessment.update({ where: { id: assessmentId }, data: { status: "APPROVED", approvedById: assessor.userId, approvedAt: new Date() } }),
    ).rejects.toThrow(/segregation_of_duties|check constraint/i);
  });

  it("approves, applies the assessment to the risk and creates the treatment", async () => {
    const result = await decideApproval(approver, approvalId, { decision: "APPROVE", rationale: "Evidence reviewed; plan is proportionate." });
    expect(result.status).toBe("APPROVED");
    const risk = await getRiskByNumber(manager, riskNumber);
    expect(risk).toMatchObject({
      lifecycleStatus: "TREATMENT_IN_PROGRESS",
      assessmentState: "APPROVED",
      approvalStatus: "APPROVED",
      inherentScore: 20,
      inherentRating: "CRITICAL",
      residualLikelihood: 3,
      residualImpact: 4,
      residualScore: 12,
      residualRating: "HIGH",
      targetScore: 8,
      targetRating: "MODERATE",
      appetiteStatus: "OUTSIDE_APPETITE",
      treatmentStrategy: "MITIGATE",
      currentAssessmentId: assessmentId,
    });
    expect(risk.treatments).toHaveLength(1);
    expect(risk.treatments[0]).toMatchObject({ strategy: "MITIGATE", ownerId: owner.userId, status: "PLANNED" });
    expect(risk.treatments[0]!.treatmentNumber).toMatch(/^TRT-\d{4}-0001$/);
    expect(risk.assessments[0]).toMatchObject({ status: "APPROVED", approvedById: approver.userId });
  });

  it("does not allow an approval to be decided twice", async () => {
    await expectError(decideApproval(ciso, approvalId, { decision: "REJECT", rationale: "Changed my mind about this." }), "WORKFLOW", /already been decided/);
  });

  it("shows the approved risk on the executive dashboard, reconciled with the register", async () => {
    const dashboard = await getDashboard(ciso);
    const metric = (key: string) => dashboard.metrics.find((m) => m.key === key)!;
    expect(metric("activeRisks").value).toBe(1);
    expect(metric("highResidual").value).toBe(1);
    expect(metric("criticalResidual").value).toBe(0);
    expect(metric("outsideAppetite").value).toBe(1);
    expect(metric("unassessed").value).toBe(0);
    expect(dashboard.heatMaps.find((h) => h.stage === "residual")!.cells[3]![4]).toBe(1);
    expect(dashboard.heatMaps.find((h) => h.stage === "inherent")!.cells[4]![5]).toBe(1);
    expect(dashboard.heatMaps.find((h) => h.stage === "target")!.cells[2]![4]).toBe(1);

    // Every metric equals the number of rows its drill-down filter returns in the register.
    for (const m of dashboard.metrics) {
      const list = await listRisks(ciso, m.filters);
      expect(list.total, m.key).toBe(m.value);
    }
    const cell = await listRisks(ciso, { stage: "residual", likelihood: 3, impact: 4 });
    expect(cell.rows.map((r) => r.riskNumber)).toEqual([riskNumber]);
  });

  it("preserves a complete, attributed audit history", async () => {
    const events = await listRiskActivity(manager, riskId);
    const actions = events.map((e) => e.action).reverse();
    expect(actions).toEqual(
      expect.arrayContaining([
        "risk.created",
        "risk.owner_assigned",
        "risk.lifecycle_changed",
        "assessment.started",
        "assessment.draft_saved",
        "assessment.submitted",
        "approval.requested",
        "approval.approved",
        "assessment.approved",
        "risk.assessment_applied",
        "treatment.created",
      ]),
    );
    expect(actions[0]).toBe("risk.created");
    const applied = events.find((e) => e.action === "risk.assessment_applied")!;
    expect(applied.actorId).toBe(approver.userId);
    expect(applied.approvalReference).toBe(approvalId);
    expect(applied.previousValues).toMatchObject({ residualScore: null });
    expect(applied.newValues).toMatchObject({ residualScore: 12, residualRating: "HIGH" });
    const ownerEvent = events.find((e) => e.action === "risk.owner_assigned")!;
    expect(ownerEvent.rationale).toBe("Owns event operations.");
    expect(events.every((e) => e.actorLabel.length > 0 && e.correlationId)).toBe(true);
  });
});

describe("historical integrity and reassessment", () => {
  it("keeps approved assessments unchanged when the methodology changes, and uses the new version only for new assessments", async () => {
    const db = getDb();
    const risk = await createRisk(manager, riskInput(org.category("Cloud security").id, { title: "Publicly exposed cloud storage with customer data", ownerId: owner.userId }));
    await identifyRisk(manager, risk.id);
    const first = await startAssessment(assessor, risk.id);
    await saveAssessmentDraft(assessor, first.id, completeDraft(1, controlId, owner.userId));
    const submitted = await submitAssessment(assessor, first.id);
    await decideApproval(approver, submitted.approvalId, { decision: "APPROVE" });

    // The cyber risk manager proposes version 2 with stricter thresholds; the CISO approves it.
    // Only the approval makes it the version new assessments use.
    const proposal = await proposeScoringChange(manager, {
      likelihoodLevels: DEFAULT_LIKELIHOOD_LEVELS,
      impactLevels: DEFAULT_IMPACT_LEVELS,
      thresholds: { lowMax: 3, moderateMax: 7, highMax: 11 },
      changeSummary: "Tighter thresholds after the first quarter review.",
      rationale: "Stricter thresholds proposed after the first quarter review of residual positions.",
    });
    const pendingBefore = await db.scoringModelVersion.findUniqueOrThrow({ where: { id: proposal.id } });
    expect(pendingBefore).toMatchObject({ status: "PENDING_APPROVAL", isActive: false, version: 2 });
    const v2 = { id: proposal.id };
    await decideScoringChange(ciso, proposal.id, { decision: "APPROVE", rationale: "Thresholds reviewed and approved for new assessments." });

    const untouched = await db.riskAssessment.findUniqueOrThrow({ where: { id: first.id } });
    expect(untouched).toMatchObject({ scoringModelVersionId: org.scoringVersion.id, residualScore: 12, residualRating: "HIGH", status: "APPROVED" });
    expect((await db.risk.findUniqueOrThrow({ where: { id: risk.id } })).residualRating).toBe("HIGH");

    // Reassessment carries the previous position forward but is scored under version 2.
    const second = await startAssessment(assessor, risk.id);
    expect(second).toMatchObject({ version: 2, scoringModelVersionId: v2.id, residualScore: 12, residualRating: "CRITICAL" });
    // The rationale and next review date are not carried forward: each assessment must document its own.
    await expectError(submitAssessment(assessor, second.id), "WORKFLOW", /not ready/);
    await saveAssessmentDraft(assessor, second.id, {
      rowVersion: 1,
      rationale: "Reassessed under methodology version 2; exposure and control evidence unchanged.",
      nextAssessmentDate: "2099-06-30",
    });
    const resubmitted = await submitAssessment(assessor, second.id);
    expect(resubmitted.appetite.status).toBe("OUTSIDE_APPETITE");

    // Critical residual now requires the CISO.
    await expectError(decideApproval(approver, resubmitted.approvalId, { decision: "APPROVE" }), "FORBIDDEN", /CISO/);
    await decideApproval(ciso, resubmitted.approvalId, { decision: "APPROVE" });

    const history = await db.riskAssessment.findMany({ where: { riskId: risk.id }, orderBy: { version: "asc" } });
    expect(history.map((h) => [h.version, h.status, h.residualRating, h.scoringModelVersionId])).toEqual([
      [1, "SUPERSEDED", "HIGH", org.scoringVersion.id],
      [2, "APPROVED", "CRITICAL", v2.id],
    ]);
    expect((await db.risk.findUniqueOrThrow({ where: { id: risk.id } })).residualRating).toBe("CRITICAL");
    // The original treatment and its original due date are preserved alongside the new one.
    expect(await db.riskTreatment.count({ where: { riskId: risk.id } })).toBe(2);
  });

  it("returns a rejected assessment to the assessor and leaves the official position unchanged", async () => {
    const db = getDb();
    const risk = await createRisk(manager, riskInput(org.category("Privileged access").id, { title: "Shared administrator accounts on finance systems", ownerId: owner.userId }));
    await identifyRisk(manager, risk.id);
    const a = await startAssessment(assessor, risk.id);
    await saveAssessmentDraft(assessor, a.id, completeDraft(1, controlId, owner.userId));
    const submitted = await submitAssessment(assessor, a.id);
    await expectError(decideApproval(ciso, submitted.approvalId, { decision: "REJECT" }), "VALIDATION");
    await decideApproval(ciso, submitted.approvalId, { decision: "REJECT", rationale: "Evidence for backup control is out of date." });

    const after = await db.risk.findUniqueOrThrow({ where: { id: risk.id } });
    expect(after).toMatchObject({ lifecycleStatus: "ASSESSMENT", assessmentState: "RETURNED", approvalStatus: "REJECTED", residualScore: null, appetiteStatus: "NOT_EVALUATED" });
    expect(await db.riskTreatment.count({ where: { riskId: risk.id } })).toBe(0);

    const redo = await startAssessment(assessor, risk.id);
    expect(redo).toMatchObject({ version: 2, status: "DRAFT", residualLikelihood: 3 });
  });

  it("keeps an accepted risk in the appetite breach count", async () => {
    const risk = await createRisk(manager, riskInput(org.category("Technology obsolescence").id, { title: "Unsupported operating system on venue control PCs", ownerId: owner.userId }));
    await identifyRisk(manager, risk.id);
    const a = await startAssessment(assessor, risk.id);
    await saveAssessmentDraft(
      assessor,
      a.id,
      completeDraft(1, controlId, owner.userId, {
        treatmentStrategy: "ACCEPT",
        treatmentRationale: "Replacement is scheduled with the venue refresh; cost of earlier treatment exceeds benefit.",
        treatmentAction: "",
        treatmentOwnerId: "",
        treatmentTargetDate: "",
        targetLikelihood: "",
        targetImpact: "",
        targetRationale: "",
      }),
    );
    const submitted = await submitAssessment(assessor, a.id);
    // The CISO decides, so this test does not depend on which methodology version is active.
    await decideApproval(ciso, submitted.approvalId, { decision: "APPROVE" });

    const after = await getDb().risk.findUniqueOrThrow({ where: { id: risk.id } });
    expect(after).toMatchObject({
      treatmentStrategy: "ACCEPT",
      acceptanceStatus: "FORMAL_ACCEPTANCE_REQUIRED",
      appetiteStatus: "OUTSIDE_APPETITE",
      lifecycleStatus: "MONITORING",
      residualScore: 12,
      targetScore: 12,
    });
    const breaches = await listRisks(ciso, { appetiteStatus: "OUTSIDE_APPETITE" });
    expect(breaches.rows.map((r) => r.id)).toContain(risk.id);
    const untreated = await listRisks(ciso, { breachWithoutTreatment: true });
    expect(untreated.rows.map((r) => r.id)).toContain(risk.id);
  });
});
