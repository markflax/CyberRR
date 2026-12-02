import { beforeAll, describe, expect, it } from "vitest";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { decideApproval, saveAssessmentDraft, startAssessment, submitAssessment } from "@/server/domains/assessment/service";
import { createControl } from "@/server/domains/control/service";
import { createRisk, identifyRisk, listRisks } from "@/server/domains/risk/service";
import { createSavedView, deleteSavedView, listSavedViews } from "@/server/domains/savedview/service";
import { MAX_SAVED_VIEWS_PER_USER } from "@/server/domains/savedview/rules";
import { progressTreatment } from "@/server/domains/treatment/service";
import { getWorkspace } from "@/server/domains/workspace/service";
import { completeDraft, createTestOrg, riskInput } from "./helpers";

type Org = Awaited<ReturnType<typeof createTestOrg>>;

let org: Org;
let other: Org;
let manager: RequestContext;
let ciso: RequestContext;
let assessor: RequestContext;
let assessor2: RequestContext;
let approver: RequestContext;
let owner: RequestContext;
let owner2: RequestContext;
let executive: RequestContext;
let worker: RequestContext;
let reader: RequestContext;
let otherManager: RequestContext;
let controlId: string;

const expectError = (promise: Promise<unknown>, code: string, pattern?: RegExp) =>
  expect(promise).rejects.toMatchObject({ code, ...(pattern ? { message: expect.stringMatching(pattern) } : {}) });

const audit = (recordId: string, action: string) => getDb().auditEvent.findMany({ where: { recordId, action } });
const numbers = (rows: { riskNumber: string }[]) => rows.map((r) => r.riskNumber);

beforeAll(async () => {
  org = await createTestOrg("Workspace Org");
  other = await createTestOrg("Other Workspace Org");
  manager = await org.user("manager", ["CYBER_RISK_MANAGER"]);
  ciso = await org.user("ciso", ["CISO"]);
  assessor = await org.user("assessor", ["RISK_ASSESSOR"]);
  assessor2 = await org.user("assessor2", ["RISK_ASSESSOR"]);
  approver = await org.user("approver", ["RISK_APPROVER"]);
  owner = await org.user("owner", ["BUSINESS_RISK_OWNER"]);
  owner2 = await org.user("owner2", ["BUSINESS_RISK_OWNER"]);
  executive = await org.user("executive", ["EXECUTIVE"]);
  worker = await org.user("worker", ["TREATMENT_OWNER"]);
  reader = await org.user("reader", ["READ_ONLY_USER"]);
  otherManager = await other.user("other-manager", ["CYBER_RISK_MANAGER"]);
  controlId = (await createControl(manager, { name: "Immutable backups with tested restore", nature: "CORRECTIVE" })).id;
});

async function identifiedRisk(title: string, overrides: Record<string, unknown> = {}) {
  const risk = await createRisk(manager, riskInput(org.category("Ransomware").id, { title, ownerId: owner.userId, ...overrides }));
  await identifyRisk(manager, risk.id);
  return risk;
}

/** Starts an assessment on the risk as `by`, completes it, and submits it. */
async function submitted(by: RequestContext, riskId: string) {
  const assessment = await startAssessment(by, riskId);
  await saveAssessmentDraft(by, assessment.id, completeDraft(1, controlId, worker.userId));
  return submitAssessment(by, assessment.id);
}

// ───────────────────────────── Saved views ─────────────────────────────

