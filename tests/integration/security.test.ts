import { beforeAll, describe, expect, it } from "vitest";
import { listAuditEvents, listRiskActivity } from "@/server/audit/query";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { APPEND_ONLY_TABLES, NO_DELETE_TABLES, assertDatabaseProtections, protectionProblems, readProtectionState } from "@/server/db-protections";
import { decideApproval, getAssessmentWorkspace, listApprovals, saveAssessmentDraft, startAssessment, submitAssessment } from "@/server/domains/assessment/service";
import { createControl } from "@/server/domains/control/service";
import { getDashboard } from "@/server/domains/dashboard/metrics";
import { assignOwner, createRisk, exportRisks, getRiskByNumber, identifyRisk, listRisks, updateRisk } from "@/server/domains/risk/service";
import { completeDraft, createTestOrg, riskInput } from "./helpers";

type Org = Awaited<ReturnType<typeof createTestOrg>>;

let a: Org;
let b: Org;
let aManager: RequestContext;
let aOwner: RequestContext;
let aAssessor: RequestContext;
let aReader: RequestContext;
let aExecutive: RequestContext;
let bManager: RequestContext;
let bCiso: RequestContext;
let bOwner: RequestContext;
let aRisk: { id: string; riskNumber: string; rowVersion: number; categoryId: string };
let aRestricted: { id: string; riskNumber: string };
let aControlId: string;
let aApprovalId: string;
let aAssessmentId: string;

async function expectError(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toMatchObject({ code });
}

beforeAll(async () => {
  a = await createTestOrg("Org A");
  b = await createTestOrg("Org B");
  aManager = await a.user("a-manager", ["CYBER_RISK_MANAGER"]);
  aOwner = await a.user("a-owner", ["BUSINESS_RISK_OWNER"]);
  aAssessor = await a.user("a-assessor", ["RISK_ASSESSOR"]);
  aReader = await a.user("a-reader", ["READ_ONLY_USER"]);
  aExecutive = await a.user("a-exec", ["EXECUTIVE"]);
  bManager = await b.user("b-manager", ["CYBER_RISK_MANAGER"]);
  bCiso = await b.user("b-ciso", ["CISO"]);
  bOwner = await b.user("b-owner", ["BUSINESS_RISK_OWNER"]);

  aControlId = (await createControl(aManager, { name: "Privileged access management", nature: "PREVENTIVE" })).id;
  aRisk = await createRisk(aManager, riskInput(a.category("Ransomware").id, { ownerId: aOwner.userId }));
  await identifyRisk(aManager, aRisk.id);
  const assessment = await startAssessment(aAssessor, aRisk.id);
  aAssessmentId = assessment.id;
  await saveAssessmentDraft(aAssessor, assessment.id, completeDraft(1, aControlId, aOwner.userId));
  aApprovalId = (await submitAssessment(aAssessor, assessment.id)).approvalId;
  aRisk = await getDb().risk.findUniqueOrThrow({ where: { id: aRisk.id } });

  aRestricted = await createRisk(
    aManager,
    riskInput(a.category("Incident response").id, { title: "Undisclosed incident under legal privilege", classification: "RESTRICTED", ownerId: aOwner.userId }),
  );
  // Org B has its own risk so that empty results are not mistaken for isolation.
  await createRisk(bManager, riskInput(b.category("Ransomware").id, { title: "Org B ransomware risk", ownerId: bOwner.userId }));
});

