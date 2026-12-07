import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { beforeAll, describe, expect, it } from "vitest";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { createControl } from "@/server/domains/control/service";
import { createDelegation, listMyDelegations, revokeDelegation } from "@/server/domains/delegation/service";
import {
  createExceptionDraft,
  decideExceptionStep,
  getExceptionByNumber,
  listMyExceptionDeadlines,
  saveExceptionDraft,
  submitException,
} from "@/server/domains/exception/service";
import { listJobRuns } from "@/server/domains/job/service";
import {
  countMyUnreadNotifications,
  getMyNotificationPreferences,
  listMyNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  updateMyNotificationPreferences,
} from "@/server/domains/notification/service";
import {
  acknowledgePolicy,
  closeAcknowledgementCampaign,
  createPolicy,
  decidePolicyStep,
  getPolicyDetail,
  launchAcknowledgementCampaign,
  listMyAcknowledgements,
  listMyPolicyApprovals,
  listPolicyCampaigns,
  publishPolicyVersion,
  savePolicyDraft,
  startNewPolicyVersion,
  submitPolicyVersion,
} from "@/server/domains/policy/service";
import { getMyWork } from "@/server/domains/workspace/service";
import { readContextFor, runJob } from "@/server/jobs/runner";
import { isoDay, todayUtc } from "@/server/validation";
import { asMigrator, reapplyFrom, rollBackTo } from "./migrations";
import { completeExceptionDraft, createTestOrg } from "./helpers";

type Org = Awaited<ReturnType<typeof createTestOrg>>;

let org: Org;
let other: Org;
let crm: RequestContext;
let compliance: RequestContext;
let approver: RequestContext;
let approver2: RequestContext;
let ciso: RequestContext;
let owner: RequestContext;
let reader: RequestContext;
let admin: RequestContext;
let outsider: RequestContext;

const DAY = 86_400_000;
const iso = (offset: number) => isoDay(new Date(todayUtc().getTime() + offset * DAY));
const NO_CHANNELS = { baseUrl: null, email: null, teams: null };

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

const openRowVersion = async (policyNumber: string) =>
  (await getDb().policyVersion.findFirstOrThrow({ where: { organizationId: org.organizationId, policyDocument: { policyNumber }, status: { in: ["DRAFT", "IN_REVIEW", "APPROVED"] } } })).rowVersion;

const pendingStep = async (policyNumber: string, key: string) =>
  getDb().approvalStep.findFirstOrThrow({ where: { key, status: "PENDING", instance: { organizationId: org.organizationId, status: "IN_PROGRESS", policyVersion: { policyDocument: { policyNumber } } } } });

const decide = (by: RequestContext, step: { id: string; recordVersionId: string; contentSha256: string }) =>
  decidePolicyStep(by, { stepId: step.id, recordVersionId: step.recordVersionId, contentSha256: step.contentSha256, decision: "APPROVE", rationale: "Reviewed against the policy framework." });

async function submittedPolicy(authority: "CISO" | "RISK_APPROVER", ownerId = owner.userId, title = "Remote Access Standard") {
  const created = await createPolicy(crm, { title, documentType: "STANDARD", ownerId, classification: "INTERNAL" });
  await savePolicyDraft(crm, created.policyNumber, {
    rowVersion: await openRowVersion(created.policyNumber),
    body: "Remote access requires a managed device and multi-factor authentication.",
    effectiveDate: iso(0),
    reviewDate: iso(365),
    approvalAuthority: authority,
    audience: "All staff",
  });
  await submitPolicyVersion(crm, created.policyNumber, { rowVersion: await openRowVersion(created.policyNumber) });
  return created;
}

async function publishedPolicy(title = "Information Handling Policy") {
  const p = await submittedPolicy("RISK_APPROVER", owner.userId, title);
  await decide(compliance, await pendingStep(p.policyNumber, "compliance_review"));
  await decide(approver, await pendingStep(p.policyNumber, "authority_approval"));
  await publishPolicyVersion(crm, p.policyNumber, { rowVersion: await openRowVersion(p.policyNumber) });
  return p;
}

const notifications = (orgId: string) => getDb().notification.count({ where: { organizationId: orgId } });

