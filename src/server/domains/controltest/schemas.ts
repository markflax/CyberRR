import { z } from "zod";
import {
  ControlTestStatus,
  DeficiencyClassification,
  FindingSeverity,
  FindingStatus,
} from "@/generated/prisma/enums";
import type { RegisterColumn } from "@/lib/register";
import { isoDate, optionalId, optionalText, text } from "@/server/validation";
import { CONCLUSIONS, SCHEDULABLE_FREQUENCIES } from "./rules";

const blank = (v: unknown) => (v === "" || v == null ? undefined : v);
const enumValues = <T extends Record<string, string>>(e: T) =>
  Object.values(e) as [T[keyof T], ...T[keyof T][]];
const optionalEnum = <T extends Record<string, string>>(e: T) =>
  z.preprocess(blank, z.enum(enumValues(e)).optional());
const rowVersion = z.coerce
  .number({ error: "Reload the page and try again." })
  .int()
  .min(1);
const flag = z.preprocess(
  (v) => (v === "1" || v === "true" || v === true ? true : undefined),
  z.literal(true).optional(),
);
const checkbox = z.preprocess(
  (v) => v === "on" || v === "true" || v === true || v === "1",
  z.boolean(),
);
const optionalCount = (label: string) =>
  z.preprocess(
    blank,
    z.coerce
      .number({ error: `${label} must be a whole number.` })
      .int(`${label} must be a whole number.`)
      .min(0, `${label} cannot be negative.`)
      .max(1_000_000)
      .optional(),
  );

export const testNumberSchema = z.string().regex(/^TST-\d{4}-\d{4,}$/);
export const controlCodeRef = z
  .string({ error: "Choose a control." })
  .trim()
  .regex(/^CTL-\d{4}-\d{4,}$/, "Choose a control.");

const conclusion = z.preprocess(
  blank,
  z.enum(CONCLUSIONS).default("NOT_TESTED"),
);

export const testInputSchema = z.object({
  periodStart: isoDate,
  periodEnd: isoDate,
  procedurePerformed: text(10, 4000),
  populationDescription: optionalText(2000),
  sampleSize: z.preprocess(
    blank,
    z.coerce
      .number({ error: "Sample size must be a whole number." })
      .int()
      .min(1, "Sample size must be at least 1.")
      .max(1_000_000)
      .optional(),
  ),
  sampleSelection: optionalText(2000),
  exceptionsFound: optionalCount("Exceptions found"),
  expectedResult: text(3, 2000),
  actualResult: optionalText(4000),
  designConclusion: conclusion,
  operatingConclusion: conclusion,
  evidenceReference: optionalText(500),
  deficiencySeverity: optionalEnum(FindingSeverity),
  deficiencyRootCause: optionalText(2000),
  deficiencyImpact: optionalText(2000),
  proposedClassification: optionalEnum(DeficiencyClassification),
});
export type TestInput = z.infer<typeof testInputSchema>;

export const testCreateSchema = testInputSchema.extend({
  controlCode: controlCodeRef,
});
export const testUpdateSchema = testInputSchema.extend({ rowVersion });

export const testSubmitSchema = z.object({ rowVersion });
export const testReturnSchema = z.object({
  rowVersion,
  reason: text(10, 1000),
});
export const testCancelSchema = z.object({
  rowVersion,
  reason: text(10, 1000),
});

/**
 * Concluding a test. For a failing test the reviewer names who remediates the deficiency and by
 * when; the deficiency finding and its remediation action are created in the same transaction.
 */
export const testReviewSchema = z.object({
  rowVersion,
  reviewNotes: text(10, 2000),
  remediationTitle: optionalText(200),
  remediationOwnerId: optionalId,
  remediationDueDate: z.preprocess(blank, isoDate.optional()),
  retestRequired: z.preprocess(
    (v) =>
      v === undefined || v === null
        ? true
        : v === "on" || v === "true" || v === true || v === "1",
    z.boolean(),
  ),
});

const planFields = z.object({
  frequency: z.enum(SCHEDULABLE_FREQUENCIES, {
    error: "Choose how often the control is tested.",
  }),
  procedure: text(10, 4000),
  population: optionalText(2000),
  samplingMethod: optionalText(1000),
  sampleSize: z.preprocess(
    blank,
    z.coerce
      .number({ error: "Sample size must be a whole number." })
      .int()
      .min(1, "Sample size must be at least 1.")
      .max(1_000_000)
      .optional(),
  ),
  testsDesign: checkbox,
  testsOperating: checkbox,
  firstDueOn: isoDate,
  testerId: optionalId,
});
const aspect = {
  path: ["testsDesign"],
  message: "A plan tests design, operation or both.",
};
export const planInputSchema = planFields.refine(
  (p) => p.testsDesign || p.testsOperating,
  aspect,
);
export type PlanInput = z.infer<typeof planInputSchema>;
export const planUpdateSchema = planFields
  .extend({ rowVersion })
  .refine((p) => p.testsDesign || p.testsOperating, aspect);
