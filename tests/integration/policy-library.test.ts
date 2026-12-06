import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { beforeAll, describe, expect, it } from "vitest";
import type { RequestContext } from "@/server/authz/authorize";
import { contentSha256 } from "@/server/canonical";
import { getDb } from "@/server/db";
import { createControl } from "@/server/domains/control/service";
import { createEvidence } from "@/server/domains/evidence/service";
import { createExceptionDraft, listExceptions, saveExceptionDraft } from "@/server/domains/exception/service";
import {
  createPolicy,
  decidePolicyStep,
  exportPolicies,
  getPolicyDetail,
  linkPolicyControl,
  listMyPolicyApprovals,
  listPolicies,
  listPolicyActivity,
  publishPolicyVersion,
  savePolicyDraft,
  startNewPolicyVersion,
  submitPolicyVersion,
  unlinkPolicyControl,
  updatePolicyDocument,
  withdrawPolicyVersion,
} from "@/server/domains/policy/service";
import { DEFAULT_POLICY_WORKFLOW } from "@/server/domains/policy/workflow";
import { decideWorkflowDefinition, listWorkflowDefinitions, proposeWorkflowDefinition } from "@/server/platform/workflow/definitions";
import { asMigrator, reapplyFrom, rollBackTo } from "./migrations";
import { createTestOrg } from "./helpers";

type Org = Awaited<ReturnType<typeof createTestOrg>>;

let org: Org;
let other: Org;
let crm: RequestContext;
let compliance: RequestContext;
let reviewer: RequestContext;
let approver: RequestContext;
let ciso: RequestContext;
let executive: RequestContext;
let cisoExecutive: RequestContext;
let owner: RequestContext;
let reader: RequestContext;
let auditor: RequestContext;
let outsider: RequestContext;
let controlId: string;
let outsiderControlId: string;
let categoryId: string;

const DAY = 86_400_000;
const iso = (offset: number) => new Date(Date.now() + offset * DAY).toISOString().slice(0, 10);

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
  (await getDb().policyVersion.findFirstOrThrow({ where: { policyDocument: { policyNumber, organizationId: org.organizationId }, status: { in: ["DRAFT", "IN_REVIEW", "APPROVED"] } } })).rowVersion;

const steps = async (policyNumber: string) =>
  getDb().approvalStep.findMany({
    where: { instance: { policyVersion: { policyDocument: { policyNumber, organizationId: org.organizationId } } } },
    orderBy: [{ createdAt: "asc" }, { stage: "asc" }, { key: "asc" }],
  });

const pendingStep = async (policyNumber: string, key: string) => {
  const step = (await steps(policyNumber)).find((s) => s.key === key && s.status === "PENDING");
  if (!step) throw new Error(`no pending ${key}`);
  return step;
};

const decide = (by: RequestContext, step: { id: string; recordVersionId: string; contentSha256: string }, decision: "APPROVE" | "RETURN" = "APPROVE") =>
  decidePolicyStep(by, { stepId: step.id, recordVersionId: step.recordVersionId, contentSha256: step.contentSha256, decision, rationale: "Reviewed against the policy framework." });

/** A document with a complete first draft, ready to submit. */
async function draftPolicy(by: RequestContext, overrides: { documentType?: string; authority?: string; ownerId?: string; classification?: string; title?: string } = {}) {
  const created = await createPolicy(by, {
    title: overrides.title ?? "Access Control Standard",
    documentType: overrides.documentType ?? "STANDARD",
    ownerId: overrides.ownerId ?? owner.userId,
    classification: overrides.classification ?? "INTERNAL",
  });
  await savePolicyDraft(by, created.policyNumber, {
    rowVersion: await openRowVersion(created.policyNumber),
    body: "Workforce sign-in requires multi-factor authentication.",
    effectiveDate: iso(1),
    reviewDate: iso(366),
    approvalAuthority: overrides.authority ?? "RISK_APPROVER",
    audience: "All staff",
  });
  return created;
}

const submit = async (by: RequestContext, policyNumber: string) => submitPolicyVersion(by, policyNumber, { rowVersion: await openRowVersion(policyNumber) });

