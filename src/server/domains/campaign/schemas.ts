import { z } from "zod";
import { AssessmentCampaignTargetKind, AssessmentScheduleFrequency } from "@/generated/prisma/enums";
import { isoDate, optionalText, text } from "@/server/validation";

const blank = (v: unknown) => (v === "" || v == null ? undefined : v);
const enumValues = <T extends Record<string, string>>(e: T) => Object.values(e) as [T[keyof T], ...T[keyof T][]];
const rowVersion = z.coerce.number({ error: "Reload the page and try again." }).int().min(1);

const targetKind = z.enum(enumValues(AssessmentCampaignTargetKind));
const target = z.object({ targetKind, targetId: z.string().min(1).max(64) });

export const campaignCreateSchema = z.object({
  title: text(3, 200),
  templateId: z.string().min(1).max(64),
  message: optionalText(2000),
  assessmentDueOn: z.preprocess(blank, isoDate.optional()),
  reassessmentMonths: z.preprocess(blank, z.coerce.number().int().min(1).max(120).optional()),
});

export const campaignTargetsSchema = z.object({
  rowVersion,
  targets: z.array(target).min(1, "Add at least one business unit, asset or process.").max(500),
});

export const campaignLaunchSchema = z.object({
  rowVersion,
  templatePublicationId: z.string().min(1).max(64),
  assessmentDueOn: isoDate,
  reassessmentMonths: z.preprocess(blank, z.coerce.number().int().min(1).max(120).optional()),
});

export const campaignCloseSchema = z.object({
  rowVersion,
  campaignId: z.string().min(1).max(64),
  reason: text(10, 2000),
});

export const scheduleCreateSchema = z.object({
  title: text(3, 200),
  templateId: z.string().min(1).max(64),
  frequency: z.enum(enumValues(AssessmentScheduleFrequency)),
  firstRunOn: isoDate,
  assessmentDueDays: z.preprocess(blank, z.coerce.number().int().min(1).max(730).default(30)),
  reassessmentMonths: z.preprocess(blank, z.coerce.number().int().min(1).max(120).optional()),
  targets: z.array(target).min(1).max(500),
});

export const scheduleUpdateSchema = z.object({
  rowVersion,
  title: text(3, 200).optional(),
  enabled: z.preprocess((v) => (v === "1" || v === true ? true : v === "0" || v === false ? false : undefined), z.boolean().optional()),
  assessmentDueDays: z.preprocess(blank, z.coerce.number().int().min(1).max(730).optional()),
  reassessmentMonths: z.preprocess(blank, z.coerce.number().int().min(1).max(120).nullable().optional()),
  targets: z.array(target).min(1).max(500).optional(),
});