import { z } from "zod";
import {
  APPLICABILITY_STATUSES,
  CONTENT_SCOPES,
  COVERAGES,
  DEADLINE_KINDS,
  FRAMEWORK_KINDS,
  IMPORT_FORMATS,
  LICENCE_TYPES,
  MAPPING_STATUSES,
  OBLIGATION_TYPES,
  PERIOD_UNITS,
} from "@/lib/frameworks";
import { isoDate, optionalId, patchDate, text } from "@/server/validation";
import { SHIPPED_CATALOG_FILES } from "./builtin";
import { MAX_IMPORT_BYTES } from "./catalog";
import { COMPLIANCE_POSTURES } from "./compliance";

const blank = (v: unknown) => (v === "" || v == null ? undefined : v);
const blankToNull = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : v);
const id = z.string({ error: "Select a value." }).trim().min(1, "Select a value.").max(64);
const rowVersion = z.coerce.number({ error: "Reload the page and try again." }).int().min(0);
const nullableText = (max: number) => z.preprocess(blankToNull, z.string().trim().max(max, `Keep this under ${max} characters.`).nullable().default(null));
const optionalInt = (min: number, max: number) =>
  z.preprocess((v) => (v === "" || v == null ? null : v), z.coerce.number({ error: "Enter a whole number." }).int().min(min).max(max).nullable().default(null));

export const frameworkKeySchema = z.string().regex(/^[a-z][a-z0-9-]{1,47}$/);
export const idSchema = id;

// ───────────────────────────── Import ─────────────────────────────

/**
 * An import as the form sends it. The JSON format carries its own framework and version details;
 * CSV and OSCAL take them from the form. The file is sent as text, at most MAX_IMPORT_BYTES.
 */
export const importCheckSchema = z.object({
  format: z.enum(IMPORT_FORMATS, { error: "Choose a file format." }),
  content: z.string({ error: "Choose a file." }).min(1, "Choose a file.").max(MAX_IMPORT_BYTES, `The file must be under ${Math.round(MAX_IMPORT_BYTES / 1024)} KB.`),
  fileName: z.preprocess(blank, z.string().max(200).optional()),
  key: z.preprocess(blank, z.string().trim().max(48).optional()),
  name: z.preprocess(blank, z.string().trim().max(200).optional()),
  kind: z.preprocess(blank, z.enum(FRAMEWORK_KINDS).optional()),
  publisher: nullableText(200),
  description: nullableText(2000),
  label: z.preprocess(blank, z.string().trim().max(80).optional()),
  licenceType: z.preprocess(blank, z.enum(LICENCE_TYPES).optional()),
  contentScope: z.preprocess(blank, z.enum(CONTENT_SCOPES).optional()),
  attribution: nullableText(2000),
  sourceName: nullableText(200),
  sourceUrl: nullableText(500),
  sourceVersion: nullableText(120),
  publishedOn: z.preprocess(blankToNull, isoDate.nullable().default(null)),
});
export type ImportCheckInput = z.infer<typeof importCheckSchema>;

export const importSchema = importCheckSchema.extend({
  sha256: z.string().regex(/^[0-9a-f]{64}$/, "Check the file again before importing."),
  attestation: nullableText(2000),
});

export const builtInSchema = z.object({ file: z.enum(SHIPPED_CATALOG_FILES, { error: "Choose a catalog." }) });

export const versionDecisionSchema = z.object({
  versionId: id,
  decision: z.enum(["ACTIVATE", "REJECT"], { error: "Choose activate or reject." }),
  rationale: text(10, 2000),
});

export const applicabilitySchema = z.object({
  status: z.enum(APPLICABILITY_STATUSES, { error: "Choose whether the framework applies." }),
  justification: text(10, 4000),
  scopeDescription: nullableText(2000),
  rowVersion,
});

export const requirementQuerySchema = z.object({
  version: z.preprocess(blank, z.string().trim().max(80).optional()),
  q: z.preprocess(blank, z.string().trim().max(100).optional()),
});

export const exportRequirementsSchema = z.object({
  licensedText: z.preprocess(blank, z.enum(["include", "exclude"]).default("exclude")),
});

// ───────────────────────────── Mappings ─────────────────────────────

const coverage = z.enum(COVERAGES, { error: "Choose the coverage." });

export const mappingCreateSchema = z.object({
  controlId: id,
  requirementId: id,
  coverage: z.preprocess(blank, coverage.default("PENDING_VALIDATION")),
  rationale: nullableText(4000),
});