beforeAll(async () => {
  org = await createTestOrg("Policy Library Org");
  other = await createTestOrg("Other Policy Library Org");
  crm = await org.user("crm", ["CYBER_RISK_MANAGER"]);
  compliance = await org.user("compliance", ["COMPLIANCE_MANAGER"]);
  reviewer = await org.user("reviewer", ["COMPLIANCE_MANAGER"]);
  approver = await org.user("approver", ["RISK_APPROVER"]);
  ciso = await org.user("ciso", ["CISO"]);
  executive = await org.user("executive", ["EXECUTIVE"]);
  cisoExecutive = await org.user("ciso-executive", ["CISO", "EXECUTIVE"]);
  owner = await org.user("owner", ["CONTROL_OWNER"]);
  reader = await org.user("reader", ["READ_ONLY_USER"]);
  auditor = await org.user("auditor", ["INTERNAL_AUDITOR"]);
  outsider = await other.user("outsider", ["CISO", "CYBER_RISK_MANAGER"]);
  controlId = (await createControl(crm, { name: "Multi-factor authentication", nature: "PREVENTIVE" })).id;
  outsiderControlId = (await createControl(outsider, { name: "Another organization's control", nature: "PREVENTIVE" })).id;
  categoryId = (await getDb().exceptionCategory.findFirstOrThrow({ where: { organizationId: org.organizationId, code: "ENDPOINT" } })).id;
});

describe("default approval workflow", () => {
  it("is installed, active and unattributed, for a new organization", async () => {
    // Each workflow record type has its own default: since G10 the control mapping one as well, and
    // since G13 the Statement of Applicability one.
    const all = await listWorkflowDefinitions(ciso);
    expect(all.map((r) => r.recordType).sort()).toEqual([
      "ASSESSMENT_TEMPLATE",
      "BOARD_RECORD",
      "CONTROL_MAPPING",
      "ENGAGEMENT_ASSESSMENT",
      "POLICY_VERSION",
      "STATEMENT_OF_APPLICABILITY",
      "VENDOR",
    ]);
    const rows = all.filter((r) => r.recordType === "POLICY_VERSION");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ recordType: "POLICY_VERSION", version: 1, status: "ACTIVE", createdById: null, definitionSha256: contentSha256(DEFAULT_POLICY_WORKFLOW) });
    expect(rows[0]?.definition).toEqual(DEFAULT_POLICY_WORKFLOW);
    await expectError(listWorkflowDefinitions(reader), "FORBIDDEN");
  });
});

describe("policy documents", () => {
  it("creates a numbered document with a first draft, audited", async () => {
    const created = await createPolicy(crm, { title: "Logging Standard", documentType: "STANDARD", ownerId: owner.userId });
    expect(created.policyNumber).toMatch(/^POL-\d{4}-\d{4}$/);
    const detail = await getPolicyDetail(crm, created.policyNumber);
    expect(detail.versions).toHaveLength(1);
    expect(detail.open).toMatchObject({ versionNumber: 1, status: "DRAFT" });
    expect(detail.document.classification).toBe("INTERNAL");
    expect(detail.submissionIssues.map((i) => i.path)).toEqual(["body", "effectiveDate", "reviewDate", "approvalAuthority", "audience"]);
    const events = await listPolicyActivity(crm, created.id);
    expect(events.map((e) => e.action)).toEqual(["policy.created"]);
  });

  it("refuses a role without policy.manage, an owner from another organization and a short title", async () => {
    await expectError(createPolicy(reader, { title: "Logging Standard", documentType: "STANDARD", ownerId: owner.userId }), "FORBIDDEN");
    await expectError(createPolicy(crm, { title: "Logging Standard", documentType: "STANDARD", ownerId: outsider.userId }), "VALIDATION");
    await expectError(createPolicy(crm, { title: "No", documentType: "STANDARD", ownerId: owner.userId }), "VALIDATION");
  });

  it("hides documents from other organizations and above the caller's clearance, unless they own it", async () => {
    const restricted = await createPolicy(crm, { title: "Restricted Incident Playbook", documentType: "PROCEDURE", ownerId: reader.userId, classification: "RESTRICTED" });
    const secret = await createPolicy(crm, { title: "Restricted Forensics Procedure", documentType: "PROCEDURE", ownerId: owner.userId, classification: "RESTRICTED" });
    await expectError(getPolicyDetail(outsider, restricted.policyNumber), "NOT_FOUND");
    await expectError(getPolicyDetail(reader, secret.policyNumber), "NOT_FOUND");
    expect((await getPolicyDetail(reader, restricted.policyNumber)).document.title).toBe("Restricted Incident Playbook");
    const listed = (await listPolicies(reader, { pageSize: 100 })).rows.map((r) => r.policyNumber);
    expect(listed).toContain(restricted.policyNumber);
    expect(listed).not.toContain(secret.policyNumber);
    expect((await listPolicies(outsider, { pageSize: 100 })).rows).toEqual([]);
  });

  it("lets a practitioner manage only documents they own or wrote", async () => {
    const own = await createPolicy(owner, { title: "Badge Access Procedure", documentType: "PROCEDURE", ownerId: owner.userId });
    const theirs = await createPolicy(crm, { title: "Firewall Standard", documentType: "STANDARD", ownerId: crm.userId });
    await updatePolicyDocument(owner, own.policyNumber, { rowVersion: 0, title: "Badge and Visitor Access Procedure" });
    await expectError(updatePolicyDocument(owner, theirs.policyNumber, { rowVersion: 0, title: "Renamed by someone else" }), "FORBIDDEN");
    await expectError(updatePolicyDocument(crm, own.policyNumber, { rowVersion: 0, title: "Stale row version" }), "CONFLICT");
  });
});

