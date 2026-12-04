import { z } from "zod";
import { Classification, VendorCategory, VendorLifecycleStatus, VendorTier, VendorTierFactorLevel } from "@/generated/prisma/enums";
import type { RegisterColumn } from "@/lib/register";
import { optionalId, optionalText, text } from "@/server/validation";

const blank = (v: unknown) => (v === "" || v == null ? undefined : v);
const enumValues = <T extends Record<string, string>>(e: T) => Object.values(e) as [T[keyof T], ...T[keyof T][]];
const optionalEnum = <T extends Record<string, string>>(e: T) => z.preprocess(blank, z.enum(enumValues(e)).optional());
const rowVersion = z.coerce.number({ error: "Reload the page and try again." }).int().min(1);

export const VENDOR_SORT_FIELDS = ["vendorNumber", "legalName", "lifecycleStatus", "category", "updatedAt"] as const;

export const VENDOR_COLUMNS = [
  { key: "vendorNumber", label: "Vendor ID", sort: "vendorNumber", firstDir: "asc", required: true },
  { key: "legalName", label: "Legal name", sort: "legalName", firstDir: "asc" },
  { key: "lifecycleStatus", label: "Status", sort: "lifecycleStatus", firstDir: "asc" },
  { key: "category", label: "Category", sort: "category", firstDir: "asc" },
  { key: "confirmedTier", label: "Tier" },
  { key: "recommendedTier", label: "Recommended tier" },
  { key: "businessOwner", label: "Business owner" },
  { key: "relationshipManager", label: "Relationship manager" },
  { key: "vendorCriticality", label: "Criticality" },
  { key: "dataClassification", label: "Data classification" },
  { key: "assessmentStatus", label: "Assessment status" },
  { key: "updatedAt", label: "Updated", sort: "updatedAt", firstDir: "desc" },
] as const satisfies readonly RegisterColumn<(typeof VENDOR_SORT_FIELDS)[number]>[];

export const vendorFilterSchema = z.object({
  q: z.preprocess(blank, z.string().trim().max(200).optional()),
  lifecycleStatus: optionalEnum(VendorLifecycleStatus),
  category: optionalEnum(VendorCategory),
  tier: optionalEnum(VendorTier),
  businessUnitId: optionalId,
  ownerId: optionalId,
});
export type VendorFilters = z.infer<typeof vendorFilterSchema>;

export const vendorListQuerySchema = vendorFilterSchema.extend({
  page: z.preprocess(blank, z.coerce.number().int().min(1).max(100000).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(100).default(25)),
  sort: z.preprocess(blank, z.enum(VENDOR_SORT_FIELDS).default("vendorNumber")),
  dir: z.preprocess(blank, z.enum(["asc", "desc"]).default("asc")),
});

const ownerIds = {
  businessOwnerId: optionalId,
  relationshipManagerId: optionalId,
  procurementOwnerId: optionalId,
  securityOwnerId: optionalId,
  legalOwnerId: optionalId,
};

export const vendorInputSchema = z.object({
  legalName: text(2, 200),
  tradingName: optionalText(200),
  parentVendorId: optionalId,
  website: optionalText(500),
  headquarters: optionalText(500),
  geographicLocations: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
  category: optionalEnum(VendorCategory),
  classification: z.preprocess(blank, z.enum(enumValues(Classification)).default("INTERNAL")),
  contractSummary: optionalText(4000),
  businessUnitIds: z.array(z.string().cuid()).max(25).optional(),
  processesPersonalInfo: z.preprocess((v) => v === true || v === "on" || v === "true", z.boolean().optional()),
  privilegedAccess: z.preprocess((v) => v === true || v === "on" || v === "true", z.boolean().optional()),
  networkConnectivity: z.preprocess((v) => v === true || v === "on" || v === "true", z.boolean().optional()),
  productionAccess: z.preprocess((v) => v === true || v === "on" || v === "true", z.boolean().optional()),
  usesSubprocessors: z.preprocess((v) => v === true || v === "on" || v === "true", z.boolean().optional()),
  ...ownerIds,
});

export const vendorUpdateSchema = vendorInputSchema.extend({ rowVersion });
export type VendorInput = z.infer<typeof vendorInputSchema>;

export const vendorRetirementSchema = z.object({
  rowVersion,
  reason: text(10, 2000),
});

const tierFactorLevel = z.enum(enumValues(VendorTierFactorLevel));

export const tierFactorsSchema = z.object({
  rowVersion,
  businessCriticality: tierFactorLevel,
  dataSensitivity: tierFactorLevel,
  dataVolume: tierFactorLevel,
  privilegedAccessFactor: tierFactorLevel,
  operationalDependency: tierFactorLevel,
  financialExposure: tierFactorLevel,
  regulatoryExposure: tierFactorLevel,
  geographicRisk: tierFactorLevel,
  supplyChainConcentration: tierFactorLevel,
  alternativeProviders: tierFactorLevel,
  recoveryCapabilities: tierFactorLevel,
});

export const tierConfirmSchema = z.object({
  rowVersion,
  acceptRecommended: z.literal(true),
});

export const tierOverrideSchema = z.object({
  rowVersion,
  overrideTier: z.enum(enumValues(VendorTier)),
  justification: text(20, 2000),
});

export const vendorServiceInputSchema = z.object({
  name: text(2, 200),
  description: optionalText(2000),
});

export const vendorContactInputSchema = z.object({
  name: text(2, 200),
  email: z.preprocess(blank, z.string().trim().email().max(320).optional()),
  phone: optionalText(80),
  role: optionalText(120),
  isPrimary: z.preprocess((v) => v === true || v === "on" || v === "true", z.boolean().optional()),
});