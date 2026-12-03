import { isoDay } from "@/server/validation";
import type { DateRange } from "./global-filters";

/**
 * Calendar buckets for charts over time (ADR-029). Pure. Every bucket is a pair of inclusive
 * calendar days (UTC), so a bar or point can link to the register filtered to the same days.
 */

const DAY = 86_400_000;
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY);
const startOf = (day: string) => new Date(`${day}T00:00:00Z`);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export interface DayBucket {
  label: string;
  /** Null for a bucket with no start. */
  from: string | null;
  /** Null for a bucket with no end. */
  to: string | null;
}

export const MAX_MONTHS = 24;

/**
 * Calendar months covering the range, clipped to it: the twelve months to today when there is no
 * range, and at most the last 24 months of a longer one.
 */
export function monthBuckets(range: DateRange | null, today: Date): DayBucket[] {
  const end = range ? startOf(range.to) : today;
  const defaultStart = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 11, 1));
  const earliest = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - (MAX_MONTHS - 1), 1));
  let start = range?.from ? startOf(range.from) : defaultStart;
  if (start < earliest) start = earliest;
  const buckets: DayBucket[] = [];
  for (let m = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1)); m <= end; m = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 1))) {
    const monthEnd = addDays(new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 1)), -1);
    buckets.push({
      label: `${MONTHS[m.getUTCMonth()]} ${m.getUTCFullYear()}`,
      from: isoDay(m < start ? start : m),
      to: isoDay(monthEnd > end ? end : monthEnd),
    });
  }
  return buckets;
}

/** Age bands in days, lowest first; the last has no upper bound. */
export const AGE_BANDS: readonly { label: string; min: number; max: number | null }[] = [
  { label: "0–30 days", min: 0, max: 30 },
  { label: "31–90 days", min: 31, max: 90 },
  { label: "91–180 days", min: 91, max: 180 },
  { label: "181–365 days", min: 181, max: 365 },
  { label: "Over a year", min: 366, max: null },
];

/** The start-date range for each age band: a record is `min` to `max` days old when it started between today − max and today − min. */
export function ageBuckets(today: Date): DayBucket[] {
  return AGE_BANDS.map((b) => ({
    label: b.label,
    from: b.max === null ? null : isoDay(addDays(today, -b.max)),
    to: isoDay(addDays(today, -b.min)),
  }));
}