describe("approval", () => {
  it("routes a standard through compliance review and its authority, then publishes it, audited at each step", async () => {
    const p = await draftPolicy(crm);
    const submitted = await submit(crm, p.policyNumber);
    expect(submitted.steps.map((s) => s.key)).toEqual(["compliance_review", "authority_approval"]);
    expect((await steps(p.policyNumber)).map((s) => [s.key, s.status])).toEqual([
      ["compliance_review", "PENDING"],
      ["authority_approval", "WAITING"],
    ]);

    const waiting = (await steps(p.policyNumber)).find((s) => s.key === "authority_approval");
    if (!waiting) throw new Error("no authority step");
    await expectError(decide(approver, waiting), "CONFLICT", /not awaiting a decision/);
    await expectError(decide(executive, await pendingStep(p.policyNumber, "compliance_review")), "FORBIDDEN", /needs Compliance Manager or Cyber Risk Manager/);

    expect((await listMyPolicyApprovals(compliance)).map((s) => s.policyNumber)).toContain(p.policyNumber);
    expect((await decide(compliance, await pendingStep(p.policyNumber, "compliance_review"))).outcome).toBe("ADVANCED");
    expect((await decide(approver, await pendingStep(p.policyNumber, "authority_approval"))).outcome).toBe("APPROVED");
    expect((await getPolicyDetail(crm, p.policyNumber)).open?.status).toBe("APPROVED");

    await expectError(publishPolicyVersion(reader, p.policyNumber, { rowVersion: await openRowVersion(p.policyNumber) }), "FORBIDDEN");
    await publishPolicyVersion(crm, p.policyNumber, { rowVersion: await openRowVersion(p.policyNumber) });
    const detail = await getPolicyDetail(reader, p.policyNumber);
    expect(detail.published).toMatchObject({ versionNumber: 1, status: "PUBLISHED" });
    expect(detail.open).toBeNull();
    const actions = (await listPolicyActivity(crm, p.id)).map((e) => e.action).reverse();
    expect(actions).toEqual(["policy.created", "policy.draft_saved", "policy.submitted", "policy.step_approved", "policy.step_approved", "policy.approved", "policy.published"]);
  });

  it("adds the CISO for a policy whose authority is someone else, and lets one person decide only one step", async () => {
    const p = await draftPolicy(crm, { documentType: "POLICY", authority: "EXECUTIVE", title: "Information Security Policy" });
    const submitted = await submit(crm, p.policyNumber);
    expect(submitted.steps.map((s) => s.key)).toEqual(["compliance_review", "authority_approval", "ciso_approval"]);
    await decide(compliance, await pendingStep(p.policyNumber, "compliance_review"));
    expect((await decide(cisoExecutive, await pendingStep(p.policyNumber, "authority_approval"))).outcome).toBe("PENDING");
    await expectError(decide(cisoExecutive, await pendingStep(p.policyNumber, "ciso_approval")), "FORBIDDEN", /already decided another step/);
    expect((await decide(ciso, await pendingStep(p.policyNumber, "ciso_approval"))).outcome).toBe("APPROVED");
  });

  it("refuses self-approval: the submitter, an author and the owner cannot decide", async () => {
    const p = await draftPolicy(compliance, { ownerId: approver.userId, authority: "CISO" });
    await submit(compliance, p.policyNumber);
    const review = await pendingStep(p.policyNumber, "compliance_review");
    await expectError(decide(compliance, review), "FORBIDDEN", /submitted, wrote or own/);
    await decide(crm, review);
    const run = await getDb().workflowInstance.findFirstOrThrow({ where: { organizationId: org.organizationId, policyVersion: { policyDocument: { policyNumber: p.policyNumber } } } });
    expect(run.excludedPartyIds.sort()).toEqual([approver.userId, compliance.userId].sort());
  });

  it("refuses a submission that nobody eligible could approve", async () => {
    const p = await draftPolicy(crm, { ownerId: approver.userId, authority: "RISK_APPROVER" });
    await expectError(submit(crm, p.policyNumber), "WORKFLOW", /No one can decide "Approval by the approval authority"/);
    expect((await getPolicyDetail(crm, p.policyNumber)).open?.status).toBe("DRAFT");
  });

  it("refuses an incomplete version, a stale row version, and a decision against a stale record version or hash", async () => {
    const empty = await createPolicy(crm, { title: "Empty Draft Standard", documentType: "STANDARD", ownerId: owner.userId });
    await expect(submit(crm, empty.policyNumber)).rejects.toMatchObject({ code: "VALIDATION", issues: expect.arrayContaining([expect.objectContaining({ path: "body" })]) });

    const p = await draftPolicy(crm);
    await expectError(submitPolicyVersion(crm, p.policyNumber, { rowVersion: (await openRowVersion(p.policyNumber)) - 1 }), "CONFLICT");
    await submit(crm, p.policyNumber);
    const review = await pendingStep(p.policyNumber, "compliance_review");
    await expectError(decidePolicyStep(compliance, { stepId: review.id, recordVersionId: review.recordVersionId, contentSha256: "0".repeat(64), decision: "APPROVE", rationale: "Looks fine to me." }), "CONFLICT");
    const otherVersion = await getDb().recordVersion.findFirstOrThrow({ where: { organizationId: org.organizationId, id: { not: review.recordVersionId } } });
    await expectError(decidePolicyStep(compliance, { stepId: review.id, recordVersionId: otherVersion.id, contentSha256: review.contentSha256, decision: "APPROVE", rationale: "Looks fine to me." }), "CONFLICT");
    await expectError(decidePolicyStep(outsider, { stepId: review.id, recordVersionId: review.recordVersionId, contentSha256: review.contentSha256, decision: "APPROVE", rationale: "From elsewhere." }), "NOT_FOUND");
    expect((await pendingStep(p.policyNumber, "compliance_review")).status).toBe("PENDING");
  });

  it("treats an edit to a version in review as a material change: the run ends and its open steps are invalidated", async () => {
    const p = await draftPolicy(crm);
    await submit(crm, p.policyNumber);
    const review = await pendingStep(p.policyNumber, "compliance_review");
    await decide(compliance, review);
    const authority = await pendingStep(p.policyNumber, "authority_approval");

    const saved = await savePolicyDraft(crm, p.policyNumber, { rowVersion: await openRowVersion(p.policyNumber), body: "Workforce and contractor sign-in requires MFA." });
    expect(saved).toMatchObject({ changed: true, invalidated: 1 });
    const after = await steps(p.policyNumber);
    expect(after.map((s) => [s.key, s.status])).toEqual([
      ["compliance_review", "APPROVED"],
      ["authority_approval", "INVALIDATED"],
    ]);
    expect((await getDb().workflowInstance.findFirstOrThrow({ where: { organizationId: org.organizationId, policyVersion: { policyDocument: { policyNumber: p.policyNumber } } } })).status).toBe("WITHDRAWN");
    expect((await getPolicyDetail(crm, p.policyNumber)).open?.status).toBe("DRAFT");
    await expectError(decide(approver, authority), "CONFLICT");
    expect((await listPolicyActivity(crm, p.id)).map((e) => e.action)).toContain("policy.material_change");

    await submit(crm, p.policyNumber);
    expect((await steps(p.policyNumber)).slice(2).map((s) => [s.key, s.status])).toEqual([
      ["compliance_review", "PENDING"],
      ["authority_approval", "WAITING"],
    ]);
    const versions = await getDb().recordVersion.findMany({ where: { organizationId: org.organizationId, policyVersion: { policyDocument: { policyNumber: p.policyNumber } } }, orderBy: { version: "asc" } });
    expect(versions.map((v) => [v.version, v.reason])).toEqual([
      [1, "SUBMISSION"],
      [2, "RESUBMISSION"],
    ]);
    expect(versions[0]?.contentSha256).not.toBe(versions[1]?.contentSha256);
  });

  it("reuses the record version when a withdrawn version is resubmitted unchanged, and returns to draft when an approver returns it", async () => {
    const p = await draftPolicy(crm);
    await submit(crm, p.policyNumber);
    await expectError(withdrawPolicyVersion(crm, p.policyNumber, { rowVersion: await openRowVersion(p.policyNumber), reason: "short" }), "VALIDATION");
    await withdrawPolicyVersion(crm, p.policyNumber, { rowVersion: await openRowVersion(p.policyNumber), reason: "Waiting for the legal review to finish." });
    await submit(crm, p.policyNumber);
    expect(await getDb().recordVersion.count({ where: { organizationId: org.organizationId, policyVersion: { policyDocument: { policyNumber: p.policyNumber } } } })).toBe(1);

    await decide(compliance, await pendingStep(p.policyNumber, "compliance_review"), "RETURN");
    expect((await getPolicyDetail(crm, p.policyNumber)).open?.status).toBe("DRAFT");
    expect((await steps(p.policyNumber)).filter((s) => s.status === "PENDING" || s.status === "WAITING")).toEqual([]);
    expect((await listPolicyActivity(crm, p.id)).map((e) => e.action)).toEqual(expect.arrayContaining(["policy.withdrawn", "policy.step_returned"]));
  });

  it("starts a new version from the published one, requires a change summary, and supersedes the old version on publication", async () => {
    const p = await draftPolicy(crm);
    await submit(crm, p.policyNumber);
    await decide(compliance, await pendingStep(p.policyNumber, "compliance_review"));
    await decide(approver, await pendingStep(p.policyNumber, "authority_approval"));
    await publishPolicyVersion(crm, p.policyNumber, { rowVersion: await openRowVersion(p.policyNumber) });

    await startNewPolicyVersion(crm, p.policyNumber);
    await expectError(startNewPolicyVersion(crm, p.policyNumber), "CONFLICT");
    await savePolicyDraft(crm, p.policyNumber, { rowVersion: await openRowVersion(p.policyNumber), effectiveDate: iso(2), reviewDate: iso(367) });
    await expect(submit(crm, p.policyNumber)).rejects.toMatchObject({ code: "VALIDATION", issues: [expect.objectContaining({ path: "changeSummary" })] });
    await savePolicyDraft(crm, p.policyNumber, { rowVersion: await openRowVersion(p.policyNumber), changeSummary: "Extends the review cycle by one day." });
    await submit(crm, p.policyNumber);
    await decide(compliance, await pendingStep(p.policyNumber, "compliance_review"));
    await decide(approver, await pendingStep(p.policyNumber, "authority_approval"));
    await publishPolicyVersion(crm, p.policyNumber, { rowVersion: await openRowVersion(p.policyNumber) });
    const detail = await getPolicyDetail(crm, p.policyNumber);
    expect(detail.versions.map((v) => [v.versionNumber, v.status])).toEqual([
      [2, "PUBLISHED"],
      [1, "SUPERSEDED"],
    ]);
  });

  it("locks the document's own fields while a version is in review", async () => {
    const p = await draftPolicy(crm);
    await submit(crm, p.policyNumber);
    const doc = await getDb().policyDocument.findFirstOrThrow({ where: { id: p.id } });
    await expectError(updatePolicyDocument(crm, p.policyNumber, { rowVersion: doc.rowVersion, title: "Renamed during review" }), "WORKFLOW");
    await expect(asApp((c) => c.query(`UPDATE "PolicyDocument" SET "title" = 'Renamed directly' WHERE "id" = $1`, [p.id]))).rejects.toThrow();
  });
});

