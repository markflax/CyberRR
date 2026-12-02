import { beforeAll, describe, expect, it } from "vitest";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { decideApproval, saveAssessmentDraft, startAssessment, submitAssessment } from "@/server/domains/assessment/service";
import { createControl } from "@/server/domains/control/service";
import { getDashboard } from "@/server/domains/dashboard/metrics";
import { closeRisk, createRisk, identifyRisk, listRisks, reopenRisk, updateRisk } from "@/server/domains/risk/service";
import { progressTreatment } from "@/server/domains/treatment/service";
import { completeDraft, createTestOrg, riskInput } from "./helpers";

type Org = Awaited<ReturnType<typeof createTestOrg>>;

let org: Org;
let other: Org;
let manager: RequestContext;
let assessor: RequestContext;
let owner: RequestContext;
let approver: RequestContext;
let ciso: RequestContext;
let worker: RequestContext;
let reader: RequestContext;
let otherManager: RequestContext;
let controlId: string;

const REASON = "Supplier delivery of the replacement gateways slipped by a quarter.";
const CLOSE_REASON = "The legacy remote access gateways were decommissioned on 30 November.";
const DONE = { summary: "Legacy gateways retired and phishing-resistant MFA enforced for all remote access.", evidence: "CHG-10442 closure report" };

const expectError = (promise: Promise<unknown>, code: string, pattern?: RegExp) =>
  expect(promise).rejects.toMatchObject({ code, ...(pattern ? { message: expect.stringMatching(pattern) } : {}) });

const treatmentOf = (riskId: string) => getDb().riskTreatment.findFirstOrThrow({ where: { riskId } });
const riskOf = (id: string) => getDb().risk.findUniqueOrThrow({ where: { id } });
const audit = (recordId: string, action: string) => getDb().auditEvent.findMany({ where: { recordId, action } });
const metric = async (ctx: RequestContext, key: string, now?: Date) => (await getDashboard(ctx, now)).metrics.find((m) => m.key === key)!.value;

/** A risk taken through an approved assessment (residual 12, outside appetite) with one Mitigate treatment owned by `worker`. */
async function riskUnderTreatment(ownerId = owner.userId) {
  const risk = await createRisk(manager, riskInput(org.category("Ransomware").id, { ownerId }));
  await identifyRisk(manager, risk.id);
  const assessment = await startAssessment(assessor, risk.id);
  await saveAssessmentDraft(assessor, assessment.id, completeDraft(1, controlId, worker.userId));
  const { approvalId } = await submitAssessment(assessor, assessment.id);
  await decideApproval(approver, approvalId, { decision: "APPROVE" });
  const treatment = await treatmentOf(risk.id);
  expect((await riskOf(risk.id)).lifecycleStatus).toBe("TREATMENT_IN_PROGRESS");
  return { risk, treatment };
}

const act = async (ctx: RequestContext, treatmentId: string, input: Record<string, unknown>) => {
  const { rowVersion } = await getDb().riskTreatment.findUniqueOrThrow({ where: { id: treatmentId } });
  return progressTreatment(ctx, treatmentId, { rowVersion, ...input });
};

beforeAll(async () => {
  org = await createTestOrg("Treatment Org");
  other = await createTestOrg("Other Treatment Org");
  manager = await org.user("manager", ["CYBER_RISK_MANAGER"]);
  assessor = await org.user("assessor", ["RISK_ASSESSOR"]);
  owner = await org.user("owner", ["BUSINESS_RISK_OWNER"]);
  approver = await org.user("approver", ["RISK_APPROVER"]);
  ciso = await org.user("ciso", ["CISO"]);
  worker = await org.user("worker", ["TREATMENT_OWNER"]);
  reader = await org.user("reader", ["READ_ONLY_USER"]);
  otherManager = await other.user("other-manager", ["CYBER_RISK_MANAGER"]);
  controlId = (await createControl(manager, { name: "Immutable backups with tested restore", nature: "CORRECTIVE" })).id;
});