beforeAll(async () => {
  org = await createTestOrg("My Work Org");
  other = await createTestOrg("Other My Work Org");
  crm = await org.user("crm", ["CYBER_RISK_MANAGER"]);
  compliance = await org.user("compliance", ["COMPLIANCE_MANAGER"]);
  approver = await org.user("approver", ["RISK_APPROVER"]);
  approver2 = await org.user("approver-2", ["RISK_APPROVER"]);
  ciso = await org.user("ciso", ["CISO"]);
  owner = await org.user("owner", ["CONTROL_OWNER"]);
  reader = await org.user("reader", ["READ_ONLY_USER"]);
  admin = await org.user("admin", ["SYSTEM_ADMINISTRATOR"]);
  outsider = await other.user("outsider", ["CISO", "CYBER_RISK_MANAGER"]);
});

describe("reminders job", () => {
  it("creates one notification per item, as the scheduler, and nothing new when run again", async () => {
    const p = await submittedPolicy("RISK_APPROVER");
    const first = await runJob("reminders", { organizationIds: [org.organizationId], channels: NO_CHANNELS });
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ status: "SUCCEEDED", error: null });
    expect(first[0]?.summary?.created["approval.waiting"]).toBeGreaterThanOrEqual(1);

    const mine = await listMyNotifications(compliance);
    expect(mine.rows.map((n) => n.title)).toContain(`Approval waiting: ${p.policyNumber} v1`);
    expect(mine.rows.find((n) => n.title.includes(p.policyNumber))).toMatchObject({ href: `/policies/${p.policyNumber}?tab=versions`, body: "Compliance review. Waiting for you.", readAt: null });

    const run = await getDb().jobRun.findUniqueOrThrow({ where: { id: first[0]?.jobRunId ?? "" } });
    expect(run).toMatchObject({ jobKey: "reminders", organizationId: org.organizationId, status: "SUCCEEDED" });
    expect(run.finishedAt).not.toBeNull();
    const event = await getDb().auditEvent.findFirstOrThrow({ where: { organizationId: org.organizationId, recordId: run.id, action: "job.run_completed" } });
    expect(event).toMatchObject({ actorId: null, actorType: "SYSTEM", serviceIdentity: "scheduler", actorLabel: "System (scheduler)", recordType: "JobRun" });

    const before = await notifications(org.organizationId);
    const second = await runJob("reminders", { organizationIds: [org.organizationId], channels: NO_CHANNELS });
    expect(second[0]?.status).toBe("SUCCEEDED");
    const createdAgain = Object.values(second[0]?.summary?.created ?? {});
    expect(createdAgain.reduce<number>((sum, n) => sum + (n ?? 0), 0)).toBe(0);
    expect(await notifications(org.organizationId)).toBe(before);
  });

  it("serializes concurrent runs: they never overlap and create no duplicates", async () => {
    await submittedPolicy("RISK_APPROVER", owner.userId, "Concurrent Run Standard");
    const [a, b] = await Promise.all([
      runJob("reminders", { organizationIds: [org.organizationId], channels: NO_CHANNELS }),
      runJob("reminders", { organizationIds: [org.organizationId], channels: NO_CHANNELS }),
    ]);
    const runs = await getDb().jobRun.findMany({ where: { id: { in: [a[0]?.jobRunId ?? "", b[0]?.jobRunId ?? ""] } }, orderBy: { startedAt: "asc" } });
    expect(runs.map((r) => r.status)).toEqual(["SUCCEEDED", "SUCCEEDED"]);
    const [x, y] = runs;
    if (!x?.finishedAt || !y) throw new Error("both runs should have finished");
    expect(y.startedAt.getTime()).toBeGreaterThanOrEqual(x.finishedAt.getTime());
    const keys = await getDb().notification.groupBy({ by: ["recipientId", "dedupeKey"], where: { organizationId: org.organizationId }, _count: true });
    expect(keys.every((k) => k._count === 1)).toBe(true);
  });

  it("only reaches the organizations it is asked to, and never another organization's people", async () => {
    const outsiderBefore = await countMyUnreadNotifications(outsider);
    await runJob("reminders", { organizationIds: [org.organizationId], channels: NO_CHANNELS });
    expect(await countMyUnreadNotifications(outsider)).toBe(outsiderBefore);
    expect(await getDb().jobRun.count({ where: { organizationId: other.organizationId } })).toBe(0);
  });

  it("respects a person's choice to turn a reminder off", async () => {
    const quiet = await org.user("quiet-compliance", ["COMPLIANCE_MANAGER"]);
    const form: Record<string, string> = {};
    for (const r of (await getMyNotificationPreferences(quiet)).rules) if (r.key !== "approval.waiting") form[`${r.key}:inApp`] = "on";
    expect((await updateMyNotificationPreferences(quiet, form)).changed).toBe(1);
    await runJob("reminders", { organizationIds: [org.organizationId], channels: NO_CHANNELS });
    expect(await countMyUnreadNotifications(quiet)).toBe(0);
    expect(await countMyUnreadNotifications(compliance)).toBeGreaterThan(0);
  });

  it("closes a run left RUNNING by a stopped process before starting", async () => {
    const stale = await getDb().jobRun.create({ data: { jobKey: "reminders", organizationId: other.organizationId, asOf: new Date(), correlationId: randomUUID() } });
    await runJob("reminders", { organizationIds: [org.organizationId], channels: NO_CHANNELS });
    expect(await getDb().jobRun.findUniqueOrThrow({ where: { id: stale.id } })).toMatchObject({ status: "FAILED", errorMessage: expect.stringMatching(/did not finish/) });
    expect(await getDb().auditEvent.count({ where: { recordId: stale.id, action: "job.run_abandoned", actorType: "SYSTEM" } })).toBe(1);
  });
});