describe("database protections", () => {
  it("refuses a decision by the submitter or an excluded party even when inserted directly", async () => {
    const p = await draftPolicy(crm, { ownerId: compliance.userId });
    await submit(crm, p.policyNumber);
    const step = await pendingStep(p.policyNumber, "compliance_review");
    const run = await getDb().workflowInstance.findUniqueOrThrow({ where: { id: step.instanceId } });
    const insert = (decidedById: string, excluded: string[]) =>
      asApp((c) =>
        c.query(
          `INSERT INTO "ApprovalDecision" ("id","organizationId","stepId","instanceId","recordVersionId","contentSha256","decision","rationale","decidedById","submittedById","excludedPartyIds","decidedAt")
           VALUES ($1,$2,$3,$4,$5,$6,'APPROVE','Inserted directly by a test.',$7,$8,$9,now())`,
          [randomUUID(), org.organizationId, step.id, step.instanceId, step.recordVersionId, step.contentSha256, decidedById, run.submittedById, excluded],
        ),
      );
    await expect(insert(crm.userId, run.excludedPartyIds)).rejects.toThrow(/ApprovalDecision_segregation_of_duties/);
    await expect(insert(compliance.userId, run.excludedPartyIds)).rejects.toThrow(/ApprovalDecision_segregation_of_duties/);
    await expect(insert(executive.userId, run.excludedPartyIds)).rejects.toThrow(/must hold a role this step names/);
    await expect(insert(reviewer.userId, [crm.userId])).rejects.toThrow();
    expect((await getDb().approvalStep.findUniqueOrThrow({ where: { id: step.id } })).status).toBe("PENDING");
  });

  it("keeps decisions and record versions append-only for the application role", async () => {
    const p = await draftPolicy(crm);
    await submit(crm, p.policyNumber);
    await decide(compliance, await pendingStep(p.policyNumber, "compliance_review"));
    const decision = await getDb().approvalDecision.findFirstOrThrow({ where: { instance: { policyVersion: { policyDocumentId: p.id } } } });
    await expect(asApp((c) => c.query(`UPDATE "ApprovalDecision" SET "rationale" = 'Changed afterwards.' WHERE "id" = $1`, [decision.id]))).rejects.toThrow(/permission denied/);
    await expect(asApp((c) => c.query(`DELETE FROM "ApprovalDecision" WHERE "id" = $1`, [decision.id]))).rejects.toThrow(/permission denied/);
    await expect(asApp((c) => c.query(`UPDATE "RecordVersion" SET "reason" = 'SUBMISSION' WHERE "id" = $1`, [decision.recordVersionId]))).rejects.toThrow(/permission denied/);
    await expect(asApp((c) => c.query(`DELETE FROM "WorkflowInstance" WHERE "id" = $1`, [decision.instanceId]))).rejects.toThrow(/permission denied/);
    await expect(asApp((c) => c.query(`DELETE FROM "PolicyVersion" WHERE "policyDocumentId" = $1`, [p.id]))).rejects.toThrow(/permission denied/);
    const pending = await pendingStep(p.policyNumber, "authority_approval");
    await expect(asApp((c) => c.query(`UPDATE "ApprovalStep" SET "status" = 'APPROVED', "decidedAt" = now() WHERE "id" = $1`, [pending.id]))).rejects.toThrow();
  });

  it("refuses an approved status without an approved run, and content changes after approval", async () => {
    const p = await draftPolicy(crm);
    await expect(asApp((c) => c.query(`UPDATE "PolicyVersion" SET "status" = 'IN_REVIEW' WHERE "policyDocumentId" = $1`, [p.id]))).rejects.toThrow();
    await expect(asApp((c) => c.query(`UPDATE "PolicyVersion" SET "status" = 'PUBLISHED', "publishedAt" = now() WHERE "policyDocumentId" = $1`, [p.id]))).rejects.toThrow();
    await expect(
      asApp((c) => c.query(`INSERT INTO "PolicyVersion" ("id","organizationId","policyDocumentId","versionNumber","status","createdById","updatedAt") VALUES ($1,$2,$3,2,'DRAFT',$4,now())`, [randomUUID(), org.organizationId, p.id, crm.userId])),
    ).rejects.toThrow();
    await submit(crm, p.policyNumber);
    await decide(compliance, await pendingStep(p.policyNumber, "compliance_review"));
    await decide(approver, await pendingStep(p.policyNumber, "authority_approval"));
    await expect(asApp((c) => c.query(`UPDATE "PolicyVersion" SET "body" = 'Changed after approval.' WHERE "policyDocumentId" = $1`, [p.id]))).rejects.toThrow();
  });
});