export const mappingUpdateSchema = z.object({ coverage, rationale: nullableText(4000), rowVersion });

export const mappingActionSchema = z.object({ rowVersion });

export const mappingReasonSchema = z.object({ reason: text(10, 1000), rowVersion });

export const MAPPING_SORT = ["control", "requirement", "status", "updated"] as const;

export const mappingFilterSchema = z.object({
  framework: z.preprocess(blank, frameworkKeySchema.optional()),
  status: z.preprocess(blank, z.enum(MAPPING_STATUSES).optional()),
  coverage: z.preprocess(blank, coverage.optional()),
  controlId: optionalId,
  q: z.preprocess(blank, z.string().trim().max(100).optional()),
  current: z.preprocess(blank, z.enum(["yes", "all"]).default("yes")),
});
export type MappingFilters = z.infer<typeof mappingFilterSchema>;

// ───────────────────────────── Obligations ─────────────────────────────

export const obligationInputSchema = z.object({
  regulator: text(2, 200),
  jurisdiction: text(2, 120),
  obligationType: z.enum(OBLIGATION_TYPES, { error: "Choose the type of obligation." }),
  note: nullableText(2000),
  ownerId: z.preprocess(blankToNull, id.nullable().default(null)),
});

export const obligationUpdateSchema = obligationInputSchema.extend({ rowVersion });

/** A deadline with the fields its kind needs and no others, as the database check requires. */
export const deadlineInputSchema = z
  .object({
    label: text(3, 200),
    kind: z.enum(DEADLINE_KINDS, { error: "Choose the kind of deadline." }),
    periodValue: optionalInt(1, 1000),
    periodUnit: z.preprocess(blankToNull, z.enum(PERIOD_UNITS).nullable().default(null)),
    trigger: nullableText(500),
    recurrenceMonths: optionalInt(1, 120),
    nextDueOn: z.preprocess(blankToNull, isoDate.nullable().default(null)),
  })
  .superRefine((d, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if ((d.periodValue === null) !== (d.periodUnit === null)) issue("periodUnit", "Give both the period and its unit, or neither.");
    if (d.kind === "EVENT_DRIVEN") {
      if (d.recurrenceMonths !== null) issue("recurrenceMonths", "An event-driven deadline does not recur.");
      if (d.nextDueOn !== null) issue("nextDueOn", "An event-driven deadline runs from its event, not a date.");
    }
    if (d.kind === "RECURRING") {
      if (d.recurrenceMonths === null) issue("recurrenceMonths", "Say how many months apart it recurs.");
      if (d.periodValue !== null) issue("periodValue", "A recurring deadline has no period after an event.");
    }
    if (d.kind === "FIXED_DATE") {
      if (d.nextDueOn === null) issue("nextDueOn", "Enter the due date.");
      if (d.recurrenceMonths !== null || d.periodValue !== null) issue("kind", "A fixed date has no period or recurrence.");
    }
    if (d.kind === "RETENTION") {
      if (d.periodValue === null) issue("periodValue", "Enter how long records are kept.");
      if (d.recurrenceMonths !== null || d.nextDueOn !== null) issue("kind", "A retention period has no recurrence or due date.");
    }
  });
export type DeadlineInput = z.infer<typeof deadlineInputSchema>;

export const deadlineDueSchema = z.object({ deadlineId: id, nextDueOn: patchDate, rowVersion });

export const deadlineRetireSchema = z.object({ deadlineId: id, reason: text(10, 1000), rowVersion });

export const OBLIGATION_DUE_FILTERS = ["OVERDUE", "DUE_SOON", "NOT_SCHEDULED"] as const;

export const obligationFilterSchema = z.object({
  framework: z.preprocess(blank, frameworkKeySchema.optional()),
  type: z.preprocess(blank, z.enum(OBLIGATION_TYPES).optional()),
  due: z.preprocess(blank, z.enum(OBLIGATION_DUE_FILTERS).optional()),
  q: z.preprocess(blank, z.string().trim().max(100).optional()),
});

// ───────────────────────────── Compliance dashboard (G29) ─────────────────────────────

export const complianceFilterSchema = z.object({
  framework: z.preprocess(blank, frameworkKeySchema.optional()),
  posture: z.preprocess(blank, z.enum(COMPLIANCE_POSTURES).optional()),
  q: z.preprocess(blank, z.string().trim().max(100).optional()),
});
export type ComplianceFilters = z.infer<typeof complianceFilterSchema>;
