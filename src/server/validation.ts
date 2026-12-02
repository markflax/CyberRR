import { z } from "zod";
import { validation, type FieldIssue } from "@/server/errors";

/** Parses untrusted input, converting schema failures into a VALIDATION AppError with field issues. */
export function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const issues: FieldIssue[] = result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
  throw validation("Some fields need attention.", issues);
}

const blankToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const blankToNull = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : v);

/** Required trimmed text. */
export const text = (min: number, max: number) =>
  z
    .string({ error: "This field is required." })
    .trim()
    .min(min, min <= 1 ? "This field is required." : `Enter at least ${min} characters.`)
    .max(max, `Keep this under ${max} characters.`);

/** Optional text; blank becomes undefined (create) . */
export const optionalText = (max: number) => z.preprocess(blankToUndefined, z.string().trim().max(max).optional());

/** Nullable text for patches: undefined = leave unchanged, blank or null = clear. */
export const patchText = (max: number) => z.preprocess(blankToNull, z.string().trim().max(max).nullable().optional());

export const optionalId = z.preprocess(blankToUndefined, z.string().min(1).max(64).optional());
export const patchId = z.preprocess(blankToNull, z.string().min(1).max(64).nullable().optional());

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const isoDate = z
  .string({ error: "Enter a date." })
  .regex(DATE_RE, "Use the format YYYY-MM-DD.")
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)), "Enter a valid date.");
export const patchDate = z.preprocess(blankToNull, isoDate.nullable().optional());

export function toDate(s: string): Date {
  return new Date(`${s}T00:00:00Z`);
}

export function toDateOrNull(s: string | null | undefined): Date | null | undefined {
  return s === undefined ? undefined : s === null ? null : toDate(s);
}

/** Midnight UTC of the current day; date-only columns are compared against this. */
export function todayUtc(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export function isoDay(d: Date | null | undefined): string {
  return d ? d.toISOString().slice(0, 10) : "";
}