describe("cross-organization isolation and direct object references", () => {
  it("never resolves another organization's risk, by identifier or by number", async () => {
    await expectError(listRiskActivity(bCiso, aRisk.id), "NOT_FOUND");
    // Risk numbers are unique per organization: the same number resolves to the caller's own record only.
    const own = await getRiskByNumber(bCiso, aRisk.riskNumber);
    expect(own.organizationId).toBe(b.organizationId);
    expect(own.id).not.toBe(aRisk.id);
    expect((await getAssessmentWorkspace(bCiso, aRisk.riskNumber)).risk.organizationId).toBe(b.organizationId);
    // A number that exists only in organization A is not found from organization B.
    await expectError(getRiskByNumber(bCiso, aRestricted.riskNumber), "NOT_FOUND");
    await expectError(getAssessmentWorkspace(bCiso, aRestricted.riskNumber), "NOT_FOUND");
  });

  it("blocks every mutation against another organization's records", async () => {
    await expectError(updateRisk(bManager, aRisk.id, { ...riskInput(aRisk.categoryId), rowVersion: aRisk.rowVersion }), "NOT_FOUND");
    await expectError(assignOwner(bManager, aRisk.id, { ownerId: bOwner.userId }), "NOT_FOUND");
    await expectError(identifyRisk(bManager, aRisk.id), "NOT_FOUND");
    await expectError(startAssessment(bCiso, aRisk.id), "NOT_FOUND");
    await expectError(saveAssessmentDraft(bCiso, aAssessmentId, { rowVersion: 1, scenario: "tamper" }), "NOT_FOUND");
    await expectError(submitAssessment(bCiso, aAssessmentId), "NOT_FOUND");
    await expectError(decideApproval(bCiso, aApprovalId, { decision: "APPROVE" }), "NOT_FOUND");
    const unchanged = await getDb().approvalRequest.findUniqueOrThrow({ where: { id: aApprovalId } });
    expect(unchanged.status).toBe("PENDING");
  });

  it("rejects references to another organization's categories, users and controls", async () => {
    await expectError(createRisk(bManager, riskInput(a.category("Ransomware").id)), "VALIDATION");
    await expectError(createRisk(bManager, riskInput(b.category("Ransomware").id, { ownerId: aOwner.userId })), "VALIDATION");
    const bRisk = await createRisk(bManager, riskInput(b.category("Malware").id, { ownerId: bOwner.userId }));
    await identifyRisk(bManager, bRisk.id);
    const bAssessment = await startAssessment(bManager, bRisk.id);
    await expectError(
      saveAssessmentDraft(bManager, bAssessment.id, {
        rowVersion: 1,
        controls: [{ controlId: aControlId, designEffectiveness: "EFFECTIVE", operatingEffectiveness: "EFFECTIVE", evidenceReference: "x" }],
      }),
      "VALIDATION",
    );
    await expectError(saveAssessmentDraft(bManager, bAssessment.id, { rowVersion: 1, treatmentOwnerId: aOwner.userId }), "VALIDATION");
  });

  it("never returns another organization's rows in lists, exports, approvals, dashboards or audit history", async () => {
    const list = await listRisks(bCiso, {});
    expect(list.total).toBeGreaterThan(0);
    const ids = (await getDb().risk.findMany({ where: { organizationId: a.organizationId }, select: { id: true } })).map((r) => r.id);
    expect(list.rows.some((r) => ids.includes(r.id))).toBe(false);
    expect((await exportRisks(bCiso, {})).some((r) => ids.includes(r.id))).toBe(false);
    expect(await listApprovals(bCiso)).toHaveLength(0);
    const audit = await listAuditEvents(bCiso, {});
    expect(audit.rows.every((e) => e.organizationId === b.organizationId)).toBe(true);
    const dashboard = await getDashboard(bCiso);
    expect(dashboard.metrics.find((m) => m.key === "activeRisks")!.value).toBe(await getDb().risk.count({ where: { organizationId: b.organizationId } }));
  });
});

