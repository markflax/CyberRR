import { z } from "zod";
import { Classification, PolicyDocumentType, RoleKey } from "@/generated/prisma/enums";
import type { RegisterColumn } from "@/lib/register";
import { isoDate, optionalId, optionalText, patchDate, patchText, text } from "@/server/validation";
import { POLICY_APPROVER_ROLES } from "./workflow";

const enumValues = <T extends Record<string, string>>(e: T) => Object.values(e) as [T[keyof T], ...T[keyof T][]];
const blank = (v: unknown) => (v === "" || v == null ? undefined : v);
const rowVersion = z.coerce.number().int().min(0);
const id = z.string({ error: "Select a value." }).trim().min(1, "Select a value.").max(64);
const ids = z.preprocess((v) => (v === undefined ? undefined : Array.isArray(v) ? v.filter((x) => x !== "") : [v].filter((x) => x !== "")), z.array(id).max(50).optional());

export const policyNumberSchema = z.string().regex(/^POL-\d{4}-\d{4,}$/);

export const POLICY_BODY_MAX = 100_000;

export const createPolicySchema = z.object({
  title: text(3, 200),
  documentType: z.enum(enumValues(PolicyDocumentType), { error: "Select a document type." }),
  ownerId: id,
  classification: z.preprocess(blank, z.enum(enumValues(Classification)).default("INTERNAL")),
  body: optionalText(POLICY_BODY_MAX),
  audience: optionalText(500),
});
export type CreatePolicyInput = z.infer<typeof createPolicySchema>;

export const documentPatchSchema = z.object({
  rowVersion,
  title: text(3, 200).optional(),
  documentType: z.enum(enumValues(PolicyDocumentType)).optional(),
  ownerId: id.optional(),
  classification: z.enum(enumValues(Classification)).optional(),
});

/** A change to the open draft. Undefined leaves a field as it is; blank clears it. */
export const draftSchema = z.object({
  rowVersion,
  body: patchText(POLICY_BODY_MAX),
  changeSummary: patchText(2000),
  effectiveDate: patchDate,
  reviewDate: patchDate,
  approvalAuthority: z.preprocess((v) => (v === "" ? null : v), z.enum(POLICY_APPROVER_ROLES).nullable().optional()),
  audience: patchText(500),
  businessUnitIds: ids,
  regionIds: ids,
});
export type DraftInput = z.infer<typeof draftSchema>;

export const versionActionSchema = z.object({ rowVersion });

export const withdrawSchema = z.object({ rowVersion, reason: text(10, 1000) });

export const stepDecisionSchema = z.object({
  stepId: id,
  recordVersionId: id,
  contentSha256: z.string().regex(/^[0-9a-f]{64}$/, "Reload the page and review the current version."),
  decision: z.enum(["APPROVE", "RETURN"], { error: "Choose approve or return." }),
  rationale: text(10, 4000),
});

export const controlLinkSchema = z.object({ controlId: id });

// ───────────────────────────── Library register ─────────────────────────────

export const POLICY_STATE_FILTERS = ["PUBLISHED", "NOT_PUBLISHED", "IN_REVIEW", "REVIEW_OVERDUE"] as const;
export const POLICY_SORT_FIELDS = ["policyNumber", "title", "updatedAt"] as const;

export const POLICY_COLUMNS = [
  { key: "policyNumber", label: "Policy ID", sort: "policyNumber", firstDir: "asc", required: true },
  { key: "title", label: "Title", sort: "title", firstDir: "asc" },
  { key: "documentType", label: "Type" },
  { key: "owner", label: "Owner" },
  { key: "classification", label: "Classification" },
  { key: "published", label: "In force" },
  { key: "reviewDate", label: "Next review" },
  { key: "open", label: "Open version" },
  { key: "updatedAt", label: "Updated", sort: "updatedAt", firstDir: "desc" },
] as const satisfies readonly RegisterColumn<(typeof POLICY_SORT_FIELDS)[number]>[];

export const policyFilterSchema = z.object({
  q: z.preprocess(blank, z.string().trim().max(200).optional()),
  documentType: z.preprocess(blank, z.enum(enumValues(PolicyDocumentType)).optional()),
  classification: z.preprocess(blank, z.enum(enumValues(Classification)).optional()),
  ownerId: optionalId,
  state: z.preprocess(blank, z.enum(POLICY_STATE_FILTERS).optional()),
});
export type PolicyFilters = z.infer<typeof policyFilterSchema>;

export const policyListQuerySchema = policyFilterSchema.extend({
  page: z.preprocess(blank, z.coerce.number().int().min(1).max(100000).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(100).default(25)),
  sort: z.preprocess(blank, z.enum(POLICY_SORT_FIELDS).default("policyNumber")),
  dir: z.preprocess(blank, z.enum(["asc", "desc"]).default("asc")),
});

const roleList = z.preprocess(
  (v) => (v === undefined || v === "" ? [] : Array.isArray(v) ? v.filter((x) => x !== "") : [v]),
  z.array(z.enum(enumValues(RoleKey))).max(30),
);

export const launchCampaignSchema = z.object({
  audienceRoles: roleList,
  dueOn: isoDate,
  message: optionalText(2000),
});

export const closeCampaignSchema = z.object({
  campaignId: id,
  rowVersion,
  reason: text(10, 2000),
});

export const acknowledgeSchema = z.object({ acknowledgementId: id });
