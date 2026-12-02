import { beforeAll, describe, expect, it } from "vitest";
import { listRiskActivity } from "@/server/audit/query";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { saveAssessmentDraft, startAssessment } from "@/server/domains/assessment/service";
import { createControl } from "@/server/domains/control/service";
import {
  createExceptionDraft,
  decideExceptionStep,
  exportExceptions,
  getExceptionByNumber,
  linkExceptionRisk,
  listExceptionActivity,
  listExceptions,
  listExceptionsForRisk,
  listMyExceptionApprovalSteps,
  listRiskAcceptanceRecords,
  requestExceptionInformation,
  saveExceptionDraft,
  submitException,
  unlinkExceptionRisk,
  withdrawException,
} from "@/server/domains/exception/service";
import { effectiveStatus, isValidAuthorization } from "@/server/domains/exception/lifecycle";
import { createRisk, identifyRisk } from "@/server/domains/risk/service";
import { todayUtc } from "@/server/validation";
import { completeExceptionDraft, createTestOrg, riskInput } from "./helpers";

type Org = Awaited<ReturnType<typeof createTestOrg>>;

let org: Org;
let other: Org;
let requester: RequestContext;
let riskOwner: RequestContext;
let otherOwner: RequestContext;
let crm: RequestContext;
let crm2: RequestContext;
let approver: RequestContext;
let ciso: RequestContext;
let reader: RequestContext;
let otherManager: RequestContext;
let controlId: string;
let categoryId: string;
let risk: { id: string; riskNumber: string };

const DAY = 86_400_000;

async function expectError(promise: Promise<unknown>, code: string, message?: RegExp) {
  await expect(promise).rejects.toMatchObject({ code, ...(message ? { message: expect.stringMatching(message) } : {}) });
}

async function draft(overrides: Record<string, unknown> = {}, now = new Date(), who = requester) {
  const created = await createExceptionDraft(who, { title: "Legacy ticket scanners without EDR", categoryId }, now);
  const saved = await saveExceptionDraft(who, created.id, completeExceptionDraft(1, { controlId, exceptionOwnerId: who.userId, riskOwnerId: riskOwner.userId }, overrides, now), now);
  return saved;
}

async function submitted(overrides: Record<string, unknown> = {}, now = new Date(), who = requester) {
  const saved = await draft(overrides, now, who);
  await submitException(who, saved.id, { rowVersion: saved.rowVersion }, now);
  return getExceptionByNumber(who, saved.exceptionNumber);
}

async function decide(who: RequestContext, exceptionNumber: string, kind: string, decision: "APPROVE" | "REJECT" = "APPROVE", now = new Date(), extra: Record<string, unknown> = {}) {
  const ex = await getExceptionByNumber(ciso, exceptionNumber);
  const step = ex.steps.find((s) => s.exceptionVersionId === ex.currentVersionId && s.kind === kind);
  if (!step) throw new Error(`no ${kind} step`);
  return decideExceptionStep(
    who,
    ex.id,
    { stepId: step.id, versionId: ex.currentVersionId, rowVersion: ex.rowVersion, decision, rationale: "Reviewed against the standard and the evidence.", ...extra },
    now,
  );
}

beforeAll(async () => {
  org = await createTestOrg("Exception Org");
  other = await createTestOrg("Other Org");
  requester = await org.user("requester", ["SECURITY_ANALYST"]);
  riskOwner = await org.user("risk-owner", ["BUSINESS_RISK_OWNER"]);
  otherOwner = await org.user("other-owner", ["BUSINESS_RISK_OWNER"]);
  crm = await org.user("crm", ["CYBER_RISK_MANAGER"]);
  crm2 = await org.user("crm2", ["CYBER_RISK_MANAGER"]);
  approver = await org.user("approver", ["RISK_APPROVER"]);
  ciso = await org.user("ciso", ["CISO"]);
  reader = await org.user("reader", ["READ_ONLY_USER"]);
  otherManager = await other.user("other-crm", ["CYBER_RISK_MANAGER", "CISO"]);
  controlId = (await createControl(crm, { name: "Network segmentation of venue devices", nature: "PREVENTIVE" })).id;
  categoryId = (await getDb().exceptionCategory.findFirstOrThrow({ where: { organizationId: org.organizationId, code: "ENDPOINT" } })).id;
  risk = await createRisk(crm, riskInput(org.category("Endpoint security").id, { ownerId: riskOwner.userId }));
});

