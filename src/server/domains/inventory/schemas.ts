import { z } from "zod";
import { AssetKind, Classification, InventoryStatus, ProcessCriticality } from "@/generated/prisma/enums";
import type { RegisterColumn } from "@/lib/register";
import { optionalId, optionalText, text } from "@/server/validation";

const blank = (v: unknown) => (v === "" || v == null ? undefined : v);
const enumValues = <T extends Record<string, string>>(e: T) => Object.values(e) as [T[keyof T], ...T[keyof T][]];
const optionalEnum = <T extends Record<string, string>>(e: T) => z.preprocess(blank, z.enum(enumValues(e)).optional());
const checkbox = z.preprocess((v) => v === true || v === "on" || v === "true" || v === "1", z.boolean());
const flag = z.preprocess((v) => (v === "1" || v === "true" || v === true ? true : undefined), z.literal(true).optional());
const rowVersion = z.coerce.number({ error: "Reload the page and try again." }).int().min(1);

/** Stated recovery objective in minutes: blank means not recorded. At most one year. */
const minutes = z.preprocess(
  blank,
  z.coerce.number({ error: "Enter a whole number of minutes." }).int("Enter a whole number of minutes.").min(0, "Cannot be negative.").max(525_600, "At most one year (525,600 minutes).").optional(),
);

const scopeFields = {
  businessUnitId: optionalId,
  legalEntityId: optionalId,
  regionId: optionalId,
};

export const assetInputSchema = z.object({
  name: text(2, 200),
  description: optionalText(4000),
  kind: z.enum(enumValues(AssetKind), { error: "Choose what kind of asset this is." }),
  crownJewel: checkbox,
  dataClassification: optionalEnum(Classification),
  classification: z.preprocess(blank, z.enum(enumValues(Classification)).default("INTERNAL")),
  businessOwnerId: optionalId,
  technicalOwnerId: optionalId,
  ...scopeFields,
});
export type AssetInput = z.infer<typeof assetInputSchema>;

export const assetUpdateSchema = assetInputSchema.extend({ rowVersion });
export type AssetUpdateInput = z.infer<typeof assetUpdateSchema>;

export const processInputSchema = z.object({
  name: text(2, 200),
  description: optionalText(4000),
  criticality: optionalEnum(ProcessCriticality),
  rtoMinutes: minutes,
  rpoMinutes: minutes,
  crownJewel: checkbox,
  dataClassification: optionalEnum(Classification),
  classification: z.preprocess(blank, z.enum(enumValues(Classification)).default("INTERNAL")),
  ownerId: optionalId,
  ...scopeFields,
});
export type ProcessInput = z.infer<typeof processInputSchema>;

export const processUpdateSchema = processInputSchema.extend({ rowVersion });
export type ProcessUpdateInput = z.infer<typeof processUpdateSchema>;

/** Retiring and reactivating say why, and name the version the decision was made on. */
export const retirementSchema = z.object({ rationale: text(10, 1000), rowVersion });

export const linkSchema = z.object({ targetId: z.string().min(1, "Choose a record.").max(64) });

// ───────────────────────────── Registers ─────────────────────────────

/** "Not recorded" is a filter value of its own: a missing value is never treated as the lowest one. */
export const DATA_CLASSIFICATION_FILTERS = [...Object.values(Classification), "NOT_RECORDED"] as const;
export const CRITICALITY_FILTERS = [...Object.values(ProcessCriticality), "NOT_RECORDED"] as const;

export const ASSET_SORT_FIELDS = ["assetNumber", "name", "kind", "status", "dataClassification", "updatedAt"] as const;

export const ASSET_COLUMNS = [
  { key: "assetNumber", label: "Asset ID", sort: "assetNumber", firstDir: "asc", required: true },
  { key: "name", label: "Name", sort: "name", firstDir: "asc" },
  { key: "kind", label: "Kind", sort: "kind", firstDir: "asc" },
  { key: "crownJewel", label: "Crown jewel" },
  { key: "dataClassification", label: "Data classification", sort: "dataClassification" },
  { key: "businessOwner", label: "Business owner" },
  { key: "technicalOwner", label: "Technical owner" },
  { key: "businessUnit", label: "Business unit" },
  { key: "status", label: "Status", sort: "status", firstDir: "asc" },
  { key: "source", label: "Source" },
] as const satisfies readonly RegisterColumn<(typeof ASSET_SORT_FIELDS)[number]>[];

export const assetFilterSchema = z.object({
  q: z.preprocess(blank, z.string().trim().max(200).optional()),
  kind: optionalEnum(AssetKind),
  status: optionalEnum(InventoryStatus),
  dataClassification: z.preprocess(blank, z.enum(DATA_CLASSIFICATION_FILTERS).optional()),
  businessUnitId: optionalId,
  regionId: optionalId,
  ownerId: optionalId,
  crownJewel: flag,
});
export type AssetFilters = z.infer<typeof assetFilterSchema>;

export const assetListQuerySchema = assetFilterSchema.extend({
  page: z.preprocess(blank, z.coerce.number().int().min(1).max(100000).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(100).default(25)),
  sort: z.preprocess(blank, z.enum(ASSET_SORT_FIELDS).default("assetNumber")),
  dir: z.preprocess(blank, z.enum(["asc", "desc"]).default("asc")),
});

export const PROCESS_SORT_FIELDS = ["processNumber", "name", "criticality", "rtoMinutes", "rpoMinutes", "status", "updatedAt"] as const;

export const PROCESS_COLUMNS = [
  { key: "processNumber", label: "Process ID", sort: "processNumber", firstDir: "asc", required: true },
  { key: "name", label: "Name", sort: "name", firstDir: "asc" },
  { key: "criticality", label: "Criticality", sort: "criticality", firstDir: "desc" },
  { key: "rto", label: "Stated RTO", sort: "rtoMinutes", firstDir: "asc" },
  { key: "rpo", label: "Stated RPO", sort: "rpoMinutes", firstDir: "asc" },
  { key: "crownJewel", label: "Crown jewel" },
  { key: "owner", label: "Owner" },
  { key: "businessUnit", label: "Business unit" },
  { key: "assets", label: "Assets" },
  { key: "status", label: "Status", sort: "status", firstDir: "asc" },
] as const satisfies readonly RegisterColumn<(typeof PROCESS_SORT_FIELDS)[number]>[];

export const processFilterSchema = z.object({
  q: z.preprocess(blank, z.string().trim().max(200).optional()),
  criticality: z.preprocess(blank, z.enum(CRITICALITY_FILTERS).optional()),
  status: optionalEnum(InventoryStatus),
  businessUnitId: optionalId,
  regionId: optionalId,
  ownerId: optionalId,
  crownJewel: flag,
});
export type ProcessFilters = z.infer<typeof processFilterSchema>;

export const processListQuerySchema = processFilterSchema.extend({
  page: z.preprocess(blank, z.coerce.number().int().min(1).max(100000).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(100).default(25)),
  sort: z.preprocess(blank, z.enum(PROCESS_SORT_FIELDS).default("processNumber")),
  dir: z.preprocess(blank, z.enum(["asc", "desc"]).default("asc")),
});