describe("saved views", () => {
  it("saves the register's filters and sort order for the caller, and audits it", async () => {
    const view = await createSavedView(manager, { name: "  Outside appetite, by review date ", query: { appetiteStatus: "OUTSIDE_APPETITE", sort: "nextReviewDate", dir: "asc", page: "4", pageSize: "100" } });
    expect(view.name).toBe("Outside appetite, by review date");
    expect(view.query).toEqual({ appetiteStatus: "OUTSIDE_APPETITE", dir: "asc", sort: "nextReviewDate" });

    const listed = await listSavedViews(manager);
    expect(listed.find((v) => v.id === view.id)).toMatchObject({ name: view.name, query: view.query });

    const events = await audit(view.id, "saved_view.created");
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      recordType: "SavedView",
      recordLabel: view.name,
      actorId: manager.userId,
      organizationId: org.organizationId,
      newValues: { name: view.name, query: view.query },
    });
  });

  it("is available to every role that can view the register", async () => {
    const view = await createSavedView(reader, { name: "Overdue reviews", query: { reviewOverdue: "1" } });
    expect((await listSavedViews(reader)).map((v) => v.id)).toContain(view.id);
    const noRole = { ...reader, roles: [] as RequestContext["roles"] };
    await expectError(createSavedView(noRole, { name: "No access", query: {} }), "FORBIDDEN");
    await expectError(listSavedViews(noRole), "FORBIDDEN");
    await expectError(deleteSavedView(noRole, view.id), "FORBIDDEN");
  });

  it("keeps a view private to its owner: others cannot list, see or delete it", async () => {
    const view = await createSavedView(manager, { name: "Private to the manager", query: { noOwner: "1" } });
    expect((await listSavedViews(ciso)).map((v) => v.id)).not.toContain(view.id);
    expect((await listSavedViews(otherManager)).map((v) => v.id)).not.toContain(view.id);
    await expectError(deleteSavedView(ciso, view.id), "NOT_FOUND");
    await expectError(deleteSavedView(otherManager, view.id), "NOT_FOUND");
    expect(await getDb().savedView.count({ where: { id: view.id } })).toBe(1);
    expect(await audit(view.id, "saved_view.deleted")).toHaveLength(0);
  });

  it("refuses a duplicate name ignoring case, but lets different people use the same name", async () => {
    await createSavedView(ciso, { name: "Board focus", query: { residualRating: "CRITICAL" } });
    await expectError(createSavedView(ciso, { name: "BOARD FOCUS", query: {} }), "CONFLICT", /already have a saved view/);
    await createSavedView(manager, { name: "Board focus", query: { residualRating: "HIGH" } });
    expect((await listSavedViews(ciso)).filter((v) => v.name.toLowerCase() === "board focus")).toHaveLength(1);
  });

  it("lets only one of several simultaneous saves of the same name through", async () => {
    const results = await Promise.allSettled(Array.from({ length: 4 }, () => createSavedView(executive, { name: "Simultaneous", query: {} })));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of results) if (r.status === "rejected") expect(r.reason).toMatchObject({ code: "CONFLICT" });
    expect((await listSavedViews(executive)).filter((v) => v.name === "Simultaneous")).toHaveLength(1);
  });

  it("refuses input the register would refuse, and writes nothing", async () => {
    const before = await getDb().auditEvent.count({ where: { organizationId: org.organizationId, action: "saved_view.created" } });
    await expectError(createSavedView(assessor, { name: "Bad status", query: { appetiteStatus: "NOT_A_STATUS" } }), "VALIDATION");
    await expectError(createSavedView(assessor, { name: "Bad sort", query: { sort: "password" } }), "VALIDATION");
    await expectError(createSavedView(assessor, { name: "x", query: {} }), "VALIDATION");
    await expectError(createSavedView(assessor, { name: "   ", query: {} }), "VALIDATION");
    await expectError(createSavedView(assessor, { query: {} }), "VALIDATION");
    expect(await listSavedViews(assessor)).toEqual([]);
    expect(await getDb().auditEvent.count({ where: { organizationId: org.organizationId, action: "saved_view.created" } })).toBe(before);
  });

  it("ignores an organization or user in the input and saves for the caller", async () => {
    const view = await createSavedView(assessor2, { name: "Spoofed owner", query: {}, organizationId: other.organizationId, userId: manager.userId });
    const row = await getDb().savedView.findUniqueOrThrow({ where: { id: view.id } });
    expect(row).toMatchObject({ organizationId: org.organizationId, userId: assessor2.userId });
  });

  it("stops at the limit per person", async () => {
    const person = await org.user("view-collector", ["SECURITY_ANALYST"]);
    for (let i = 1; i <= MAX_SAVED_VIEWS_PER_USER; i++) await createSavedView(person, { name: `View number ${i}`, query: { q: `term ${i}` } });
    await expectError(createSavedView(person, { name: "One too many", query: {} }), "WORKFLOW", /up to 25 saved views/);
    expect(await listSavedViews(person)).toHaveLength(MAX_SAVED_VIEWS_PER_USER);
    const first = (await listSavedViews(person))[0]!;
    await deleteSavedView(person, first.id);
    await createSavedView(person, { name: "One too many", query: {} });
  });

  it("deletes a view, audits the deletion with what was removed, and reports it gone afterwards", async () => {
    const view = await createSavedView(approver, { name: "To be removed", query: { treatmentOverdue: "1" } });
    await deleteSavedView(approver, view.id);
    expect((await listSavedViews(approver)).map((v) => v.id)).not.toContain(view.id);
    const events = await audit(view.id, "saved_view.deleted");
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ recordLabel: "To be removed", actorId: approver.userId, previousValues: { name: "To be removed", query: { treatmentOverdue: "1" } } });
    await expectError(deleteSavedView(approver, view.id), "NOT_FOUND");
    await expectError(deleteSavedView(approver, { $ne: "x" }), "VALIDATION");
  });

  it("lists a stored query that no longer passes validation as unusable instead of applying it", async () => {
    const row = await getDb().savedView.create({
      data: { organizationId: org.organizationId, userId: owner2.userId, name: "From an older release", query: { appetiteStatus: "RETIRED_STATUS" } },
    });
    const listed = await listSavedViews(owner2);
    expect(listed.find((v) => v.id === row.id)).toMatchObject({ name: "From an older release", query: null });
    await deleteSavedView(owner2, row.id);
  });

  it("grants no access: a view applied by someone else returns only what they may see", async () => {
    const risk = await createRisk(manager, riskInput(org.category("Ransomware").id, { title: "Restricted view test risk", classification: "RESTRICTED", ownerId: owner.userId }));
    const view = await createSavedView(manager, { name: "Restricted risk search", query: { q: "Restricted view test risk" } });
    const seenByManager = await listRisks(manager, view.query);
    const seenByReader = await listRisks(reader, view.query);
    expect(numbers(seenByManager.rows)).toContain(risk.riskNumber);
    expect(seenByReader.total).toBe(0);
  });

  it("applies a saved query to the register exactly as the same address would", async () => {
    await identifiedRisk("Register parity risk");
    const view = await createSavedView(manager, { name: "Parity", query: { lifecycleStatus: "IDENTIFIED", sort: "title", dir: "asc" } });
    const fromView = await listRisks(manager, view.query);
    const fromAddress = await listRisks(manager, { lifecycleStatus: "IDENTIFIED", sort: "title", dir: "asc" });
    expect(numbers(fromView.rows)).toEqual(numbers(fromAddress.rows));
    expect(fromView.total).toBeGreaterThan(0);
  });

  it("is enforced by the database: blank names, non-object queries and case-insensitive duplicates are refused", async () => {
    const db = getDb();
    const base = { organizationId: org.organizationId, userId: reader.userId };
    await expect(db.savedView.create({ data: { ...base, name: "   ", query: {} } })).rejects.toThrow();
    await expect(db.savedView.create({ data: { ...base, name: "x".repeat(81), query: {} } })).rejects.toThrow();
    await expect(db.savedView.create({ data: { ...base, name: "Array query", query: [] } })).rejects.toThrow();
    await db.savedView.create({ data: { ...base, name: "Raw insert", query: {} } });
    await expect(db.savedView.create({ data: { ...base, name: "RAW INSERT", query: {} } })).rejects.toThrow();
  });
});

