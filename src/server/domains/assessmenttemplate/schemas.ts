import { z } from "zod";
import { AssessmentType, FindingSeverity, QuestionRuleKind, QuestionType } from "@/generated/prisma/enums";
import { MAX_CONDITION_CLAUSES, OPERATORS, type Condition, type ScoringConfig } from "@/lib/template-logic";
import { text } from "@/server/validation";
import { STARTER_KEYS } from "./starters";

const blankToNull = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : (v ?? null));
const id = z.string({ error: "Select a value." }).trim().min(1, "Select a value.").max(64);
const rowVersion = z.coerce.number({ error: "Reload the page and try again." }).int().min(0);
const nullableText = (max: number) => z.preprocess(blankToNull, z.string().trim().max(max, `Keep this under ${max} characters.`).nullable());
const nullableNumber = z.preprocess(
  (v) => (v === "" || v === undefined || v === null ? null : typeof v === "string" ? Number(v) : v),
  z.number({ error: "Enter a number." }).finite("Enter a number.").min(-1e12).max(1e12).nullable(),
);
const score = z.number({ error: "Enter a score from 0 to 100." }).finite().min(0, "Scores are from 0 to 100.").max(100, "Scores are from 0 to 100.");

export const idSchema = id;
export const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/, "Reload the page and try again.");

export const questionKeySchema = z.string().regex(/^[A-Z][A-Z0-9]{0,9}$/, "A question key is a letter followed by letters or digits.");

const clauseSchema = z
  .object({
    question: questionKeySchema,
    op: z.enum(OPERATORS, { error: "Choose a comparison." }),
    value: z.union([z.string().max(200), z.number().finite(), z.boolean()]).optional(),
  })
  .strict();

export const conditionSchema: z.ZodType<Condition> = z.lazy(() =>
  z.union([
    clauseSchema,
    z.object({ all: z.array(conditionSchema).min(1, "Add at least one clause.").max(MAX_CONDITION_CLAUSES) }).strict(),
    z.object({ any: z.array(conditionSchema).min(1, "Add at least one clause.").max(MAX_CONDITION_CLAUSES) }).strict(),
    z.object({ not: conditionSchema }).strict(),
  ]),
);

export const scoringSchema: z.ZodType<ScoringConfig> = z.union([
  z.object({ kind: z.literal("yesNo"), yes: score, no: score }).strict(),
  z.object({ kind: z.literal("choice"), scores: z.record(z.string().max(40), score) }).strict(),
  z.object({ kind: z.literal("bands"), bands: z.array(z.object({ min: z.number().finite(), max: z.number().finite(), score }).strict()).min(1).max(20) }).strict(),
]);

export const optionValueSchema = z.string().trim().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/, "Option values use lower-case letters, digits, hyphens or underscores.");
export const optionsSchema = z
  .array(z.object({ value: optionValueSchema, label: z.string().trim().min(1, "Give each option a label.").max(200) }).strict())
  .max(50, "Use at most 50 options.");

// ───────────────────────────── Templates ─────────────────────────────

export const templateCreateSchema = z.object({
  name: text(3, 200),
  description: nullableText(4000),
  assessmentType: z.enum(AssessmentType, { error: "Choose the assessment type." }),
});

export const starterSchema = z.object({ key: z.enum(STARTER_KEYS, { error: "Choose a starter template." }) });

export const cloneSchema = z.object({ versionId: id, name: text(3, 200) });

export const templateUpdateSchema = templateCreateSchema.extend({ rowVersion });

export const archiveSchema = z.object({ reason: text(10, 2000), rowVersion });

export const newVersionSchema = z.object({ rowVersion });

// ───────────────────────────── Builder (draft versions) ─────────────────────────────

export const versionUpdateSchema = z.object({ introduction: nullableText(4000), changeSummary: nullableText(2000), rowVersion });

export const sectionAddSchema = z.object({ title: text(2, 200), description: nullableText(2000), rowVersion });
export const sectionUpdateSchema = sectionAddSchema.extend({ sectionId: id });
export const sectionRemoveSchema = z.object({ sectionId: id, rowVersion });

export const moveSchema = z.object({ targetId: id, direction: z.enum(["up", "down"]), rowVersion });

export const questionAddSchema = z.object({
  sectionId: id,
  type: z.enum(QuestionType, { error: "Choose the question type." }),
  prompt: text(3, 1000),
  mandatory: z.boolean().default(false),
  followUpOfId: z.preprocess(blankToNull, id.nullable()).default(null),
  rowVersion,
});

export const questionUpdateSchema = z.object({
  questionId: id,
  sectionId: id,
  type: z.enum(QuestionType, { error: "Choose the question type." }),
  prompt: text(3, 1000),
  helpText: nullableText(2000),
  mandatory: z.boolean(),
  weight: z.coerce.number({ error: "Enter a weight from 0 to 100." }).int("Enter a whole number.").min(0, "Enter a weight from 0 to 100.").max(100, "Enter a weight from 0 to 100."),
  options: optionsSchema,
  minValue: nullableNumber,
  maxValue: nullableNumber,
  evidenceDescription: nullableText(2000),
  rowVersion,
});

export const questionRemoveSchema = z.object({ questionId: id, rowVersion });

export const fromLibrarySchema = z.object({ sectionId: id, libraryItemId: id, rowVersion });

export const conditionSetSchema = z.object({
  questionId: id,
  kind: z.enum(QuestionRuleKind),
  condition: conditionSchema.nullable(),
  rowVersion,
});

export const scoringSetSchema = z.object({ questionId: id, scoring: scoringSchema.nullable(), rowVersion });

export const findingRuleAddSchema = z.object({
  questionId: id,
  condition: conditionSchema,
  severity: z.enum(FindingSeverity, { error: "Choose a severity." }),
  title: text(5, 200),
  recommendation: nullableText(2000),
  rowVersion,
});
export const findingRuleRemoveSchema = z.object({ findingRuleId: id, rowVersion });

export const controlMapSchema = z.object({ questionId: id, controlId: id, rowVersion });
export const controlUnmapSchema = z.object({ mappingId: id, rowVersion });

export const saveToLibrarySchema = z.object({ questionId: id, category: text(2, 80) });

export const submitSchema = z.object({ rowVersion, contentSha256: sha256Schema });
export const withdrawSchema = z.object({ reason: text(10, 2000), rowVersion });

// ───────────────────────────── Question library ─────────────────────────────

export const libraryItemSchema = z.object({
  category: text(2, 80),
  type: z.enum(QuestionType, { error: "Choose the question type." }),
  prompt: text(3, 1000),
  helpText: nullableText(2000),
  options: optionsSchema,
  minValue: nullableNumber,
  maxValue: nullableNumber,
  evidenceDescription: nullableText(2000),
  scoring: scoringSchema.nullable(),
});
export const libraryUpdateSchema = libraryItemSchema.extend({ rowVersion });
export const libraryRetireSchema = z.object({ reason: text(10, 2000), rowVersion });