describe("treatment progress", () => {
  let riskId: string;
  let treatmentId: string;

  it("starts with the current due date equal to the original", async () => {
    const { risk, treatment } = await riskUnderTreatment();
    riskId = risk.id;
    treatmentId = treatment.id;
    expect(treatment).toMatchObject({ status: "PLANNED", rowVersion: 1 });
    expect(treatment.currentDueDate).toEqual(treatment.originalDueDate);
  });

  it("lets the treatment owner start work, and refuses people with no stake", async () => {
    await expectError(act(reader, treatmentId, { action: "START" }), "FORBIDDEN");
    await expectError(act(assessor, treatmentId, { action: "START" }), "FORBIDDEN");
    await expectError(act(otherManager, treatmentId, { action: "START" }), "NOT_FOUND");
    const result = await act(worker, treatmentId, { action: "START" });
    expect(result.status).toBe("IN_PROGRESS");
    expect((await treatmentOf(riskId)).startedAt).not.toBeNull();
    expect(await audit(treatmentId, "treatment.started")).toHaveLength(1);
    await expectError(act(worker, treatmentId, { action: "START" }), "WORKFLOW");
  });

  it("does not let the treatment owner move their own deadline or cancel their own treatment", async () => {
    await expectError(act(worker, treatmentId, { action: "CHANGE_DUE_DATE", newDueDate: "2099-12-31", rationale: REASON }), "FORBIDDEN");
    await expectError(act(worker, treatmentId, { action: "CANCEL", rationale: REASON }), "FORBIDDEN");
    expect((await treatmentOf(riskId)).status).toBe("IN_PROGRESS");
  });

  it("changes the due date only with a reason, keeps the original date and records the change", async () => {
    const dayAfterOriginal = new Date("2099-07-02T00:00:00Z");
    expect(await metric(manager, "treatmentOverdue", dayAfterOriginal)).toBe(1);

    await expectError(act(manager, treatmentId, { action: "CHANGE_DUE_DATE", newDueDate: "2099-12-31" }), "VALIDATION");
    await expectError(act(manager, treatmentId, { action: "CHANGE_DUE_DATE", newDueDate: "2020-01-01", rationale: REASON }), "VALIDATION");
    await expectError(act(manager, treatmentId, { action: "CHANGE_DUE_DATE", newDueDate: "2099-06-30", rationale: REASON }), "VALIDATION");
    await expectError(progressTreatment(manager, treatmentId, { action: "CHANGE_DUE_DATE", rowVersion: 1, newDueDate: "2099-12-31", rationale: REASON }), "CONFLICT");

    await act(manager, treatmentId, { action: "CHANGE_DUE_DATE", newDueDate: "2099-12-31", rationale: REASON });
    const treatment = await treatmentOf(riskId);
    expect(treatment.currentDueDate.toISOString().slice(0, 10)).toBe("2099-12-31");
    expect(treatment.originalDueDate.toISOString().slice(0, 10)).toBe("2099-06-30");
    expect(treatment.status).toBe("IN_PROGRESS");
    const changes = await getDb().treatmentDueDateChange.findMany({ where: { treatmentId } });
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ reason: REASON, changedById: manager.userId });
    const [event] = await audit(treatmentId, "treatment.due_date_changed");
    expect(event).toMatchObject({ actorId: manager.userId, rationale: REASON });

    // Overdue follows the current due date; the change itself stays on record.
    expect(await metric(manager, "treatmentOverdue", dayAfterOriginal)).toBe(0);
    expect(await metric(manager, "treatmentOverdue", new Date("2100-01-02T00:00:00Z"))).toBe(1);
  });

  it("keeps the record of due date changes append-only for the application role", async () => {
    const change = await getDb().treatmentDueDateChange.findFirstOrThrow({ where: { treatmentId } });
    await expect(getDb().treatmentDueDateChange.update({ where: { id: change.id }, data: { reason: "rewritten" } })).rejects.toThrow();
    await expect(getDb().treatmentDueDateChange.delete({ where: { id: change.id } })).rejects.toThrow();
  });

  it("records self-reported completion with evidence, moves the risk to Validation and leaves the rating alone", async () => {
    await expectError(act(worker, treatmentId, { action: "COMPLETE" }), "VALIDATION");
    await expectError(act(worker, treatmentId, { action: "COMPLETE", summary: "done", evidence: "x" }), "VALIDATION");
    const result = await act(worker, treatmentId, { action: "COMPLETE", ...DONE });
    expect(result).toMatchObject({ status: "COMPLETED_SELF_REPORTED", riskLifecycle: "VALIDATION" });
    const risk = await riskOf(riskId);
    expect(risk).toMatchObject({ lifecycleStatus: "VALIDATION", residualScore: 12, residualRating: "HIGH", appetiteStatus: "OUTSIDE_APPETITE" });
    expect(await metric(manager, "treatmentAwaitingValidation")).toBe(1);
    expect(await audit(treatmentId, "treatment.completion_reported")).toHaveLength(1);
    const lifecycle = await audit(riskId, "risk.lifecycle_changed");
    expect(lifecycle.some((e) => (e.newValues as { lifecycleStatus: string }).lifecycleStatus === "VALIDATION")).toBe(true);
  });

  it("requires validation by someone independent with review authority", async () => {
    await expectError(act(worker, treatmentId, { action: "VALIDATE", rationale: REASON }), "FORBIDDEN");
    await expectError(act(assessor, treatmentId, { action: "VALIDATE", rationale: REASON }), "FORBIDDEN");
    await expectError(act(owner, treatmentId, { action: "VALIDATE", rationale: REASON }), "FORBIDDEN");
    await expectError(act(approver, treatmentId, { action: "VALIDATE" }), "VALIDATION");
    expect((await treatmentOf(riskId)).status).toBe("COMPLETED_SELF_REPORTED");
  });

  it("enforces independent validation in the database as well", async () => {
    const mark = (validatedById: string) =>
      getDb().riskTreatment.update({ where: { id: treatmentId }, data: { status: "VALIDATED", validatedAt: new Date(), validatedById } });
    await expect(mark(worker.userId)).rejects.toThrow();
    await expect(getDb().riskTreatment.update({ where: { id: treatmentId }, data: { status: "VALIDATED" } })).rejects.toThrow();
    await expect(getDb().riskTreatment.update({ where: { id: treatmentId }, data: { status: "CANCELLED" } })).rejects.toThrow();
    await expect(getDb().riskTreatment.update({ where: { id: treatmentId }, data: { completionSummary: " " } })).rejects.toThrow();
  });

  it("returns the work when completion is rejected, with the reason on record", async () => {
    const result = await act(approver, treatmentId, { action: "REJECT_COMPLETION", rationale: "MFA is not yet enforced for contractor accounts." });
    expect(result).toMatchObject({ status: "IN_PROGRESS", riskLifecycle: "TREATMENT_IN_PROGRESS" });
    const treatment = await treatmentOf(riskId);
    expect(treatment).toMatchObject({ completedAt: null, completedById: null, completionSummary: null });
    const [event] = await audit(treatmentId, "treatment.completion_rejected");
    expect(event!.previousValues).toMatchObject({ completedById: worker.userId, completionEvidence: DONE.evidence });
    expect(await metric(manager, "treatmentAwaitingValidation")).toBe(0);
  });

  it("validates completion, moves the risk to Monitoring, and still reports the breach until reassessment", async () => {
    // While work is open the breach has an active treatment.
    const before = await metric(manager, "breachWithoutTreatment");
    await act(worker, treatmentId, { action: "COMPLETE", ...DONE });
    const result = await act(manager, treatmentId, { action: "VALIDATE", rationale: "Confirmed gateway decommission records and MFA policy export." });
    expect(result).toMatchObject({ status: "VALIDATED", riskLifecycle: "MONITORING" });
    const treatment = await treatmentOf(riskId);
    expect(treatment).toMatchObject({ validatedById: manager.userId, completedById: worker.userId });
    const risk = await riskOf(riskId);
    expect(risk).toMatchObject({ lifecycleStatus: "MONITORING", monitoringStatus: "ACTIVE", residualScore: 12, appetiteStatus: "OUTSIDE_APPETITE" });
    // Finished treatment does not clear the breach; only a new approved assessment can.
    expect(await metric(manager, "outsideAppetite")).toBeGreaterThanOrEqual(1);
    expect(await metric(manager, "breachWithoutTreatment")).toBe(before + 1);
    for (const action of ["START", "COMPLETE", "CANCEL"]) await expectError(act(manager, treatmentId, { action, ...DONE, rationale: REASON }), "WORKFLOW");
  });

  it("does not let the person who reported completion validate it, even with review authority", async () => {
    const { treatment } = await riskUnderTreatment();
    await act(manager, treatment.id, { action: "COMPLETE", ...DONE });
    await expectError(act(manager, treatment.id, { action: "VALIDATE", rationale: REASON }), "FORBIDDEN", /you reported/);
    await act(ciso, treatment.id, { action: "VALIDATE", rationale: "Independently confirmed against the change record." });
  });

  it("cancels with a reason and moves a risk with nothing left to do into Monitoring", async () => {
    const { risk, treatment } = await riskUnderTreatment();
    await expectError(act(manager, treatment.id, { action: "CANCEL" }), "VALIDATION");
    const result = await act(manager, treatment.id, { action: "CANCEL", rationale: "Superseded by the network segmentation programme." });
    expect(result).toMatchObject({ status: "CANCELLED", riskLifecycle: "MONITORING" });
    expect((await treatmentOf(risk.id)).cancellationReason).toMatch(/segmentation/);
    const lifecycle = await audit(risk.id, "risk.lifecycle_changed");
    const toMonitoring = lifecycle.map((e) => e.newValues as { lifecycleStatus: string }).find((v) => v.lifecycleStatus === "MONITORING");
    expect(toMonitoring).toMatchObject({ workflowVersion: "default-v2" });
  });
});