// ───────────────────────────── My Workspace ─────────────────────────────

describe("workspace access", () => {
  it("needs permission to view the register", async () => {
    await expectError(getWorkspace({ ...reader, roles: [] }), "FORBIDDEN");
  });

  it("is empty, not an error, for a person with nothing assigned", async () => {
    const ws = await getWorkspace(reader);
    expect(ws.risks).toMatchObject({ total: 0, unassessed: 0, outsideAppetite: 0, rows: [] });
    expect(ws.assessments).toMatchObject({ total: 0, rows: [] });
    expect(ws.approvals.toDecide.total).toBe(0);
    expect(ws.approvals.submitted.total).toBe(0);
    expect(ws.treatments.owned.total).toBe(0);
    expect(ws.treatments.awaitingValidation.total).toBe(0);
  });
});

describe("my risks", () => {
  let owned: string;
  let sponsored: string;
  let notMine: string;

  beforeAll(async () => {
    owned = (await identifiedRisk("Workspace risk owned by the owner")).riskNumber;
    sponsored = (await identifiedRisk("Workspace risk sponsored by the executive", { ownerId: owner2.userId, executiveSponsorId: executive.userId })).riskNumber;
    notMine = (await identifiedRisk("Workspace risk owned by someone else", { ownerId: owner2.userId })).riskNumber;
  });

  it("lists open risks on which the caller is named, with how they are named", async () => {
    const mine = await getWorkspace(owner);
    expect(numbers(mine.risks.rows)).toContain(owned);
    expect(numbers(mine.risks.rows)).not.toContain(sponsored);
    expect(numbers(mine.risks.rows)).not.toContain(notMine);
    expect(mine.risks.rows.find((r) => r.riskNumber === owned)?.yourRoles).toEqual(["Accountable owner"]);

    const sponsor = await getWorkspace(executive);
    expect(numbers(sponsor.risks.rows)).toEqual([sponsored]);
    expect(sponsor.risks.rows[0]?.yourRoles).toEqual(["Executive sponsor"]);
  });

  it("counts an unassessed risk as unassessed, never as low", async () => {
    const ws = await getWorkspace(executive);
    expect(ws.risks.total).toBe(1);
    expect(ws.risks.unassessed).toBe(1);
    expect(ws.risks.rows[0]).toMatchObject({ residualRating: null, residualScore: null });
  });

  it("does not list the risks of another organization", async () => {
    const theirs = await createRisk(otherManager, riskInput(other.category("Ransomware").id, { title: "Other organization risk" }));
    await getDb().risk.update({ where: { id: theirs.id }, data: { executiveSponsorId: executive.userId } });
    const ws = await getWorkspace(executive);
    expect(numbers(ws.risks.rows)).not.toContain(theirs.riskNumber);
    expect(ws.risks.total).toBe(1);
  });

  it("flags a review date in the past, and shows a risk outside appetite whatever its treatment strategy", async () => {
    const risk = await identifiedRisk("Workspace risk with an overdue review", { ownerId: owner2.userId, securityRiskManagerId: executive.userId });
    await getDb().risk.update({ where: { id: risk.id }, data: { nextReviewDate: new Date("2020-01-01T00:00:00Z"), appetiteStatus: "OUTSIDE_APPETITE", treatmentStrategy: "ACCEPT" } });
    const ws = await getWorkspace(executive);
    const row = ws.risks.rows.find((r) => r.riskNumber === risk.riskNumber);
    expect(row).toMatchObject({ reviewOverdue: true, appetiteStatus: "OUTSIDE_APPETITE", yourRoles: ["Risk manager"] });
    expect(ws.risks.outsideAppetite).toBe(1);
  });

  it("leaves out closed and archived risks", async () => {
    const closed = await identifiedRisk("Workspace risk that is closed", { ownerId: owner2.userId, executiveSponsorId: executive.userId });
    const archived = await identifiedRisk("Workspace risk that is archived", { ownerId: owner2.userId, executiveSponsorId: executive.userId });
    const before = (await getWorkspace(executive)).risks.total;
    await getDb().risk.update({ where: { id: closed.id }, data: { lifecycleStatus: "CLOSED" } });
    await getDb().risk.update({ where: { id: archived.id }, data: { isArchived: true } });
    expect((await getWorkspace(executive)).risks.total).toBe(before - 2);
  });

  it("limits the rows shown but reports the full count", async () => {
    const person = await org.user("busy-sponsor", ["EXECUTIVE"]);
    for (let i = 0; i < 3; i++) await identifiedRisk(`Workspace crowded risk ${i}`, { ownerId: owner2.userId, executiveSponsorId: person.userId });
    const ws = await getWorkspace(person);
    expect(ws.risks.total).toBe(3);
    expect(ws.risks.rows).toHaveLength(3);
    expect(ws.limit).toBe(25);
  });
});

