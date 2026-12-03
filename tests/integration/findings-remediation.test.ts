import { Client } from "pg";
import { beforeAll, describe, expect, it } from "vitest";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { createControl } from "@/server/domains/control/service";
import { createExceptionDraft, unlinkExceptionRisk } from "@/server/domains/exception/service";
import { proposeRiskFromException, proposeRiskFromFinding, getFindingRiskProposal } from "@/server/domains/finding/proposal";
import { closeFinding, createFinding, exportFindings, getFindingDetail, linkFinding, listFindings, reopenFinding, unlinkFinding, updateFinding } from "@/server/domains/finding/service";
import { createAsset } from "@/server/domains/inventory/service";
import {
  addRemediationDependency,
  createRemediationAction,
  exportRemediation,
  getRemediationDetail,
  listMyRemediation,
  listRemediation,
  progressRemediation,
  updateRemediationAction,
} from "@/server/domains/remediation/service";
import { createRisk } from "@/server/domains/risk/service";
import { isoDay } from "@/server/validation";
import { asMigrator, reapplyFrom, rollBackTo } from "./migrations";
import { createTestOrg, riskInput } from "./helpers";

type Org = Awaited<ReturnType<typeof createTestOrg>>;

let org: Org;
let other: Org;
let crm: RequestContext;
let crm2: RequestContext;
let compliance: RequestContext;
let analyst: RequestContext;
let analyst2: RequestContext;
let owner: RequestContext;
let reader: RequestContext;
let auditor: RequestContext;
let external: RequestContext;
let outsider: RequestContext;
let categoryId: string;
let controlCode: string;
let exceptionCategoryId: string;

const DAY = 86_400_000;
const day = (offset: number) => isoDay(new Date(Date.now() + offset * DAY));
const REASON = "Agreed at the weekly remediation review.";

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

const findingInput = (extra: Record<string, unknown> = {}) => ({
  title: "Admin console accepts password-only sign-in",
  description: "The ticketing admin console is outside the conditional access policy.",
  source: "AUDIT",
  severity: "HIGH",
  identifiedOn: day(-3),
  ...extra,
});
const actionInput = (extra: Record<string, unknown> = {}) => ({ title: "Federate the console with the identity provider", ownerId: owner.userId, dueDate: day(20), ...extra });
const findingVersion = async (id: string) => (await getDb().finding.findUniqueOrThrow({ where: { id } })).rowVersion;
const actionVersion = async (id: string) => (await getDb().remediationAction.findUniqueOrThrow({ where: { id } })).rowVersion;
const audits = async (recordType: string, recordId: string) =>
  (await getDb().auditEvent.findMany({ where: { recordType, recordId }, orderBy: { occurredAt: "asc" } })).map((e) => e.action);

async function reported(findingId: string, by: RequestContext = owner) {
  const action = await createRemediationAction(crm, { findingId }, actionInput());
  await progressRemediation(by, action.id, { action: "COMPLETE", rowVersion: await actionVersion(action.id), summary: "Console federated and password sign-in disabled.", evidence: "Change CHG-1042" });
  return action;
}

beforeAll(async () => {
  org = await createTestOrg("Findings Org");
  other = await createTestOrg("Other Findings Org");
  crm = await org.user("crm", ["CYBER_RISK_MANAGER"]);
  crm2 = await org.user("crm2", ["CYBER_RISK_MANAGER"]);
  compliance = await org.user("compliance", ["COMPLIANCE_MANAGER"]);
  analyst = await org.user("analyst", ["SECURITY_ANALYST"]);
  analyst2 = await org.user("analyst2", ["SECURITY_ANALYST"]);
  owner = await org.user("owner", ["CONTROL_OWNER"]);
  reader = await org.user("reader", ["READ_ONLY_USER"]);
  auditor = await org.user("auditor", ["INTERNAL_AUDITOR"]);
  external = await org.user("external", ["EXTERNAL_AUDITOR"]);
  outsider = await other.user("outsider", ["CYBER_RISK_MANAGER", "CISO"]);
  categoryId = org.category("Endpoint security").id;
  exceptionCategoryId = (await getDb().exceptionCategory.findFirstOrThrow({ where: { organizationId: org.organizationId, code: "ENDPOINT" } })).id;
  controlCode = (await createControl(crm, { name: "Multi-factor authentication for administrators", nature: "PREVENTIVE" })).controlCode;
});

