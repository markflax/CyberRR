import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { getDb } from "@/server/db";
import { createRisk } from "@/server/domains/risk/service";
import { loadUserScope, setUserScope } from "@/server/domains/user/service";
import {
  createReportSchedule,
  createReportTemplate,
  exportAdHocReport,
} from "@/server/domains/report-builder/service";
import { executeReportForContext } from "@/server/domains/report-builder/execute";
import { runReportSchedules } from "@/server/domains/report-builder/job";
import { readContextFor } from "@/server/jobs/runner";
import { createTestOrg, riskInput } from "./helpers";

const expectError = (promise: Promise<unknown>, code: string) => expect(promise).rejects.toMatchObject({ code });

describe("G32 report builder", () => {
  it("generates scheduled runs under the recipient, not the author", async () => {
    const org = await createTestOrg("G32 Reports");
    const admin = await org.user("admin", ["SYSTEM_ADMINISTRATOR"]);
    const manager = await org.user("crm", ["CYBER_RISK_MANAGER"]);
    const db = getDb();
    const emea = await db.region.create({ data: { organizationId: org.organizationId, name: "EMEA" } });
    const amer = await db.region.create({ data: { organizationId: org.organizationId, name: "Americas" } });
    const regional = await org.user("regional", ["SECURITY_ANALYST"]);
    await setUserScope(admin, regional.userId, {
      regionIds: [emea.id],
      businessUnitIds: [],
      legalEntityIds: [],
      rationale: "Regional analyst for EMEA only.",
    });
    regional.scope = await loadUserScope(db, org.organizationId, regional.userId);

    const cat = org.category("Ransomware").id;
    const emeaRisk = await createRisk(manager, riskInput(cat, { title: "EMEA scoped risk", regionId: emea.id }));
    await createRisk(manager, riskInput(cat, { title: "Americas scoped risk", regionId: amer.id }));

    const template = await createReportTemplate(manager, {
      name: "All risks",
      description: "",
      datasetKey: "risks",
      definition: { columns: ["riskNumber", "title"], filters: {}, sort: [] },
    });

    const schedule = await createReportSchedule(manager, {
      title: "Weekly risk pack",
      templateId: template.id,
      frequency: "WEEKLY",
      firstRunOn: "2026-12-01",
      recipientIds: [regional.userId],
      enabled: true,
    });

    const prev = process.env.REPORT_SCHEDULE_ENABLED;
    process.env.REPORT_SCHEDULE_ENABLED = "true";
    try {
      const sys = { organizationId: org.organizationId, serviceIdentity: "scheduler", correlationId: randomUUID() };
      await runReportSchedules(db, org.organizationId, new Date("2026-12-01T12:00:00Z"), sys, undefined);
    } finally {
      process.env.REPORT_SCHEDULE_ENABLED = prev;
    }

    const run = await db.reportRun.findFirstOrThrow({
      where: { scheduleId: schedule.id, recipientId: regional.userId },
    });
    expect(run.status).toBe("SUCCEEDED");
    const rows = run.rows as { riskNumber: string; title?: string }[];
    expect(rows.some((r) => r.riskNumber === emeaRisk.riskNumber)).toBe(true);
    expect(rows.every((r) => r.riskNumber !== undefined)).toBe(true);
    expect(rows.some((r) => r.title === "Americas scoped risk")).toBe(false);

    const direct = await executeReportForContext(db, regional, {
      datasetKey: "risks",
      definition: { columns: ["riskNumber", "title"], filters: {}, sort: [] },
    });
    expect(direct.rows).toHaveLength(rows.length);
  });

  it("audits exports and refuses viewers without export permission", async () => {
    const org = await createTestOrg("G32 Export");
    const manager = await org.user("crm", ["CYBER_RISK_MANAGER"]);
    const viewer = await org.user("viewer", ["READ_ONLY_USER"]);
    const template = await createReportTemplate(manager, {
      name: "Risk export",
      datasetKey: "risks",
      description: "",
      definition: { columns: ["riskNumber"], filters: {}, sort: [] },
    });
    await expectError(
      exportAdHocReport(viewer, { templateId: template.id, format: "csv" }),
      "FORBIDDEN",
    );
    await exportAdHocReport(manager, { templateId: template.id, format: "csv" });
    const audits = await getDb().auditEvent.findMany({
      where: { organizationId: org.organizationId, action: "reporting.exported" },
    });
    expect(audits.length).toBeGreaterThan(0);
    expect(audits[0]!.newValues).toMatchObject({ format: "csv" });
  });

  it("refuses external auditors", async () => {
    const org = await createTestOrg("G32 External");
    const external = await org.user("ext", ["EXTERNAL_AUDITOR"]);
    await expectError(
      createReportTemplate(external, {
        name: "Nope",
        datasetKey: "risks",
        description: "",
        definition: { columns: ["riskNumber"], filters: {}, sort: [] },
      }),
      "FORBIDDEN",
    );
    const ctx = await readContextFor(getDb(), org.organizationId, external.userId, randomUUID());
    expect(ctx).not.toBeNull();
  });
});