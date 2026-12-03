import { beforeAll, describe, expect, it } from "vitest";
import { listRiskActivity } from "@/server/audit/query";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { decideApproval, saveAssessmentDraft, startAssessment, submitAssessment } from "@/server/domains/assessment/service";
import { createControl } from "@/server/domains/control/service";
import { isValidAuthorization, periodCovers } from "@/server/domains/exception/lifecycle";
import {
  countRiskReassessmentFlags,
  createExceptionDraft,
  decideExceptionStep,
  getExceptionByNumber,
  linkExceptionRisk,
  listExceptionActivity,
  listExceptions,
  listExceptionsForRisk,
  listRenewalRequests,
  recordExceptionReview,
  reinstateException,
  requestExceptionClosure,
  requestExceptionInformation,
  revokeException,
  saveExceptionDraft,
  startExceptionRenewal,
  submitException,
  suspendException,
  validateExceptionClosure,
  withdrawExceptionRenewal,
} from "@/server/domains/exception/service";
import { createRisk, identifyRisk } from "@/server/domains/risk/service";
import { isoDay, todayUtc } from "@/server/validation";
import { completeDraft, completeExceptionDraft, createTestOrg, riskInput } from "./helpers";

type Org = Awaited<ReturnType<typeof createTestOrg>>;

let org: Org;
let other: Org;
let requester: RequestContext;
let riskOwner: RequestContext;
let crm: RequestContext;
let crm2: RequestContext;
let approver: RequestContext;
let ciso: RequestContext;
let reader: RequestContext;
let otherManager: RequestContext;
let controlId: string;
let categoryId: string;

const DAY = 86_400_000;
const later = (days: number, from = new Date()) => new Date(from.getTime() + days * DAY);
const isoOffset = (days: number, from = new Date()) => isoDay(later(days, from));
const day = (days: number) => later(days, todayUtc()).getTime();
const RENEWAL = {
  justification: "Replacement scanners slipped a quarter because of supplier delays.",
  progressSummary: "Twenty of forty scanners replaced; segmentation reviewed monthly.",
};

async function expectError(promise: Promise<unknown>, code: string, message?: RegExp) {
  await expect(promise).rejects.toMatchObject({ code, ...(message ? { message: expect.stringMatching(message) } : {}) });
}

const reload = (num: string) => getExceptionByNumber(ciso, num);

async function draft(overrides: Record<string, unknown> = {}, emergency = false) {
  const created = await createExceptionDraft(requester, { title: "Legacy ticket scanners without EDR", categoryId, emergency });
  return saveExceptionDraft(requester, created.id, completeExceptionDraft(1, { controlId, exceptionOwnerId: requester.userId, riskOwnerId: riskOwner.userId }, overrides));
}

async function decide(who: RequestContext, num: string, kind: string, decision: "APPROVE" | "REJECT" = "APPROVE", now = new Date()) {
  const ex = await reload(num);
  const step = ex.steps.find((s) => s.exceptionVersionId === ex.currentVersionId && s.kind === kind && s.status === "PENDING")
    ?? ex.steps.find((s) => s.exceptionVersionId === ex.currentVersionId && s.kind === kind);
  if (!step) throw new Error(`no ${kind} step`);
  return decideExceptionStep(who, ex.id, { stepId: step.id, versionId: ex.currentVersionId, rowVersion: ex.rowVersion, decision, rationale: "Reviewed against the standard and the evidence." }, now);
}

/** A Moderate exception approved today for 60 days (security concurrence, then the named owner). */
async function activated(overrides: Record<string, unknown> = {}) {
  const saved = await draft(overrides);
  await submitException(requester, saved.id, { rowVersion: saved.rowVersion });
  await decide(crm, saved.exceptionNumber, "SECURITY_CONCURRENCE");
  await decide(riskOwner, saved.exceptionNumber, "RISK_ACCEPTANCE");
  const ex = await reload(saved.exceptionNumber);
  expect(ex.status).toBe("ACTIVE");
  return ex;
}