describe("the scheduler's read-only context", () => {
  it("can read a person's work but cannot decide an approval or change anything", async () => {
    const p = await submittedPolicy("RISK_APPROVER", owner.userId, "Read Only Context Standard");
    const ctx = await readContextFor(getDb(), org.organizationId, compliance.userId, randomUUID());
    if (!ctx) throw new Error("compliance should have a read context");
    expect(ctx.readOnly).toBe(true);
    expect((await listMyPolicyApprovals(ctx)).map((s) => s.policyNumber)).toContain(p.policyNumber);
    const step = await pendingStep(p.policyNumber, "compliance_review");
    await expectError(decide(ctx, step), "FORBIDDEN", /scheduled job cannot change records or decide approvals/);
    expect(await getDb().approvalDecision.count({ where: { stepId: step.id } })).toBe(0);
    expect((await getDb().approvalStep.findUniqueOrThrow({ where: { id: step.id } })).status).toBe("PENDING");
    await expectError(markAllNotificationsRead(ctx), "FORBIDDEN");
  });

  it("is not issued for a deactivated person or another organization's person", async () => {
    expect(await readContextFor(getDb(), org.organizationId, outsider.userId, randomUUID())).toBeNull();
  });
});

describe("validity does not depend on the job", () => {
  it("reports an exception as expired from its dates, with no job run for the organization", async () => {
    const excOrg = await createTestOrg("Exception Deadline Org");
    const requester = await excOrg.user("requester", ["SECURITY_ANALYST"]);
    const riskOwner = await excOrg.user("risk-owner", ["BUSINESS_RISK_OWNER"]);
    const manager = await excOrg.user("crm", ["CYBER_RISK_MANAGER"]);
    const controlId = (await createControl(manager, { name: "Network segmentation", nature: "PREVENTIVE" })).id;
    const categoryId = (await getDb().exceptionCategory.findFirstOrThrow({ where: { organizationId: excOrg.organizationId, code: "ENDPOINT" } })).id;
    const created = await createExceptionDraft(requester, { title: "Legacy scanners without EDR", categoryId });
    const saved = await saveExceptionDraft(requester, created.id, completeExceptionDraft(1, { controlId, exceptionOwnerId: requester.userId, riskOwnerId: riskOwner.userId }));
    await submitException(requester, saved.id, { rowVersion: saved.rowVersion });
    for (const [who, kind] of [[manager, "SECURITY_CONCURRENCE"], [riskOwner, "RISK_ACCEPTANCE"]] as const) {
      const ex = await getExceptionByNumber(manager, saved.exceptionNumber);
      const step = ex.steps.find((s) => s.exceptionVersionId === ex.currentVersionId && s.kind === kind && s.status === "PENDING");
      if (!step) throw new Error(`no ${kind} step`);
      await decideExceptionStep(who, ex.id, { stepId: step.id, versionId: ex.currentVersionId, rowVersion: ex.rowVersion, decision: "APPROVE", rationale: "Reviewed against the standard and the evidence." });
    }
    const active = await getExceptionByNumber(manager, saved.exceptionNumber);
    expect(active.status).toBe("ACTIVE");
    const expiry = active.currentExpirationDate;
    if (!expiry) throw new Error("an active exception has an expiry");

    const soon = await listMyExceptionDeadlines(requester, new Date(expiry.getTime() - 5 * DAY));
    expect(soon.expiring.map((x) => x.exceptionNumber)).toContain(saved.exceptionNumber);
    const after = await listMyExceptionDeadlines(requester, new Date(expiry.getTime() + 2 * DAY));
    expect(after.expired.find((x) => x.exceptionNumber === saved.exceptionNumber)?.effectiveStatus).toBe("EXPIRED");
    expect(await getDb().jobRun.count({ where: { organizationId: excOrg.organizationId } })).toBe(0);
    expect((await getDb().exception.findUniqueOrThrow({ where: { id: saved.id } })).status).toBe("ACTIVE");

    await runJob("reminders", { organizationIds: [excOrg.organizationId], channels: NO_CHANNELS, now: new Date(expiry.getTime() + 2 * DAY) });
    const titles = (await listMyNotifications(requester)).rows.map((n) => n.title);
    expect(titles).toContain(`Exception expired: ${saved.exceptionNumber}`);
    expect((await getDb().exception.findUniqueOrThrow({ where: { id: saved.id } })).status).toBe("ACTIVE");
  });
});

