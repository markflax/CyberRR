import { z } from "zod";
import { ControlAutomation, ControlDomain, ControlFrequency, ControlImplementationStatus, ControlMaturity, ControlNature, ControlScopeType, ControlType } from "@/generated/prisma/enums";
import type { RegisterColumn } from "@/lib/register";
import { optionalId, optionalText, text } from "@/server/validation";

const blank = (v: unknown) => (v === "" || v == null ? undefined : v);
const enumValues = <T extends Record<string, string>>(e: T) => Object.values(e) as [T[keyof T], ...T[keyof T][]];
const optionalEnum = <T extends Record<string, string>>(e: T) => z.preprocess(blank, z.enum(enumValues(e)).optional());
const rowVersion = z.coerce.number({ error: "Reload the page and try again." }).int().min(1);

/** "Not recorded" is a filter value of its own: a missing value is never treated as a "no". */
export const NOT_RECORDED = "NOT_RECORDED";
const withNotRecorded = <T extends Record<string, string>>(e: T) => [...enumValues(e), NOT_RECORDED] as const;

/**
 * Every field a control holder may set on create and edit. The key control and SOX designations
 * are not here: they are set only through `designationSchema`, by holders of `control.classify`.
 */
export const controlInputSchema = z.object({
  name: text(3, 200),
  description: optionalText(4000),
  objective: optionalText(2000),
  nature: z.enum(enumValues(ControlNature), { error: "Choose whether the control prevents, detects or corrects." }),
  automation: z.preprocess(blank, z.enum(enumValues(ControlAutomation)).default("MANUAL")),
  implementationStatus: z.preprocess(blank, z.enum(enumValues(ControlImplementationStatus)).default("IMPLEMENTED")),
  ownerId: optionalId,
  domain: optionalEnum(ControlDomain),
  category: optionalText(100),
  controlType: optionalEnum(ControlType),
  operatorId: optionalId,
  businessOwnerId: optionalId,
  frequency: optionalEnum(ControlFrequency),
  testingFrequency: optionalEnum(ControlFrequency),
  implementationDescription: optionalText(4000),
  maturity: optionalEnum(ControlMaturity),
  evidenceRequirements: optionalText(2000),
});
export type ControlInput = z.infer<typeof controlInputSchema>;

export const controlUpdateSchema = controlInputSchema.extend({ rowVersion });

/** Fields that only the designation action sets. A create or edit that sends them is refused. */
export const DESIGNATION_FIELDS = ["keyControl", "soxRelevant"] as const;

export const DESIGNATION_VALUES = ["YES", "NO", NOT_RECORDED] as const;
export type DesignationValue = (typeof DESIGNATION_VALUES)[number];

export const designationSchema = z.object({
  keyControl: z.enum(DESIGNATION_VALUES, { error: "Choose yes, no or not recorded." }),
  soxRelevant: z.enum(DESIGNATION_VALUES, { error: "Choose yes, no or not recorded." }),
  rationale: text(10, 1000),
  rowVersion,
});

export const applicabilitySchema = z.object({
  scopeType: z.enum(enumValues(ControlScopeType), { error: "Choose what the control applies to." }),
  targetId: z.string({ error: "Choose a record." }).min(1, "Choose a record.").max(64),
});

export const compensationSchema = z.object({
  compensatingControlId: z.string({ error: "Choose a control." }).min(1, "Choose a control.").max(64),
  rationale: text(10, 1000),
});

export const removeCompensationSchema = z.object({ compensationId: z.string().min(1).max(64) });
export const removeApplicabilitySchema = z.object({ applicabilityId: z.string().min(1).max(64) });

/** At most this many controls are reassigned in one bulk action. */
export const MAX_BULK_CONTROLS = 100;

/** A selected register row: the control id and the row version the person saw. */
const selection = z.string().regex(/^[A-Za-z0-9_-]{1,64}:\d{1,9}$/, "Reload the register and select the controls again.");

export const bulkReassignSchema = z.object({
  selected: z
    .array(selection, { error: "Select at least one control." })
    .min(1, "Select at least one control.")
    .max(MAX_BULK_CONTROLS, `Select at most ${MAX_BULK_CONTROLS} controls at a time.`),
  ownerId: z.string({ error: "Choose the new owner." }).min(1, "Choose the new owner.").max(64),
  reason: text(10, 1000),
});

// ───────────────────────────── Register ─────────────────────────────

export const CONTROL_SORT_FIELDS = ["controlCode", "name", "domain", "nature", "implementationStatus", "frequency", "createdAt"] as const;

export const CONTROL_COLUMNS = [
  { key: "controlCode", label: "Control ID", sort: "controlCode", firstDir: "asc", required: true },
  { key: "name", label: "Name", sort: "name", firstDir: "asc" },
  { key: "domain", label: "Domain", sort: "domain", firstDir: "asc" },
  { key: "nature", label: "Nature", sort: "nature", firstDir: "asc" },
  { key: "automation", label: "Automation" },
  { key: "implementationStatus", label: "Implementation", sort: "implementationStatus", firstDir: "asc" },
  { key: "owner", label: "Owner" },
  { key: "operator", label: "Operator" },
  { key: "keyControl", label: "Key control" },
  { key: "soxRelevant", label: "SOX relevant" },
  { key: "frequency", label: "Frequency", sort: "frequency", firstDir: "asc" },
  { key: "risks", label: "Linked risks" },
] as const satisfies readonly RegisterColumn<(typeof CONTROL_SORT_FIELDS)[number]>[];

export const DOMAIN_FILTERS = withNotRecorded(ControlDomain);
export const CONTROL_TYPE_FILTERS = withNotRecorded(ControlType);
export const FREQUENCY_FILTERS = withNotRecorded(ControlFrequency);

export const controlFilterSchema = z.object({
  q: z.preprocess(blank, z.string().trim().max(200).optional()),
  domain: z.preprocess(blank, z.enum(DOMAIN_FILTERS).optional()),
  controlType: z.preprocess(blank, z.enum(CONTROL_TYPE_FILTERS).optional()),
  nature: optionalEnum(ControlNature),
  automation: optionalEnum(ControlAutomation),
  implementationStatus: optionalEnum(ControlImplementationStatus),
  frequency: z.preprocess(blank, z.enum(FREQUENCY_FILTERS).optional()),
  keyControl: z.preprocess(blank, z.enum(DESIGNATION_VALUES).optional()),
  soxRelevant: z.preprocess(blank, z.enum(DESIGNATION_VALUES).optional()),
  ownerId: optionalId,
  businessUnitId: optionalId,
  legalEntityId: optionalId,
  regionId: optionalId,
});
export type ControlFilters = z.infer<typeof controlFilterSchema>;

export const controlListQuerySchema = controlFilterSchema.extend({
  page: z.preprocess(blank, z.coerce.number().int().min(1).max(100000).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(100).default(25)),
  sort: z.preprocess(blank, z.enum(CONTROL_SORT_FIELDS).default("controlCode")),
  dir: z.preprocess(blank, z.enum(["asc", "desc"]).default("asc")),
});

/** The audit record types of the Policy and Control Mapping blade's change history. Later Blade 3 modules add theirs. */
export const CHANGE_HISTORY_RECORD_TYPES = [
  "Control",
  "ControlLibrary",
  "PolicyDocument",
  "PolicyVersion",
  "PolicyLibrary",
  "Evidence",
  "EvidenceLibrary",
  "Framework",
  "ControlRequirementMapping",
  "FrameworkMapping",
  "ObligationDetail",
  "ControlTest",
  "ControlTestRegister",
  "StatementOfApplicability",
] as const;