describe("findings and remediation migration", () => {
  it("keeps risks, exceptions, their links and audit history through rollback and re-apply", async () => {
    const finding = await createFinding(crm, findingInput());
    const proposed = await proposeRiskFromFinding(crm, finding.id, riskInput(categoryId, { title: "Risk proposed before the rollback" }));
    await createRemediationAction(crm, { findingId: finding.id }, actionInput());
    await asMigrator(async (client) => {
      await client.query("BEGIN");
      try {
        const count = async (table: string, where = "") => (await client.query(`SELECT count(*)::int AS n FROM "${table}" ${where}`)).rows[0].n as number;
        const riskRow = async () => (await client.query(`SELECT "id", "riskNumber", "title", "lifecycleStatus", "rowVersion" FROM "Risk" WHERE "riskNumber" = $1 AND "organizationId" = $2`, [proposed.riskNumber, org.organizationId])).rows[0];
        const before = await riskRow();
        const risks = await count("Risk");
        const exceptions = await count("Exception");
        const links = await count("ExceptionRiskLink");
        const audit = await count("AuditEvent");

        await rollBackTo(client, "20261214000100_findings_remediation");
        for (const table of ["Finding", "FindingLink", "RemediationAction", "RemediationDueDateChange", "RemediationDependency"]) {
          expect((await client.query(`SELECT to_regclass($1) AS t`, [`"${table}"`])).rows[0].t, table).toBeNull();
        }
        expect(await riskRow()).toEqual(before);
        expect(await count("Risk")).toBe(risks);
        expect(await count("Exception")).toBe(exceptions);
        expect(await count("ExceptionRiskLink")).toBe(links);
        expect(await count("AuditEvent")).toBe(audit);

        await reapplyFrom(client, "20261214000100_findings_remediation");
        expect(await riskRow()).toEqual(before);
        expect(await count("Finding")).toBe(0);
        expect(await count("RemediationAction")).toBe(0);
      } finally {
        await client.query("ROLLBACK");
      }
    });
    expect((await getFindingDetail(crm, finding.findingNumber)).links.rows).toHaveLength(1);
  }, 120_000);
});

describe("recording findings", () => {
  it("records an open finding with an audited number, and refuses roles that cannot create", async () => {
    const f = await createFinding(analyst, findingInput({ ownerId: owner.userId, targetDate: day(30) }));
    expect(f.findingNumber).toMatch(/^FND-\d{4}-\d{4}$/);
    expect(f.status).toBe("OPEN");
    expect(await audits("Finding", f.id)).toEqual(["finding.created"]);
    await expectError(createFinding(reader, findingInput()), "FORBIDDEN");
    await expectError(createFinding(owner, findingInput()), "FORBIDDEN");
    await expectError(createFinding(external, findingInput()), "FORBIDDEN");
  });

  it("validates dates and references", async () => {
    await expectError(createFinding(crm, findingInput({ identifiedOn: day(2) })), "VALIDATION");
    await expectError(createFinding(crm, findingInput({ targetDate: day(-10) })), "VALIDATION");
    await expectError(createFinding(crm, findingInput({ ownerId: outsider.userId })), "VALIDATION");
    await expectError(createFinding(crm, findingInput({ severity: "SEVERE" })), "VALIDATION");
  });

  it("lets an analyst edit only findings they recorded or own, and refuses a stale rowVersion", async () => {
    const mine = await createFinding(analyst, findingInput());
    const theirs = await createFinding(crm, findingInput());
    await updateFinding(analyst, mine.id, { ...findingInput({ title: "Edited by the analyst who recorded it" }), rowVersion: mine.rowVersion });
    await expectError(updateFinding(analyst, mine.id, { ...findingInput(), rowVersion: mine.rowVersion }), "CONFLICT");
    await expectError(updateFinding(analyst, theirs.id, { ...findingInput(), rowVersion: theirs.rowVersion }), "FORBIDDEN");
    await expectError(updateFinding(reader, theirs.id, { ...findingInput(), rowVersion: theirs.rowVersion }), "FORBIDDEN");
    expect(await audits("Finding", mine.id)).toEqual(["finding.created", "finding.updated"]);
  });

  it("reports a finding of another organization, or one above the caller's clearance, as not found", async () => {
    const f = await createFinding(crm, findingInput());
    await expectError(getFindingDetail(outsider, f.findingNumber), "NOT_FOUND");
    await expectError(updateFinding(outsider, f.id, { ...findingInput(), rowVersion: f.rowVersion }), "NOT_FOUND");
    const restricted = await createFinding(crm, findingInput({ classification: "RESTRICTED" }));
    await expectError(getFindingDetail(reader, restricted.findingNumber), "NOT_FOUND");
    expect((await listFindings(reader, { q: restricted.findingNumber })).total).toBe(0);
    expect((await listFindings(crm, { q: restricted.findingNumber })).total).toBe(1);
    expect((await listFindings(outsider, {})).rows.some((r) => r.findingNumber === f.findingNumber)).toBe(false);
  });

  it("audits exports and limits them to roles with finding.export", async () => {
    const rows = await exportFindings(auditor, { notClosed: "1" });
    expect(rows.length).toBeGreaterThan(0);
    expect(await getDb().auditEvent.count({ where: { action: "finding.exported", actorId: auditor.userId } })).toBe(1);
    await expectError(exportFindings(reader, {}), "FORBIDDEN");
    await exportRemediation(auditor, {});
    expect(await getDb().auditEvent.count({ where: { action: "remediation.exported", actorId: auditor.userId } })).toBe(1);
    await expectError(exportRemediation(reader, {}), "FORBIDDEN");
  });

  it("refuses deleting findings to the application role", async () => {
    const f = await createFinding(crm, findingInput());
    await expect(asApp((c) => c.query(`DELETE FROM "Finding" WHERE "id" = $1`, [f.id]))).rejects.toThrow(/permission denied/);
    await expect(asApp((c) => c.query(`UPDATE "Finding" SET "findingNumber" = 'FND-2026-9999' WHERE "id" = $1`, [f.id]))).rejects.toThrow();
  });
});