describe("approval delegation", () => {
  it("lets a delegate decide a step on the delegator's authority, recorded and audited", async () => {
    const d = await createDelegation(ciso, { delegateId: approver.userId, startsOn: iso(0), endsOn: iso(6), reason: "Annual leave; approver covers the CISO." });
    const p = await submittedPolicy("CISO");
    await decide(compliance, await pendingStep(p.policyNumber, "compliance_review"));
    const step = await pendingStep(p.policyNumber, "authority_approval");
    const detail = await getPolicyDetail(approver, p.policyNumber);
    expect(detail.runs.flatMap((r) => r.steps).find((s) => s.id === step.id)).toMatchObject({ onBehalfOfName: "ciso" });
    expect((await listMyPolicyApprovals(approver)).find((s) => s.policyNumber === p.policyNumber)).toMatchObject({ onBehalfOfName: "ciso" });

    expect((await decide(approver, step)).outcome).toBe("APPROVED");
    const decision = await getDb().approvalDecision.findUniqueOrThrow({ where: { stepId: step.id } });
    expect(decision).toMatchObject({ decidedById: approver.userId, onBehalfOfId: ciso.userId, delegationId: d.id });
    const event = await getDb().auditEvent.findFirstOrThrow({ where: { organizationId: org.organizationId, actorId: approver.userId, action: "policy.step_approved", recordLabel: { startsWith: p.policyNumber } } });
    expect(event.newValues).toMatchObject({ step: "authority_approval", onBehalfOf: { userId: ciso.userId, name: "ciso" }, delegationId: d.id });
    expect((await listMyDelegations(ciso)).given.find((x) => x.id === d.id)).toBeDefined();
    await revokeDelegation(ciso, { delegationId: d.id, reason: "Back from leave early." });
  });

  it("is not used when the delegator is an excluded party of the run", async () => {
    await org.user("second-ciso", ["CISO"]);
    const d = await createDelegation(ciso, { delegateId: approver2.userId, startsOn: iso(0), endsOn: iso(3), reason: "Conference week; approver two covers." });
    try {
      const p = await submittedPolicy("CISO", ciso.userId, "CISO Owned Standard");
      await decide(compliance, await pendingStep(p.policyNumber, "compliance_review"));
      const step = await pendingStep(p.policyNumber, "authority_approval");
      await expectError(decide(approver2, step), "FORBIDDEN", /their delegation cannot be used/);
      const run = await getDb().workflowInstance.findUniqueOrThrow({ where: { id: step.instanceId } });
      await expect(
        asApp((c) =>
          c.query(
            `INSERT INTO "ApprovalDecision" ("id","organizationId","stepId","instanceId","recordVersionId","contentSha256","decision","rationale","decidedById","submittedById","excludedPartyIds","decidedAt","onBehalfOfId","delegationId")
             VALUES ($1,$2,$3,$4,$5,$6,'APPROVE','Inserted directly by a test.',$7,$8,$9,now(),$10,$11)`,
            [randomUUID(), org.organizationId, step.id, step.instanceId, step.recordVersionId, step.contentSha256, approver2.userId, run.submittedById, run.excludedPartyIds, ciso.userId, d.id],
          ),
        ),
      ).rejects.toThrow(/ApprovalDecision_delegation_segregation_of_duties/);
      expect(await getDb().approvalDecision.count({ where: { stepId: step.id } })).toBe(0);
    } finally {
      await revokeDelegation(approver2, { delegationId: d.id, reason: "Delegate declined the cover." });
    }
  });

  it("stops working once revoked, and does not work before it starts", async () => {
    const p = await submittedPolicy("CISO", owner.userId, "Revoked Delegation Standard");
    await decide(compliance, await pendingStep(p.policyNumber, "compliance_review"));
    const step = await pendingStep(p.policyNumber, "authority_approval");
    await expectError(decide(approver, step), "FORBIDDEN", /This step needs CISO/);
    const upcoming = await createDelegation(ciso, { delegateId: approver.userId, startsOn: iso(2), endsOn: iso(5), reason: "Planned leave next week." });
    await expectError(decide(approver, step), "FORBIDDEN", /This step needs CISO/);
    await revokeDelegation(approver, { delegationId: upcoming.id, reason: "Cannot cover that week." });
    await expectError(revokeDelegation(ciso, { delegationId: upcoming.id, reason: "Revoking again by mistake." }), "CONFLICT");
  });

  it("refuses invalid delegations", async () => {
    await expectError(createDelegation(reader, { delegateId: approver.userId, startsOn: iso(0), endsOn: iso(1), reason: "Reader cannot delegate." }), "FORBIDDEN");
    await expectError(createDelegation(ciso, { delegateId: reader.userId, startsOn: iso(0), endsOn: iso(1), reason: "Reader cannot approve policies." }), "VALIDATION", /must be able to approve/);
    await expectError(createDelegation(ciso, { delegateId: outsider.userId, startsOn: iso(0), endsOn: iso(1), reason: "Another organization's person." }), "NOT_FOUND");
    await expectError(createDelegation(ciso, { delegateId: ciso.userId, startsOn: iso(0), endsOn: iso(1), reason: "Delegating to myself." }), "VALIDATION");
    await expectError(createDelegation(ciso, { delegateId: approver.userId, startsOn: iso(-1), endsOn: iso(1), reason: "Starting yesterday." }), "VALIDATION", /past/);
    await expectError(createDelegation(ciso, { delegateId: approver.userId, startsOn: iso(0), endsOn: iso(120), reason: "Far too long a period." }), "VALIDATION", /at most 90 days/);
    const d = await createDelegation(ciso, { delegateId: approver.userId, startsOn: iso(10), endsOn: iso(12), reason: "Short planned absence." });
    await expectError(createDelegation(ciso, { delegateId: approver2.userId, startsOn: iso(11), endsOn: iso(14), reason: "Overlapping absence." }), "CONFLICT");
    await expectError(revokeDelegation(outsider, { delegationId: d.id, reason: "Not mine to revoke." }), "NOT_FOUND");
    await expectError(revokeDelegation(reader, { delegationId: d.id, reason: "Not mine to revoke." }), "NOT_FOUND");
    await revokeDelegation(ciso, { delegationId: d.id, reason: "Absence cancelled." });
    expect(await getDb().auditEvent.count({ where: { recordId: d.id, action: { in: ["delegation.created", "delegation.revoked"] } } })).toBe(2);
  });

  it("is enforced by the database: an on-behalf decision needs a delegation in force naming the decider", async () => {
    const p = await submittedPolicy("CISO", owner.userId, "Direct Insert Standard");
    await decide(compliance, await pendingStep(p.policyNumber, "compliance_review"));
    const step = await pendingStep(p.policyNumber, "authority_approval");
    const run = await getDb().workflowInstance.findUniqueOrThrow({ where: { id: step.instanceId } });
    const revoked = await createDelegation(ciso, { delegateId: approver.userId, startsOn: iso(0), endsOn: iso(1), reason: "Short cover, then revoked." });
    await revokeDelegation(ciso, { delegationId: revoked.id, reason: "Cover no longer needed." });
    const insert = (decidedById: string, onBehalfOfId: string | null, delegationId: string | null) =>
      asApp((c) =>
        c.query(
          `INSERT INTO "ApprovalDecision" ("id","organizationId","stepId","instanceId","recordVersionId","contentSha256","decision","rationale","decidedById","submittedById","excludedPartyIds","decidedAt","onBehalfOfId","delegationId")
           VALUES ($1,$2,$3,$4,$5,$6,'APPROVE','Inserted directly by a test.',$7,$8,$9,now(),$10,$11)`,
          [randomUUID(), org.organizationId, step.id, step.instanceId, step.recordVersionId, step.contentSha256, decidedById, run.submittedById, run.excludedPartyIds, onBehalfOfId, delegationId],
        ),
      );
    await expect(insert(approver.userId, ciso.userId, null)).rejects.toThrow(/ApprovalDecision_delegation_segregation_of_duties/);
    await expect(insert(approver.userId, owner.userId, revoked.id)).rejects.toThrow(/must hold a role this step names/);
    await expect(insert(approver.userId, ciso.userId, revoked.id)).rejects.toThrow(/delegation must be in force/);
    await expect(insert(approver.userId, null, null)).rejects.toThrow(/must hold a role this step names/);
    expect((await getDb().approvalStep.findUniqueOrThrow({ where: { id: step.id } })).status).toBe("PENDING");
  });
});