describe("role and record-level enforcement on the server", () => {
  it("blocks read-only users from every change", async () => {
    await expectError(createRisk(aReader, riskInput(a.category("Malware").id)), "FORBIDDEN");
    await expectError(updateRisk(aReader, aRisk.id, { ...riskInput(aRisk.categoryId), rowVersion: aRisk.rowVersion }), "FORBIDDEN");
    await expectError(assignOwner(aReader, aRisk.id, { ownerId: aOwner.userId }), "FORBIDDEN");
    await expectError(startAssessment(aReader, aRisk.id), "FORBIDDEN");
    await expectError(decideApproval(aReader, aApprovalId, { decision: "APPROVE" }), "FORBIDDEN");
    await expectError(createControl(aReader, { name: "Not allowed", nature: "PREVENTIVE" }), "FORBIDDEN");
  });

  it("requires export permission and records each export", async () => {
    await expectError(exportRisks(aReader, {}), "FORBIDDEN");
    const before = await getDb().auditEvent.count({ where: { organizationId: a.organizationId, action: "risk.exported" } });
    const rows = await exportRisks(aExecutive, {});
    expect(rows.length).toBeGreaterThan(0);
    const after = await getDb().auditEvent.count({ where: { organizationId: a.organizationId, action: "risk.exported" } });
    expect(after).toBe(before + 1);
  });

  it("restricts audit history to oversight roles", async () => {
    await expectError(listAuditEvents(aOwner, {}), "FORBIDDEN");
    expect((await listAuditEvents(aManager, {})).total).toBeGreaterThan(0);
  });

  it("hides restricted risks from users without clearance, everywhere", async () => {
    await expectError(getRiskByNumber(aExecutive, aRestricted.riskNumber), "NOT_FOUND");
    await expectError(listRiskActivity(aExecutive, aRestricted.id), "NOT_FOUND");
    expect((await listRisks(aExecutive, {})).rows.map((r) => r.id)).not.toContain(aRestricted.id);
    expect((await exportRisks(aExecutive, {})).map((r) => r.id)).not.toContain(aRestricted.id);
    const dashboard = await getDashboard(aExecutive);
    expect(dashboard.hiddenByAccess).toBe(1);
    // The owner is a named party and the risk manager has clearance.
    expect((await getRiskByNumber(aOwner, aRestricted.riskNumber)).id).toBe(aRestricted.id);
    expect((await listRisks(aManager, {})).rows.map((r) => r.id)).toContain(aRestricted.id);
    expect((await getDashboard(aManager)).hiddenByAccess).toBe(0);
  });

  it("limits business owners to assessing and editing risks they are named on", async () => {
    const otherOwner = await a.user("a-other-owner", ["BUSINESS_RISK_OWNER"]);
    await expectError(updateRisk(otherOwner, aRisk.id, { ...riskInput(aRisk.categoryId), rowVersion: aRisk.rowVersion }), "FORBIDDEN");
    await expectError(startAssessment(otherOwner, aRestricted.id), "NOT_FOUND");
    await expectError(assignOwner(aOwner, aRisk.id, { ownerId: otherOwner.userId }), "FORBIDDEN");
  });

  it("rejects malformed and oversized input", async () => {
    await expectError(createRisk(aManager, { title: "x" }), "VALIDATION");
    await expectError(createRisk(aManager, riskInput(a.category("Malware").id, { title: "y".repeat(500) })), "VALIDATION");
    await expectError(createRisk(aManager, riskInput(a.category("Malware").id, { dateIdentified: "2999-01-01" })), "VALIDATION");
    await expectError(createRisk(aManager, riskInput(a.category("Malware").id, { classification: "TOP_SECRET" })), "VALIDATION");
    await expectError(listRisks(aManager, { sort: "passwordHash" }), "VALIDATION");
    await expectError(listRisks(aManager, { pageSize: 100000 }), "VALIDATION");
    const injection = await listRisks(aManager, { q: "'; DROP TABLE \"Risk\"; --" });
    expect(injection.total).toBe(0);
    expect(await getDb().risk.count({ where: { organizationId: a.organizationId } })).toBeGreaterThan(0);
  });
});