/** Starts a renewal, proposes `expiryDays` from today, and submits it. */
async function renewalSubmitted(num: string, expiryDays: number, who = requester) {
  let ex = await reload(num);
  await startExceptionRenewal(who, ex.id, { rowVersion: ex.rowVersion, ...RENEWAL });
  ex = await reload(num);
  const saved = await saveExceptionDraft(who, ex.id, { rowVersion: ex.rowVersion, requestedExpirationDate: isoOffset(expiryDays) });
  await submitException(who, ex.id, { rowVersion: saved.rowVersion });
  return reload(num);
}

const currentSteps = (ex: Awaited<ReturnType<typeof reload>>) => ex.steps.filter((s) => s.exceptionVersionId === ex.currentVersionId);

beforeAll(async () => {
  org = await createTestOrg("Exception Lifecycle Org");
  other = await createTestOrg("Other Lifecycle Org");
  requester = await org.user("requester", ["SECURITY_ANALYST"]);
  riskOwner = await org.user("risk-owner", ["BUSINESS_RISK_OWNER"]);
  crm = await org.user("crm", ["CYBER_RISK_MANAGER"]);
  crm2 = await org.user("crm2", ["CYBER_RISK_MANAGER"]);
  approver = await org.user("approver", ["RISK_APPROVER"]);
  ciso = await org.user("ciso", ["CISO"]);
  reader = await org.user("reader", ["READ_ONLY_USER"]);
  otherManager = await other.user("other-crm", ["CYBER_RISK_MANAGER", "CISO"]);
  controlId = (await createControl(crm, { name: "Network segmentation of venue devices", nature: "PREVENTIVE" })).id;
  categoryId = (await getDb().exceptionCategory.findFirstOrThrow({ where: { organizationId: org.organizationId, code: "ENDPOINT" } })).id;
});

describe("policy", () => {
  it("bootstraps a new organization with the Phase 2 policy fields", async () => {
    const policy = await getDb().exceptionPolicyVersion.findFirstOrThrow({ where: { organizationId: org.organizationId, isActive: true } });
    expect(policy.policy).toMatchObject({ emergencyApproverRoles: ["CISO"], renewalEscalation: { fromRenewal: 3, roles: ["CISO"] }, nonWaivableRequirements: [] });
  });
});