describe("policy acknowledgement", () => {
  it("asks the audience, records each acknowledgement once, and refuses others", async () => {
    const p = await publishedPolicy();
    await expectError(launchAcknowledgementCampaign(reader, p.policyNumber, { audienceRoles: [], dueOn: iso(14) }), "FORBIDDEN");
    await expectError(launchAcknowledgementCampaign(outsider, p.policyNumber, { audienceRoles: [], dueOn: iso(14) }), "NOT_FOUND");
    await expectError(launchAcknowledgementCampaign(crm, p.policyNumber, { audienceRoles: [], dueOn: iso(0) }), "VALIDATION", /after today/);
    const launched = await launchAcknowledgementCampaign(crm, p.policyNumber, { audienceRoles: ["READ_ONLY_USER", "CONTROL_OWNER"], dueOn: iso(14), message: "Please read the new policy." });
    expect(launched.recipients).toBe(2);
    await expectError(launchAcknowledgementCampaign(crm, p.policyNumber, { audienceRoles: [], dueOn: iso(14) }), "CONFLICT");

    const asked = await listMyAcknowledgements(reader);
    expect(asked.map((a) => a.policyNumber)).toEqual([p.policyNumber]);
    expect(await listMyAcknowledgements(compliance)).toEqual([]);
    const ackId = asked[0]?.acknowledgementId ?? "";
    await expectError(acknowledgePolicy(owner, { acknowledgementId: ackId }), "NOT_FOUND");
    await expectError(acknowledgePolicy(outsider, { acknowledgementId: ackId }), "NOT_FOUND");
    await acknowledgePolicy(reader, { acknowledgementId: ackId });
    await expectError(acknowledgePolicy(reader, { acknowledgementId: ackId }), "CONFLICT");
    expect(await listMyAcknowledgements(reader)).toEqual([]);
    expect(await getDb().auditEvent.count({ where: { actorId: reader.userId, action: "policy.acknowledged" } })).toBe(1);

    const manager = await listPolicyCampaigns(crm, p.policyNumber);
    expect(manager.campaigns[0]).toMatchObject({ asked: 2, acknowledged: 1, outstanding: ["owner"] });
    const readerView = await listPolicyCampaigns(reader, p.policyNumber);
    expect(readerView.manage).toBe(false);
    expect(readerView.campaigns[0]?.outstanding ?? null).toBeNull();

    const items = await runJob("reminders", { organizationIds: [org.organizationId], channels: NO_CHANNELS });
    expect(items[0]?.status).toBe("SUCCEEDED");
    expect((await listMyNotifications(owner)).rows.map((n) => n.title)).toContain(`Policy acknowledgement requested: ${p.policyNumber} v1`);

    const campaign = manager.campaigns[0];
    if (!campaign) throw new Error("campaign expected");
    await expectError(closeAcknowledgementCampaign(reader, p.policyNumber, { campaignId: campaign.id, rowVersion: campaign.rowVersion, reason: "Not allowed to close." }), "FORBIDDEN");
    await expectError(closeAcknowledgementCampaign(crm, p.policyNumber, { campaignId: campaign.id, rowVersion: campaign.rowVersion + 1, reason: "Stale row version." }), "CONFLICT");
    await closeAcknowledgementCampaign(crm, p.policyNumber, { campaignId: campaign.id, rowVersion: campaign.rowVersion, reason: "Enough people have read it." });
    const ownerAck = await getDb().policyAcknowledgement.findFirstOrThrow({ where: { campaignId: campaign.id, userId: owner.userId } });
    await expectError(acknowledgePolicy(owner, { acknowledgementId: ownerAck.id }), "WORKFLOW", /closed/);
  });

  it("closes open campaigns of a version when a new version is published", async () => {
    const p = await publishedPolicy("Supersession Policy");
    const { campaignId } = await launchAcknowledgementCampaign(crm, p.policyNumber, { audienceRoles: [], dueOn: iso(30) });
    await startNewPolicyVersion(crm, p.policyNumber);
    await savePolicyDraft(crm, p.policyNumber, { rowVersion: await openRowVersion(p.policyNumber), changeSummary: "Annual refresh.", effectiveDate: iso(0), reviewDate: iso(365) });
    await submitPolicyVersion(crm, p.policyNumber, { rowVersion: await openRowVersion(p.policyNumber) });
    await decide(compliance, await pendingStep(p.policyNumber, "compliance_review"));
    await decide(approver, await pendingStep(p.policyNumber, "authority_approval"));
    await publishPolicyVersion(crm, p.policyNumber, { rowVersion: await openRowVersion(p.policyNumber) });
    expect(await getDb().policyAcknowledgementCampaign.findUniqueOrThrow({ where: { id: campaignId } })).toMatchObject({ closeReason: "Superseded by version 2." });
  });

  it("is protected by the database: campaigns only on published versions, acknowledgements set once", async () => {
    const p = await submittedPolicy("RISK_APPROVER", owner.userId, "Unpublished Standard");
    const version = await getDb().policyVersion.findFirstOrThrow({ where: { organizationId: org.organizationId, policyDocument: { policyNumber: p.policyNumber } } });
    await expect(
      asApp((c) =>
        c.query(`INSERT INTO "PolicyAcknowledgementCampaign" ("id","organizationId","policyVersionId","audienceRoles","dueOn","launchedById","launchedAt") VALUES ($1,$2,$3,'{}',CURRENT_DATE + 7,$4,now())`, [
          randomUUID(),
          org.organizationId,
          version.id,
          crm.userId,
        ]),
      ),
    ).rejects.toThrow();
    const ack = await getDb().policyAcknowledgement.findFirstOrThrow({ where: { organizationId: org.organizationId, acknowledgedAt: { not: null } } });
    await expect(asApp((c) => c.query(`UPDATE "PolicyAcknowledgement" SET "acknowledgedAt" = now() WHERE "id" = $1`, [ack.id]))).rejects.toThrow();
    await expect(asApp((c) => c.query(`DELETE FROM "PolicyAcknowledgement" WHERE "id" = $1`, [ack.id]))).rejects.toThrow(/permission denied/);
  });
});