describe("bootstrap", () => {
  it("gives a new organization the default taxonomy and exception policy version 1", async () => {
    const db = getDb();
    expect(await db.exceptionCategory.count({ where: { organizationId: org.organizationId, parentId: null } })).toBe(19);
    const policy = await db.exceptionPolicyVersion.findFirstOrThrow({ where: { organizationId: org.organizationId, isActive: true } });
    expect(policy.version).toBe(1);
  });
});

describe("drafts", () => {
  it("allocates EXC-YYYY-NNNNNN, defaults to CONFIDENTIAL and persists a draft that can be resumed", async () => {
    const created = await createExceptionDraft(requester, { title: "Draft that is resumed later", categoryId });
    expect(created.exceptionNumber).toMatch(new RegExp(`^EXC-${new Date().getUTCFullYear()}-\\d{6}$`));
    const saved = await saveExceptionDraft(requester, created.id, { rowVersion: 1, wizardStep: 2, businessPurpose: "Keep the venue gates working.", scopeItems: [{ kind: "VENDOR", identifier: "Acme Gates Ltd" }] });
    const resumed = await getExceptionByNumber(requester, created.exceptionNumber);
    expect(resumed.classification).toBe("CONFIDENTIAL");
    expect(resumed.status).toBe("DRAFT");
    expect(resumed.businessPurpose).toBe("Keep the venue gates working.");
    expect(resumed.scopeItems.map((s) => s.identifier)).toEqual(["Acme Gates Ltd"]);
    expect(resumed.wizardStep).toBe(2);
    expect(resumed.rowVersion).toBe(saved.rowVersion);
    const events = await listExceptionActivity(requester, created.id);
    expect(events.map((e) => e.action)).toEqual(["exception.draft_saved", "exception.created"]);
  });

  it("scores every position with the engine and records the assessor", async () => {
    const saved = await draft();
    expect(saved.assessment).toMatchObject({ inherentScore: 16, inherentRating: "HIGH", residualScore: 8, residualRating: "MODERATE", projectedScore: 6, targetScore: 2, assessorId: requester.userId });
  });

  it("refuses a stale rowVersion", async () => {
    const saved = await draft();
    await expectError(saveExceptionDraft(requester, saved.id, { rowVersion: saved.rowVersion - 1, title: "Changed title here" }), "CONFLICT");
  });

  it("refuses assessment changes from a role without assessment rights, and other people's drafts", async () => {
    const controlOwner = await org.user("control-owner", ["CONTROL_OWNER"]);
    const created = await createExceptionDraft(controlOwner, { title: "Raised by a control owner", categoryId });
    await expectError(saveExceptionDraft(controlOwner, created.id, { rowVersion: 1, inherentLikelihood: 3 }), "FORBIDDEN", /risk assessment/);
    await saveExceptionDraft(controlOwner, created.id, { rowVersion: 1, businessPurpose: "A control owner can describe the request." });
    const analyst = await org.user("analyst-2", ["SECURITY_ANALYST"]);
    await expectError(saveExceptionDraft(analyst, created.id, { rowVersion: 2, title: "Not my draft at all" }), "FORBIDDEN");
  });

  it("rejects references to another organization's people and controls", async () => {
    const created = await createExceptionDraft(requester, { title: "Cross-organization references", categoryId });
    await expectError(saveExceptionDraft(requester, created.id, { rowVersion: 1, riskOwnerId: otherManager.userId }), "VALIDATION");
    const foreignControl = (await createControl(otherManager, { name: "Other org control", nature: "DETECTIVE" })).id;
    await expectError(
      saveExceptionDraft(requester, created.id, { rowVersion: 1, controls: [{ controlId: foreignControl, status: "IN_PLACE" }] }),
      "VALIDATION",
    );
  });

  it("refuses submission while required information is missing, naming the steps", async () => {
    const created = await createExceptionDraft(requester, { title: "Incomplete exception request", categoryId });
    const error = await submitException(requester, created.id, { rowVersion: 1 }).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "WORKFLOW" });
    const paths = new Set((error as { issues: { path: string }[] }).issues.map((i) => i.path));
    expect(paths).toEqual(new Set(["step1", "step2", "step3", "step4", "step5"]));
    expect((await getExceptionByNumber(requester, created.exceptionNumber)).status).toBe("DRAFT");
  });
});