describe("renewal", () => {
  it("renews through a new approved version without losing history or extending early", async () => {
    const first = await activated();
    const expiry = first.currentExpirationDate!;
    await startExceptionRenewal(requester, first.id, { rowVersion: first.rowVersion, ...RENEWAL });
    let ex = await reload(first.exceptionNumber);
    expect(ex.status).toBe("ACTIVE");
    expect(ex.renewals[0]).toMatchObject({ status: "DRAFT", sequence: 1, requestedById: requester.userId });
    expect(isoDay(ex.requestedEffectiveDate)).toBe(isoDay(new Date(expiry.getTime() + DAY)));
    expect(ex.requestedExpirationDate).toBeNull();

    await expectError(saveExceptionDraft(requester, ex.id, { rowVersion: ex.rowVersion, requestedEffectiveDate: isoOffset(0) }), "VALIDATION", /cannot be changed/);
    await expectError(startExceptionRenewal(requester, ex.id, { rowVersion: ex.rowVersion, ...RENEWAL }), "WORKFLOW", /already open/);
    const saved = await saveExceptionDraft(requester, ex.id, { rowVersion: ex.rowVersion, requestedExpirationDate: isoOffset(120) });
    await submitException(requester, ex.id, { rowVersion: saved.rowVersion });

    ex = await reload(first.exceptionNumber);
    expect(ex.status).toBe("RENEWAL_PENDING");
    expect(isValidAuthorization(ex, todayUtc())).toBe(true);
    expect(ex.currentExpirationDate?.getTime()).toBe(expiry.getTime());
    expect(ex.versions.map((v) => v.reason)).toEqual(["RENEWAL", "SUBMISSION"]);
    expect(currentSteps(ex).map((s) => [s.kind, s.status])).toEqual([
      ["SECURITY_CONCURRENCE", "PENDING"],
      ["RISK_ACCEPTANCE", "WAITING"],
    ]);
    await expectError(requestExceptionInformation(crm, ex.id, { rowVersion: ex.rowVersion, question: "Which venues are still affected?" }), "WORKFLOW", /renewal/i);

    expect((await decide(crm, ex.exceptionNumber, "SECURITY_CONCURRENCE")).status).toBe("RENEWAL_PENDING");
    expect((await decide(riskOwner, ex.exceptionNumber, "RISK_ACCEPTANCE")).status).toBe("ACTIVE");

    ex = await reload(first.exceptionNumber);
    expect(ex.renewalCount).toBe(1);
    expect(ex.approvedEffectiveDate?.getTime()).toBe(first.approvedEffectiveDate?.getTime());
    expect(ex.originalExpirationDate?.getTime()).toBe(expiry.getTime());
    expect(isoDay(ex.currentExpirationDate)).toBe(isoOffset(120));
    expect(ex.firstAuthorizedAt?.getTime()).toBe(first.firstAuthorizedAt?.getTime());
    expect(ex.approvedVersionId).toBe(ex.currentVersionId);
    expect(ex.periods).toHaveLength(2);
    const renewed = ex.periods.find((p) => p.exceptionVersionId === ex.currentVersionId)!;
    expect(isoDay(renewed.effectiveFrom)).toBe(isoDay(new Date(expiry.getTime() + DAY)));
    expect(ex.acceptances).toHaveLength(2);
    expect(ex.renewals[0]).toMatchObject({ status: "APPROVED", periodId: renewed.id });

    const events = await listExceptionActivity(crm, ex.id);
    expect(events.map((e) => e.action)).toEqual(expect.arrayContaining(["exception.renewal_started", "exception.renewal_submitted", "exception.renewed"]));
    expect(events.find((e) => e.action === "exception.renewed")?.newValues).toMatchObject({ renewalCount: 1, gapDays: 0, originalExpirationDate: isoDay(expiry) });
  });

  it("never backdates a renewal approved after a lapse, and records the gap", async () => {
    const first = await activated({ requestedExpirationDate: isoOffset(10), remediationTargetDate: isoOffset(5) });
    await renewalSubmitted(first.exceptionNumber, 40);
    await decide(crm, first.exceptionNumber, "SECURITY_CONCURRENCE");

    const lapsed = later(15);
    const lapsedRows = await listExceptions(crm, { q: first.exceptionNumber }, lapsed);
    expect(lapsedRows.rows[0]).toMatchObject({ effectiveStatus: "EXPIRED", valid: false });

    expect((await decide(riskOwner, first.exceptionNumber, "RISK_ACCEPTANCE", "APPROVE", lapsed)).status).toBe("ACTIVE");
    const ex = await reload(first.exceptionNumber);
    const renewed = ex.periods.find((p) => p.exceptionVersionId === ex.currentVersionId)!;
    expect(renewed.effectiveFrom.getTime()).toBe(day(15));
    expect(ex.periods.some((p) => periodCovers(p, new Date(day(12))))).toBe(false);
    const renewedEvent = (await listExceptionActivity(crm, ex.id)).find((e) => e.action === "exception.renewed");
    expect(renewedEvent?.newValues).toMatchObject({ gapDays: 4, periodStart: isoDay(new Date(day(15))) });
  });

  it("returns to the unchanged authorization when a renewal is withdrawn or rejected", async () => {
    const first = await activated();
    await startExceptionRenewal(requester, first.id, { rowVersion: first.rowVersion, ...RENEWAL });
    let ex = await reload(first.exceptionNumber);
    await expectError(withdrawExceptionRenewal(reader, ex.id, { rowVersion: ex.rowVersion, reason: "No longer needed at all." }), "NOT_FOUND");
    await expectError(withdrawExceptionRenewal(approver, ex.id, { rowVersion: ex.rowVersion, reason: "No longer needed at all." }), "FORBIDDEN");
    await withdrawExceptionRenewal(requester, ex.id, { rowVersion: ex.rowVersion, reason: "Remediation will finish in time." });
    ex = await reload(first.exceptionNumber);
    expect(ex.status).toBe("ACTIVE");
    expect(ex.renewals[0]?.status).toBe("WITHDRAWN");
    await expectError(saveExceptionDraft(requester, ex.id, { rowVersion: ex.rowVersion, title: "Edited after withdrawal" }), "WORKFLOW");

    ex = await renewalSubmitted(first.exceptionNumber, 120);
    expect(ex.renewals[0]).toMatchObject({ sequence: 2, status: "PENDING" });
    expect((await decide(crm, ex.exceptionNumber, "SECURITY_CONCURRENCE", "REJECT")).status).toBe("ACTIVE");
    ex = await reload(first.exceptionNumber);
    expect(ex.renewals[0]?.status).toBe("REJECTED");
    expect(ex.renewalCount).toBe(0);
    expect(ex.currentExpirationDate?.getTime()).toBe(first.currentExpirationDate?.getTime());
    expect(ex.approvedVersionId).toBe(first.approvedVersionId);
    expect(isValidAuthorization(ex, todayUtc())).toBe(true);
  });

  it("requires the CISO from the third renewal and keeps the submitter out of the decision", async () => {
    const first = await activated();
    await getDb().exception.update({ where: { id: first.id }, data: { renewalCount: 2 } });
    const ex = await renewalSubmitted(first.exceptionNumber, 120, crm);
    const tier = currentSteps(ex).find((s) => s.kind === "TIER_APPROVAL");
    expect(tier?.eligibleRoles).toEqual(["CISO"]);

    await expectError(decide(crm, ex.exceptionNumber, "SECURITY_CONCURRENCE"), "FORBIDDEN", /submitted/);
    await decide(crm2, ex.exceptionNumber, "SECURITY_CONCURRENCE");
    await decide(riskOwner, ex.exceptionNumber, "RISK_ACCEPTANCE");
    await expectError(decide(approver, ex.exceptionNumber, "TIER_APPROVAL"), "FORBIDDEN", /CISO/);
    expect((await decide(ciso, ex.exceptionNumber, "TIER_APPROVAL")).status).toBe("ACTIVE");
    expect((await reload(ex.exceptionNumber)).renewalCount).toBe(3);
  });

  it("refuses renewal of another organization's exception, and of a lapsed one", async () => {
    const first = await activated({ requestedExpirationDate: isoOffset(5), remediationTargetDate: isoOffset(5) });
    await expectError(startExceptionRenewal(otherManager, first.id, { rowVersion: first.rowVersion, ...RENEWAL }), "NOT_FOUND");
    await expectError(startExceptionRenewal(requester, first.id, { rowVersion: first.rowVersion - 1, ...RENEWAL }), "CONFLICT");
    await expectError(startExceptionRenewal(requester, first.id, { rowVersion: first.rowVersion, ...RENEWAL }, later(10)), "WORKFLOW", /active/);
    expect((await listRenewalRequests(otherManager)).some((r) => r.exceptionId === first.id)).toBe(false);
  });
});