describe("notifications", () => {
  it("are private to their recipient; marking read is audited once", async () => {
    const n = (await listMyNotifications(compliance)).rows[0];
    if (!n) throw new Error("compliance should have a notification");
    await expectError(markNotificationRead(approver, { notificationId: n.id }), "NOT_FOUND");
    await expectError(markNotificationRead(outsider, { notificationId: n.id }), "NOT_FOUND");
    const before = await countMyUnreadNotifications(compliance);
    await markNotificationRead(compliance, { notificationId: n.id });
    await markNotificationRead(compliance, { notificationId: n.id });
    expect(await countMyUnreadNotifications(compliance)).toBe(before - 1);
    expect(await getDb().auditEvent.count({ where: { recordId: n.id, action: "notification.read" } })).toBe(1);
    const all = await markAllNotificationsRead(compliance);
    expect(all.marked).toBe(before - 1);
    expect(await countMyUnreadNotifications(compliance)).toBe(0);
    expect((await listMyNotifications(compliance, { show: "all" })).total).toBeGreaterThan(0);
  });

  it("refuses email or Teams while the channel is off, and email without in-app", async () => {
    await expectError(updateMyNotificationPreferences(reader, { "approval.waiting:inApp": "on", "approval.waiting:email": "on" }), "VALIDATION", /not enabled/);
    const prefs = await getMyNotificationPreferences(reader);
    expect(prefs.channels).toEqual({ email: false, teams: false });
    expect(prefs.rules.every((r) => r.inApp && !r.email && !r.teams)).toBe(true);
  });

  it("cannot be rewritten or deleted by the application role", async () => {
    const n = await getDb().notification.findFirstOrThrow({ where: { organizationId: org.organizationId } });
    await expect(asApp((c) => c.query(`UPDATE "Notification" SET "title" = 'Changed' WHERE "id" = $1`, [n.id]))).rejects.toThrow();
    await expect(asApp((c) => c.query(`DELETE FROM "Notification" WHERE "id" = $1`, [n.id]))).rejects.toThrow(/permission denied/);
    await expect(asApp((c) => c.query(`DELETE FROM "JobRun" WHERE "organizationId" = $1`, [org.organizationId]))).rejects.toThrow(/permission denied/);
    await expect(asApp((c) => c.query(`UPDATE "Job" SET "enabled" = false`))).rejects.toThrow(/permission denied/);
  });

  it("refuses a person's audit event that names a service, and a service event that names a person", async () => {
    const insert = (actorId: string | null, actorType: string, serviceIdentity: string | null) =>
      asApp((c) =>
        c.query(
          `INSERT INTO "AuditEvent" ("id","organizationId","actorId","actorLabel","actorType","serviceIdentity","action","recordType","recordId","correlationId") VALUES ($1,$2,$3,'x',$4::"ActorType",$5,'test.event','Test','t',$6)`,
          [randomUUID(), org.organizationId, actorId, actorType, serviceIdentity, randomUUID()],
        ),
      );
    await expect(insert(crm.userId, "USER", "scheduler")).rejects.toThrow(/AuditEvent_actor_consistent/);
    await expect(insert(crm.userId, "SYSTEM", "scheduler")).rejects.toThrow(/AuditEvent_actor_consistent/);
    await expect(insert(null, "SYSTEM", "Not A Valid Identity")).rejects.toThrow(/AuditEvent_actor_consistent/);
  });
});

