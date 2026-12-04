import { recordSystemAudit, type SystemContext } from "@/server/audit/audit";
import type { Db } from "@/server/db";
import { dueOnForScheduleRun, materializeAssessmentsForTargets } from "@/server/domains/campaign/materialize";
import { nextScheduleRun } from "@/server/domains/campaign/rules";
import { transitionAllowed } from "@/server/domains/engagement/rules";
import { todayUtc } from "@/server/validation";
export interface AssessmentScheduleRunSummary {
  schedulesDue: number;
  assessmentsCreated: number;
  assessmentsSkipped: number;
  reassessmentDue: number;
}

/** Materializes due schedules and marks reassessment due dates. System context only. */
export async function runAssessmentSchedules(
  db: Db,
  organizationId: string,
  now: Date,
  sys: SystemContext,
): Promise<AssessmentScheduleRunSummary> {
  const today = todayUtc(now);
  const out: AssessmentScheduleRunSummary = { schedulesDue: 0, assessmentsCreated: 0, assessmentsSkipped: 0, reassessmentDue: 0 };

  const schedules = await db.assessmentSchedule.findMany({
    where: { organizationId, enabled: true, nextRunOn: { lte: today } },
    select: {
      id: true,
      title: true,
      scheduleNumber: true,
      templateId: true,
      frequency: true,
      nextRunOn: true,
      assessmentDueDays: true,
      reassessmentMonths: true,
      createdById: true,
      template: { select: { assessmentType: true, publications: { orderBy: { version: "desc" }, take: 1, select: { id: true, version: true } } } },
      targets: { select: { targetKind: true, targetId: true } },
    },
    orderBy: { nextRunOn: "asc" },
    take: 50,
  });

  for (const schedule of schedules) {
    const pub = schedule.template.publications[0];
    if (!pub || schedule.targets.length === 0) continue;
  out.schedulesDue += 1;
    const runOn = schedule.nextRunOn;
    const dueOn = dueOnForScheduleRun(runOn, schedule.assessmentDueDays);

    await db.$transaction(async (tx) => {
      const result = await materializeAssessmentsForTargets(
        tx,
        { kind: "system", sys, createdById: schedule.createdById },
        {
          organizationId,
          templateId: schedule.templateId,
          templatePublicationId: pub.id,
          templatePublicationVersion: pub.version,
          assessmentType: schedule.template.assessmentType,
          titlePrefix: schedule.title,
          dueOn,
          reassessmentMonths: schedule.reassessmentMonths,
          scheduleId: schedule.id,
          scheduleRunOn: runOn,
          targets: schedule.targets,
        },
      );
      out.assessmentsCreated += result.created;
      out.assessmentsSkipped += result.skipped;

      let next = nextScheduleRun(runOn, schedule.frequency);
      while (next <= today) next = nextScheduleRun(next, schedule.frequency);
      await tx.assessmentSchedule.update({
        where: { id: schedule.id },
        data: { nextRunOn: next, rowVersion: { increment: 1 } },
      });
      await recordSystemAudit(tx, sys, {
        action: "schedule.run_completed",
        recordType: "AssessmentSchedule",
        recordId: schedule.id,
        recordLabel: schedule.scheduleNumber,
        newValues: { runOn: runOn.toISOString().slice(0, 10), created: result.created, skipped: result.skipped, nextRunOn: next.toISOString().slice(0, 10) },
      });
    });
  }

  const due = await db.engagementAssessment.findMany({
    where: {
      organizationId,
      status: { in: ["APPROVED", "CLOSED"] },
      nextReassessmentOn: { lte: today },
    },
    select: { id: true, assessmentNumber: true, status: true },
    take: 500,
  });

  for (const row of due) {
    if (!transitionAllowed(row.status, "REASSESSMENT_DUE")) continue;
    await db.$transaction(async (tx) => {
      await tx.engagementAssessment.update({
        where: { id: row.id },
        data: { status: "REASSESSMENT_DUE", rowVersion: { increment: 1 } },
      });
      await recordSystemAudit(tx, sys, {
        action: "engagement.reassessment_due",
        recordType: "EngagementAssessment",
        recordId: row.id,
        recordLabel: row.assessmentNumber,
      });
    });
    out.reassessmentDue += 1;
  }

  return out;
}