describe("linking", () => {
  it("links risks, controls, exceptions and assets the caller can see, with audit", async () => {
    const f = await createFinding(crm, findingInput());
    const risk = await createRisk(crm, riskInput(categoryId));
    const asset = await createAsset(crm, { name: "Ticketing admin console", kind: "APPLICATION" });
    const ex = await createExceptionDraft(crm, { title: "Console exempt from conditional access", categoryId: exceptionCategoryId });
    await linkFinding(crm, f.id, { targetType: "RISK", reference: risk.riskNumber });
    await linkFinding(crm, f.id, { targetType: "CONTROL", reference: controlCode });
    await linkFinding(crm, f.id, { targetType: "ASSET", reference: asset.assetNumber });
    await linkFinding(crm, f.id, { targetType: "EXCEPTION", reference: ex.exceptionNumber });
    await expectError(linkFinding(crm, f.id, { targetType: "RISK", reference: risk.riskNumber }), "VALIDATION", /already linked/);
    const detail = await getFindingDetail(crm, f.findingNumber);
    expect(detail.links.rows.map((l) => l.targetType).sort()).toEqual(["ASSET", "CONTROL", "EXCEPTION", "RISK"]);
    expect((await audits("Finding", f.id)).filter((a) => a === "finding.linked")).toHaveLength(4);
  });

  it("needs authority on the finding and visibility of the target", async () => {
    const mine = await createFinding(analyst2, findingInput());
    const restrictedRisk = await createRisk(crm, riskInput(categoryId, { classification: "RESTRICTED" }));
    const plainRisk = await createRisk(crm, riskInput(categoryId));
    await expectError(linkFinding(analyst2, mine.id, { targetType: "RISK", reference: restrictedRisk.riskNumber }), "NOT_FOUND");
    await linkFinding(analyst2, mine.id, { targetType: "RISK", reference: plainRisk.riskNumber });
    await expectError(linkFinding(reader, mine.id, { targetType: "CONTROL", reference: controlCode }), "FORBIDDEN");
    const foreignRisk = await createRisk(outsider, riskInput(other.category("Endpoint security").id));
    // Identifiers are numbered per organization, so the reference resolves inside the caller's organization only.
    await linkFinding(crm, mine.id, { targetType: "RISK", reference: foreignRisk.riskNumber }).catch(() => null);
    expect(await getDb().findingLink.count({ where: { riskId: foreignRisk.id } })).toBe(0);
    await expectError(linkFinding(outsider, mine.id, { targetType: "RISK", reference: foreignRisk.riskNumber }), "NOT_FOUND");
  });

  it("counts links the caller cannot see without describing them", async () => {
    const f = await createFinding(crm, findingInput());
    const restrictedRisk = await createRisk(crm, riskInput(categoryId, { classification: "RESTRICTED" }));
    await linkFinding(crm, f.id, { targetType: "RISK", reference: restrictedRisk.riskNumber });
    const seen = await getFindingDetail(reader, f.findingNumber);
    expect(seen.links.rows).toHaveLength(0);
    expect(seen.links.hidden).toBe(1);
  });

  it("unlinks with a reason, and refuses links on another organization's database rows", async () => {
    const f = await createFinding(crm, findingInput());
    await linkFinding(crm, f.id, { targetType: "CONTROL", reference: controlCode });
    const [link] = (await getFindingDetail(crm, f.findingNumber)).links.rows;
    if (!link) throw new Error("the control link was not listed");
    await expectError(unlinkFinding(crm, f.id, { linkId: link.id, rationale: "short" }), "VALIDATION");
    await unlinkFinding(crm, f.id, { linkId: link.id, rationale: REASON });
    expect((await getFindingDetail(crm, f.findingNumber)).links.rows).toHaveLength(0);
    const foreignControl = await createControl(outsider, { name: "Foreign control", nature: "PREVENTIVE" });
    await expect(
      asApp((c) => c.query(`INSERT INTO "FindingLink" ("id", "organizationId", "findingId", "targetType", "controlId", "createdById") VALUES ('x-cross-org', $1, $2, 'CONTROL', $3, $4)`, [org.organizationId, f.id, foreignControl.id, crm.userId])),
    ).rejects.toThrow();
  });
});

