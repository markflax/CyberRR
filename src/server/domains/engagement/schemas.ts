import { z } from "zod";
import { AssessmentType, EngagementAssessmentStatus, FindingSeverity } from "@/generated/prisma/enums";
import type { RegisterColumn } from "@/lib/register";
import { isoDate, optionalId, optionalText, text } from "@/server/validation";

const blank = (v: unknown) => (v === "" || v == null ? undefined : v);
const enumValues = <T extends Record<string, string>>(e: T) => Object.values(e) as [T[keyof T], ...T[keyof T][]];
const optionalEnum = <T extends Record<string, string>>(e: T) => z.preprocess(blank, z.enum(enumValues(e)).optional());
const rowVersion = z.coerce.number({ error: "Reload the page and try again." }).int().min(1);
const flag = z.preprocess((v) => (v === "1" || v === "true" || v === true ? true : undefined), z.literal(true).optional());

export const assessmentNumberSchema = z.string().regex(/^ASM-\d{4}-\d{4,}$/);
export const idSchema = z.string().min(1).max(64);

export const engagementCreateSchema = z.object({
  title: text(3, 200),
  description: optionalText(4000),
  templateId: z.string().min(1).max(64),
  assessmentType: optionalEnum(AssessmentType),
  vendorId: optionalId,
});
export type EngagementCreateInput = z.infer<typeof engagementCreateSchema>;

export const engagementUpdateSchema = z.object({
  rowVersion,
  title: text(3, 200).optional(),
  description: optionalText(4000).optional(),
  scopeStatement: optionalText(4000).optional(),
  businessObjective: optionalText(2000).optional(),
  businessUnitId: optionalId,
  legalEntityId: optionalId,
  regionId: optionalId,
  ownerId: optionalId,
  businessOwnerId: optionalId,
  technicalOwnerId: optionalId,
  assessorId: optionalId,
  assumptions: optionalText(4000).optional(),
  limitations: optionalText(4000).optional(),
  executiveSummary: optionalText(8000).optional(),
  startedOn: z.preprocess(blank, isoDate.optional()),
  dueOn: z.preprocess(blank, isoDate.optional()),
  dataClassification: optionalEnum({ PUBLIC: "PUBLIC", INTERNAL: "INTERNAL", CONFIDENTIAL: "CONFIDENTIAL", RESTRICTED: "RESTRICTED" } as const),
  crownJewel: z.preprocess((v) => (v === "1" || v === true ? true : v === "0" || v === false ? false : undefined), z.boolean().optional()),
});
export type EngagementUpdateInput = z.infer<typeof engagementUpdateSchema>;

export const engagementAssignSchema = z.object({
  rowVersion,
  assigneeId: z.string().min(1).max(64),
  sectionKey: z.preprocess(blank, z.string().trim().max(80).optional()),
  questionKey: z.preprocess(blank, z.string().trim().max(80).optional()),
  delegatedFromId: optionalId,
});

export const engagementResponseSchema = z.object({
  questionKey: z.string().trim().min(1).max(80),
  value: z.unknown(),
  rowVersion: rowVersion.optional(),
});

export const engagementSubmitSchema = z.object({
  rowVersion,
  contentSha256: z.string().regex(/^[a-f0-9]{64}$/),
});

export const engagementWithdrawSchema = z.object({ rowVersion, reason: text(10, 2000) });

export const engagementRequestEvidenceSchema = z.object({
  note: text(10, 2000),
});

export const engagementCloseSchema = z.object({ rowVersion, rationale: text(10, 1000) });

export const ENGAGEMENT_SORT_FIELDS = ["assessmentNumber", "title", "status", "assessmentType", "dueOn", "updatedAt"] as const;

export const ENGAGEMENT_COLUMNS = [
  { key: "assessmentNumber", label: "Assessment ID", sort: "assessmentNumber", firstDir: "desc", required: true },
  { key: "title", label: "Title", sort: "title", firstDir: "asc" },
  { key: "status", label: "Status", sort: "status", firstDir: "asc" },
  { key: "assessmentType", label: "Type", sort: "assessmentType", firstDir: "asc" },
  { key: "template", label: "Template" },
  { key: "assessor", label: "Assessor" },
  { key: "owner", label: "Owner" },
  { key: "dueOn", label: "Due", sort: "dueOn", firstDir: "asc" },
  { key: "updatedAt", label: "Updated", sort: "updatedAt", firstDir: "desc" },
] as const satisfies readonly RegisterColumn<(typeof ENGAGEMENT_SORT_FIELDS)[number]>[];

export const engagementFilterSchema = z.object({
  q: z.preprocess(blank, z.string().trim().max(200).optional()),
  status: optionalEnum(EngagementAssessmentStatus),
  statusIn: z.preprocess(blank, z.string().trim().optional()),
  assessmentType: optionalEnum(AssessmentType),
  templateId: optionalId,
  ownerId: optionalId,
  assessorId: optionalId,
  mine: flag,
  assignee: flag,
  /** Approved and closed assessments for the history register. */
  history: flag,
  businessUnitId: optionalId,
  regionId: optionalId,
  legalEntityId: optionalId,
  overdue: flag,
  inProgress: flag,
  completed: flag,
  awaitingApproval: flag,
  upcomingReassessment: flag,
  /** Metric registry: assessment-sourced findings by severity. */
  assessmentFindingSeverity: optionalEnum(FindingSeverity),
  assessmentFindingsOpen: flag,
  /** Metric registry: distinct business units or regions with assessments. */
  coveredBusinessUnit: flag,
  coveredRegion: flag,
  businessUnitDenominator: flag,
  regionDenominator: flag,
  vendorId: optionalId,
  /** Vendor-linked assessments excluding intake questionnaires. */
  vendorAssessments: flag,
});
export type EngagementFilters = z.infer<typeof engagementFilterSchema>;

export const engagementListQuerySchema = engagementFilterSchema.extend({
  page: z.preprocess(blank, z.coerce.number().int().min(1).max(100000).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(100).default(25)),
  sort: z.preprocess(blank, z.enum(ENGAGEMENT_SORT_FIELDS).default("assessmentNumber")),
  dir: z.preprocess(blank, z.enum(["asc", "desc"]).default("desc")),
});

export const engagementExportSchema = engagementFilterSchema;