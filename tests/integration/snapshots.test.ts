import { Client } from "pg";
import { beforeAll, describe, expect, it } from "vitest";
import type { RequestContext } from "@/server/authz/authorize";
import { ROLE_GRANTS } from "@/server/authz/permissions";
import { getDb } from "@/server/db";
import { decideApproval, saveAssessmentDraft, startAssessment, submitAssessment } from "@/server/domains/assessment/service";
import { createControl } from "@/server/domains/control/service";
import { computeDashboard, getDashboard } from "@/server/domains/dashboard/metrics";
import { assignOwner, createRisk, identifyRisk } from "@/server/domains/risk/service";
import { captureSnapshot, comparePositionsOf, getSnapshot, listSnapshots } from "@/server/domains/snapshot/service";
import { completeDraft, createTestOrg, riskInput } from "./helpers";

type Org = Awaited<ReturnType<typeof createTestOrg>>;

let org: Org;
let manager: RequestContext;
let ciso: RequestContext;
let assessor: RequestContext;
let owner: RequestContext;
let approver: RequestContext;
let controlId: string;

beforeAll(async () => {
  org = await createTestOrg("Snapshot Org");
  manager = await org.user("manager", ["CYBER_RISK_MANAGER"]);
  ciso = await org.user("ciso", ["CISO"]);
  assessor = await org.user("assessor", ["RISK_ASSESSOR"]);
  owner = await org.user("owner", ["BUSINESS_RISK_OWNER"]);
  approver = await org.user("approver", ["RISK_APPROVER"]);
  controlId = (await createControl(manager, { name: "Immutable backups with tested restore", nature: "CORRECTIVE", automation: "AUTOMATED" })).id;
});

async function expectError(promise: Promise<unknown>, code: string, pattern?: RegExp) {
  await expect(promise).rejects.toMatchObject({ code, ...(pattern ? { message: expect.stringMatching(pattern) } : {}) });
}

async function draftRisk(title: string, categoryName = "Ransomware") {
  return createRisk(manager, riskInput(org.category(categoryName).id, { title }));
}

/** Takes a risk through owner, assessment, submission and approval so it carries a residual position. */
async function approvedRisk(title: string, categoryName = "Ransomware") {
  const risk = await draftRisk(title, categoryName);
  await assignOwner(manager, risk.id, { ownerId: owner.userId, rationale: "Owns event operations." });
  await identifyRisk(manager, risk.id);
  const assessment = await startAssessment(assessor, risk.id);
  const current = await getDb().riskAssessment.findUniqueOrThrow({ where: { id: assessment.id } });
  await saveAssessmentDraft(assessor, assessment.id, completeDraft(current.rowVersion, controlId, owner.userId));
  const submitted = await submitAssessment(assessor, assessment.id);
  await decideApproval(approver, submitted.approvalId, { decision: "APPROVE", rationale: "Evidence reviewed; plan is proportionate." });
  return risk;
}

const without = <T extends { generatedAt: Date }>({ generatedAt: _ignored, ...rest }: T) => rest;

describe("running the dashboard through a transaction client", () => {
  it("gives the same figures as the pooled client, one query at a time or concurrently", async () => {
    await draftRisk("Dashboard parity draft risk");
    const pooled = without(await getDashboard(manager));
    const inTx = await getDb().$transaction(async (tx) => ({
      sequential: without(await computeDashboard(manager, tx, new Date(), { sequential: true })),
      concurrent: without(await computeDashboard(manager, tx)),
    }));
    expect(inTx.sequential).toEqual(pooled);
    expect(inTx.concurrent).toEqual(pooled);
  });

  it("still requires the dashboard permission", async () => {
    const stranger = { ...manager, roles: [] as RequestContext["roles"] };
    await expectError(getDb().$transaction((tx) => computeDashboard(stranger, tx)), "FORBIDDEN");
  });
});

