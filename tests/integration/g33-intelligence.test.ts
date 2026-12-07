import { describe, expect, it } from "vitest";
import { getDb } from "@/server/db";
import { acknowledgeAnalyticsAlert, listAnalyticsAlerts } from "@/server/domains/intelligence/alerts/service";
import { createRisk } from "@/server/domains/risk/service";
import { loadUserScope, setUserScope } from "@/server/domains/user/service";
import { createTestOrg, riskInput } from "./helpers";

const expectError = (promise: Promise<unknown>, code: string) => expect(promise).rejects.toMatchObject({ code });

async function seedAlert(
  organizationId: string,
  fingerprint: string,
  sources: { kind: string; id: string; label: string }[],
) {
  const db = getDb();
  const alert = await db.analyticsAlert.create({
    data: {
      organizationId,
      alertNumber: `ALT-2026-${String(Math.floor(Math.random() * 9000) + 1000)}`,
      signalKey: "INCREASING_RESIDUAL",
      ruleSetVersion: "g33-alerts-v1",
      fingerprint,
      title: "Scoped visibility test",
      summary: "Alert cites risks in different regions.",
      severity: "HIGH",
      status: "ACTIVE",
      citations: { ruleSetVersion: "g33-alerts-v1", methodology: "rule-based" },
      detectedAt: new Date("2026-06-01T12:00:00.000Z"),
      sources: {
        create: sources.map((s) => ({
          organizationId,
          sourceKind: s.kind,
          sourceId: s.id,
          sourceLabel: s.label,
        })),
      },
    },
  });
  return alert;
}

describe("G33 intelligence alerts", () => {
  it("never returns an alert that cites a risk the caller cannot see", async () => {
    const org = await createTestOrg("G33 Visibility");
    const admin = await org.user("admin", ["SYSTEM_ADMINISTRATOR"]);
    const manager = await org.user("crm", ["CYBER_RISK_MANAGER"]);
    const db = getDb();
    const emea = await db.region.create({ data: { organizationId: org.organizationId, name: "EMEA" } });
    const amer = await db.region.create({ data: { organizationId: org.organizationId, name: "Americas" } });
    const scoped = await org.user("scoped", ["SECURITY_ANALYST"]);
    await setUserScope(admin, scoped.userId, {
      regionIds: [emea.id],
      businessUnitIds: [],
      legalEntityIds: [],
      rationale: "EMEA only.",
    });
    scoped.scope = await loadUserScope(db, org.organizationId, scoped.userId);

    const cat = org.category("Ransomware").id;
    const hidden = await createRisk(manager, riskInput(cat, { title: "Americas hidden", regionId: amer.id }));
    const visible = await createRisk(manager, riskInput(cat, { title: "EMEA visible", regionId: emea.id }));

    await seedAlert(org.organizationId, "vis-americas", [{ kind: "RISK", id: hidden.id, label: hidden.riskNumber }]);
    await seedAlert(org.organizationId, "vis-emea", [{ kind: "RISK", id: visible.id, label: visible.riskNumber }]);
    await seedAlert(org.organizationId, "vis-both", [
      { kind: "RISK", id: visible.id, label: visible.riskNumber },
      { kind: "RISK", id: hidden.id, label: hidden.riskNumber },
    ]);

    const managerAlerts = await listAnalyticsAlerts(manager, {});
    const scopedAlerts = await listAnalyticsAlerts(scoped, {});
    expect(managerAlerts).toHaveLength(3);
    expect(scopedAlerts).toHaveLength(1);
    expect(scopedAlerts[0]?.sources.every((s) => s.label !== hidden.riskNumber)).toBe(true);
  });

  it("audits acknowledgement and refuses viewers without acknowledge permission", async () => {
    const org = await createTestOrg("G33 Ack");
    const manager = await org.user("crm", ["CYBER_RISK_MANAGER"]);
    const viewer = await org.user("viewer", ["READ_ONLY_USER"]);
    const db = getDb();
    const cat = org.category("Ransomware").id;
    const risk = await createRisk(manager, riskInput(cat, { title: "Ack risk" }));
    const alert = await seedAlert(org.organizationId, "ack-one", [{ kind: "RISK", id: risk.id, label: risk.riskNumber }]);
    const listed = (await listAnalyticsAlerts(manager, {})).find((a) => a.alertNumber === alert.alertNumber);
    expect(listed).toBeDefined();
    await expectError(
      acknowledgeAnalyticsAlert(viewer, { alertNumber: listed!.alertNumber, rowVersion: listed!.rowVersion }),
      "FORBIDDEN",
    );
    await acknowledgeAnalyticsAlert(manager, { alertNumber: listed!.alertNumber, rowVersion: listed!.rowVersion, note: "Reviewed." });
    const audited = await db.auditEvent.findFirst({
      where: { organizationId: org.organizationId, action: "intelligence.alert.acknowledged" },
      orderBy: { id: "desc" },
    });
    expect(audited?.recordLabel).toBe(listed!.alertNumber);
  });
});