describe("my assessments and approvals", () => {
  let draftRisk: string;
  let waiting: { riskId: string; riskNumber: string; approvalId: string };
  let returned: { riskId: string; riskNumber: string };
  let byCiso: { riskNumber: string; approvalId: string };

  beforeAll(async () => {
    const draft = await identifiedRisk("Workspace assessment in progress");
    await startAssessment(assessor, draft.id);
    draftRisk = draft.riskNumber;

    const pending = await identifiedRisk("Workspace assessment awaiting approval");
    const p = await submitted(assessor, pending.id);
    waiting = { riskId: pending.id, riskNumber: pending.riskNumber, approvalId: p.approvalId };

    const rejected = await identifiedRisk("Workspace assessment returned");
    const r = await submitted(assessor, rejected.id);
    await decideApproval(approver, r.approvalId, { decision: "REJECT", rationale: "The residual rationale does not cite the restore test." });
    returned = { riskId: rejected.id, riskNumber: rejected.riskNumber };

    const cisoRisk = await identifiedRisk("Workspace assessment performed by the CISO");
    const c = await submitted(ciso, cisoRisk.id);
    byCiso = { riskNumber: cisoRisk.riskNumber, approvalId: c.approvalId };
  });

  it("groups my assessments as in progress, awaiting approval or returned", async () => {
    const rows = (await getWorkspace(assessor)).assessments.rows;
    const group = (n: string) => rows.find((a) => a.riskNumber === n)?.group;
    expect(group(draftRisk)).toBe("IN_PROGRESS");
    expect(group(waiting.riskNumber)).toBe("AWAITING_APPROVAL");
    expect(group(returned.riskNumber)).toBe("RETURNED");
    expect(rows.every((a) => a.version >= 1)).toBe(true);
  });

  it("shows another assessor none of them, and nothing from another organization", async () => {
    expect((await getWorkspace(assessor2)).assessments.total).toBe(0);
    expect((await getWorkspace(otherManager)).assessments.total).toBe(0);
  });

  it("lists a returned assessment only while it is the latest: starting the rework replaces it", async () => {
    await startAssessment(assessor, returned.riskId);
    const rows = (await getWorkspace(assessor)).assessments.rows.filter((a) => a.riskNumber === returned.riskNumber);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ group: "IN_PROGRESS", version: 2 });
  });

  it("offers an approval to a person who may decide it, and not to the person who submitted it", async () => {
    const approverView = await getWorkspace(approver);
    expect(numbers(approverView.approvals.toDecide.rows)).toContain(waiting.riskNumber);
    expect(approverView.approvals.submitted.total).toBe(0);

    const assessorView = await getWorkspace(assessor);
    expect(numbers(assessorView.approvals.toDecide.rows)).not.toContain(waiting.riskNumber);
    expect(numbers(assessorView.approvals.submitted.rows)).toContain(waiting.riskNumber);
  });

  it("applies segregation of duties: the CISO who assessed a risk is not offered its approval, others are", async () => {
    const cisoView = await getWorkspace(ciso);
    expect(numbers(cisoView.approvals.toDecide.rows)).not.toContain(byCiso.riskNumber);
    expect(numbers(cisoView.approvals.submitted.rows)).toContain(byCiso.riskNumber);
    expect(numbers(cisoView.approvals.toDecide.rows)).toContain(waiting.riskNumber);
    expect(numbers((await getWorkspace(approver)).approvals.toDecide.rows)).toContain(byCiso.riskNumber);
    await expectError(decideApproval(ciso, byCiso.approvalId, { decision: "APPROVE", rationale: "Self approval." }), "FORBIDDEN");
  });

  it("offers nothing to roles without approval authority, and nothing across organizations", async () => {
    for (const ctx of [owner, reader, manager]) expect((await getWorkspace(ctx)).approvals.toDecide.total).toBe(0);
    const theirs = await getWorkspace(otherManager);
    expect(theirs.approvals.toDecide.total + theirs.approvals.submitted.total).toBe(0);
  });

  it("drops an approval from every list once it is decided", async () => {
    await decideApproval(approver, waiting.approvalId, { decision: "APPROVE", rationale: "Evidence reviewed; plan is proportionate." });
    expect(numbers((await getWorkspace(approver)).approvals.toDecide.rows)).not.toContain(waiting.riskNumber);
    const assessorView = await getWorkspace(assessor);
    expect(numbers(assessorView.approvals.submitted.rows)).not.toContain(waiting.riskNumber);
    expect(assessorView.assessments.rows.find((a) => a.riskNumber === waiting.riskNumber)).toBeUndefined();
  });
});