describe("emergency path", () => {
  it("limits the duration, needs only the CISO, and revokes when the retrospective review is rejected", async () => {
    const saved = await draft({ requestedExpirationDate: isoOffset(3), remediationTargetDate: isoOffset(2) }, true);
    const refused = await submitException(requester, saved.id, { rowVersion: saved.rowVersion }).catch((e: unknown) => e);
    expect(refused).toMatchObject({ code: "WORKFLOW" });
    expect((refused as { issues: { path: string }[] }).issues.map((i) => i.path)).toContain("step5");

    const fixed = await saveExceptionDraft(requester, saved.id, { rowVersion: saved.rowVersion, requestedExpirationDate: isoOffset(2) });
    await submitException(requester, saved.id, { rowVersion: fixed.rowVersion });
    let ex = await reload(saved.exceptionNumber);
    expect(ex.emergency).toBe(true);
    expect(ex.steps.map((s) => [s.kind, s.status, s.eligibleRoles])).toEqual([["EMERGENCY_APPROVAL", "PENDING", ["CISO"]]]);

    await expectError(decide(crm, ex.exceptionNumber, "EMERGENCY_APPROVAL"), "FORBIDDEN");
    expect((await decide(ciso, ex.exceptionNumber, "EMERGENCY_APPROVAL")).status).toBe("ACTIVE");
    ex = await reload(saved.exceptionNumber);
    expect(ex.acceptances[0]?.acceptedById).toBe(ciso.userId);
    expect(ex.steps.find((s) => s.kind === "RETROSPECTIVE_REVIEW")).toMatchObject({ status: "PENDING", sequence: 2 });

    await expectError(startExceptionRenewal(requester, ex.id, { rowVersion: ex.rowVersion, ...RENEWAL }), "WORKFLOW", /Emergency/);
    await expect(getDb().exception.update({ where: { id: ex.id }, data: { currentExpirationDate: new Date(day(10)) } })).rejects.toThrow(/Exception_emergency_duration/);
    await expect(getDb().exception.update({ where: { id: ex.id }, data: { emergency: false } })).rejects.toThrow(/emergency/i);

    await requestExceptionClosure(requester, ex.id, { rowVersion: ex.rowVersion, summary: "Scanners replaced at every venue.", evidence: "CHG-2026-0042" });
    ex = await reload(saved.exceptionNumber);
    await expectError(validateExceptionClosure(crm, ex.id, { rowVersion: ex.rowVersion, decision: "CLOSE", note: "Checked the change record." }), "WORKFLOW", /retrospective/);
    await validateExceptionClosure(crm, ex.id, { rowVersion: ex.rowVersion, decision: "RETURN", note: "Retrospective review comes first." });

    await expectError(decide(ciso, ex.exceptionNumber, "RETROSPECTIVE_REVIEW"), "FORBIDDEN", /already decided/);
    expect((await decide(crm, ex.exceptionNumber, "RETROSPECTIVE_REVIEW", "REJECT")).status).toBe("REVOKED");
    ex = await reload(saved.exceptionNumber);
    expect(ex).toMatchObject({ status: "REVOKED", revokedById: crm.userId });
    expect(ex.periods[0]?.termination?.reason).toBe("REVOKED");
    expect(isValidAuthorization(ex, todayUtc())).toBe(false);
  });
});

