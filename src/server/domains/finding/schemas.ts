import { z } from "zod";
import { Classification, FindingKind, FindingLinkTarget, FindingSeverity, FindingSource, FindingStatus, RemediationStatus } from "@/generated/prisma/enums";
import type { RegisterColumn } from "@/lib/register";
import { isoDate, optionalId, optionalText, text } from "@/server/validation";

const blank = (v: unknown) => (v === "" || v == null ? undefined : v);
const enumValues = <T extends Record<string, string>>(e: T) => Object.values(e) as [T[keyof T], ...T[keyof T][]];
const optionalEnum = <T extends Record<string, string>>(e: T) => z.preprocess(blank, z.enum(enumValues(e)).optional());
const rowVersion = z.coerce.number({ error: "Reload the page and try again." }).int().min(1);
const flag = z.preprocess((v) => (v === "1" || v === "true" || v === true ? true : undefined), z.literal(true).optional());

export const findingNumberSchema = z.string().regex(/^FND-\d{4}-\d{4,}$/);

export const findingInputSchema = z.object({
  title: text(3, 200),
  description: text(10, 4000),
  source: z.enum(enumValues(FindingSource), { error: "Choose where the finding came from." }),
  sourceReference: optionalText(300),
  kind: z.preprocess(blank, z.enum(enumValues(FindingKind)).default("FINDING")),
  severity: z.enum(enumValues(FindingSeverity), { error: "Choose a severity." }),
  rootCause: optionalText(2000),
  businessImpact: optionalText(2000),
  recommendation: optionalText(2000),
  evidenceReference: optionalText(500),
  classification: z.preprocess(blank, z.enum(enumValues(Classification)).default("INTERNAL")),
  businessUnitId: optionalId,
  legalEntityId: optionalId,
  regionId: optionalId,
  ownerId: optionalId,
  identifiedOn: isoDate,
  targetDate: z.preprocess(blank, isoDate.optional()),
});
export type FindingInput = z.infer<typeof findingInputSchema>;

export const findingUpdateSchema = findingInputSchema.extend({ rowVersion });

export const findingCloseSchema = z.object({ rowVersion, rationale: text(10, 1000) });
export const findingReopenSchema = z.object({ rowVersion, rationale: text(10, 1000) });

export const findingLinkSchema = z.object({
  targetType: z.enum(enumValues(FindingLinkTarget), { error: "Choose what to link." }),
  reference: z.string({ error: "Enter the identifier of the record to link." }).trim().min(3, "Enter the identifier of the record to link.").max(64),
  rationale: optionalText(1000),
});

export const findingUnlinkSchema = z.object({ linkId: z.string().min(1).max(64), rationale: text(10, 1000) });

export const findingAcceptSchema = z.object({
  rowVersion,
  ownerId: z.string({ error: "Choose the person who owns the finding." }).trim().min(1, "Choose the person who owns the finding.").max(64),
  targetDate: z.preprocess(blank, isoDate.optional()),
  kind: z.preprocess(blank, z.enum(enumValues(FindingKind)).default("FINDING")),
  severity: optionalEnum(FindingSeverity),
  rationale: optionalText(1000),
});
export const findingMergeSchema = z.object({
  rowVersion,
  into: z.string({ error: "Enter the finding to merge into (FND-…)." }).trim().regex(/^FND-\d{4}-\d{4,}$/, "Enter the finding to merge into (FND-…)."),
  rationale: text(10, 1000),
});
export const findingDismissSchema = z.object({ rowVersion, rationale: text(10, 1000) });

// ───────────────────────────── Register ─────────────────────────────

export const FINDING_SORT_FIELDS = ["findingNumber", "title", "severity", "status", "source", "targetDate", "identifiedOn"] as const;

