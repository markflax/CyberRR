import type { Prisma } from "@/generated/prisma/client";
import { recordSystemAudit, type SystemContext } from "@/server/audit/audit";
import type { Db } from "@/server/db";
import { readContextFor } from "@/server/jobs/runner";
import { advanceScheduleDate } from "./rules";
import { reportScheduleJobEnabled } from "./config";
import { executeReportForContext } from "./execute";
import { reportDefinitionSchema } from "./rules";
import { todayUtc } from "@/server/validation";

export interface ReportScheduleJobResult {
  schedulesDue: number;
  runsCreated: number;
  runsFailed: number;
}

export async function runReportSchedules(db: Db, organizationId: string, now: Date, sys: SystemContext, jobRunId?: string): Promise<ReportScheduleJobResult> {
  const out: ReportScheduleJobResult = { schedulesDue: 0, runsCreated: 0, runsFailed: 0 };
  if (!reportScheduleJobEnabled()) return out;

  const today = todayUtc(now);
  const due = await db.reportSchedule.findMany({
    where: { organizationId, enabled: true, nextRunOn: { lte: today } },
    include: { template: true, recipients: { select: { recipientId: true } } },
    orderBy: { nextRunOn: "asc" },
  });
  out.schedulesDue = due.length;

  for (const schedule of due) {
    const definition = reportDefinitionSchema.parse(schedule.template.definition);
    let scheduleFailed = false;
    for (const { recipientId } of schedule.recipients) {
      const ctx = await readContextFor(db, organizationId, recipientId, sys.correlationId);
      if (!ctx) {
        scheduleFailed = true;
        continue;
      }
      const existing = await db.reportRun.findFirst({
        where: { scheduleId: schedule.id, recipientId, runOn: schedule.nextRunOn },
        select: { id: true },
      });
      if (existing) continue;

      const pendingSnapshot = {
        datasetKey: schedule.template.datasetKey,
        definition,
        generatedForUserId: recipientId,
        capturedAt: now.toISOString(),
        pending: true,
      };
      const run = await db.reportRun.create({
        data: {
          organizationId,
          templateId: schedule.templateId,
          scheduleId: schedule.id,
          recipientId,
          jobRunId: jobRunId ?? null,
          runOn: schedule.nextRunOn,
          inputSnapshot: pendingSnapshot as Prisma.InputJsonValue,
          status: "PENDING",
        },
      });
      try {
        const result = await executeReportForContext(db, ctx, {
          datasetKey: schedule.template.datasetKey,
          definition,
          now,
        });
        await db.$transaction(async (tx) => {
          await tx.reportRun.update({
            where: { id: run.id },
            data: {
              status: "SUCCEEDED",
              inputSnapshot: result.inputSnapshot as unknown as Prisma.InputJsonValue,
              rowCount: result.rows.length,
              rows: result.rows as Prisma.InputJsonValue,
              generatedAt: now,
            },
          });
          await recordSystemAudit(tx, sys, {
            action: "reporting.scheduled_run_completed",
            recordType: "ReportRun",
            recordId: run.id,
            recordLabel: schedule.scheduleNumber,
            newValues: { recipientId, rowCount: result.rows.length, runOn: schedule.nextRunOn },
          });
        });
        out.runsCreated += 1;
      } catch (e) {
        scheduleFailed = true;
        const message = e instanceof Error ? e.message : "Report generation failed.";
        await db.reportRun.update({
          where: { id: run.id },
          data: { status: "FAILED", errorMessage: message.slice(0, 500), generatedAt: now },
        });
        out.runsFailed += 1;
      }
    }

    const nextRunOn = advanceScheduleDate(schedule.frequency, schedule.nextRunOn);
    await db.reportSchedule.update({
      where: { id: schedule.id, rowVersion: schedule.rowVersion },
      data: { nextRunOn, rowVersion: { increment: 1 } },
    });

    if (scheduleFailed) {
      await recordSystemAudit(db, sys, {
        action: "reporting.schedule_run_partial",
        recordType: "ReportSchedule",
        recordId: schedule.id,
        recordLabel: schedule.scheduleNumber,
        newValues: { runOn: schedule.nextRunOn },
      });
    }
  }

  return out;
}