describe("suspension and revocation", () => {
  it("suspends and reinstates without extending the authorization", async () => {
    const first = await activated();
    await expectError(suspendException(requester, first.id, { rowVersion: first.rowVersion, reason: "Monitoring has stopped working." }), "FORBIDDEN");
    await expectError(suspendException(otherManager, first.id, { rowVersion: first.rowVersion, reason: "Monitoring has stopped working." }), "NOT_FOUND");
    await expectError(suspendException(crm, first.id, { rowVersion: first.rowVersion - 1, reason: "Monitoring has stopped working." }), "CONFLICT");
    await suspendException(crm, first.id, { rowVersion: first.rowVersion, reason: "Monitoring has stopped working." });
    let ex = await reload(first.exceptionNumber);
    expect(ex).toMatchObject({ status: "SUSPENDED", suspendedById: crm.userId, suspensionReason: "Monitoring has stopped working." });
    expect(isValidAuthorization(ex, todayUtc())).toBe(false);
    expect((await listExceptions(crm, { q: ex.exceptionNumber, validity: "valid" })).total).toBe(0);
    await expectError(startExceptionRenewal(requester, ex.id, { rowVersion: ex.rowVersion, ...RENEWAL }), "WORKFLOW");

    expect((await reinstateException(crm, ex.id, { rowVersion: ex.rowVersion, reason: "Monitoring restored and checked." })).status).toBe("ACTIVE");
    ex = await reload(first.exceptionNumber);
    expect(ex.currentExpirationDate?.getTime()).toBe(first.currentExpirationDate?.getTime());
    expect(ex.suspendedAt).toBeNull();
    expect(isValidAuthorization(ex, todayUtc())).toBe(true);

    await suspendException(crm, ex.id, { rowVersion: ex.rowVersion, reason: "Monitoring has stopped again." });
    ex = await reload(first.exceptionNumber);
    await expectError(reinstateException(crm, ex.id, { rowVersion: ex.rowVersion, reason: "Monitoring restored much later." }, later(61)), "WORKFLOW", /expired while suspended/);
    const actions = (await listExceptionActivity(crm, ex.id)).map((e) => e.action);
    expect(actions).toEqual(expect.arrayContaining(["exception.suspended", "exception.reinstated"]));
  });

  it("revokes only by the CISO, ending the authorization today and cancelling a pending renewal", async () => {
    const first = await activated();
    let ex = await renewalSubmitted(first.exceptionNumber, 120);
    await expectError(revokeException(crm, ex.id, { rowVersion: ex.rowVersion, reason: "Compensating control removed." }), "FORBIDDEN");
    await revokeException(ciso, ex.id, { rowVersion: ex.rowVersion, reason: "Compensating control removed." });
    ex = await reload(first.exceptionNumber);
    expect(ex).toMatchObject({ status: "REVOKED", revokedById: ciso.userId, revocationReason: "Compensating control removed." });
    expect(ex.closedAt).not.toBeNull();
    expect(ex.periods[0]?.termination).toMatchObject({ reason: "REVOKED", terminatedById: ciso.userId });
    expect(ex.periods[0]?.termination?.terminatedOn.getTime()).toBe(todayUtc().getTime());
    expect(ex.renewals[0]?.status).toBe("CANCELLED");
    expect(currentSteps(ex).every((s) => s.status === "INVALIDATED")).toBe(true);
    expect(isValidAuthorization(ex, todayUtc())).toBe(false);
    await expectError(suspendException(crm, ex.id, { rowVersion: ex.rowVersion, reason: "Too late to suspend now." }), "WORKFLOW");
    await expect(getDb().exceptionPeriodTermination.deleteMany({ where: { exceptionId: ex.id } })).rejects.toThrow(/permission denied/);
  });
});