describe("closing and reopening a risk", () => {
  let riskId: string;
  let riskNumber: string;

  it("refuses to close a risk that is not in Monitoring or has unfinished treatment", async () => {
    const { risk, treatment } = await riskUnderTreatment();
    riskId = risk.id;
    riskNumber = risk.riskNumber;
    await expectError(closeRisk(ciso, riskId, { rationale: CLOSE_REASON }), "WORKFLOW");
    await act(worker, treatment.id, { action: "COMPLETE", ...DONE });
    await expectError(closeRisk(ciso, riskId, { rationale: CLOSE_REASON }), "WORKFLOW");
    await act(manager, treatment.id, { action: "VALIDATE", rationale: "Confirmed against the change record." });
    expect((await riskOf(riskId)).lifecycleStatus).toBe("MONITORING");
  });

  it("requires closing authority and a real reason", async () => {
    await expectError(closeRisk(manager, riskId, { rationale: CLOSE_REASON }), "FORBIDDEN");
    await expectError(closeRisk(owner, riskId, { rationale: CLOSE_REASON }), "FORBIDDEN");
    await expectError(closeRisk(ciso, riskId, { rationale: "done" }), "VALIDATION");
    await expectError(closeRisk(ciso, riskId, {}), "VALIDATION");
    expect((await riskOf(riskId)).lifecycleStatus).toBe("MONITORING");
  });

  it("does not let the accountable owner close their own risk", async () => {
    const { risk, treatment } = await riskUnderTreatment(ciso.userId);
    await act(manager, treatment.id, { action: "CANCEL", rationale: "Superseded by another programme." });
    await expectError(closeRisk(ciso, risk.id, { rationale: CLOSE_REASON }), "FORBIDDEN", /Segregation of duties/);
  });

  it("closes the risk, keeps it, records the position at closure and removes it from open exposure", async () => {
    const open = await metric(manager, "activeRisks");
    const high = await metric(manager, "highResidual");
    const closed = await metric(manager, "closedRisks");

    await closeRisk(ciso, riskId, { rationale: CLOSE_REASON });
    const risk = await riskOf(riskId);
    expect(risk).toMatchObject({ lifecycleStatus: "CLOSED", isArchived: false, residualScore: 12 });
    const [event] = await audit(riskId, "risk.closed");
    expect(event).toMatchObject({ actorId: ciso.userId, rationale: CLOSE_REASON });
    expect(event!.newValues).toMatchObject({ residualScoreAtClosure: 12, residualRatingAtClosure: "HIGH", appetiteStatusAtClosure: "OUTSIDE_APPETITE" });

    expect(await metric(manager, "activeRisks")).toBe(open - 1);
    expect(await metric(manager, "highResidual")).toBe(high - 1);
    expect(await metric(manager, "closedRisks")).toBe(closed + 1);
    expect((await listRisks(manager, { q: riskNumber })).total).toBe(0);
    expect((await listRisks(manager, { q: riskNumber, lifecycleStatus: "CLOSED" })).total).toBe(1);

    await expectError(closeRisk(ciso, riskId, { rationale: CLOSE_REASON }), "WORKFLOW");
    await expectError(updateRisk(manager, riskId, { ...riskInput(risk.categoryId), rowVersion: risk.rowVersion }), "WORKFLOW");
    await expectError(startAssessment(assessor, riskId), "WORKFLOW");
  });

  it("reopens with a reason into Assessment, where it counts as open exposure again and can be reassessed", async () => {
    await expectError(reopenRisk(assessor, riskId, { rationale: CLOSE_REASON }), "FORBIDDEN");
    await expectError(reopenRisk(manager, riskId, { rationale: "oops" }), "VALIDATION");
    await expectError(reopenRisk(otherManager, riskId, { rationale: CLOSE_REASON }), "NOT_FOUND");
    const open = await metric(manager, "activeRisks");

    await reopenRisk(manager, riskId, { rationale: "A second set of legacy gateways was found still in service at two venues." });
    expect((await riskOf(riskId)).lifecycleStatus).toBe("ASSESSMENT");
    expect(await audit(riskId, "risk.reopened")).toHaveLength(1);
    expect(await metric(manager, "activeRisks")).toBe(open + 1);
    expect((await listRisks(manager, { q: riskNumber })).total).toBe(1);
    await expectError(reopenRisk(manager, riskId, { rationale: CLOSE_REASON }), "WORKFLOW");

    const assessment = await startAssessment(assessor, riskId);
    expect(assessment).toMatchObject({ status: "DRAFT", version: 2, riskId });
  });
});
