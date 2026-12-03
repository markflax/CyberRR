import { z } from "zod";
import {
  AppetiteStatus,
  Classification,
  LifecycleStatus,
  RiskAssessmentState,
  RiskRating,
  TreatmentStrategy,
} from "@/generated/prisma/enums";
import type { RegisterColumn } from "@/lib/register";
import { isoDate, optionalId, optionalText, text } from "@/server/validation";

const enumValues = <T extends Record<string, string>>(e: T) => Object.values(e) as [T[keyof T], ...T[keyof T][]];

export const riskInputSchema = z.object({
  title: text(5, 200),
  executiveSummary: optionalText(2000),
  description: optionalText(8000),
  threatOrCondition: text(3, 500),
  riskEvent: text(3, 500),
  affectedAssetOrProcess: text(3, 500),
  businessConsequence: text(3, 500),
  categoryId: z.string({ error: "Select a category." }).min(1, "Select a category."),
  riskSource: optionalText(300),
  threatSource: optionalText(300),
  vulnerability: optionalText(2000),
  rootCause: optionalText(2000),
  dateIdentified: isoDate,
  classification: z.enum(enumValues(Classification)).default("INTERNAL"),
  legalEntityId: optionalId,
  regionId: optionalId,
  businessUnitId: optionalId,
  ownerId: optionalId,
  executiveSponsorId: optionalId,
  securityRiskManagerId: optionalId,
});
export type RiskInput = z.infer<typeof riskInputSchema>;

export const riskUpdateSchema = riskInputSchema.omit({ ownerId: true }).extend({
  rowVersion: z.coerce.number().int().positive(),
});
export type RiskUpdateInput = z.infer<typeof riskUpdateSchema>;

export const assignOwnerSchema = z.object({
  ownerId: z.string({ error: "Select an owner." }).min(1, "Select an owner."),
  rationale: optionalText(1000),
});

/** Closing and reopening are governance decisions and always carry a written reason. */
export const lifecycleDecisionSchema = z.object({ rationale: text(20, 2000) });

const blank = (v: unknown) => (v === "" || v == null ? undefined : v);
const optionalEnum = <T extends Record<string, string>>(e: T) => z.preprocess(blank, z.enum(enumValues(e)).optional());
const flag = z.preprocess((v) => (v === "1" || v === "true" || v === true ? true : undefined), z.literal(true).optional());
const optionalLevel = z.preprocess(blank, z.coerce.number().int().min(1).max(10).optional());

export const RATING_FILTERS = [...Object.values(RiskRating), "UNASSESSED"] as const;

export const SORT_FIELDS = [
  "riskNumber",
  "title",
  "residualScore",
  "inherentScore",
  "targetScore",
  "lifecycleStatus",
  "nextReviewDate",
  "createdAt",
  "updatedAt",
] as const;

/** The register's columns in display order. The risk ID is always shown; the rest can be chosen per view. */
export const RISK_COLUMNS = [
  { key: "riskNumber", label: "Risk ID", sort: "riskNumber", firstDir: "asc", required: true },
  { key: "title", label: "Title", sort: "title", firstDir: "asc" },
  { key: "category", label: "Category" },
  { key: "owner", label: "Owner" },
  { key: "inherent", label: "Inherent", sort: "inherentScore" },
  { key: "residual", label: "Residual", sort: "residualScore" },
  { key: "target", label: "Target", sort: "targetScore" },
  { key: "appetite", label: "Appetite" },
  { key: "lifecycle", label: "Lifecycle", sort: "lifecycleStatus" },
  { key: "nextReview", label: "Next review", sort: "nextReviewDate" },
] as const satisfies readonly RegisterColumn<(typeof SORT_FIELDS)[number]>[];

/** Register filters. Shared by the list, the CSV export, the API and every dashboard drill-down. */
export const riskFilterSchema = z.object({
  q: z.preprocess(blank, z.string().trim().max(200).optional()),
  categoryId: optionalId,
  ownerId: optionalId,
  businessUnitId: optionalId,
  legalEntityId: optionalId,
  regionId: optionalId,
  lifecycleStatus: optionalEnum(LifecycleStatus),
  assessmentState: optionalEnum(RiskAssessmentState),
  appetiteStatus: optionalEnum(AppetiteStatus),
  treatmentStrategy: optionalEnum(TreatmentStrategy),
  residualRating: z.preprocess(blank, z.enum(RATING_FILTERS).optional()),
  inherentRating: optionalEnum(RiskRating),
  targetRating: optionalEnum(RiskRating),
  /** Heat map cell: stage plus likelihood and impact. */
  stage: z.preprocess(blank, z.enum(["inherent", "residual", "target"]).optional()),
  likelihood: optionalLevel,
  impact: optionalLevel,
  noOwner: flag,
  reviewOverdue: flag,
  treatmentOverdue: flag,
  treatmentAwaitingValidation: flag,
  breachWithoutTreatment: flag,
  identifiedWithinDays: z.preprocess(blank, z.coerce.number().int().min(1).max(3650).optional()),
  archived: flag,
});
export type RiskFilters = z.infer<typeof riskFilterSchema>;

export const riskListQuerySchema = riskFilterSchema.extend({
  page: z.preprocess(blank, z.coerce.number().int().min(1).max(100000).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(100).default(25)),
  sort: z.preprocess(blank, z.enum(SORT_FIELDS).default("residualScore")),
  dir: z.preprocess(blank, z.enum(["asc", "desc"]).default("desc")),
});
export type RiskListQuery = z.infer<typeof riskListQuerySchema>;

/** The standardized risk statement. Single source so the wording is identical everywhere. */
export function buildRiskStatement(parts: {
  threatOrCondition: string;
  riskEvent: string;
  affectedAssetOrProcess: string;
  businessConsequence: string;
}): string {
  const clean = (s: string) => s.trim().replace(/[.\s]+$/, "");
  return (
    `Due to ${clean(parts.threatOrCondition)}, there is a risk that ${clean(parts.riskEvent)} may occur, ` +
    `affecting ${clean(parts.affectedAssetOrProcess)}, resulting in ${clean(parts.businessConsequence)}.`
  );
}