describe("closure validation", () => {
  it("needs someone independent of the closure request, the requester and the owner", async () => {
    const first = await activated();
    await expectError(requestExceptionClosure(reader, first.id, { rowVersion: first.rowVersion, summary: "Scanners replaced everywhere.", evidence: "CHG-1" }), "NOT_FOUND");
    await expectError(requestExceptionClosure(approver, first.id, { rowVersion: first.rowVersion, summary: "Scanners replaced everywhere.", evidence: "CHG-1" }), "FORBIDDEN");
    await requestExceptionClosure(requester, first.id, { rowVersion: first.rowVersion, summary: "Scanners replaced everywhere.", evidence: "CHG-2026-0042" });
    let ex = await reload(first.exceptionNumber);
    expect(ex).toMatchObject({ status: "PENDING_CLOSURE_VALIDATION", statusBeforeClosure: "ACTIVE", closureRequestedById: requester.userId });
    expect(isValidAuthorization(ex, todayUtc())).toBe(true);
    await expectError(validateExceptionClosure(requester, ex.id, { rowVersion: ex.rowVersion, decision: "CLOSE", note: "I checked my own work." }), "FORBIDDEN");

    expect((await validateExceptionClosure(crm, ex.id, { rowVersion: ex.rowVersion, decision: "RETURN", note: "Two venues still run old scanners." })).status).toBe("ACTIVE");
    ex = await reload(first.exceptionNumber);
    expect(ex.closureRequestedById).toBeNull();

    await requestExceptionClosure(crm, ex.id, { rowVersion: ex.rowVersion, summary: "All venues verified on site.", evidence: "Site survey SS-7" });
    ex = await reload(first.exceptionNumber);
    await expectError(validateExceptionClosure(crm, ex.id, { rowVersion: ex.rowVersion, decision: "CLOSE", note: "Checked the site survey." }), "FORBIDDEN", /requested the closure/);
    await expectError(validateExceptionClosure(crm2, ex.id, { rowVersion: ex.rowVersion - 1, decision: "CLOSE", note: "Checked the site survey." }), "CONFLICT");
    expect((await validateExceptionClosure(crm2, ex.id, { rowVersion: ex.rowVersion, decision: "CLOSE", note: "Checked the site survey." })).status).toBe("CLOSED");
    ex = await reload(first.exceptionNumber);
    expect(ex).toMatchObject({ status: "CLOSED", closureValidatedById: crm2.userId });
    expect(ex.periods[0]?.termination?.reason).toBe("CLOSED");
    expect(isValidAuthorization(ex, todayUtc())).toBe(false);
  });

  it("is enforced by the database as well", async () => {
    const first = await activated();
    await requestExceptionClosure(crm, first.id, { rowVersion: first.rowVersion, summary: "Remediated and verified.", evidence: "CHG-9" });
    const now = new Date();
    await expect(
      getDb().exception.update({ where: { id: first.id }, data: { status: "CLOSED", closedAt: now, closureValidatedAt: now, closureValidatedById: crm.userId, closureValidationNote: "Self-validated closure." } }),
    ).rejects.toThrow(/Exception_closure_validation_segregation_of_duties/);
  });
});

