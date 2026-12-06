import { z } from "zod";
import { AuditEngagementStatus, AuditRequestReviewStatus, AuditRequestSubmissionStatus, AuditType, AuditorScopedRecordType, FindingSeverity, ManagementResponseDisposition } from "@/generated/prisma/enums";
import type { RegisterColumn } from "@/lib/register";
import { auditEngagementFilterSchema } from "@/server/domains/audit-engagement/metrics";
import { isoDate, optionalId, optionalText, text } from "@/server/validation";

const blank = (v: unknown) => (v === "" || v == null ? undefined : v);
const enumValues = <T extends Record<string, string>>(e: T) => Object.values(e) as [T[keyof T], ...T[keyof T][]];
const rowVersion = z.coerce.number({ error: "Reload the page and try again." }).int().min(1);

export const engagementNumberSchema = z.string().regex(/^AUD-\d{4}-\d{4}$/);
export const requestNumberSchema = z.string().regex(/^REQ-\d{4}-\d{4}$/);

export const engagementCreateSchema = z.object({
  name: text(3, 200),
  auditType: z.enum(enumValues(AuditType), { error: "Choose the audit type." }),
  scopeDescription: text(10, 4000),
  auditorFirm: text(2, 200),
  auditorLeadName: optionalText(120),
  ownerId: z.string().min(1).max(64),
  periodStart: isoDate,
  periodEnd: isoDate,
  startOn: z.preprocess(blank, isoDate.optional()),
  completedOn: z.preprocess(blank, isoDate.optional()),
  status: z.preprocess(blank, z.enum(enumValues(AuditEngagementStatus)).default("PLANNED")),
});

export const engagementUpdateSchema = engagementCreateSchema.extend({ rowVersion });

export const engagementListQuerySchema = z.object({
  status: z.preprocess(blank, z.enum(enumValues(AuditEngagementStatus)).optional()),
  q: z.preprocess(blank, z.string().trim().max(120).optional()),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const AUDIT_REQUEST_SORT_FIELDS = ["requestNumber", "title", "dueOn", "submissionStatus"] as const;

export const AUDIT_REQUEST_COLUMNS = [
  { key: "requestNumber", label: "Request ID", sort: "requestNumber", firstDir: "desc", required: true },
  { key: "title", label: "Title", sort: "title", firstDir: "asc" },
  { key: "engagement", label: "Engagement" },
  { key: "submissionStatus", label: "Submission", sort: "submissionStatus", firstDir: "asc" },
  { key: "reviewStatus", label: "Review" },
  { key: "dueOn", label: "Due date", sort: "dueOn", firstDir: "asc" },
  { key: "owner", label: "Owner" },
  { key: "evidence", label: "Evidence linked" },
] as const satisfies readonly RegisterColumn<(typeof AUDIT_REQUEST_SORT_FIELDS)[number]>[];

export const auditRequestListQuerySchema = auditEngagementFilterSchema.extend({
  engagementNumber: z.preprocess(blank, engagementNumberSchema.optional()),
  q: z.preprocess(blank, z.string().trim().max(120).optional()),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  sort: z.preprocess(blank, z.enum(AUDIT_REQUEST_SORT_FIELDS).default("dueOn")),
  dir: z.preprocess(blank, z.enum(["asc", "desc"]).default("asc")),
});

export const requestCreateSchema = z.object({
  engagementNumber: engagementNumberSchema,
  title: text(3, 200),
  description: text(10, 4000),
  ownerId: z.string().min(1).max(64),
  dueOn: isoDate,
});

export const requestUpdateSchema = z.object({
  title: text(3, 200).optional(),
  description: text(10, 4000).optional(),
  ownerId: z.string().min(1).max(64).optional(),
  dueOn: isoDate.optional(),
  submissionStatus: z.enum(enumValues(AuditRequestSubmissionStatus)).optional(),
  reviewStatus: z.enum(enumValues(AuditRequestReviewStatus)).optional(),
  waivedReason: optionalText(1000),
  reviewNotes: optionalText(2000),
  reviewerId: optionalId,
  rowVersion,
});

export const requestFulfillSchema = z.object({
  requestNumber: requestNumberSchema,
  evidenceNumber: z.string().trim().min(3).max(32),
  role: z.enum(["PROVIDED_BY_CLIENT", "SUPPORTING", "SUPPLEMENTAL"] as const),
  required: z.preprocess((v) => v === true || v === "true" || v === "1", z.boolean().optional()),
});

export const auditFindingRecordSchema = z.object({
  engagementNumber: engagementNumberSchema,
  requestNumber: requestNumberSchema.optional(),
  title: text(3, 200),
  description: text(10, 4000),
  severity: z.enum(enumValues(FindingSeverity), { error: "Choose a severity." }),
  ownerId: optionalId,
  sourceReference: optionalText(300),
  identifiedOn: isoDate,
  targetDate: z.preprocess(blank, isoDate.optional()),
});

export const managementResponseSchema = z.object({
  findingNumber: z.string().regex(/^FND-\d{4}-\d{4,}$/),
  disposition: z.enum(enumValues(ManagementResponseDisposition)),
  responseText: text(10, 4000),
  managementOwnerId: z.string().min(1).max(64),
  respondedOn: isoDate,
  remediationCommitment: optionalText(2000),
  rowVersion: rowVersion.optional(),
});

export const auditorScopeEntrySchema = z.object({
  recordType: z.enum(enumValues(AuditorScopedRecordType)),
  recordId: z.string().trim().min(1).max(64),
});

export const auditorGrantCreateSchema = z.object({
  engagementNumber: engagementNumberSchema,
  inviteeEmail: z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid email address.")),
  validFrom: z.preprocess(blank, z.coerce.date().optional()),
  validUntil: z.coerce.date({ error: "Enter when access ends." }),
  scope: z.array(auditorScopeEntrySchema).max(500).default([]),
});

export const auditorGrantRevokeSchema = z.object({
  grantId: z.string().min(1).max(64),
  rowVersion,
});

export const auditorGrantAcceptSchema = z.object({
  grantId: z.string().min(1).max(64),
  token: z.string().min(16).max(256),
  inviteeName: z.string().trim().min(2).max(120),
});