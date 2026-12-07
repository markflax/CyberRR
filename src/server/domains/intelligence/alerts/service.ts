import { z } from "zod";
import { recordAudit } from "@/server/audit/audit";
import { requirePermission, type RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { conflict, forbidden, notFound, validation } from "@/server/errors";
import { parse, text } from "@/server/validation";
import { ALERT_METHODOLOGY, ALERT_RULE_SET_VERSION, ALERT_SIGNAL_LABELS } from "./constants";
import { syncAnalyticsAlertsForOrganization } from "./sync";
import { ALERT_SOURCE_KINDS, type AlertSourceRef } from "./types";
import { canViewAllAlertSources } from "./visibility";

function parseSources(sources: { sourceKind: string; sourceId: string; sourceLabel: string }[]): AlertSourceRef[] {
  return sources.map((s) => {
    if (!(ALERT_SOURCE_KINDS as readonly string[]).includes(s.sourceKind)) {
      return { kind: "RISK", id: s.sourceId, label: s.sourceLabel };
    }
    return { kind: s.sourceKind as AlertSourceRef["kind"], id: s.sourceId, label: s.sourceLabel };
  });
}

function requireAlertView(ctx: RequestContext): void {
  requirePermission(ctx, "intelligence.alert.view");
}

const listSchema = z.object({
  status: z.enum(["ACTIVE", "ACKNOWLEDGED", "CLEARED", "OPEN"]).optional(),
  signalKey: z.string().optional(),
});

const ackSchema = z.object({
  alertNumber: z.string().min(1),
  rowVersion: z.number().int().min(1),
  note: text(3, 500).optional(),
});

export interface AlertListItem {
  alertNumber: string;
  signalKey: string;
  signalLabel: string;
  title: string;
  summary: string;
  severity: string;
  status: string;
  methodology: string;
  ruleSetVersion: string;
  detectedAt: string;
  acknowledgedAt: string | null;
  rowVersion: number;
  sources: { kind: string; label: string; href: string | null }[];
  citations: unknown;
}

function sourceHref(kind: string, label: string): string | null {
  switch (kind) {
    case "RISK":
      return `/risks/${label}`;
    case "EXCEPTION":
      return `/exceptions/register/${label}`;
    case "CONTROL":
      return `/controls/${label}`;
    case "VENDOR":
      return `/vendors/inventory/${label}`;
    case "FINDING":
      return `/findings/${label}`;
    case "REMEDIATION":
      return `/remediation/${label}`;
    case "MONITORING_SIGNAL":
      return `/vendors/monitoring`;
    default:
      return null;
  }
}

export async function refreshAnalyticsAlerts(ctx: RequestContext, now: Date = new Date()) {
  requirePermission(ctx, "intelligence.alert.manage");
  return syncAnalyticsAlertsForOrganization(getDb(), ctx.organizationId, now);
}

export async function listAnalyticsAlerts(ctx: RequestContext, raw: unknown, now: Date = new Date()): Promise<AlertListItem[]> {
  requireAlertView(ctx);
  const filters = parse(listSchema, raw ?? {});
  const db = getDb();
  void now;
  const statusFilter =
    filters.status === "OPEN"
      ? ["ACTIVE", "ACKNOWLEDGED"]
      : filters.status
        ? [filters.status]
        : ["ACTIVE", "ACKNOWLEDGED"];
  const rows = await db.analyticsAlert.findMany({
    where: {
      organizationId: ctx.organizationId,
      status: { in: statusFilter as ("ACTIVE" | "ACKNOWLEDGED" | "CLEARED")[] },
      ...(filters.signalKey ? { signalKey: filters.signalKey as never } : {}),
    },
    orderBy: [{ severity: "desc" }, { detectedAt: "desc" }],
    include: { sources: true },
  });
  const visible: AlertListItem[] = [];
  for (const row of rows) {
    const sources = parseSources(row.sources);
    if (!(await canViewAllAlertSources(db, ctx, sources))) continue;
    visible.push({
      alertNumber: row.alertNumber,
      signalKey: row.signalKey,
      signalLabel: ALERT_SIGNAL_LABELS[row.signalKey as keyof typeof ALERT_SIGNAL_LABELS] ?? row.signalKey,
      title: row.title,
      summary: row.summary,
      severity: row.severity,
      status: row.status,
      methodology: row.methodology,
      ruleSetVersion: row.ruleSetVersion,
      detectedAt: row.detectedAt.toISOString(),
      acknowledgedAt: row.acknowledgedAt?.toISOString() ?? null,
      rowVersion: row.rowVersion,
      sources: row.sources.map((s) => ({
        kind: s.sourceKind,
        label: s.sourceLabel,
        href: sourceHref(s.sourceKind, s.sourceLabel),
      })),
      citations: row.citations,
    });
  }
  return visible;
}

export async function acknowledgeAnalyticsAlert(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  requirePermission(ctx, "intelligence.alert.acknowledge");
  const body = parse(ackSchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    const alert = await tx.analyticsAlert.findFirst({
      where: { organizationId: ctx.organizationId, alertNumber: body.alertNumber },
      include: { sources: true },
    });
    if (!alert) throw notFound("Alert");
    if (alert.rowVersion !== body.rowVersion) throw conflict("This alert was changed by someone else. Reload and try again.");
    if (alert.status === "CLEARED") throw validation("Cleared alerts cannot be acknowledged.");
    if (alert.status === "ACKNOWLEDGED") throw validation("This alert was already acknowledged.");
    const sources = parseSources(alert.sources);
    if (!(await canViewAllAlertSources(tx, ctx, sources))) throw forbidden();
    const updated = await tx.analyticsAlert.update({
      where: { id: alert.id },
      data: {
        status: "ACKNOWLEDGED",
        acknowledgedAt: now,
        acknowledgedById: ctx.userId,
        acknowledgmentNote: body.note ?? null,
        rowVersion: { increment: 1 },
      },
    });
    await recordAudit(tx, ctx, {
      action: "intelligence.alert.acknowledged",
      recordType: "AnalyticsAlert",
      recordId: alert.id,
      recordLabel: alert.alertNumber,
      newValues: {
        signalKey: alert.signalKey,
        ruleSetVersion: alert.ruleSetVersion,
        methodology: ALERT_METHODOLOGY,
        note: body.note ?? null,
      },
    });
    return { alertNumber: updated.alertNumber, rowVersion: updated.rowVersion };
  });
}

export function intelligenceOverviewCounts(alerts: AlertListItem[]) {
  const bySignal = Object.fromEntries(
    (Object.keys(ALERT_SIGNAL_LABELS) as (keyof typeof ALERT_SIGNAL_LABELS)[]).map((k) => [k, 0]),
  ) as Record<keyof typeof ALERT_SIGNAL_LABELS, number>;
  for (const alert of alerts) {
    const key = alert.signalKey as keyof typeof ALERT_SIGNAL_LABELS;
    if (key in bySignal) bySignal[key] += 1;
  }
  return {
    openAlerts: alerts.length,
    ruleSetVersion: ALERT_RULE_SET_VERSION,
    methodology: ALERT_METHODOLOGY,
    bySignal,
  };
}