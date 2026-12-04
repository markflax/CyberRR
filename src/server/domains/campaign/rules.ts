import type { AssessmentScheduleFrequency } from "@/generated/prisma/enums";
import { addInterval, type SchedulableFrequency } from "@/server/domains/controltest/rules";
import { todayUtc } from "@/server/validation";

/**
 * Recurrence for assessment schedules (G18). UTC calendar days, same month-end rules as control testing.
 */

const FREQ_MAP: Record<AssessmentScheduleFrequency, SchedulableFrequency> = {
  MONTHLY: "MONTHLY",
  QUARTERLY: "QUARTERLY",
  SEMI_ANNUALLY: "SEMI_ANNUALLY",
  ANNUALLY: "ANNUALLY",
};

export function nextScheduleRun(day: Date, frequency: AssessmentScheduleFrequency): Date {
  return addInterval(day, FREQ_MAP[frequency]);
}

export function scheduleDueOn(runOn: Date, assessmentDueDays: number): Date {
  const d = new Date(Date.UTC(runOn.getUTCFullYear(), runOn.getUTCMonth(), runOn.getUTCDate()));
  d.setUTCDate(d.getUTCDate() + assessmentDueDays);
  return d;
}

export function reassessmentOnAfterApproval(completedOn: Date, reassessmentMonths: number): Date {
  const y = completedOn.getUTCFullYear();
  const m = completedOn.getUTCMonth();
  const day = completedOn.getUTCDate();
  const months = reassessmentMonths;
  const lastDay = new Date(Date.UTC(y, m + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m + months, Math.min(day, lastDay)));
}

/** Campaign assessment due date must be strictly after today (UTC). */
export function campaignDueProblem(dueOn: Date, today: Date): string | null {
  const t = todayUtc(today);
  const d = todayUtc(dueOn);
  if (d <= t) return "The due date must be after today.";
  const max = new Date(t);
  max.setUTCFullYear(max.getUTCFullYear() + 1);
  if (d > max) return "The due date must be within one year of today.";
  return null;
}

export function scheduleFirstRunProblem(firstRunOn: Date, today: Date): string | null {
  const t = todayUtc(today);
  const d = todayUtc(firstRunOn);
  if (d < t) return "The first run cannot be in the past.";
  return null;
}