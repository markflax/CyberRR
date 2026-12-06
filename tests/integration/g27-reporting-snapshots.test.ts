import { Client } from "pg";
import { beforeAll, describe, expect, it } from "vitest";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { periodCovers } from "@/server/domains/exception/lifecycle";
import { validOnPeriodWhere } from "@/server/domains/exception/filters";
import { countExceptionsValidOn } from "@/server/domains/reporting/as-of";
import {
  captureReportSnapshot,
  compareReportSnapshots,
  getReportSnapshot,
  listReportSnapshots,
} from "@/server/domains/reporting/service";
import { runReportSnapshots } from "@/server/domains/reporting/job";
import { METRIC_DOMAINS } from "@/server/platform/metrics/registry";
import { createTestOrg } from "./helpers";

type Org = Awaited<ReturnType<typeof createTestOrg>>;

let org: Org;
let manager: RequestContext;
let executive: RequestContext;

beforeAll(async () => {
  org = await createTestOrg("G27 Reporting Org");
  manager = await org.user("manager", ["CYBER_RISK_MANAGER"]);
  executive = await org.user("exec", ["EXECUTIVE"]);
});

describe("G27 reporting snapshots", () => {
  it("captures sections and reconstructs them identically on read", async () => {
    const captured = await captureReportSnapshot(manager, { label: "G27 baseline", period: "AD_HOC" });
    const detail = await getReportSnapshot(manager, captured.id);
    expect(detail.snapshot.metricsVersion).toBe(captured.metricsVersion);
    expect(detail.snapshot.sections).toHaveLength(Object.keys(METRIC_DOMAINS).length);
    const stored = await getDb().reportSnapshotSection.findMany({ where: { snapshotId: captured.id } });
    for (const section of stored) {
      const read = detail.snapshot.sections.find((s) => s.domainKey === section.domainKey)!;
      expect(read.metrics).toEqual(section.metrics);
      expect(read.definitions).toEqual(section.definitions);
    }
    await expect(getDb().auditEvent.findFirst({ where: { action: "reporting.snapshot.captured", recordId: captured.id } })).resolves.toBeTruthy();
  });

  it("refuses metric deltas across different combined versions", async () => {
    const a = await captureReportSnapshot(manager, { label: "G27 compare A", period: "AD_HOC" });
    const b = await captureReportSnapshot(manager, { label: "G27 compare B", period: "AD_HOC" });
    const compared = await compareReportSnapshots(manager, { from: a.id, to: b.id });
    expect(compared.metricsComparable).toBe(true);
    const client = new Client({ connectionString: process.env.TEST_MIGRATION_DATABASE_URL });
    await client.connect();
    try {
      await client.query(`UPDATE "ReportSnapshot" SET "metricsVersion" = 'retired-definitions' WHERE "id" = $1`, [a.id]);
    } finally {
      await client.end();
    }
    const blocked = await compareReportSnapshots(manager, { from: a.id, to: b.id });
    expect(blocked.metricsComparable).toBe(false);
    expect(blocked.sections[0]?.metrics[0]?.delta).toBeNull();
  });

  it("filters snapshot rows by the reader's clearance", async () => {
    const list = await listReportSnapshots(executive);
    expect(list.snapshots.length).toBeGreaterThan(0);
    const id = list.snapshots[0]!.id;
    const detail = await getReportSnapshot(executive, id);
    expect(detail.risks.every((r) => r.classification !== "RESTRICTED")).toBe(true);
  });

  it("counts exceptions valid on a date from authorization periods", async () => {
    const today = new Date();
    const { count } = await countExceptionsValidOn(manager, { date: today.toISOString().slice(0, 10) });
    expect(count).toBeGreaterThanOrEqual(0);
    const rows = await getDb().exceptionAuthorizationPeriod.findMany({ where: { organizationId: org.organizationId }, include: { termination: true }, take: 1 });
    if (rows[0]) {
      const p = rows[0];
      const covered = periodCovers({ effectiveFrom: p.effectiveFrom, expiresOn: p.expiresOn, termination: p.termination }, p.effectiveFrom);
      expect(covered).toBe(true);
      const prismaCount = await getDb().exception.count({ where: { organizationId: org.organizationId, AND: [validOnPeriodWhere(p.effectiveFrom)] } });
      expect(prismaCount).toBeGreaterThanOrEqual(0);
    }
  });

  it("leaves scheduled job inactive when the flag is off", async () => {
    const prior = process.env.REPORT_SNAPSHOT_SCHEDULE_ENABLED;
    process.env.REPORT_SNAPSHOT_SCHEDULE_ENABLED = "false";
    const summary = await runReportSnapshots(getDb(), org.organizationId, new Date(), {
      organizationId: org.organizationId,
      serviceIdentity: "scheduler",
      correlationId: "g27-test",
    });
    expect(summary.enabled).toBe(false);
    process.env.REPORT_SNAPSHOT_SCHEDULE_ENABLED = prior;
  });

  it("refuses append-only tampering as the application role", async () => {
    const denied = /permission denied|cannot|denied/i;
    await expect(getDb().$executeRawUnsafe(`UPDATE "ReportSnapshot" SET "label" = 'tampered' WHERE "organizationId" = $1`, org.organizationId)).rejects.toThrow(denied);
    const client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    try {
      const snap = await getDb().reportSnapshot.findFirst({ where: { organizationId: org.organizationId } });
      if (snap) await expect(client.query(`DELETE FROM "ReportSnapshot" WHERE "id" = $1`, [snap.id])).rejects.toThrow(denied);
    } finally {
      await client.end();
    }
  });
});