describe("my treatments", () => {
  let riskId: string;
  let riskNumber: string;
  let treatmentId: string;

  const act = async (ctx: RequestContext, input: Record<string, unknown>) => {
    const { rowVersion } = await getDb().riskTreatment.findUniqueOrThrow({ where: { id: treatmentId } });
    return progressTreatment(ctx, treatmentId, { rowVersion, ...input });
  };

  beforeAll(async () => {
    const risk = await identifiedRisk("Workspace risk under treatment");
    const { approvalId } = await submitted(assessor, risk.id);
    await decideApproval(approver, approvalId, { decision: "APPROVE", rationale: "Evidence reviewed; plan is proportionate." });
    riskId = risk.id;
    riskNumber = risk.riskNumber;
    treatmentId = (await getDb().riskTreatment.findFirstOrThrow({ where: { riskId } })).id;
  });

  it("lists the treatments I own that are not finished, with their due state", async () => {
    const now = new Date();
    const ws = await getWorkspace(worker, now);
    const row = ws.treatments.owned.rows.find((t) => t.id === treatmentId);
    expect(row).toMatchObject({ riskNumber, status: "PLANNED", due: "LATER" });
    expect(ws.treatments.owned.overdue).toBe(0);

    const later = await getWorkspace(worker, new Date("2100-01-01T00:00:00Z"));
    expect(later.treatments.owned.rows.find((t) => t.id === treatmentId)?.due).toBe("OVERDUE");
    // Every unfinished treatment of the worker's is past due by then, including those from the approvals above.
    const unfinished = await getDb().riskTreatment.count({ where: { ownerId: worker.userId, status: { in: ["PLANNED", "IN_PROGRESS"] } } });
    expect(unfinished).toBeGreaterThanOrEqual(1);
    expect(later.treatments.owned.overdue).toBe(unfinished);
  });

  it("does not list them for someone else, or for another organization", async () => {
    for (const ctx of [owner, assessor, manager, otherManager]) {
      expect((await getWorkspace(ctx)).treatments.owned.rows.find((t) => t.id === treatmentId)).toBeUndefined();
    }
  });

  it("offers a reported completion for validation to someone who may validate it, but not to the owner or the person who reported it", async () => {
    await act(worker, { action: "START" });
    // The manager (not the owner) reports the work complete on the owner's behalf.
    await act(manager, { action: "COMPLETE", summary: "Legacy gateways retired and phishing-resistant MFA enforced.", evidence: "CHG-10442 closure report" });
    const inList = async (ctx: RequestContext) => (await getWorkspace(ctx)).treatments.awaitingValidation.rows.some((t) => t.id === treatmentId);

    expect(await inList(ciso)).toBe(true);
    expect(await inList(worker)).toBe(false);
    expect(await inList(manager)).toBe(false);
    expect(await inList(reader)).toBe(false);
    expect(await inList(otherManager)).toBe(false);
    await expectError(act(manager, { action: "VALIDATE", rationale: "Validating my own report." }), "FORBIDDEN");

    const ownerView = (await getWorkspace(worker)).treatments.owned.rows.find((t) => t.id === treatmentId);
    expect(ownerView).toMatchObject({ status: "COMPLETED_SELF_REPORTED", due: null });
  });

  it("hides a treatment on a risk the owner cannot see, as the treatment actions do", async () => {
    await getDb().risk.update({ where: { id: riskId }, data: { classification: "RESTRICTED" } });
    expect((await getWorkspace(worker)).treatments.owned.rows.find((t) => t.id === treatmentId)).toBeUndefined();
    await expectError(act(worker, { action: "START" }), "NOT_FOUND");
    expect((await getWorkspace(ciso)).treatments.awaitingValidation.rows.some((t) => t.id === treatmentId)).toBe(true);
    await getDb().risk.update({ where: { id: riskId }, data: { classification: "INTERNAL" } });
  });

  it("drops a treatment from every list once it is validated", async () => {
    await act(ciso, { action: "VALIDATE", rationale: "Closure report and MFA enforcement evidence reviewed." });
    expect((await getWorkspace(ciso)).treatments.awaitingValidation.rows.some((t) => t.id === treatmentId)).toBe(false);
    expect((await getWorkspace(worker)).treatments.owned.rows.some((t) => t.id === treatmentId)).toBe(false);
  });
});
