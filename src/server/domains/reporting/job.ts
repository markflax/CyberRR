import { recordSystemAudit, type SystemContext } from "@/server/audit/audit";
import type { Db } from "@/server/db";
import { reportSnapshotScheduleEnabled } from "./config";
import { previousMonthEnd, previousQuarterEnd } from "./rules";
import { captureContextForOrganization, captureScheduledReportSnapshot } from "./service";

export interface ReportSnapshotJobSummary {
  enabled: boolean;
  monthlyCreated: number;
  quarterlyCreated: number;
  skippedNoCaptureUser: boolean;
}

/** Captures due monthly and quarterly reporting snapshots when the schedule flag is on. */
export async function runReportSnapshots(db: Db, organizationId: string, now: Date, sys: SystemContext): Promise<ReportSnapshotJobSummary> {
  if (!reportSnapshotScheduleEnabled()) {
    return { enabled: false, monthlyCreated: 0, quarterlyCreated: 0, skippedNoCaptureUser: false };
  }
  const ctx = await captureContextForOrganization(db, organizationId, sys.correlationId);
  if (!ctx) return { enabled: true, monthlyCreated: 0, quarterlyCreated: 0, skippedNoCaptureUser: true };

  const monthEnd = previousMonthEnd(now);
  const quarterEnd = previousQuarterEnd(now);
  let monthlyCreated = 0;
  let quarterlyCreated = 0;

  await db.$transaction(
    async (tx) => {
      const actor = { ...ctx, readOnly: undefined };
      const month = await captureScheduledReportSnapshot(tx, actor, { period: "MONTHLY", periodEnd: monthEnd, now });
      if (month.created) monthlyCreated += 1;
      const quarter = await captureScheduledReportSnapshot(tx, actor, { period: "QUARTERLY", periodEnd: quarterEnd, now });
      if (quarter.created) quarterlyCreated += 1;
      if (month.created || quarter.created) {
        await recordSystemAudit(tx, sys, {
          action: "reporting.snapshot.scheduled",
          recordType: "ReportSnapshot",
          recordId: month.snapshotId ?? quarter.snapshotId ?? organizationId,
          recordLabel: "scheduled capture",
          newValues: { monthlyCreated: month.created, quarterlyCreated: quarter.created, monthEnd, quarterEnd },
        });
      }
    },
    { isolationLevel: "RepeatableRead", maxWait: 10_000, timeout: 120_000 },
  );

  return { enabled: true, monthlyCreated, quarterlyCreated, skippedNoCaptureUser: false };
}