describe("propose a risk", () => {
  it("creates a Draft, unassessed risk from a finding, linked back and audited on both records", async () => {
    const f = await createFinding(crm, findingInput({ rootCause: "Onboarded before the policy was extended.", businessImpact: "Inventory could be altered." }));
    const proposal = await getFindingRiskProposal(crm, f.findingNumber);
    expect(proposal.prefill.riskSource).toBe(`Finding ${f.findingNumber} (audit)`);
    const result = await proposeRiskFromFinding(crm, f.id, { ...proposal.prefill, ...riskInput(categoryId) });
    const risk = await getDb().risk.findFirstOrThrow({ where: { organizationId: org.organizationId, riskNumber: result.riskNumber } });
    expect(risk.lifecycleStatus).toBe("DRAFT");
    expect(risk.assessmentState).toBe("UNASSESSED");
    expect([risk.inherentScore, risk.residualScore, risk.targetScore, risk.currentAssessmentId]).toEqual([null, null, null, null]);
    expect(await getDb().riskAssessment.count({ where: { riskId: risk.id } })).toBe(0);
    const link = await getDb().findingLink.findFirstOrThrow({ where: { findingId: f.id, riskId: risk.id } });
    expect(link.relation).toBe("PROPOSED_RISK");
    expect(await audits("Finding", f.id)).toContain("finding.risk_proposed");
    expect(await audits("Risk", risk.id)).toEqual(expect.arrayContaining(["risk.created", "risk.proposed_from_finding"]));
  });

  it("keeps the link to the proposed risk, in the service and in the database", async () => {
    const f = await createFinding(crm, findingInput());
    const { riskNumber } = await proposeRiskFromFinding(crm, f.id, riskInput(categoryId));
    const link = (await getFindingDetail(crm, f.findingNumber)).links.rows.find((l) => l.risk?.riskNumber === riskNumber);
    expect(link).toBeDefined();
    await expectError(unlinkFinding(crm, f.id, { linkId: link!.id, rationale: REASON }), "WORKFLOW");
    await expect(asApp((c) => c.query(`DELETE FROM "FindingLink" WHERE "id" = $1`, [link!.id]))).rejects.toThrow(/kept/);
  });

  it("needs risk.create and authority on the finding, and refuses a closed finding", async () => {
    const f = await createFinding(crm, findingInput());
    await expectError(proposeRiskFromFinding(reader, f.id, riskInput(categoryId)), "FORBIDDEN");
    await expectError(proposeRiskFromFinding(analyst2, f.id, riskInput(categoryId)), "FORBIDDEN");
    await expectError(proposeRiskFromFinding(outsider, f.id, riskInput(other.category("Endpoint security").id)), "NOT_FOUND");
    await expectError(getFindingRiskProposal(auditor, f.findingNumber), "FORBIDDEN");
    await closeFinding(crm, f.id, { rowVersion: await findingVersion(f.id), rationale: REASON });
    await expectError(proposeRiskFromFinding(crm, f.id, riskInput(categoryId)), "WORKFLOW");
  });

  it("creates a Draft, unassessed risk from an exception, linked as Proposed (the exception plan's E2 remainder)", async () => {
    const ex = await createExceptionDraft(crm, { title: "Legacy scanners exempt from EDR", categoryId: exceptionCategoryId });
    const result = await proposeRiskFromException(crm, ex.id, riskInput(categoryId, { title: "Risk proposed from the exception" }));
    const risk = await getDb().risk.findFirstOrThrow({ where: { organizationId: org.organizationId, riskNumber: result.riskNumber } });
    expect(risk.lifecycleStatus).toBe("DRAFT");
    expect(risk.assessmentState).toBe("UNASSESSED");
    expect(risk.residualScore).toBeNull();
    const link = await getDb().exceptionRiskLink.findFirstOrThrow({ where: { exceptionId: ex.id, riskId: risk.id } });
    expect(link.relationship).toBe("PROPOSED");
    expect(await audits("Risk", risk.id)).toContain("risk.proposed_from_exception");
    await expectError(unlinkExceptionRisk(crm, ex.id, { riskId: risk.id, rationale: REASON }), "WORKFLOW");
    expect(await getDb().exceptionRiskLink.count({ where: { exceptionId: ex.id, riskId: risk.id } })).toBe(1);
    // The reader cannot see a draft exception at all; the analyst can see it but may not edit it.
    await expectError(proposeRiskFromException(reader, ex.id, riskInput(categoryId)), "NOT_FOUND");
    await expectError(proposeRiskFromException(analyst, ex.id, riskInput(categoryId)), "FORBIDDEN");
    await expectError(proposeRiskFromException(outsider, ex.id, riskInput(other.category("Endpoint security").id)), "NOT_FOUND");
  });
});