describe("periodic review", () => {
  it("records reviews, schedules the next one within the authorization and reports overdue reviews", async () => {
    const first = await activated();
    expect(first.nextReviewDate?.getTime()).toBe(first.currentExpirationDate?.getTime());
    await expectError(recordExceptionReview(reader, first.id, { rowVersion: first.rowVersion, outcome: "CONTINUE", notes: "Controls operating as described." }), "NOT_FOUND");
    await expectError(recordExceptionReview(approver, first.id, { rowVersion: first.rowVersion, outcome: "CONTINUE", notes: "Controls operating as described." }), "FORBIDDEN");
    await expectError(recordExceptionReview(crm, first.id, { rowVersion: first.rowVersion, outcome: "CONTINUE", notes: "Controls operating as described.", nextReviewDate: isoOffset(90) }), "VALIDATION");
    await expectError(recordExceptionReview(crm, first.id, { rowVersion: first.rowVersion, outcome: "CONTINUE", notes: "Controls operating as described.", nextReviewDate: isoOffset(0) }), "VALIDATION");
    await recordExceptionReview(crm, first.id, { rowVersion: first.rowVersion, outcome: "ACTION_REQUIRED", notes: "Firewall log review lapsed for two weeks.", nextReviewDate: isoOffset(30) });

    let ex = await reload(first.exceptionNumber);
    expect(isoDay(ex.nextReviewDate)).toBe(isoOffset(30));
    expect(ex.reviews[0]).toMatchObject({ outcome: "ACTION_REQUIRED", reviewedById: crm.userId });
    expect(ex.reviews[0]?.dueDate?.getTime()).toBe(first.nextReviewDate?.getTime());

    await recordExceptionReview(requester, ex.id, { rowVersion: ex.rowVersion, outcome: "CONTINUE", notes: "Log review resumed and checked.", nextReviewDate: isoOffset(30) });
    ex = await reload(first.exceptionNumber);
    expect(ex.reviews).toHaveLength(2);

    const ids = async (now: Date) => (await listExceptions(crm, { reviewOverdue: "true", pageSize: 100 }, now)).rows.map((r) => r.id);
    expect(await ids(new Date())).not.toContain(ex.id);
    expect(await ids(later(31))).toContain(ex.id);
    expect((await listExceptions(crm, { overdue: "true", pageSize: 100 }, later(31))).rows.map((r) => r.id)).toContain(ex.id);
    await expect(getDb().exceptionReview.updateMany({ where: { exceptionId: ex.id }, data: { notes: "Tampered review note." } })).rejects.toThrow(/permission denied/);
  });
});