describe("workflow definition changes", () => {
  const changed = () => {
    const def = JSON.parse(JSON.stringify(DEFAULT_POLICY_WORKFLOW));
    def.stages[0].slaDays = 5;
    return JSON.stringify(def);
  };

  it("validates a proposal and refuses the proposer as its approver", async () => {
    await expectError(proposeWorkflowDefinition(reader, { recordType: "POLICY_VERSION", definition: changed(), changeSummary: "Shorter review target." }), "FORBIDDEN");
    await expect(proposeWorkflowDefinition(crm, { recordType: "POLICY_VERSION", definition: "{not json", changeSummary: "Broken definition." })).rejects.toMatchObject({ code: "VALIDATION", issues: [expect.objectContaining({ path: "definition" })] });
    const noSod = JSON.parse(changed());
    noSod.segregation.exclude = ["OWNER"];
    await expect(proposeWorkflowDefinition(crm, { recordType: "POLICY_VERSION", definition: JSON.stringify(noSod), changeSummary: "Drops the submitter." })).rejects.toMatchObject({
      code: "VALIDATION",
      issues: expect.arrayContaining([expect.objectContaining({ message: expect.stringMatching(/submitter must always be excluded/) })]),
    });
    await expectError(proposeWorkflowDefinition(crm, { recordType: "POLICY_VERSION", definition: JSON.stringify(DEFAULT_POLICY_WORKFLOW), changeSummary: "Identical to the active one." }), "VALIDATION");

    const mine = await proposeWorkflowDefinition(ciso, { recordType: "POLICY_VERSION", definition: changed(), changeSummary: "Shorter review target, proposed by the CISO." });
    await expectError(proposeWorkflowDefinition(crm, { recordType: "POLICY_VERSION", definition: changed(), changeSummary: "A second proposal." }), "CONFLICT");
    await expectError(decideWorkflowDefinition(ciso, mine.id, { decision: "APPROVE", rationale: "Approving my own change should fail." }), "FORBIDDEN", /someone else must decide/);
    await expectError(decideWorkflowDefinition(crm, mine.id, { decision: "APPROVE", rationale: "No authority to approve workflow changes." }), "FORBIDDEN");
    await expect(asApp((c) => c.query(`UPDATE "WorkflowDefinitionVersion" SET "status" = 'ACTIVE', "isActive" = true, "approvedById" = "createdById", "approvedAt" = now() WHERE "id" = $1`, [mine.id]))).rejects.toThrow();
    await decideWorkflowDefinition(cisoExecutive, mine.id, { decision: "REJECT", rationale: "Five days is too short for compliance review." });
  });

  it("activates an approved proposal for new submissions while runs in progress keep their version", async () => {
    const before = await draftPolicy(crm);
    await submit(crm, before.policyNumber);
    const proposal = await proposeWorkflowDefinition(crm, { recordType: "POLICY_VERSION", definition: changed(), changeSummary: "Shorter compliance review target." });
    await decideWorkflowDefinition(ciso, proposal.id, { decision: "APPROVE", rationale: "Agreed with the compliance team in the governance forum." });
    const rows = (await listWorkflowDefinitions(ciso)).filter((r) => r.recordType === "POLICY_VERSION");
    expect(rows.map((r) => [r.version, r.status])).toEqual([
      [3, "ACTIVE"],
      [2, "REJECTED"],
      [1, "SUPERSEDED"],
    ]);

    const after = await draftPolicy(crm);
    await submit(crm, after.policyNumber);
    const runVersion = async (n: string) =>
      (await getDb().workflowInstance.findFirstOrThrow({ where: { organizationId: org.organizationId, policyVersion: { policyDocument: { policyNumber: n } } }, include: { definitionVersion: true } })).definitionVersion.version;
    expect(await runVersion(before.policyNumber)).toBe(1);
    expect(await runVersion(after.policyNumber)).toBe(3);
    expect((await pendingStep(after.policyNumber, "compliance_review")).slaDays).toBe(5);
    expect((await pendingStep(before.policyNumber, "compliance_review")).slaDays).toBe(10);
  });
});