describe("remediation actions", () => {
  it("adds an action, moves the finding to In Remediation and audits both", async () => {
    const f = await createFinding(crm, findingInput());
    const a = await createRemediationAction(crm, { findingId: f.id }, actionInput({ estimatedCost: 1250.5 }));
    expect(a.actionNumber).toMatch(/^RMD-\d{4}-\d{4}$/);
    expect(a.status).toBe("PLANNED");
    expect(isoDay(a.originalDueDate)).toBe(isoDay(a.currentDueDate));
    expect((await getDb().finding.findUniqueOrThrow({ where: { id: f.id } })).status).toBe("IN_REMEDIATION");
    expect(await audits("Finding", f.id)).toEqual(["finding.created", "finding.status_changed", "finding.remediation_added"]);
    expect(await audits("RemediationAction", a.id)).toEqual(["remediation.created"]);
  });

  it("refuses roles without remediation.manage, other organizations, past due dates and owners outside the organization", async () => {
    const f = await createFinding(crm, findingInput());
    await expectError(createRemediationAction(analyst, { findingId: f.id }, actionInput()), "FORBIDDEN");
    await expectError(createRemediationAction(owner, { findingId: f.id }, actionInput()), "FORBIDDEN");
    await expectError(createRemediationAction(outsider, { findingId: f.id }, actionInput({ ownerId: outsider.userId })), "NOT_FOUND");
    await expectError(createRemediationAction(crm, { findingId: f.id }, actionInput({ dueDate: day(-1) })), "VALIDATION", /Some fields/);
    await expectError(createRemediationAction(crm, { findingId: f.id }, actionInput({ ownerId: outsider.userId })), "VALIDATION");
  });

  it("adds remediation plan actions to an open exception", async () => {
    const ex = await createExceptionDraft(crm, { title: "Exception with a remediation plan", categoryId: exceptionCategoryId });
    const a = await createRemediationAction(crm, { exceptionId: ex.id }, actionInput({ title: "Replace the legacy scanners" }));
    expect(a.exceptionId).toBe(ex.id);
    expect(a.findingId).toBeNull();
    expect(await audits("Exception", ex.id)).toContain("exception.remediation_added");
    expect((await listRemediation(crm, { parent: "EXCEPTION", q: a.actionNumber })).total).toBe(1);
    expect((await listRemediation(crm, { parent: "FINDING", q: a.actionNumber })).total).toBe(0);
  });

  it("edits a planned action with rowVersion and refuses a stale one", async () => {
    const f = await createFinding(crm, findingInput());
    const a = await createRemediationAction(crm, { findingId: f.id }, actionInput());
    await updateRemediationAction(crm, a.id, { title: "Federate the console and remove local accounts", ownerId: owner.userId, rowVersion: a.rowVersion });
    await expectError(updateRemediationAction(crm, a.id, { title: "Stale edit of the action", ownerId: owner.userId, rowVersion: a.rowVersion }), "CONFLICT");
    await expectError(updateRemediationAction(owner, a.id, { title: "Owner edit of the action", ownerId: owner.userId, rowVersion: await actionVersion(a.id) }), "FORBIDDEN");
  });
});

