import { z } from "zod";
import { AssessmentRecordStatus, AssessmentType, Classification } from "@/generated/prisma/enums";
import type { RegisterColumn } from "@/lib/register";
import { isoDate, optionalId, optionalText, text } from "@/server/validation";

const blank = (v: unknown) => (v === "" || v == null ? undefined : v);
const enumValues = <T extends Record<string, string>>(e: T) => Object.values(e) as [T[keyof T], ...T[keyof T][]];
const optionalEnum = <T extends Record<string, string>>(e: T) => z.preprocess(blank, z.enum(enumValues(e)).optional());
const rowVersion = z.coerce.number({ error: "Reload the page and try again." }).int().min(1);
const flag = z.preprocess((v) => (v === "1" || v === "true" || v === true ? true : undefined), z.literal(true).optional());
const bool = z.preprocess((v) => v === true || v === "true" || v === "1" || v === "on", z.boolean());
const optionalDate = z.preprocess(blank, isoDate.optional());
const id = z.string().min(1).max(64);
const ids = (max: number) => z.preprocess((v) => (v == null || v === "" ? [] : Array.isArray(v) ? v : [v]), z.array(id).max(max, `Choose at most ${max}.`));

export const idSchema = id;
export const assessmentNumberSchema = z.string().regex(/^ASM-\d{4}-\d{4,}$/);
export const questionKeySchema = z.string().regex(/^[A-Z][A-Z0-9]{0,9}$/, "Choose a question of this assessment.");
export const sectionKeySchema = z.string().regex(/^S[0-9]{1,4}$/, "Choose a section of this assessment.");

export const MAX_REVIEWERS = 10;
export const MAX_LINKS = 50;

const details = {
  title: text(5, 200),
  scope: text(10, 4000),
  assumptions: optionalText(4000),
  businessUnitId: optionalId,
  legalEntityId: optionalId,
  regionId: optionalId,
  ownerId: z.string({ error: "Choose the business owner." }).min(1, "Choose the business owner.").max(64),
  assessorId: optionalId,
  reviewerIds: ids(MAX_REVIEWERS),
  assetIds: ids(MAX_LINKS),
  processIds: ids(MAX_LINKS),
  frameworkIds: ids(MAX_LINKS),
  classification: z.preprocess(blank, z.enum(enumValues(Classification)).default("INTERNAL")),
  crownJewel: bool,
  startDate: optionalDate,
  dueDate: optionalDate,
  reassessmentDueOn: optionalDate,
};

export const assessmentCreateSchema = z.object({ templateVersionId: z.string({ error: "Choose a published template." }).min(1, "Choose a published template.").max(64), ...details });
export type AssessmentCreateInput = z.infer<typeof assessmentCreateSchema>;

export const assessmentUpdateSchema = z.object({ ...details, executiveSummary: optionalText(8000), rowVersion });
export type AssessmentUpdateInput = z.infer<typeof assessmentUpdateSchema>;

export const rowVersionSchema = z.object({ rowVersion });

export const assignSchema = z.object({
  rowVersion,
  target: z.enum(["section", "question"], { error: "Choose a section or a question." }),
  key: z.string().min(1).max(10),
  assigneeId: z.string({ error: "Choose who answers." }).min(1, "Choose who answers.").max(64),
  reason: optionalText(2000),
});

export const endAssignmentSchema = z.object({ assignmentId: id, reason: text(10, 2000) });
export const delegateSchema = z.object({ assignmentId: id, assigneeId: z.string({ error: "Choose the delegate." }).min(1, "Choose the delegate.").max(64), reason: text(10, 2000) });

const answerValue = z.union([z.boolean(), z.number().finite(), z.string().max(10_000), z.array(z.string().min(1).max(300)).max(50), z.null()]);

export const responseSchema = z.object({
  questionKey: questionKeySchema,
  value: answerValue,
  note: optionalText(4000),
  /** The row version of the answer the person changed; 0 when there was none yet. */
  rowVersion: z.coerce.number({ error: "Reload the page and try again." }).int().min(0),
});

const evidenceRequest = z.object({
  questionKey: z.preprocess(blank, questionKeySchema.optional()),
  description: text(10, 2000),
  dueOn: optionalDate,
});
export const evidenceRequestSchema = evidenceRequest;
export const provideEvidenceSchema = z.object({ requestId: id, responseNote: text(3, 4000), evidenceId: optionalId });
export const cancelRequestSchema = z.object({ requestId: id, reason: text(10, 2000) });

export const submitSchema = z.object({ rowVersion });
export const withdrawSchema = z.object({ rowVersion, reason: text(10, 1000) });
export const moreEvidenceSchema = z.object({
  stepId: id,
  recordVersionId: id,
  contentSha256: z.string().regex(/^[0-9a-f]{64}$/),
  rationale: text(10, 2000),
  requests: z.array(evidenceRequest).min(1, "Ask for at least one piece of evidence.").max(10),
});
export const remediationSchema = z.object({ rowVersion, note: text(10, 4000) });
export const closeSchema = z.object({ rowVersion, note: optionalText(4000), reassessmentDueOn: optionalDate });
export const cancelSchema = z.object({ rowVersion, reason: text(10, 2000) });

// ───────────────────────────── Register ─────────────────────────────

export const ASSESSMENT_SORT_FIELDS = ["assessmentNumber", "title", "status", "assessmentType", "dueDate", "reassessmentDueOn", "approvedAt", "createdAt"] as const;

export const ASSESSMENT_COLUMNS = [
  { key: "assessmentNumber", label: "Assessment ID", sort: "assessmentNumber", firstDir: "desc", required: true },
  { key: "title", label: "Title", sort: "title", firstDir: "asc" },
  { key: "status", label: "Status", sort: "status", firstDir: "asc" },
  { key: "assessmentType", label: "Type", sort: "assessmentType", firstDir: "asc" },
  { key: "template", label: "Template and version" },
  { key: "owner", label: "Owner" },
  { key: "assessor", label: "Lead assessor" },
  { key: "dueDate", label: "Due", sort: "dueDate", firstDir: "asc" },
  { key: "score", label: "Approved score" },
  { key: "approvedAt", label: "Approved", sort: "approvedAt", firstDir: "desc" },
  { key: "reassessmentDueOn", label: "Reassessment due", sort: "reassessmentDueOn", firstDir: "asc" },
  { key: "classification", label: "Classification" },
] as const satisfies readonly RegisterColumn<(typeof ASSESSMENT_SORT_FIELDS)[number]>[];

export const assessmentFilterSchema = z.object({
  q: z.preprocess(blank, z.string().trim().max(200).optional()),
  status: optionalEnum(AssessmentRecordStatus),
  /** Everything not closed or cancelled. */
  open: flag,
  /** Closed and past the reassessment date. */
  reassessmentDue: flag,
  type: optionalEnum(AssessmentType),
  ownerId: optionalId,
  /** Assessments the caller is named on: owner, lead assessor, reviewer or assignee. */
  mine: flag,
  /** Open and past the due date. */
  overdue: flag,
  businessUnitId: optionalId,
});
export type AssessmentFilters = z.infer<typeof assessmentFilterSchema>;

export const assessmentListQuerySchema = assessmentFilterSchema.extend({
  page: z.preprocess(blank, z.coerce.number().int().min(1).max(100000).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(100).default(25)),
  sort: z.preprocess(blank, z.enum(ASSESSMENT_SORT_FIELDS).default("assessmentNumber")),
  dir: z.preprocess(blank, z.enum(["asc", "desc"]).default("desc")),
});