export const planRetireSchema = z.object({
  rowVersion,
  reason: text(10, 1000),
});

// ───────────────────────────── Test register ─────────────────────────────

export const TEST_SORT_FIELDS = [
  "testNumber",
  "status",
  "periodEnd",
  "reviewedAt",
] as const;

export const TEST_COLUMNS = [
  {
    key: "testNumber",
    label: "Test ID",
    sort: "testNumber",
    firstDir: "desc",
    required: true,
  },
  { key: "control", label: "Control" },
  { key: "status", label: "Status", sort: "status", firstDir: "asc" },
  {
    key: "period",
    label: "Period tested",
    sort: "periodEnd",
    firstDir: "desc",
  },
  { key: "design", label: "Design" },
  { key: "operating", label: "Operation" },
  { key: "overall", label: "Overall (project rule)" },
  { key: "tester", label: "Tester" },
  { key: "reviewer", label: "Reviewer" },
  {
    key: "reviewedAt",
    label: "Reviewed",
    sort: "reviewedAt",
    firstDir: "desc",
  },
  { key: "deficiency", label: "Deficiency" },
] as const satisfies readonly RegisterColumn<
  (typeof TEST_SORT_FIELDS)[number]
>[];

export const testFilterSchema = z.object({
  q: z.preprocess(blank, z.string().trim().max(200).optional()),
  status: optionalEnum(ControlTestStatus),
  controlCode: z.preprocess(blank, z.string().trim().max(64).optional()),
  testerId: optionalId,
  /** Tests the caller performed. */
  mine: flag,
  /** Submitted tests the caller could review: not their own and not of a control they operate. */
  awaitingMyReview: flag,
  /** Reviewed tests with a conclusion that is not effective. */
  failed: flag,
});
export type TestFilters = z.infer<typeof testFilterSchema>;

export const testListQuerySchema = testFilterSchema.extend({
  page: z.preprocess(
    blank,
    z.coerce.number().int().min(1).max(100000).default(1),
  ),
  pageSize: z.preprocess(
    blank,
    z.coerce.number().int().min(1).max(100).default(25),
  ),
  sort: z.preprocess(blank, z.enum(TEST_SORT_FIELDS).default("testNumber")),
  dir: z.preprocess(blank, z.enum(["asc", "desc"]).default("desc")),
});

// ───────────────────────────── Deficiency register ─────────────────────────────

export const DEFICIENCY_SORT_FIELDS = [
  "findingNumber",
  "severity",
  "status",
  "identifiedOn",
] as const;

export const DEFICIENCY_COLUMNS = [
  {
    key: "findingNumber",
    label: "Deficiency ID",
    sort: "findingNumber",
    firstDir: "desc",
    required: true,
  },
  { key: "title", label: "Title" },
  { key: "control", label: "Control" },
  { key: "test", label: "Test" },
  { key: "severity", label: "Severity", sort: "severity", firstDir: "desc" },
  { key: "status", label: "Status", sort: "status", firstDir: "asc" },
  { key: "proposed", label: "Proposed classification" },
  { key: "final", label: "Final classification" },
  { key: "retest", label: "Retest" },
  { key: "owner", label: "Owner" },
  {
    key: "identifiedOn",
    label: "Identified",
    sort: "identifiedOn",
    firstDir: "desc",
  },
] as const satisfies readonly RegisterColumn<
  (typeof DEFICIENCY_SORT_FIELDS)[number]
>[];

export const deficiencyFilterSchema = z.object({
  q: z.preprocess(blank, z.string().trim().max(200).optional()),
  status: optionalEnum(FindingStatus),
  notClosed: flag,
  severity: optionalEnum(FindingSeverity),
  classification: optionalEnum(DeficiencyClassification),
  /** No final classification yet. */
  unclassified: flag,
  /** A retest is required and has not been satisfied. */
  retestPending: flag,
  controlCode: z.preprocess(blank, z.string().trim().max(64).optional()),
});
export type DeficiencyFilters = z.infer<typeof deficiencyFilterSchema>;

export const deficiencyListQuerySchema = deficiencyFilterSchema.extend({
  page: z.preprocess(
    blank,
    z.coerce.number().int().min(1).max(100000).default(1),
  ),
  pageSize: z.preprocess(
    blank,
    z.coerce.number().int().min(1).max(100).default(25),
  ),
  sort: z.preprocess(
    blank,
    z.enum(DEFICIENCY_SORT_FIELDS).default("findingNumber"),
  ),
  dir: z.preprocess(blank, z.enum(["asc", "desc"]).default("desc")),
});

export const proposeClassificationSchema = z.object({
  rowVersion,
  classification: z.enum(enumValues(DeficiencyClassification), {
    error: "Choose a classification.",
  }),
});
export const finalizeClassificationSchema = z.object({
  rowVersion,
  classification: z.enum(enumValues(DeficiencyClassification), {
    error: "Choose a classification.",
  }),
  rationale: text(10, 2000),
});