describe("audit history integrity", () => {
  it("cannot be updated, deleted or truncated by the application role", async () => {
    const db = getDb();
    const event = await db.auditEvent.findFirstOrThrow({ where: { organizationId: a.organizationId } });
    await expect(db.auditEvent.update({ where: { id: event.id }, data: { action: "tampered" } })).rejects.toThrow();
    await expect(db.auditEvent.delete({ where: { id: event.id } })).rejects.toThrow();
    await expect(db.$executeRawUnsafe('TRUNCATE "AuditEvent"')).rejects.toThrow();
    const still = await db.auditEvent.findUniqueOrThrow({ where: { id: event.id } });
    expect(still.action).toBe(event.action);
  });

  it("is blocked by trigger even for the schema-owning role", async () => {
    const { Client } = await import("pg");
    const client = new Client({ connectionString: process.env.TEST_MIGRATION_DATABASE_URL });
    await client.connect();
    try {
      const { rows } = await client.query('SELECT id FROM "AuditEvent" LIMIT 1');
      await expect(client.query('UPDATE "AuditEvent" SET action = $1 WHERE id = $2', ["tampered", rows[0].id])).rejects.toThrow(/append-only/);
      await expect(client.query('DELETE FROM "AuditEvent" WHERE id = $1', [rows[0].id])).rejects.toThrow(/append-only/);
      await expect(client.query('TRUNCATE "AuditEvent"')).rejects.toThrow(/append-only/);
    } finally {
      await client.end();
    }
  });

  it("rolls back the change when its audit event cannot be written", async () => {
    const db = getDb();
    const before = await db.risk.count({ where: { organizationId: a.organizationId } });
    // A context whose user does not exist makes the audit insert fail on its foreign key.
    const ghost: RequestContext = { ...aManager, userId: "user-that-does-not-exist" };
    await expect(createRisk(ghost, riskInput(a.category("Malware").id))).rejects.toThrow();
    expect(await db.risk.count({ where: { organizationId: a.organizationId } })).toBe(before);
  });
});

describe("database protection check", () => {
  it("finds every required protection in the migrated database, as the runtime role", async () => {
    const db = getDb();
    const state = await readProtectionState((sql) => db.$queryRawUnsafe(sql));
    expect(protectionProblems(state)).toEqual([]);
    await expect(assertDatabaseProtections()).resolves.toBeUndefined();
  });

  it("detects a disabled trigger, a dropped constraint, a dropped index and an over-privileged role", async () => {
    const { Client } = await import("pg");
    const client = new Client({ connectionString: process.env.TEST_MIGRATION_DATABASE_URL });
    await client.connect();
    try {
      // Everything here happens inside a transaction that is rolled back, so the test database is left intact.
      await client.query("BEGIN");
      await client.query('ALTER TABLE "AuditEvent" DISABLE TRIGGER audit_event_no_update_delete');
      await client.query('ALTER TABLE "Risk" DROP CONSTRAINT "Risk_active_requires_owner"');
      await client.query('DROP INDEX "RiskAssessment_one_open_per_risk"');
      const problems = protectionProblems(await readProtectionState(async (sql) => (await client.query(sql)).rows));
      expect(problems).toContain("Trigger audit_event_no_update_delete is missing or disabled.");
      expect(problems).toContain("Check constraint Risk_active_requires_owner is missing or not validated.");
      expect(problems).toContain("Unique index RiskAssessment_one_open_per_risk is missing.");
      // This connection is the schema owner, which is exactly the role the application must not run as.
      expect(problems).toContain("The connected database role holds DELETE on the audit table.");
      // The owner also holds every privilege on the append-only tables.
      expect(problems).toContain("The connected database role holds DELETE on ExceptionApprovalDecision, which must be append-only.");
      // The owner also holds DELETE and TRUNCATE on the tables that may never be deleted from.
      expect(problems).toContain("The connected database role holds DELETE on Evidence, which must never be deleted from.");
      expect(problems).toHaveLength(6 + APPEND_ONLY_TABLES.length * 3 + NO_DELETE_TABLES.length * 2);
    } finally {
      await client.query("ROLLBACK");
      await client.end();
    }
    const db = getDb();
    expect(protectionProblems(await readProtectionState((sql) => db.$queryRawUnsafe(sql)))).toEqual([]);
  });
});

describe("permanent identifiers", () => {
  it("allocates unique, sequential identifiers under concurrency and separately per organization", async () => {
    const fresh = await createTestOrg("Identifier Org");
    const manager = await fresh.user("m", ["CYBER_RISK_MANAGER"]);
    const created = await Promise.all(
      Array.from({ length: 12 }, (_, i) => createRisk(manager, riskInput(fresh.category("Malware").id, { title: `Concurrent risk number ${i}` }))),
    );
    const numbers = created.map((r) => r.riskNumber).sort();
    const year = new Date().getUTCFullYear();
    expect(new Set(numbers).size).toBe(12);
    expect(numbers).toEqual(Array.from({ length: 12 }, (_, i) => `CYB-${year}-${String(i + 1).padStart(4, "0")}`));
  });
});