describe("completion and validation segregation of duties", () => {
  it("lets the owner report completion and someone else validate it", async () => {
    const f = await createFinding(crm, findingInput());
    const a = await reported(f.id);
    await expectError(progressRemediation(owner, a.id, { action: "VALIDATE", rowVersion: await actionVersion(a.id), rationale: REASON }), "FORBIDDEN", /Segregation of duties|validation authority/);
    await progressRemediation(compliance, a.id, { action: "VALIDATE", rowVersion: await actionVersion(a.id), rationale: REASON });
    const done = await getDb().remediationAction.findUniqueOrThrow({ where: { id: a.id } });
    expect(done.status).toBe("VALIDATED");
    expect(done.validatedById).toBe(compliance.userId);
    expect(done.completedById).toBe(owner.userId);
    expect(await audits("RemediationAction", a.id)).toEqual(["remediation.created", "remediation.completion_reported", "remediation.validated"]);
  });

  it("refuses validation by the manager who reported completion on the owner's behalf", async () => {
    const f = await createFinding(crm, findingInput());
    const a = await reported(f.id, crm);
    await expectError(progressRemediation(crm, a.id, { action: "VALIDATE", rowVersion: await actionVersion(a.id), rationale: REASON }), "FORBIDDEN", /you reported this action complete/);
    await expectError(progressRemediation(crm, a.id, { action: "REJECT_COMPLETION", rowVersion: await actionVersion(a.id), rationale: REASON }), "FORBIDDEN");
    await progressRemediation(crm2, a.id, { action: "REJECT_COMPLETION", rowVersion: await actionVersion(a.id), rationale: "The change record does not cover the console." });
    const back = await getDb().remediationAction.findUniqueOrThrow({ where: { id: a.id } });
    expect(back.status).toBe("IN_PROGRESS");
    expect(back.completedById).toBeNull();
  });

  it("refuses a validation the service would refuse in the database too", async () => {
    const f = await createFinding(crm, findingInput());
    const a = await reported(f.id);
    await expect(
      asApp((c) => c.query(`UPDATE "RemediationAction" SET "status" = 'VALIDATED', "validatedById" = "ownerId", "validatedAt" = now(), "rowVersion" = "rowVersion" + 1 WHERE "id" = $1`, [a.id])),
    ).rejects.toThrow(/RemediationAction_validation_segregation_of_duties/);
    await expect(
      asApp((c) => c.query(`UPDATE "RemediationAction" SET "status" = 'VALIDATED', "validatedById" = "completedById", "validatedAt" = now(), "rowVersion" = "rowVersion" + 1 WHERE "id" = $1`, [a.id])),
    ).rejects.toThrow(/RemediationAction_validation_segregation_of_duties/);
    await expect(asApp((c) => c.query(`UPDATE "RemediationAction" SET "status" = 'VALIDATED' WHERE "id" = $1`, [a.id]))).rejects.toThrow();
  });

  it("refuses a stale rowVersion and a validation before completion", async () => {
    const f = await createFinding(crm, findingInput());
    const a = await createRemediationAction(crm, { findingId: f.id }, actionInput());
    await expectError(progressRemediation(compliance, a.id, { action: "VALIDATE", rowVersion: a.rowVersion, rationale: REASON }), "WORKFLOW");
    await progressRemediation(owner, a.id, { action: "START", rowVersion: a.rowVersion });
    await expectError(progressRemediation(owner, a.id, { action: "COMPLETE", rowVersion: a.rowVersion, summary: "Console federated and password sign-in disabled.", evidence: "CHG-1042" }), "CONFLICT");
  });

  it("refuses progress to people who are neither owner nor manager", async () => {
    const f = await createFinding(crm, findingInput());
    const a = await createRemediationAction(crm, { findingId: f.id }, actionInput());
    await expectError(progressRemediation(reader, a.id, { action: "START", rowVersion: a.rowVersion }), "FORBIDDEN");
    await expectError(progressRemediation(outsider, a.id, { action: "START", rowVersion: a.rowVersion }), "NOT_FOUND");
  });

  it("offers validation in My Work only to people allowed to validate", async () => {
    const f = await createFinding(crm, findingInput());
    const a = await reported(f.id);
    const forCompliance = await listMyRemediation(compliance, 100);
    expect(forCompliance.awaitingValidation.rows.map((r) => r.id)).toContain(a.id);
    const forOwner = await listMyRemediation(owner, 100);
    expect(forOwner.awaitingValidation.rows.map((r) => r.id)).not.toContain(a.id);
    expect(forOwner.owned.rows.map((r) => r.id)).toContain(a.id);
  });
});

