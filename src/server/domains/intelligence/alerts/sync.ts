import type { Prisma } from "@/generated/prisma/client";
import { recordSystemAudit, type SystemContext } from "@/server/audit/audit";
import type { Db, Tx } from "@/server/db";
import { allocateIdentifier } from "@/server/domains/ids";
import { loadAlertOrgContext } from "./context";
import { ALERT_METHODOLOGY, ALERT_RULE_SET_VERSION } from "./constants";
import { evaluateAlertRules } from "./evaluate";
import type { AlertCandidate } from "./types";

export interface SyncAlertsSummary {
  evaluated: number;
  created: number;
  updated: number;
  cleared: number;
}

async function replaceSources(tx: Tx, organizationId: string, alertId: string, candidate: AlertCandidate) {
  await tx.analyticsAlertSource.deleteMany({ where: { alertId } });
  if (candidate.sources.length === 0) return;
  await tx.analyticsAlertSource.createMany({
    data: candidate.sources.map((s) => ({
      organizationId,
      alertId,
      sourceKind: s.kind,
      sourceId: s.id,
      sourceLabel: s.label,
    })),
  });
}

async function upsertCandidate(tx: Tx, organizationId: string, candidate: AlertCandidate, now: Date): Promise<"created" | "updated" | "unchanged"> {
  const existing = await tx.analyticsAlert.findUnique({
    where: { organizationId_fingerprint: { organizationId, fingerprint: candidate.fingerprint } },
    select: { id: true, status: true },
  });
  const baseData = {
    signalKey: candidate.signalKey,
    ruleSetVersion: ALERT_RULE_SET_VERSION,
    methodology: ALERT_METHODOLOGY,
    title: candidate.title,
    summary: candidate.summary,
    severity: candidate.severity,
    citations: candidate.citations as Prisma.InputJsonValue,
    detectedAt: now,
    clearedAt: null,
  };
  if (!existing) {
    const alertNumber = await allocateIdentifier(tx, organizationId, "ANALYTICS_ALERT", now);
    const alert = await tx.analyticsAlert.create({
      data: { organizationId, alertNumber, fingerprint: candidate.fingerprint, ...baseData, status: "ACTIVE" },
    });
    await replaceSources(tx, organizationId, alert.id, candidate);
    return "created";
  }
  const nextStatus = existing.status === "ACKNOWLEDGED" ? "ACKNOWLEDGED" : "ACTIVE";
  await tx.analyticsAlert.update({
    where: { id: existing.id },
    data: { ...baseData, status: nextStatus },
  });
  await replaceSources(tx, organizationId, existing.id, candidate);
  return existing.status === "CLEARED" ? "updated" : "unchanged";
}

export async function syncAnalyticsAlerts(tx: Tx, organizationId: string, now: Date): Promise<SyncAlertsSummary> {
  const ctx = await loadAlertOrgContext(tx, organizationId, now);
  const candidates = evaluateAlertRules(ctx);
  const fingerprints = new Set(candidates.map((c) => c.fingerprint));
  let created = 0;
  let updated = 0;
  for (const candidate of candidates) {
    const outcome = await upsertCandidate(tx, organizationId, candidate, now);
    if (outcome === "created") created += 1;
    else if (outcome === "updated") updated += 1;
  }
  const active = await tx.analyticsAlert.findMany({
    where: { organizationId, status: { in: ["ACTIVE", "ACKNOWLEDGED"] } },
    select: { id: true, fingerprint: true },
  });
  let cleared = 0;
  for (const row of active) {
    if (fingerprints.has(row.fingerprint)) continue;
    await tx.analyticsAlert.update({
      where: { id: row.id },
      data: { status: "CLEARED", clearedAt: now },
    });
    cleared += 1;
  }
  return { evaluated: candidates.length, created, updated, cleared };
}

export async function syncAnalyticsAlertsForOrganization(db: Db, organizationId: string, now: Date, sys?: SystemContext): Promise<SyncAlertsSummary> {
  return db.$transaction(async (tx) => {
    const summary = await syncAnalyticsAlerts(tx, organizationId, now);
    if (sys && (summary.created > 0 || summary.updated > 0 || summary.cleared > 0)) {
      await recordSystemAudit(tx, sys, {
        action: "intelligence.alerts.synced",
        recordType: "AnalyticsAlert",
        recordId: organizationId,
        recordLabel: "analytics alerts",
        newValues: { ...summary },
      });
    }
    return summary;
  });
}