import type { SystemContext } from "@/server/audit/audit";
import type { Db } from "@/server/db";
import { analyticsAlertsJobEnabled } from "./config";
import { syncAnalyticsAlertsForOrganization, type SyncAlertsSummary } from "./sync";

export async function runAnalyticsAlerts(db: Db, organizationId: string, now: Date, sys: SystemContext): Promise<SyncAlertsSummary & { enabled: boolean }> {
  if (!analyticsAlertsJobEnabled()) {
    return { enabled: false, evaluated: 0, created: 0, updated: 0, cleared: 0 };
  }
  const summary = await syncAnalyticsAlertsForOrganization(db, organizationId, now, sys);
  return { enabled: true, ...summary };
}