describe("relationships, evidence and export", () => {
  it("links and unlinks library controls, audited, within the organization only", async () => {
    const p = await draftPolicy(crm);
    await linkPolicyControl(crm, p.policyNumber, { controlId });
    await expectError(linkPolicyControl(crm, p.policyNumber, { controlId }), "CONFLICT");
    await expectError(linkPolicyControl(crm, p.policyNumber, { controlId: outsiderControlId }), "VALIDATION");
    await expectError(linkPolicyControl(reader, p.policyNumber, { controlId }), "FORBIDDEN");
    expect((await getPolicyDetail(reader, p.policyNumber)).controls.map((c) => c.control.id)).toEqual([controlId]);
    await unlinkPolicyControl(crm, p.policyNumber, { controlId });
    expect((await listPolicyActivity(crm, p.id)).map((e) => e.action)).toEqual(expect.arrayContaining(["policy.control_linked", "policy.control_unlinked"]));
  });

  it("holds evidence on a version until it is approved", async () => {
    const p = await draftPolicy(crm);
    const version = await getDb().policyVersion.findFirstOrThrow({ where: { policyDocumentId: p.id } });
    const ref = { type: "POLICY_VERSION" as const, id: version.id };
    const note = { role: "CONSULTATION_RECORD", title: "Consultation with the identity team", contentKind: "NOTE", body: "Comments addressed." };
    const created = await createEvidence(crm, ref, note);
    expect(created).toMatchObject({ subjectType: "POLICY_VERSION", subjectId: version.id, subjectHref: `/policies/${p.policyNumber}?tab=evidence` });
    await expectError(createEvidence(crm, ref, { ...note, role: "DESIGN_EVIDENCE" }), "VALIDATION");
    await expectError(createEvidence(reader, ref, note), "FORBIDDEN");
    await submit(crm, p.policyNumber);
    await decide(compliance, await pendingStep(p.policyNumber, "compliance_review"));
    await decide(approver, await pendingStep(p.policyNumber, "authority_approval"));
    await expectError(createEvidence(crm, ref, note), "WORKFLOW", /approved/);
  });

  it("lets an exception name a published version it deviates from, and refuses an unpublished one", async () => {
    const draft = await draftPolicy(crm, { title: "Unpublished Standard" });
    const published = await draftPolicy(crm, { title: "Published Endpoint Standard" });
    await submit(crm, published.policyNumber);
    await decide(compliance, await pendingStep(published.policyNumber, "compliance_review"));
    await decide(approver, await pendingStep(published.policyNumber, "authority_approval"));
    await publishPolicyVersion(crm, published.policyNumber, { rowVersion: await openRowVersion(published.policyNumber) });
    const versionOf = async (id: string) => (await getDb().policyVersion.findFirstOrThrow({ where: { policyDocumentId: id } })).id;

    const ex = await createExceptionDraft(crm, { title: "Legacy kiosks without MFA", categoryId });
    const rowVersion = async () => (await getDb().exception.findUniqueOrThrow({ where: { id: ex.id } })).rowVersion;
    await expect(saveExceptionDraft(crm, ex.id, { rowVersion: await rowVersion(), deviatedPolicyVersionId: await versionOf(draft.id) })).rejects.toMatchObject({
      code: "VALIDATION",
      issues: [expect.objectContaining({ path: "deviatedPolicyVersionId" })],
    });
    await saveExceptionDraft(crm, ex.id, { rowVersion: await rowVersion(), deviatedPolicyVersionId: await versionOf(published.id) });
    expect((await getDb().exception.findUniqueOrThrow({ where: { id: ex.id } })).deviatedPolicyVersionId).toBe(await versionOf(published.id));
    const detail = await getPolicyDetail(crm, published.policyNumber);
    expect(detail.exceptions.rows.map((x) => x.id)).toEqual([ex.id]);
    // The Policy Exceptions preset (G9) lists exceptions that deviate from a library policy, and only those.
    const unrelated = await createExceptionDraft(crm, { title: "Kiosk exception with no policy deviation", categoryId });
    const preset = (await listExceptions(crm, { deviatesFromPolicy: "1", pageSize: 100 })).rows.map((x) => x.id);
    expect(preset).toContain(ex.id);
    expect(preset).not.toContain(unrelated.id);
    const unpublished = await versionOf(draft.id);
    await expect(asApp((c) => c.query(`UPDATE "Exception" SET "deviatedPolicyVersionId" = $1 WHERE "id" = $2`, [unpublished, ex.id]))).rejects.toThrow(/published/);
  });

  it("exports the library with the register's filter, for holders of policy.export only, audited", async () => {
    await expectError(exportPolicies(reader, {}), "FORBIDDEN");
    const rows = await exportPolicies(auditor, { documentType: "STANDARD" });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.documentType === "STANDARD")).toBe(true);
    const event = await getDb().auditEvent.findFirstOrThrow({ where: { organizationId: org.organizationId, action: "policy.exported" }, orderBy: { occurredAt: "desc" } });
    expect(event.newValues).toMatchObject({ rowCount: rows.length, filters: { documentType: "STANDARD" } });
  });
});

