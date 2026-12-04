import { z } from "zod";
import { text } from "@/server/validation";

export const idSchema = z.string({ error: "Select a value." }).trim().min(1).max(64);

export const templateCreateSchema = z.object({
  name: text(3, 200),
  description: text(0, 4000).optional().default(""),
  assessmentType: z.enum([
    "ENTERPRISE_CYBER",
    "BUSINESS_APPLICATION",
    "CLOUD_SECURITY",
    "INFRASTRUCTURE",
    "DATA_PRIVACY",
    "AI_ML",
    "THIRD_PARTY",
    "BCDR",
    "RANSOMWARE_READINESS",
    "IAM",
    "DATA_PROTECTION",
    "MERGERS_ACQUISITIONS",
    "REGULATORY_COMPLIANCE",
    "SECURITY_ARCHITECTURE",
    "NEW_TECHNOLOGY",
    "VULNERABILITY",
    "CROWN_JEWEL",
    "PROJECT_SECURITY",
  ]),
});

export const templateCloneSchema = z.object({
  templateId: idSchema,
  fromPublicationVersion: z.number().int().positive().optional(),
  name: text(3, 200).optional(),
});

export const templateMetaSchema = z.object({
  rowVersion: z.number().int().positive(),
  name: text(3, 200).optional(),
  description: text(0, 4000).optional(),
  assessmentType: templateCreateSchema.shape.assessmentType.optional(),
});

export const sectionSchema = z.object({
  rowVersion: z.number().int().positive(),
  title: text(2, 200),
  description: text(0, 2000).optional().default(""),
  sortOrder: z.number().int().nonnegative(),
});

export const questionSchema = z.object({
  rowVersion: z.number().int().positive(),
  questionKey: z.string().regex(/^[a-z][a-z0-9_]{0,63}$/i, "Use letters, numbers and underscores."),
  prompt: text(3, 4000),
  helpText: text(0, 2000).optional().default(""),
  questionType: z.enum([
    "YES_NO",
    "SINGLE_CHOICE",
    "MULTIPLE_CHOICE",
    "FREE_TEXT",
    "NUMERIC",
    "PERCENTAGE",
    "DATE",
    "FILE_ATTACHMENT",
    "EVIDENCE_REQUIREMENT",
  ]),
  sortOrder: z.number().int().nonnegative(),
  isMandatory: z.boolean().default(false),
  weight: z.number().int().min(0).max(100).nullable().optional(),
  config: z.record(z.string(), z.unknown()).optional().default({}),
  libraryItemId: idSchema.nullable().optional(),
});

const conditionSchema: z.ZodType<unknown> = z.lazy(() =>
  z.union([
    z.object({ op: z.literal("and"), conditions: z.array(conditionSchema).min(1) }),
    z.object({ op: z.literal("or"), conditions: z.array(conditionSchema).min(1) }),
    z.object({ op: z.literal("not"), condition: conditionSchema }),
    z.object({ op: z.literal("answered"), questionKey: z.string().min(1) }),
    z.object({ op: z.literal("eq"), questionKey: z.string().min(1), value: z.union([z.string(), z.boolean(), z.number()]) }),
    z.object({ op: z.literal("neq"), questionKey: z.string().min(1), value: z.union([z.string(), z.boolean(), z.number()]) }),
    z.object({ op: z.literal("contains"), questionKey: z.string().min(1), value: z.string() }),
    z.object({ op: z.literal("gte"), questionKey: z.string().min(1), value: z.number() }),
    z.object({ op: z.literal("lte"), questionKey: z.string().min(1), value: z.number() }),
  ]),
);

export const questionRuleSchema = z.object({
  kind: z.enum(["VISIBLE", "FOLLOW_UP"]),
  targetQuestionId: idSchema,
  followUpQuestionId: idSchema.nullable().optional(),
  condition: conditionSchema,
});

export const scoringRuleSchema = z.object({
  name: text(2, 200),
  condition: conditionSchema,
  scoreDelta: z.number().int().min(-1000).max(1000),
});

export const findingRuleSchema = z.object({
  name: text(2, 200),
  condition: conditionSchema,
  findingTitle: text(3, 200),
  findingText: text(10, 4000),
});

export const controlMappingSchema = z.object({
  questionId: idSchema,
  controlId: idSchema,
  rationale: text(0, 2000).optional().default(""),
});

export const libraryItemSchema = z.object({
  rowVersion: z.number().int().positive().optional(),
  title: text(2, 200),
  prompt: text(3, 4000),
  helpText: text(0, 2000).optional().default(""),
  questionType: questionSchema.shape.questionType,
  config: z.record(z.string(), z.unknown()).optional().default({}),
});

export const templateSubmitSchema = z.object({
  rowVersion: z.number().int().positive(),
  contentSha256: z.string().length(64),
  /** Required when the template is marked as customer-licensed content (SIG, CAIQ, and similar). */
  licenceAttestation: z.string().trim().max(4000).optional(),
});

export const templateWithdrawSchema = z.object({
  rowVersion: z.number().int().positive(),
  reason: text(10, 2000),
});

export const templateExportSchema = z.object({
  version: z.coerce.number().int().positive().optional(),
});

export const templatePreviewSchema = z.object({
  answers: z.record(z.string(), z.unknown()).default({}),
});