export const FINDING_COLUMNS = [
  { key: "findingNumber", label: "Finding ID", sort: "findingNumber", firstDir: "desc", required: true },
  { key: "title", label: "Title", sort: "title", firstDir: "asc" },
  { key: "severity", label: "Severity", sort: "severity", firstDir: "desc" },
  { key: "status", label: "Status", sort: "status", firstDir: "asc" },
  { key: "kind", label: "Kind" },
  { key: "source", label: "Source", sort: "source", firstDir: "asc" },
  { key: "owner", label: "Owner" },
  { key: "targetDate", label: "Target date", sort: "targetDate", firstDir: "asc" },
  { key: "identifiedOn", label: "Identified", sort: "identifiedOn", firstDir: "desc" },
  { key: "actions", label: "Remediation actions" },
  { key: "risks", label: "Linked risks" },
] as const satisfies readonly RegisterColumn<(typeof FINDING_SORT_FIELDS)[number]>[];

export const findingFilterSchema = z.object({
  q: z.preprocess(blank, z.string().trim().max(200).optional()),
  status: optionalEnum(FindingStatus),
  /** Open and in remediation together: accepted and not closed. */
  notClosed: flag,
  severity: optionalEnum(FindingSeverity),
  source: optionalEnum(FindingSource),
  kind: optionalEnum(FindingKind),
  ownerId: optionalId,
  mine: flag,
  /** Open or in remediation, and past its target date. */
  overdue: flag,
  businessUnitId: optionalId,
  /** Findings an assessment's finding rules generated, by assessment number. */
  assessment: z.preprocess(blank, z.string().regex(/^ASM-\d{4}-\d{4,}$/).optional()),
});
export type FindingFilters = z.infer<typeof findingFilterSchema>;

export const findingListQuerySchema = findingFilterSchema.extend({
  page: z.preprocess(blank, z.coerce.number().int().min(1).max(100000).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(100).default(25)),
  sort: z.preprocess(blank, z.enum(FINDING_SORT_FIELDS).default("findingNumber")),
  dir: z.preprocess(blank, z.enum(["asc", "desc"]).default("desc")),
});

export const REMEDIATION_SORT_FIELDS = ["actionNumber", "title", "status", "currentDueDate", "originalDueDate"] as const;

export const REMEDIATION_COLUMNS = [
  { key: "actionNumber", label: "Action ID", sort: "actionNumber", firstDir: "desc", required: true },
  { key: "title", label: "Action", sort: "title", firstDir: "asc" },
  { key: "parent", label: "For" },
  { key: "status", label: "Status", sort: "status", firstDir: "asc" },
  { key: "owner", label: "Owner" },
  { key: "currentDueDate", label: "Due", sort: "currentDueDate", firstDir: "asc" },
  { key: "originalDueDate", label: "Original due date", sort: "originalDueDate", firstDir: "asc" },
  { key: "estimatedCost", label: "Estimated cost" },
] as const satisfies readonly RegisterColumn<(typeof REMEDIATION_SORT_FIELDS)[number]>[];

export const REMEDIATION_PARENTS = ["FINDING", "EXCEPTION"] as const;

export const remediationFilterSchema = z.object({
  q: z.preprocess(blank, z.string().trim().max(200).optional()),
  status: optionalEnum(RemediationStatus),
  /** Planned, in progress or reported complete: everything not validated or cancelled. */
  unfinished: flag,
  parent: z.preprocess(blank, z.enum(REMEDIATION_PARENTS).optional()),
  ownerId: optionalId,
  mine: flag,
  overdue: flag,
  /** Reported complete and waiting for someone else to validate. */
  awaitingValidation: flag,
});
export type RemediationFilters = z.infer<typeof remediationFilterSchema>;

export const remediationListQuerySchema = remediationFilterSchema.extend({
  page: z.preprocess(blank, z.coerce.number().int().min(1).max(100000).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(100).default(25)),
  sort: z.preprocess(blank, z.enum(REMEDIATION_SORT_FIELDS).default("currentDueDate")),
  dir: z.preprocess(blank, z.enum(["asc", "desc"]).default("asc")),
});