describe("routing and approval", () => {
  it("routes a moderate exception to security concurrence, then the named owner, and activates it", async () => {
    const ex = await submitted();
    expect(ex.status).toBe("UNDER_REVIEW");
    expect(ex.versions).toHaveLength(1);
    expect(ex.versions[0]?.contentSha256).toMatch(/^[0-9a-f]{64}$/);
    const steps = ex.steps.map((s) => [s.kind, s.sequence, s.status, s.namedApproverId]);
    expect(steps).toEqual([
      ["SECURITY_CONCURRENCE", 1, "PENDING", null],
      ["RISK_ACCEPTANCE", 2, "WAITING", riskOwner.userId],
    ]);
    expect(ex.assessment?.appetiteStatus).toBe("WITHIN_APPETITE");

    // The owner cannot accept before concurrence.
    await expectError(decide(riskOwner, ex.exceptionNumber, "RISK_ACCEPTANCE"), "FORBIDDEN", /not awaiting/);
    expect((await decide(crm, ex.exceptionNumber, "SECURITY_CONCURRENCE")).status).toBe("PENDING_APPROVAL");
    expect((await decide(riskOwner, ex.exceptionNumber, "RISK_ACCEPTANCE")).status).toBe("ACTIVE");

    const done = await getExceptionByNumber(riskOwner, ex.exceptionNumber);
    const today = todayUtc();
    expect(isValidAuthorization(done, today)).toBe(true);
    expect(done.approvedVersionId).toBe(done.currentVersionId);
    expect(done.approvedEffectiveDate?.getTime()).toBe(today.getTime());
    expect(done.originalExpirationDate?.getTime()).toBe(done.currentExpirationDate?.getTime());
    expect(done.periods).toHaveLength(1);
    expect(done.acceptances).toHaveLength(1);
    expect(done.acceptances[0]).toMatchObject({ acceptedById: riskOwner.userId, acceptedScore: 8, acceptedRating: "MODERATE", appetiteStatus: "WITHIN_APPETITE" });
    expect(done.steps.every((s) => s.decision?.contentSha256 === done.versions[0]?.contentSha256)).toBe(true);
    const actions = (await listExceptionActivity(crm, ex.id)).map((e) => e.action);
    expect(actions).toEqual(expect.arrayContaining(["exception.submitted", "exception.step_decided", "exception.concurrence_given", "exception.approved", "exception.risk_accepted"]));
  });

  it("adds a tier approver for high and does not activate until every step is approved", async () => {
    const ex = await submitted({ residualLikelihood: 3, residualImpact: 4 });
    expect(ex.steps.map((s) => s.kind)).toEqual(["SECURITY_CONCURRENCE", "RISK_ACCEPTANCE", "TIER_APPROVAL"]);
    expect(ex.steps[2]?.eligibleRoles).toEqual(["RISK_APPROVER", "CISO"]);
    expect(ex.assessment?.appetiteStatus).toBe("OUTSIDE_APPETITE");
    await decide(crm, ex.exceptionNumber, "SECURITY_CONCURRENCE");
    expect((await decide(riskOwner, ex.exceptionNumber, "RISK_ACCEPTANCE")).status).toBe("PENDING_APPROVAL");
    const midway = await getExceptionByNumber(crm, ex.exceptionNumber);
    expect(isValidAuthorization(midway, todayUtc())).toBe(false);
    expect(midway.acceptances).toHaveLength(0);
    expect((await decide(approver, ex.exceptionNumber, "TIER_APPROVAL")).status).toBe("ACTIVE");
  });

  it("requires the CISO for critical and outside tolerance", async () => {
    const ex = await submitted({ inherentLikelihood: 5, impactRatings: [{ dimension: "OPERATIONAL", level: 5 }], residualLikelihood: 4, residualImpact: 5, requestedExpirationDate: new Date(Date.now() + 20 * DAY).toISOString().slice(0, 10), remediationTargetDate: new Date(Date.now() + 10 * DAY).toISOString().slice(0, 10) });
    expect(ex.steps[2]?.eligibleRoles).toEqual(["CISO"]);
    await decide(crm, ex.exceptionNumber, "SECURITY_CONCURRENCE");
    await expectError(decide(approver, ex.exceptionNumber, "TIER_APPROVAL"), "FORBIDDEN", /requires: CISO/);
  });

  it("routes acceptance away from an owner who requested the exception", async () => {
    const created = await createExceptionDraft(riskOwner, { title: "Owner-requested exception", categoryId });
    const saved = await saveExceptionDraft(riskOwner, created.id, completeExceptionDraft(1, { controlId, exceptionOwnerId: riskOwner.userId, riskOwnerId: riskOwner.userId }));
    await submitException(riskOwner, saved.id, { rowVersion: saved.rowVersion });
    const ex = await getExceptionByNumber(riskOwner, saved.exceptionNumber);
    expect(ex.steps.map((s) => [s.kind, s.namedApproverId, s.eligibleRoles])).toEqual([
      ["SECURITY_CONCURRENCE", null, ["CYBER_RISK_MANAGER", "CISO"]],
      ["RISK_ACCEPTANCE", null, ["RISK_APPROVER", "CISO"]],
    ]);
  });

  it("refuses self-approval in the service and in the database", async () => {
    const selfReviewer = await org.user("analyst-crm", ["SECURITY_ANALYST", "CYBER_RISK_MANAGER"]);
    const ex = await submitted({}, new Date(), selfReviewer);
    await expectError(decide(selfReviewer, ex.exceptionNumber, "SECURITY_CONCURRENCE"), "FORBIDDEN", /you requested/);
    const step = ex.steps[0]!;
    await expect(
      getDb().exceptionApprovalDecision.create({
        data: {
          organizationId: org.organizationId,
          stepId: step.id,
          exceptionId: ex.id,
          exceptionVersionId: ex.currentVersionId!,
          contentSha256: ex.versions[0]!.contentSha256,
          decision: "APPROVE",
          rationale: "Approving my own request directly.",
          decidedById: selfReviewer.userId,
          requesterId: selfReviewer.userId,
          submittedById: selfReviewer.userId,
        },
      }),
    ).rejects.toThrow(/ExceptionApprovalDecision_segregation_of_duties/);
  });

  it("refuses concurrence and acceptance by the same person on one version", async () => {
    const created = await createExceptionDraft(riskOwner, { title: "Owner-requested, CISO decides twice", categoryId });
    const saved = await saveExceptionDraft(riskOwner, created.id, completeExceptionDraft(1, { controlId, exceptionOwnerId: riskOwner.userId, riskOwnerId: riskOwner.userId }));
    await submitException(riskOwner, saved.id, { rowVersion: saved.rowVersion });
    await decide(ciso, saved.exceptionNumber, "SECURITY_CONCURRENCE");
    await expectError(decide(ciso, saved.exceptionNumber, "RISK_ACCEPTANCE"), "FORBIDDEN", /already decided another step/);
    expect((await decide(approver, saved.exceptionNumber, "RISK_ACCEPTANCE")).status).toBe("ACTIVE");
  });

  it("refuses a decision by anyone other than the named owner", async () => {
    const ex = await submitted();
    await decide(crm, ex.exceptionNumber, "SECURITY_CONCURRENCE");
    await expectError(decide(otherOwner, ex.exceptionNumber, "RISK_ACCEPTANCE"), "FORBIDDEN", /named accountable risk owner/);
    await expectError(decide(ciso, ex.exceptionNumber, "RISK_ACCEPTANCE"), "FORBIDDEN", /named accountable risk owner/);
  });

  it("refuses stale rowVersion and stale version decisions", async () => {
    const ex = await submitted();
    const step = ex.steps[0]!;
    const base = { stepId: step.id, versionId: ex.currentVersionId, decision: "APPROVE", rationale: "Reviewed against the standard." };
    await expectError(decideExceptionStep(crm, ex.id, { ...base, rowVersion: ex.rowVersion - 1 }), "CONFLICT");
    await expectError(decideExceptionStep(crm, ex.id, { ...base, rowVersion: ex.rowVersion, versionId: "some-old-version" }), "CONFLICT", /newer version/);
  });

  it("lets exactly one of two concurrent decisions on a step succeed", async () => {
    const ex = await submitted();
    const step = ex.steps[0]!;
    const input = { stepId: step.id, versionId: ex.currentVersionId, rowVersion: ex.rowVersion, decision: "APPROVE", rationale: "Reviewed against the standard." };
    const results = await Promise.allSettled([decideExceptionStep(crm, ex.id, input), decideExceptionStep(crm2, ex.id, input)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.find((r) => r.status === "rejected")).toMatchObject({ reason: { code: "CONFLICT" } });
    expect(await getDb().exceptionApprovalDecision.count({ where: { stepId: step.id } })).toBe(1);
  });

  it("rejects with a rationale and leaves nothing valid", async () => {
    const ex = await submitted();
    expect((await decide(crm, ex.exceptionNumber, "SECURITY_CONCURRENCE", "REJECT")).status).toBe("REJECTED");
    const done = await getExceptionByNumber(crm, ex.exceptionNumber);
    expect(done.steps.map((s) => s.status)).toEqual(["REJECTED", "INVALIDATED"]);
    expect(isValidAuthorization(done, todayUtc())).toBe(false);
  });

  it("lets an approver shorten the period but never lengthen it", async () => {
    const ex = await submitted();
    const later = new Date(Date.now() + 90 * DAY).toISOString().slice(0, 10);
    await expectError(decide(crm, ex.exceptionNumber, "SECURITY_CONCURRENCE", "APPROVE", new Date(), { approvedExpirationDate: later }), "VALIDATION");
    const sooner = new Date(Date.now() + 30 * DAY).toISOString().slice(0, 10);
    await decide(crm, ex.exceptionNumber, "SECURITY_CONCURRENCE", "APPROVE", new Date(), { approvedExpirationDate: sooner, conditions: "Weekly log review evidence is filed." });
    await decide(riskOwner, ex.exceptionNumber, "RISK_ACCEPTANCE");
    const done = await getExceptionByNumber(crm, ex.exceptionNumber);
    expect(done.currentExpirationDate?.toISOString().slice(0, 10)).toBe(sooner);
    expect(done.acceptances[0]?.conditions).toMatch(/Weekly log review/);
  });

  it("never backdates: approval after the requested start date starts the authorization on the approval day", async () => {
    const submittedOn = new Date(Date.now() - 5 * DAY);
    const ex = await submitted({}, submittedOn);
    await decide(crm, ex.exceptionNumber, "SECURITY_CONCURRENCE", "APPROVE", submittedOn);
    await decide(riskOwner, ex.exceptionNumber, "RISK_ACCEPTANCE");
    const done = await getExceptionByNumber(crm, ex.exceptionNumber);
    expect(done.requestedEffectiveDate?.getTime()).toBe(todayUtc(submittedOn).getTime());
    expect(done.approvedEffectiveDate?.getTime()).toBe(todayUtc().getTime());
    expect(done.acceptances[0]?.validFrom.getTime()).toBe(todayUtc().getTime());
  });

  it("starts an approval with a future effective date as approved, not active", async () => {
    const start = new Date(Date.now() + 10 * DAY).toISOString().slice(0, 10);
    const ex = await submitted({ requestedEffectiveDate: start });
    await decide(crm, ex.exceptionNumber, "SECURITY_CONCURRENCE");
    expect((await decide(riskOwner, ex.exceptionNumber, "RISK_ACCEPTANCE")).status).toBe("APPROVED");
    const done = await getExceptionByNumber(crm, ex.exceptionNumber);
    expect(isValidAuthorization(done, todayUtc())).toBe(false);
    expect(isValidAuthorization(done, todayUtc(new Date(Date.now() + 10 * DAY)))).toBe(true);
  });

  it("lists the steps each person may decide now", async () => {
    const ex = await submitted();
    expect((await listMyExceptionApprovalSteps(crm)).some((s) => s.exception.id === ex.id)).toBe(true);
    expect((await listMyExceptionApprovalSteps(riskOwner)).some((s) => s.exception.id === ex.id)).toBe(false);
    expect((await listMyExceptionApprovalSteps(requester)).some((s) => s.exception.id === ex.id)).toBe(false);
  });
});

describe("information requests and material change", () => {
  it("continues on the same version when nothing material changes", async () => {
    const ex = await submitted();
    await decide(crm, ex.exceptionNumber, "SECURITY_CONCURRENCE");
    const pending = await getExceptionByNumber(riskOwner, ex.exceptionNumber);
    await requestExceptionInformation(riskOwner, ex.id, { rowVersion: pending.rowVersion, question: "Which venues are affected first?" });
    const asked = await getExceptionByNumber(requester, ex.exceptionNumber);
    expect(asked.status).toBe("INFORMATION_REQUIRED");
    await expectError(decide(riskOwner, ex.exceptionNumber, "RISK_ACCEPTANCE"), "WORKFLOW", /provide the information/);
    await submitException(requester, ex.id, { rowVersion: asked.rowVersion });
    const resumed = await getExceptionByNumber(requester, ex.exceptionNumber);
    expect(resumed.status).toBe("PENDING_APPROVAL");
    expect(resumed.versions).toHaveLength(1);
    expect(resumed.informationRequest).toBeNull();
    expect((await decide(riskOwner, ex.exceptionNumber, "RISK_ACCEPTANCE")).status).toBe("ACTIVE");
  });

  it("creates a new version and invalidates earlier approvals when material content changes", async () => {
    const ex = await submitted();
    await decide(crm, ex.exceptionNumber, "SECURITY_CONCURRENCE");
    const pending = await getExceptionByNumber(crm, ex.exceptionNumber);
    await requestExceptionInformation(riskOwner, ex.id, { rowVersion: pending.rowVersion, question: "Please narrow the scope to two venues." });
    const asked = await getExceptionByNumber(requester, ex.exceptionNumber);
    const edited = await saveExceptionDraft(requester, ex.id, { rowVersion: asked.rowVersion, scopeItems: [{ kind: "ASSET", identifier: "SCN-0001 to SCN-0020", excluded: false }] });
    await submitException(requester, ex.id, { rowVersion: edited.rowVersion });
    const v2 = await getExceptionByNumber(requester, ex.exceptionNumber);
    expect(v2.status).toBe("UNDER_REVIEW");
    expect(v2.versions.map((v) => v.version)).toEqual([2, 1]);
    expect(v2.versions[0]?.contentSha256).not.toBe(v2.versions[1]?.contentSha256);
    const old = v2.steps.filter((s) => s.exceptionVersionId !== v2.currentVersionId);
    expect(old.map((s) => s.status)).toEqual(["INVALIDATED", "INVALIDATED"]);
    expect(old[0]?.decision?.decision).toBe("APPROVE");
    const current = v2.steps.filter((s) => s.exceptionVersionId === v2.currentVersionId);
    expect(current.map((s) => s.status)).toEqual(["PENDING", "WAITING"]);
  });

  it("lets the requester withdraw, and nobody else", async () => {
    const ex = await submitted();
    await expectError(withdrawException(crm, ex.id, { rowVersion: ex.rowVersion, rationale: "Not mine to withdraw." }), "FORBIDDEN");
    await withdrawException(requester, ex.id, { rowVersion: ex.rowVersion, rationale: "Replacement scanners arrived early." });
    const done = await getExceptionByNumber(requester, ex.exceptionNumber);
    expect(done.status).toBe("WITHDRAWN");
    expect(done.steps.map((s) => s.status)).toEqual(["INVALIDATED", "INVALIDATED"]);
  });
});

describe("expiry is enforced when read, with no job run", () => {
  it("shows an exception past its expiry as expired and not valid in the register, export and detail", async () => {
    const start = new Date(Date.now() - 40 * DAY);
    const ex = await submitted({ requestedExpirationDate: new Date(Date.now() - 10 * DAY).toISOString().slice(0, 10), remediationTargetDate: new Date(Date.now() - 12 * DAY).toISOString().slice(0, 10) }, start);
    await decide(crm, ex.exceptionNumber, "SECURITY_CONCURRENCE", "APPROVE", start);
    await decide(riskOwner, ex.exceptionNumber, "RISK_ACCEPTANCE", "APPROVE", start);

    const detail = await getExceptionByNumber(crm, ex.exceptionNumber);
    expect(detail.status).toBe("ACTIVE");
    expect(effectiveStatus(detail, todayUtc())).toBe("EXPIRED");
    expect(isValidAuthorization(detail, todayUtc())).toBe(false);

    const expired = await listExceptions(crm, { status: "EXPIRED", q: ex.exceptionNumber });
    expect(expired.rows.map((r) => [r.exceptionNumber, r.effectiveStatus, r.valid])).toEqual([[ex.exceptionNumber, "EXPIRED", false]]);
    expect((await listExceptions(crm, { status: "ACTIVE", q: ex.exceptionNumber })).total).toBe(0);
    expect((await listExceptions(crm, { validity: "valid", q: ex.exceptionNumber })).total).toBe(0);
    const exported = await exportExceptions(crm, { q: ex.exceptionNumber });
    expect(exported[0]).toMatchObject({ effectiveStatus: "EXPIRED", valid: false });
  });

  it("records the derived status before the next change", async () => {
    const start = new Date(Date.now() - 40 * DAY);
    const ex = await submitted({ requestedExpirationDate: new Date(Date.now() - 10 * DAY).toISOString().slice(0, 10), remediationTargetDate: new Date(Date.now() - 12 * DAY).toISOString().slice(0, 10) }, start);
    await decide(crm, ex.exceptionNumber, "SECURITY_CONCURRENCE", "APPROVE", start);
    await decide(riskOwner, ex.exceptionNumber, "RISK_ACCEPTANCE", "APPROVE", start);
    await linkExceptionRisk(crm, ex.id, { riskNumber: risk.riskNumber, rationale: "Scanners sit within this risk's scope." });
    const done = await getExceptionByNumber(crm, ex.exceptionNumber);
    expect(done.status).toBe("EXPIRED");
    expect((await listExceptionActivity(crm, ex.id)).map((e) => e.action)).toContain("exception.status_derived");
  });
});

describe("risk register integration", () => {
  it("links and unlinks risks with audit on both records and never changes the risk", async () => {
    await identifyRisk(crm, risk.id);
    const assessment = await startAssessment(crm, risk.id);
    const before = await getDb().risk.findUniqueOrThrow({ where: { id: risk.id } });
    const created = await createExceptionDraft(requester, { title: "Started from the endpoint risk", categoryId, riskNumber: risk.riskNumber });
    const ex = await getExceptionByNumber(requester, created.exceptionNumber);
    expect(ex.riskLinks.map((l) => [l.risk.riskNumber, l.relationship])).toEqual([[risk.riskNumber, "CREATED_FROM"]]);
    expect(ex.riskOwnerId).toBe(riskOwner.userId);

    const forRisk = await listExceptionsForRisk(crm, risk.id);
    expect(forRisk.rows.map((r) => r.exception.exceptionNumber)).toContain(created.exceptionNumber);
    expect((await listExceptions(crm, { riskNumber: risk.riskNumber })).rows.map((r) => r.exceptionNumber)).toContain(created.exceptionNumber);

    await unlinkExceptionRisk(requester, ex.id, { riskId: risk.id, rationale: "Linked to the wrong risk." });
    const riskEvents = (await listRiskActivity(crm, risk.id)).map((e) => e.action);
    expect(riskEvents).toEqual(expect.arrayContaining(["risk.exception_linked", "risk.exception_unlinked"]));
    const after = await getDb().risk.findUniqueOrThrow({ where: { id: risk.id } });
    expect({ ...after, updatedAt: null, rowVersion: null }).toEqual({ ...before, updatedAt: null, rowVersion: null });
    expect(assessment.status).toBe("DRAFT");
  });

  it("reports a risk the caller cannot see as not found, and counts hidden linked exceptions", async () => {
    const restricted = await createRisk(crm, riskInput(org.category("Endpoint security").id, { title: "Restricted endpoint compromise under investigation", classification: "RESTRICTED", ownerId: riskOwner.userId }));
    const created = await createExceptionDraft(requester, { title: "Cannot link to a restricted risk", categoryId });
    await expectError(linkExceptionRisk(requester, created.id, { riskNumber: restricted.riskNumber, rationale: "Trying to link a risk." }), "NOT_FOUND");
    await expectError(createExceptionDraft(requester, { title: "From an invisible risk", categoryId, riskNumber: restricted.riskNumber }), "NOT_FOUND");

    const confidential = await createExceptionDraft(crm, { title: "Confidential exception on an internal risk", categoryId, riskNumber: risk.riskNumber });
    const seenByReader = await listExceptionsForRisk(reader, risk.id);
    expect(seenByReader.rows.map((r) => r.exception.exceptionNumber)).not.toContain(confidential.exceptionNumber);
    expect(seenByReader.hidden).toBeGreaterThan(0);
  });
});

describe("isolation, clearance and export", () => {
  it("reports another organization's or an uncleared exception as not found", async () => {
    const ex = await submitted();
    await expectError(getExceptionByNumber(otherManager, ex.exceptionNumber), "NOT_FOUND");
    await expectError(getExceptionByNumber(reader, ex.exceptionNumber), "NOT_FOUND");
    await expectError(saveExceptionDraft(otherManager, ex.id, { rowVersion: 1, title: "Cross-org edit attempt" }), "NOT_FOUND");
    await expectError(decide(otherManager, ex.exceptionNumber, "SECURITY_CONCURRENCE"), "NOT_FOUND");
    expect((await listExceptions(otherManager, { q: ex.exceptionNumber })).total).toBe(0);
    expect((await listExceptions(reader, { q: ex.exceptionNumber })).total).toBe(0);
  });

  it("requires export permission and audits every export", async () => {
    const treatmentOwner = await org.user("treatment-owner", ["TREATMENT_OWNER"]);
    await expectError(exportExceptions(treatmentOwner, {}), "FORBIDDEN");
    const before = await getDb().auditEvent.count({ where: { organizationId: org.organizationId, action: "exception.exported" } });
    await exportExceptions(crm, { status: "ACTIVE" });
    expect(await getDb().auditEvent.count({ where: { organizationId: org.organizationId, action: "exception.exported" } })).toBe(before + 1);
  });

  it("lists risk acceptance records only for visible exceptions", async () => {
    const records = await listRiskAcceptanceRecords(crm);
    expect(records.length).toBeGreaterThan(0);
    expect(await listRiskAcceptanceRecords(reader)).toEqual([]);
    expect(await listRiskAcceptanceRecords(otherManager)).toEqual([]);
  });
});

describe("database protections", () => {
  it("makes decisions, versions, acceptance records and periods append-only for the runtime role", async () => {
    const db = getDb();
    const record = await db.riskAcceptanceRecord.findFirstOrThrow({ where: { organizationId: org.organizationId } });
    await expect(db.riskAcceptanceRecord.update({ where: { id: record.id }, data: { acceptedScore: 1 } })).rejects.toThrow(/permission denied/);
    await expect(db.exceptionApprovalDecision.deleteMany({ where: { organizationId: org.organizationId } })).rejects.toThrow(/permission denied/);
    await expect(db.exceptionVersion.updateMany({ where: { organizationId: org.organizationId }, data: { reason: "TAMPERED" } })).rejects.toThrow(/permission denied/);
    await expect(db.exceptionAuthorizationPeriod.deleteMany({ where: { organizationId: org.organizationId } })).rejects.toThrow(/permission denied/);
  });

  it("never lets the original expiration date change once set", async () => {
    const db = getDb();
    const ex = await db.exception.findFirstOrThrow({ where: { organizationId: org.organizationId, originalExpirationDate: { not: null } } });
    await expect(db.exception.update({ where: { id: ex.id }, data: { originalExpirationDate: new Date("2099-01-01") } })).rejects.toThrow(/original expiration date/);
  });

  it("refuses an authorized status without the authorizing dates", async () => {
    const created = await createExceptionDraft(requester, { title: "Status forced without dates", categoryId });
    await expect(getDb().exception.update({ where: { id: created.id }, data: { status: "ACTIVE" } })).rejects.toThrow(/Exception_(authorized_requires_dates|submitted_requires_owners)/);
  });
});

describe("shared privacy impact dimension", () => {
  it("can be rated in a risk assessment as well", async () => {
    const r = await createRisk(crm, riskInput(org.category("Privacy").id, { title: "Customer data exposure through analytics exports", ownerId: riskOwner.userId }));
    await identifyRisk(crm, r.id);
    const a = await startAssessment(crm, r.id);
    const saved = await saveAssessmentDraft(crm, a.id, { rowVersion: a.rowVersion, inherentImpactRatings: [{ dimension: "PRIVACY", level: 5 }] });
    expect(saved.inherentImpact).toBe(5);
  });
});