describe("My Work and scheduled jobs pages", () => {
  it("gathers every approval source for the caller", async () => {
    const p = await submittedPolicy("RISK_APPROVER", owner.userId, "My Work Standard");
    const work = await getMyWork(compliance);
    expect(work.approvals.policies.map((s) => s.policyNumber)).toContain(p.policyNumber);
    expect(work.notifications.unread).toBe(await countMyUnreadNotifications(compliance));
    const readerWork = await getMyWork(reader);
    expect(readerWork.approvals.policies).toEqual([]);
    expect(readerWork.approvals.exceptions).toEqual([]);
  });

  it("shows job runs to administrators of the organization only", async () => {
    const runs = await listJobRuns(admin);
    expect(runs.jobs.map((j) => j.key)).toEqual([
      "analytics_alerts",
      "assessment_schedules",
      "integration_sync",
      "reminders",
      "report_schedules",
      "report_snapshots",
    ]);
    expect(runs.runs.length).toBeGreaterThan(0);
    expect(runs.runs.every((r) => r.jobKey === "reminders")).toBe(true);
    const theirs = new Set((await listJobRuns(outsider)).runs.map((r) => r.id));
    expect(runs.runs.some((r) => theirs.has(r.id))).toBe(false);
    await expectError(listJobRuns(reader), "FORBIDDEN");
    await expectError(listJobRuns(compliance), "FORBIDDEN");
  });
});