describe("capturing a snapshot", () => {
  let approvedId: string;
  let firstSnapshotId: string;
  let firstCapturedAt: Date;
  const approvedTitle = "Snapshot approved ransomware risk";

  it("records the dashboard figures and every non-archived risk as they stand", async () => {
    const approved = await approvedRisk(approvedTitle);
    approvedId = approved.id;
    const archived = await draftRisk("Snapshot archived draft risk");
    await getDb().risk.update({ where: { id: archived.id }, data: { isArchived: true } });

    const dashboard = await getDashboard(manager);
    const snapshot = await captureSnapshot(manager, { label: "  Baseline  " });
    firstSnapshotId = snapshot.id;
    firstCapturedAt = snapshot.capturedAt;
    expect(snapshot.label).toBe("Baseline");

    const stored = await getSnapshot(manager, snapshot.id);
    const expected = Object.fromEntries(dashboard.metrics.map((m) => [m.key, m.value]));
    expect(stored.snapshot.metrics).toEqual(expected);
    expect(stored.snapshot.riskCount).toBe(stored.risks.length);

    const numbers = stored.risks.map((r) => r.riskNumber);
    expect(numbers).toContain(approved.riskNumber);
    expect(numbers).not.toContain(archived.riskNumber);

    const row = stored.risks.find((r) => r.riskNumber === approved.riskNumber)!;
    expect(row).toMatchObject({ title: approvedTitle, categoryName: "Ransomware", residualScore: 12, residualRating: "HIGH", appetiteStatus: "OUTSIDE_APPETITE", treatmentStrategy: "MITIGATE" });
    const draft = stored.risks.find((r) => r.title === "Dashboard parity draft risk")!;
    expect(draft).toMatchObject({ residualScore: null, residualRating: null, lifecycleStatus: "DRAFT" });
  });

  it("stores rows and figures that describe the same moment", async () => {
    const stored = await getSnapshot(manager, firstSnapshotId);
    const open = stored.risks.filter((r) => r.lifecycleStatus !== "CLOSED").length;
    expect(stored.snapshot.metrics.activeRisks).toBe(open);
    expect(stored.snapshot.metrics.unassessed).toBe(stored.risks.filter((r) => r.residualRating === null && r.lifecycleStatus !== "CLOSED").length);
    expect(stored.snapshot.metrics.criticalResidual! + stored.snapshot.metrics.highResidual!).toBe(stored.risks.filter((r) => r.residualRating === "HIGH" || r.residualRating === "CRITICAL").length);
  });

  it("writes one audit event in the same transaction, naming the snapshot", async () => {
    const events = await getDb().auditEvent.findMany({ where: { organizationId: org.organizationId, action: "snapshot.captured" } });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ recordType: "PositionSnapshot", recordId: firstSnapshotId, recordLabel: "Baseline", actorId: manager.userId });
    expect(events[0]!.newValues).toMatchObject({ label: "Baseline" });
  });

  it("is not changed by later changes to the register", async () => {
    await approvedRisk("Snapshot second approved risk", "Cloud security");
    const live = await getDashboard(manager);
    expect(live.metrics.find((m) => m.key === "activeRisks")!.value).toBeGreaterThan((await getSnapshot(manager, firstSnapshotId)).snapshot.metrics.activeRisks!);
    const again = await getSnapshot(manager, firstSnapshotId);
    expect(again.snapshot.riskCount).toBe(again.risks.length);
    expect(again.risks.some((r) => r.title === "Snapshot second approved risk")).toBe(false);
    expect(again.snapshot.capturedAt).toEqual(firstCapturedAt);
  });

  it("lets the CISO capture too, and lists snapshots newest first", async () => {
    const second = await captureSnapshot(ciso, { label: "After second approval" });
    const { snapshots, currentMetricsVersion } = await listSnapshots(ciso);
    expect(snapshots.map((s) => s.label)).toEqual(["After second approval", "Baseline"]);
    expect(snapshots[0]).toMatchObject({ id: second.id, capturedBy: { name: "ciso" } });
    expect(snapshots[0]!.metricsVersion).toBe(currentMetricsVersion);
  });

  it("compares two snapshots, and a snapshot with the current register", async () => {
    const { snapshots } = await listSnapshots(manager);
    const [later, earlier] = snapshots;
    const result = await comparePositionsOf(manager, { from: earlier!.id, to: later!.id });
    expect(result.from.label).toBe("Baseline");
    expect(result.to.label).toBe("After second approval");
    expect(result.comparison.metricsComparable).toBe(true);
    expect(result.comparison.added.map((r) => r.title)).toEqual(["Snapshot second approved risk"]);
    expect(result.comparison.removed).toEqual([]);
    expect(result.comparison.metrics.find((m) => m.key === "highResidual")).toMatchObject({ from: 1, to: 2, delta: 1 });

    await draftRisk("Created after both snapshots");
    const current = await comparePositionsOf(manager, { from: later!.id, to: "current" });
    expect(current.to).toMatchObject({ id: null, label: "Current register" });
    expect(current.comparison.added.map((r) => r.title)).toEqual(["Created after both snapshots"]);
    expect(current.comparison.metrics.find((m) => m.key === "activeRisks")!.delta).toBe(1);
  });

  it("reports a changed risk by field, and treats a risk that was archived as no longer in the register", async () => {
    const snapshot = await captureSnapshot(manager, { label: "Before archive" });
    await getDb().risk.update({ where: { id: approvedId }, data: { isArchived: true } });
    const result = await comparePositionsOf(manager, { from: snapshot.id, to: "current" });
    expect(result.comparison.removed.map((r) => r.title)).toEqual([approvedTitle]);
    await getDb().risk.update({ where: { id: approvedId }, data: { isArchived: false, residualRating: "CRITICAL", residualScore: 20 } });
    const changed = await comparePositionsOf(manager, { from: snapshot.id, to: "current" });
    expect(changed.comparison.changed).toEqual([
      expect.objectContaining({
        title: approvedTitle,
        changes: [
          { field: "residualScore", from: 12, to: 20 },
          { field: "residualRating", from: "HIGH", to: "CRITICAL" },
        ],
      }),
    ]);
    expect(changed.comparison.ratingMovement.worsened).toBe(1);
    await getDb().risk.update({ where: { id: approvedId }, data: { residualRating: "HIGH", residualScore: 12 } });
  });
});