describe("due dates", () => {
  it("records every change with a reason and never changes the original due date", async () => {
    const f = await createFinding(crm, findingInput());
    const a = await createRemediationAction(crm, { findingId: f.id }, actionInput());
    await expectError(progressRemediation(owner, a.id, { action: "CHANGE_DUE_DATE", rowVersion: a.rowVersion, newDueDate: day(40), rationale: REASON }), "FORBIDDEN", /Segregation of duties|management authority/);
    await expectError(progressRemediation(crm, a.id, { action: "CHANGE_DUE_DATE", rowVersion: a.rowVersion, newDueDate: day(0), rationale: REASON }), "VALIDATION");
    await progressRemediation(crm, a.id, { action: "CHANGE_DUE_DATE", rowVersion: a.rowVersion, newDueDate: day(40), rationale: REASON });
    const detail = await getRemediationDetail(crm, a.actionNumber);
    expect(isoDay(detail.action.originalDueDate)).toBe(day(20));
    expect(isoDay(detail.action.currentDueDate)).toBe(day(40));
    expect(detail.action.dueDateChanges.map((c) => [isoDay(c.previousDueDate), isoDay(c.newDueDate), c.reason])).toEqual([[day(20), day(40), REASON]]);
    expect(await audits("RemediationAction", a.id)).toContain("remediation.due_date_changed");
  });

  it("keeps the original due date immutable and due-date history append-only in the database", async () => {
    const f = await createFinding(crm, findingInput());
    const a = await createRemediationAction(crm, { findingId: f.id }, actionInput());
    await expect(asApp((c) => c.query(`UPDATE "RemediationAction" SET "originalDueDate" = "originalDueDate" + 5 WHERE "id" = $1`, [a.id]))).rejects.toThrow(/original due date/i);
    await expect(asApp((c) => c.query(`UPDATE "RemediationAction" SET "currentDueDate" = "currentDueDate" + 5 WHERE "id" = $1`, [a.id]))).rejects.toThrow();
    await progressRemediation(crm, a.id, { action: "CHANGE_DUE_DATE", rowVersion: a.rowVersion, newDueDate: day(30), rationale: REASON });
    await expect(asApp((c) => c.query(`UPDATE "RemediationDueDateChange" SET "reason" = 'Rewritten' WHERE "actionId" = $1`, [a.id]))).rejects.toThrow(/permission denied/);
    await expect(asApp((c) => c.query(`DELETE FROM "RemediationDueDateChange" WHERE "actionId" = $1`, [a.id]))).rejects.toThrow(/permission denied/);
    await expect(asApp((c) => c.query(`DELETE FROM "RemediationAction" WHERE "id" = $1`, [a.id]))).rejects.toThrow(/permission denied/);
  });
});