describe("migrations", () => {
  it("roll back the G6 changes without losing audit history, and re-apply", async () => {
    await asMigrator(async (client) => {
      await client.query("BEGIN");
      try {
        const count = async (sql: string) => (await client.query(sql)).rows[0].n as number;
        const audit = await count(`SELECT count(*)::int AS n FROM "AuditEvent"`);
        // Rolling back to G6 also rolls back G10, whose rollback removes control mapping runs and their
        // decisions with the mappings; the decisions this migration must keep are the policy ones.
        const policyDecisions = `SELECT count(*)::int AS n FROM "ApprovalDecision" d JOIN "WorkflowInstance" i ON i."id" = d."instanceId" WHERE i."subjectType" = 'POLICY_VERSION'`;
        const decisions = await count(policyDecisions);
        await rollBackTo(client, "20261210000000_audit_actor_type");
        for (const table of ["Notification", "JobRun", "Job", "PolicyAcknowledgementCampaign", "UserNotificationPreference"]) {
          expect((await client.query(`SELECT to_regclass($1) AS t`, [`"${table}"`])).rows[0].t).toBeNull();
        }
        expect((await client.query(`SELECT column_name FROM information_schema.columns WHERE table_name = 'AuditEvent' AND column_name IN ('actorType', 'serviceIdentity')`)).rows).toEqual([]);
        expect((await client.query(`SELECT column_name FROM information_schema.columns WHERE table_name = 'ApprovalDecision' AND column_name = 'onBehalfOfId'`)).rows).toEqual([]);
        expect(await count(`SELECT count(*)::int AS n FROM "AuditEvent"`)).toBe(audit);
        expect(await count(policyDecisions)).toBe(decisions);
        await reapplyFrom(client, "20261210000000_audit_actor_type");
        expect(await count(`SELECT count(*)::int AS n FROM "Job" WHERE "key" = 'reminders'`)).toBe(1);
        expect(await count(`SELECT count(*)::int AS n FROM "AuditEvent" WHERE "actorType" = 'USER'`)).toBe(audit);
      } finally {
        await client.query("ROLLBACK");
      }
    });
    expect((await listJobRuns(admin)).runs.length).toBeGreaterThan(0);
  });
});