describe("who may capture, view and compare", () => {
  let snapshotId: string;
  let otherSnapshotId: string;

  beforeAll(async () => {
    snapshotId = (await captureSnapshot(manager, { label: "Permission baseline" })).id;
    otherSnapshotId = (await captureSnapshot(manager, { label: "Permission later" })).id;
  });

  it("refuses capture to every role without snapshot.capture", async () => {
    for (const roles of [["SECURITY_ANALYST"], ["RISK_APPROVER"], ["SYSTEM_ADMINISTRATOR"], ["EXECUTIVE"], ["BOARD_VIEWER"], ["READ_ONLY_USER"], ["INTERNAL_AUDITOR"]] as const) {
      const ctx = await org.user(`no-capture-${roles[0]}`, [...roles]);
      await expectError(captureSnapshot(ctx, { label: `Refused ${roles[0]}` }), "FORBIDDEN");
    }
    expect(await getDb().positionSnapshot.count({ where: { organizationId: org.organizationId, label: { startsWith: "Refused" } } })).toBe(0);
  });

  it("refuses viewing, listing and comparing to roles without snapshot.view", async () => {
    for (const roles of [["SECURITY_ANALYST"], ["RISK_APPROVER"], ["EXECUTIVE"], ["READ_ONLY_USER"], ["SYSTEM_ADMINISTRATOR"]] as const) {
      const ctx = await org.user(`no-view-${roles[0]}`, [...roles]);
      await expectError(listSnapshots(ctx), "FORBIDDEN");
      await expectError(getSnapshot(ctx, snapshotId), "FORBIDDEN");
      await expectError(comparePositionsOf(ctx, { from: snapshotId, to: otherSnapshotId }), "FORBIDDEN");
    }
  });

  it("refuses a viewer who is not cleared for Restricted risks, because rows carry every title", async () => {
    const granted = ROLE_GRANTS.EXECUTIVE;
    ROLE_GRANTS.EXECUTIVE = { ...granted, "snapshot.view": "any" };
    try {
      const ctx = await org.user("exec-with-view", ["EXECUTIVE"]);
      await expectError(listSnapshots(ctx), "FORBIDDEN");
      await expectError(getSnapshot(ctx, snapshotId), "FORBIDDEN");
    } finally {
      ROLE_GRANTS.EXECUTIVE = granted;
    }
  });

  it("refuses to capture a partial register when the caller's clearance hides a risk", async () => {
    await createRisk(manager, riskInput(org.category("Ransomware").id, { title: "Restricted risk the capturer cannot see", classification: "RESTRICTED" }));
    const granted = ROLE_GRANTS.EXECUTIVE;
    ROLE_GRANTS.EXECUTIVE = { ...granted, "snapshot.capture": "any" };
    try {
      const ctx = await org.user("exec-with-capture", ["EXECUTIVE"]);
      await expectError(captureSnapshot(ctx, { label: "Partial position" }), "WORKFLOW", /hides 1 risk/);
    } finally {
      ROLE_GRANTS.EXECUTIVE = granted;
    }
    expect(await getDb().positionSnapshot.count({ where: { organizationId: org.organizationId, label: "Partial position" } })).toBe(0);
    expect(await getDb().auditEvent.count({ where: { organizationId: org.organizationId, recordLabel: "Partial position" } })).toBe(0);
  });

  it("rejects a duplicate label, a short label and a missing label, and writes nothing for them", async () => {
    const before = await getDb().positionSnapshot.count({ where: { organizationId: org.organizationId } });
    await expectError(captureSnapshot(manager, { label: "Permission baseline" }), "CONFLICT", /already exists/);
    await expectError(captureSnapshot(manager, { label: "  Permission baseline  " }), "CONFLICT", /already exists/);
    await expectError(captureSnapshot(manager, { label: "ab" }), "VALIDATION");
    await expectError(captureSnapshot(manager, {}), "VALIDATION");
    expect(await getDb().positionSnapshot.count({ where: { organizationId: org.organizationId } })).toBe(before);
  });

  it("lets only one of two simultaneous captures with the same label succeed", async () => {
    const results = await Promise.allSettled([captureSnapshot(manager, { label: "Simultaneous" }), captureSnapshot(ciso, { label: "Simultaneous" })]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const failed = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(failed.reason).toMatchObject({ code: "CONFLICT" });
    expect(await getDb().positionSnapshot.count({ where: { organizationId: org.organizationId, label: "Simultaneous" } })).toBe(1);
    expect(await getDb().auditEvent.count({ where: { organizationId: org.organizationId, action: "snapshot.captured", recordLabel: "Simultaneous" } })).toBe(1);
  });

  it("validates a comparison", async () => {
    await expectError(comparePositionsOf(manager, { from: snapshotId, to: snapshotId }), "VALIDATION", /different/);
    await expectError(comparePositionsOf(manager, { from: "current", to: snapshotId }), "VALIDATION", /captured snapshot/);
    await expectError(comparePositionsOf(manager, { from: otherSnapshotId, to: snapshotId }), "VALIDATION", /captured before/);
    await expectError(comparePositionsOf(manager, { from: snapshotId, to: "" }), "VALIDATION");
    await expectError(comparePositionsOf(manager, { from: snapshotId, to: "does-not-exist" }), "NOT_FOUND");
  });
});

describe("organization isolation", () => {
  it("never shows, lists or compares another organization's snapshots", async () => {
    const other = await createTestOrg("Other Snapshot Org");
    const otherManager = await other.user("manager", ["CYBER_RISK_MANAGER"]);
    const mine = await captureSnapshot(manager, { label: "Isolation mine" });
    const theirs = await captureSnapshot(otherManager, { label: "Isolation theirs" });
    const sameLabel = await captureSnapshot(otherManager, { label: "Isolation mine" });
    expect(sameLabel.id).not.toBe(mine.id);

    await expectError(getSnapshot(otherManager, mine.id), "NOT_FOUND");
    await expectError(comparePositionsOf(otherManager, { from: mine.id, to: "current" }), "NOT_FOUND");
    await expectError(comparePositionsOf(otherManager, { from: theirs.id, to: mine.id }), "NOT_FOUND");
    const labels = (await listSnapshots(otherManager)).snapshots.map((s) => s.label);
    expect(labels.sort()).toEqual(["Isolation mine", "Isolation theirs"]);
    expect((await getSnapshot(otherManager, theirs.id)).risks).toEqual([]);
    expect((await getSnapshot(manager, mine.id)).risks.length).toBeGreaterThan(0);
  });
});

describe("database protection of captured snapshots", () => {
  it("does not let the runtime role change or remove a snapshot or its rows", async () => {
    const { id } = await captureSnapshot(manager, { label: "Protected" });
    const row = await getDb().positionSnapshotRisk.findFirstOrThrow({ where: { snapshotId: id } });
    const denied = /permission denied/i;
    await expect(getDb().positionSnapshot.update({ where: { id }, data: { label: "Renamed" } })).rejects.toThrow(denied);
    await expect(getDb().positionSnapshot.delete({ where: { id } })).rejects.toThrow(denied);
    await expect(getDb().positionSnapshotRisk.update({ where: { id: row.id }, data: { residualRating: "LOW" } })).rejects.toThrow(denied);
    await expect(getDb().positionSnapshotRisk.delete({ where: { id: row.id } })).rejects.toThrow(denied);
    await expect(getDb().$executeRawUnsafe(`TRUNCATE "PositionSnapshotRisk"`)).rejects.toThrow(denied);
    expect((await getSnapshot(manager, id)).snapshot.label).toBe("Protected");
  });

  it("refuses a blank label and a negative risk count even from the migration role", async () => {
    const client = new Client({ connectionString: process.env.TEST_MIGRATION_DATABASE_URL });
    await client.connect();
    try {
      const insert = (label: string, count: number) =>
        client.query(
          `INSERT INTO "PositionSnapshot" ("id","organizationId","label","capturedAt","capturedById","metricsVersion","metrics","riskCount") VALUES ($1,$2,$3,now(),$4,'v','{}',$5)`,
          [`direct-${Math.random()}`, org.organizationId, label, manager.userId, count],
        );
      await expect(insert("   ", 0)).rejects.toThrow(/label_not_blank/);
      await expect(insert("Negative count", -1)).rejects.toThrow(/risk_count_non_negative/);
    } finally {
      await client.end();
    }
  });

  it("does not subtract metrics recorded under different definitions", async () => {
    const earlier = await captureSnapshot(manager, { label: "Old definitions" });
    const later = await captureSnapshot(manager, { label: "New definitions" });
    const client = new Client({ connectionString: process.env.TEST_MIGRATION_DATABASE_URL });
    await client.connect();
    try {
      await client.query(`UPDATE "PositionSnapshot" SET "metricsVersion" = 'retired-definitions' WHERE "id" = $1`, [earlier.id]);
    } finally {
      await client.end();
    }
    const result = await comparePositionsOf(manager, { from: earlier.id, to: later.id });
    expect(result.comparison.metricsComparable).toBe(false);
    expect(result.comparison.metrics.every((m) => m.delta === null)).toBe(true);
    expect(result.comparison.metrics.find((m) => m.key === "activeRisks")!.from).not.toBeNull();
    expect((await listSnapshots(manager)).snapshots.find((s) => s.id === earlier.id)!.metricsVersion).toBe("retired-definitions");
  });
});