describe("dependencies", () => {
  it("blocks completion until the prerequisite is settled", async () => {
    const f = await createFinding(crm, findingInput());
    const first = await createRemediationAction(crm, { findingId: f.id }, actionInput({ title: "Federate the console" }));
    const second = await createRemediationAction(crm, { findingId: f.id }, actionInput({ title: "Disable local console accounts" }));
    await addRemediationDependency(crm, second.id, { dependsOn: first.actionNumber });
    await expectError(
      progressRemediation(owner, second.id, { action: "COMPLETE", rowVersion: await actionVersion(second.id), summary: "Local accounts disabled on the console.", evidence: "CHG-1043" }),
      "WORKFLOW",
      new RegExp(first.actionNumber),
    );
    await progressRemediation(crm, first.id, { action: "CANCEL", rowVersion: await actionVersion(first.id), rationale: "Superseded by the vendor's own SSO release." });
    await progressRemediation(owner, second.id, { action: "COMPLETE", rowVersion: await actionVersion(second.id), summary: "Local accounts disabled on the console.", evidence: "CHG-1043" });
  });

  it("refuses cycles in the service and in the database", async () => {
    const f = await createFinding(crm, findingInput());
    const step = (t: string) => createRemediationAction(crm, { findingId: f.id }, actionInput({ title: `Step ${t} of the console fix` }));
    const a = await step("A");
    const b = await step("B");
    const c = await step("C");
    await addRemediationDependency(crm, b.id, { dependsOn: a.actionNumber });
    await addRemediationDependency(crm, c.id, { dependsOn: b.actionNumber });
    await expectError(addRemediationDependency(crm, a.id, { dependsOn: c.actionNumber }), "VALIDATION", /cycle/);
    await expectError(addRemediationDependency(crm, a.id, { dependsOn: a.actionNumber }), "VALIDATION", /itself/);
    await expectError(addRemediationDependency(owner, a.id, { dependsOn: c.actionNumber }), "FORBIDDEN");
    await expect(
      asApp((client) =>
        client.query(`INSERT INTO "RemediationDependency" ("id", "organizationId", "actionId", "dependsOnId", "createdById") VALUES ('dep-cycle-test', $1, $2, $3, $4)`, [org.organizationId, a.id, c.id, crm.userId]),
      ),
    ).rejects.toThrow(/cycle/i);
    expect(await audits("RemediationAction", b.id)).toContain("remediation.dependency_added");
  });
});

describe("closing findings", () => {
  it("closes only when every action is settled, freezes its actions, and reopens with a reason", async () => {
    const f = await createFinding(crm, findingInput());
    const a = await reported(f.id);
    await expectError(closeFinding(crm, f.id, { rowVersion: await findingVersion(f.id), rationale: REASON }), "WORKFLOW", /not yet validated/);
    await progressRemediation(compliance, a.id, { action: "VALIDATE", rowVersion: await actionVersion(a.id), rationale: REASON });
    await expectError(closeFinding(crm, f.id, { rowVersion: 1, rationale: REASON }), "CONFLICT");
    await expectError(closeFinding(reader, f.id, { rowVersion: await findingVersion(f.id), rationale: REASON }), "FORBIDDEN");
    await closeFinding(crm, f.id, { rowVersion: await findingVersion(f.id), rationale: REASON });
    await expectError(createRemediationAction(crm, { findingId: f.id }, actionInput()), "WORKFLOW", /closed/);
    await expectError(linkFinding(crm, f.id, { targetType: "CONTROL", reference: controlCode }), "WORKFLOW");
    await reopenFinding(crm, f.id, { rowVersion: await findingVersion(f.id), rationale: "The audit follow-up found the console exposed again." });
    expect((await getDb().finding.findUniqueOrThrow({ where: { id: f.id } })).status).toBe("OPEN");
    expect(await audits("Finding", f.id)).toEqual(expect.arrayContaining(["finding.closed", "finding.reopened"]));
  });

  it("keeps closure fields consistent with the status in the database", async () => {
    const f = await createFinding(crm, findingInput());
    await expect(asApp((c) => c.query(`UPDATE "Finding" SET "status" = 'CLOSED' WHERE "id" = $1`, [f.id]))).rejects.toThrow(/Finding_closure_matches_status/);
  });
});

describe("visibility of actions", () => {
  it("shows an action to its owner even when the parent finding is hidden from them, without describing the parent", async () => {
    const f = await createFinding(crm, findingInput({ classification: "RESTRICTED" }));
    const a = await createRemediationAction(crm, { findingId: f.id }, actionInput());
    const seen = await getRemediationDetail(owner, a.actionNumber);
    expect(seen.parentVisible).toBe(false);
    expect(seen.facts.canManage).toBe(false);
    await expectError(getRemediationDetail(reader, a.actionNumber), "NOT_FOUND");
    await expectError(getRemediationDetail(outsider, a.actionNumber), "NOT_FOUND");
    expect((await listRemediation(reader, { q: a.actionNumber })).total).toBe(0);
    expect((await listRemediation(owner, { q: a.actionNumber })).total).toBe(1);
  });
});