describe("reassessment of linked risks", () => {
  it("flags an unassessed risk when an exception is authorized, never writes the risk's scores, and clears on approval", async () => {
    const risk = await createRisk(crm, riskInput(org.category("Endpoint security").id, { ownerId: riskOwner.userId, title: "Unmanaged venue scanners spread malware" }));
    const saved = await draft();
    await linkExceptionRisk(requester, saved.id, { riskNumber: risk.riskNumber, rationale: "The exception covers the scanners in this risk." });
    expect((await listExceptionsForRisk(crm, risk.id)).rows[0]?.reassessmentRequired).toBe(false);

    const ex = await reload(saved.exceptionNumber);
    await submitException(requester, ex.id, { rowVersion: ex.rowVersion });
    await decide(crm, ex.exceptionNumber, "SECURITY_CONCURRENCE");
    await decide(riskOwner, ex.exceptionNumber, "RISK_ACCEPTANCE");

    const row = (await listExceptionsForRisk(crm, risk.id)).rows[0];
    expect(row).toMatchObject({ reassessmentRequired: true, reassessmentReason: expect.stringMatching(/no approved assessment/) });
    expect(await countRiskReassessmentFlags(crm, risk.id)).toBe(1);
    expect(await countRiskReassessmentFlags(reader, risk.id)).toBe(1);
    await expectError(countRiskReassessmentFlags(otherManager, risk.id), "NOT_FOUND");
    const stored = await getDb().risk.findUniqueOrThrow({ where: { id: risk.id } });
    expect(stored.residualScore).toBeNull();
    expect((await listRiskActivity(crm, risk.id)).map((e) => e.action)).toContain("risk.reassessment_flagged");
    expect((await listExceptions(crm, { reassessment: "true", pageSize: 100 })).rows.map((r) => r.id)).toContain(ex.id);

    await identifyRisk(crm, risk.id);
    const assessment = await startAssessment(crm, risk.id);
    const current = await getDb().riskAssessment.findUniqueOrThrow({ where: { id: assessment.id } });
    await saveAssessmentDraft(crm, assessment.id, completeDraft(current.rowVersion, controlId, riskOwner.userId));
    const submittedAssessment = await submitAssessment(crm, assessment.id);
    await decideApproval(approver, submittedAssessment.approvalId, { decision: "APPROVE", rationale: "Evidence reviewed; plan is proportionate." });

    expect(await countRiskReassessmentFlags(crm, risk.id)).toBe(0);
    expect((await listRiskActivity(crm, risk.id)).map((e) => e.action)).toContain("risk.reassessment_resolved");
  });

  it("flags when a risk is linked to an exception that is already authorized", async () => {
    const risk = await createRisk(crm, riskInput(org.category("Endpoint security").id, { ownerId: riskOwner.userId, title: "Venue network lateral movement" }));
    const ex = await activated();
    await linkExceptionRisk(requester, ex.id, { riskNumber: risk.riskNumber, rationale: "Linked after authorization for tracking." });
    expect(await countRiskReassessmentFlags(crm, risk.id)).toBe(1);
    expect((await listExceptionActivity(crm, ex.id)).map((e) => e.action)).toContain("exception.reassessment_flagged");
  });
});
