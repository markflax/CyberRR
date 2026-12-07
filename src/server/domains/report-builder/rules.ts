import { z } from "zod";
import { REPORT_DATASET_KEYS } from "@/server/platform/reporting/datasets/registry";

const sortRuleSchema = z.object({
  column: z.string().trim().min(1).max(64),
  direction: z.enum(["asc", "desc"]),
});

export const reportDefinitionSchema = z.object({
  columns: z.array(z.string().trim().min(1).max(64)).min(1).max(40),
  filters: z.record(z.string(), z.unknown()).default({}),
  groupBy: z.string().trim().min(1).max(64).optional(),
  sort: z.array(sortRuleSchema).max(5).default([]),
});

export type ReportDefinition = z.infer<typeof reportDefinitionSchema>;

export const createReportTemplateSchema = z.object({
  name: z.string().trim().min(1, "Enter a name.").max(200),
  description: z.string().max(2000).default(""),
  datasetKey: z.enum(REPORT_DATASET_KEYS as [string, ...string[]]),
  definition: reportDefinitionSchema,
});

export const updateReportTemplateSchema = createReportTemplateSchema.extend({
  rowVersion: z.coerce.number({ error: "Reload the page and try again." }).int().min(1),
});

export const createReportScheduleSchema = z.object({
  title: z.string().trim().min(1, "Enter a title.").max(200),
  templateId: z.string().trim().min(1).max(64),
  frequency: z.enum(["DAILY", "WEEKLY", "MONTHLY"]),
  firstRunOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  recipientIds: z.array(z.string().trim().min(1).max(64)).min(1, "Choose at least one recipient."),
  enabled: z.boolean().default(true),
});

export const updateReportScheduleSchema = createReportScheduleSchema.extend({
  rowVersion: z.coerce.number({ error: "Reload the page and try again." }).int().min(1),
});

export const createDistributionListSchema = z.object({
  name: z.string().trim().min(1, "Enter a name.").max(200),
  memberIds: z.array(z.string().trim().min(1).max(64)).min(1, "Choose at least one member."),
});

export const exportReportSchema = z.object({
  templateId: z.string().trim().min(1).max(64).optional(),
  datasetKey: z.enum(REPORT_DATASET_KEYS as [string, ...string[]]).optional(),
  definition: reportDefinitionSchema.optional(),
  format: z.enum(["csv", "xlsx", "html"]),
}).refine((v) => v.templateId != null || (v.datasetKey != null && v.definition != null), {
  message: "Provide a saved template or a dataset with a definition.",
});

export function advanceScheduleDate(frequency: "DAILY" | "WEEKLY" | "MONTHLY", from: Date): Date {
  const next = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  if (frequency === "DAILY") next.setUTCDate(next.getUTCDate() + 1);
  else if (frequency === "WEEKLY") next.setUTCDate(next.getUTCDate() + 7);
  else next.setUTCMonth(next.getUTCMonth() + 1);
  return next;
}