describe("migrations", () => {
  it("rolls back the Policy Library and the workflow engine without touching other data, and reinstalls the default workflow", async () => {
    await asMigrator(async (client) => {
      await client.query("BEGIN");
      try {
        const count = async (sql: string) => (await client.query(sql)).rows[0].n as number;
        const exceptions = await count(`SELECT count(*)::int AS n FROM "Exception"`);
        const evidence = await count(`SELECT count(*)::int AS n FROM "Evidence"`);
        const orgs = await count(`SELECT count(*)::int AS n FROM "Organization"`);

        await rollBackTo(client, "20261209000200_policy_library");
        expect((await client.query(`SELECT to_regclass('"PolicyDocument"') AS t`)).rows[0].t).toBeNull();
        expect((await client.query(`SELECT column_name FROM information_schema.columns WHERE table_name = 'Exception' AND column_name = 'deviatedPolicyVersionId'`)).rows).toEqual([]);
        expect(await count(`SELECT count(*)::int AS n FROM "RecordVersion"`)).toBe(0);
        expect(await count(`SELECT count(*)::int AS n FROM "Exception"`)).toBe(exceptions);
        await reapplyFrom(client, "20261209000200_policy_library");

        await rollBackTo(client, "20261209000100_workflow_engine");
        expect((await client.query(`SELECT to_regclass('"WorkflowDefinitionVersion"') AS t`)).rows[0].t).toBeNull();
        expect(await count(`SELECT count(*)::int AS n FROM "Evidence"`)).toBe(evidence);

        await reapplyFrom(client, "20261209000100_workflow_engine");
        expect(await count(`SELECT count(*)::int AS n FROM "WorkflowDefinitionVersion" WHERE "isActive" AND "recordType" = 'POLICY_VERSION' AND "definitionSha256" = '${contentSha256(DEFAULT_POLICY_WORKFLOW)}'`)).toBe(orgs);
        expect((await client.query(`SELECT to_regclass('"PolicyDocument"') AS t`)).rows[0].t).toBe("\"PolicyDocument\"");
      } finally {
        await client.query("ROLLBACK");
      }
    });
    expect((await listWorkflowDefinitions(ciso)).length).toBeGreaterThan(0);
  });
});
