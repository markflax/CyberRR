import { z } from "zod";
import { Classification, EvidenceCollectionMethod, EvidenceReviewStatus, EvidenceSubjectType, EvidenceType } from "@/generated/prisma/enums";
import type { RegisterColumn } from "@/lib/register";
import { isoDate, optionalId, optionalText, patchDate, patchId, patchText, text } from "@/server/validation";
import { MAX_LABELS, MAX_NOTE_CHARS } from "./rules";

const enumValues = <T extends Record<string, string>>(e: T) => Object.values(e) as [T[keyof T], ...T[keyof T][]];
const blank = (v: unknown) => (v === "" || v == null ? undefined : v);
const flag = z.preprocess((v) => (v === "true" || v === "on" || v === true ? true : v === "false" || v === false ? false : v), z.boolean());
const rowVersion = z.coerce.number().int().positive();

const labels = z.preprocess(
  (v) => (typeof v === "string" ? v.split(",").map((x) => x.trim()).filter(Boolean) : v),
  z.array(z.string().trim().min(1).max(40, "Keep each label under 40 characters.")).max(MAX_LABELS, `Use at most ${MAX_LABELS} labels.`).default([]),
);

/** An http or https address without credentials. */
export const externalUrl = z
  .string({ error: "Enter an address." })
  .trim()
  .max(2000, "Keep the address under 2000 characters.")
  .superRefine((value, ctx) => {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      ctx.addIssue({ code: "custom", message: "Enter a full address starting with https://." });
      return;
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") ctx.addIssue({ code: "custom", message: "Only http and https addresses are accepted." });
    else if (url.username || url.password) ctx.addIssue({ code: "custom", message: "Do not put a user name or password in the address." });
    else if (/\s/.test(value)) ctx.addIssue({ code: "custom", message: "The address cannot contain spaces." });
  });

const optionalEnum = <T extends Record<string, string>>(e: T) => z.preprocess(blank, z.enum(enumValues(e)).optional());
const patchEnum = <T extends Record<string, string>>(e: T) => z.preprocess((v) => (v === "" ? null : v), z.enum(enumValues(e)).nullable().optional());

/** Catalog fields on a new document. All optional; what is not given is shown as not recorded. */
const catalog = {
  evidenceType: optionalEnum(EvidenceType),
  sourceSystem: optionalText(200),
  collectionMethod: optionalEnum(EvidenceCollectionMethod),
  collectedAt: z.preprocess(blank, isoDate.optional()),
  ownerId: optionalId,
  reportingPeriodStart: z.preprocess(blank, isoDate.optional()),
  reportingPeriodEnd: z.preprocess(blank, isoDate.optional()),
  expiresOn: z.preprocess(blank, isoDate.optional()),
};

const meta = {
  ...catalog,
  /** What the document is for on the record; the module that owns the record validates it. */
  role: z.string({ error: "Select a document type." }).trim().min(1, "Select a document type.").max(60),
  title: text(3, 200),
  description: optionalText(2000),
  labels,
  classification: z.preprocess(blank, z.enum(enumValues(Classification)).optional()),
  required: z.preprocess(blank, flag.optional()),
  retainUntil: z.preprocess(blank, isoDate.optional()),
};

const note = { contentKind: z.literal("NOTE"), body: text(1, MAX_NOTE_CHARS) };
const link = { contentKind: z.literal("LINK"), url: externalUrl };
const file = { contentKind: z.literal("FILE") };

/** A new document. For a file the bytes arrive separately; here only the kind is stated. */
export const evidenceCreateSchema = z.discriminatedUnion("contentKind", [
  z.object({ ...meta, ...note }),
  z.object({ ...meta, ...link }),
  z.object({ ...meta, ...file }),
]);
export type EvidenceCreateInput = z.infer<typeof evidenceCreateSchema>;

const versionNote = text(10, 1000);

/** A new version of an existing document. The rowVersion is the document's, read when the form was opened. */
const versionClassification = z.preprocess(blank, z.enum(enumValues(Classification)).optional());
export const evidenceVersionSchema = z.discriminatedUnion("contentKind", [
  z.object({ rowVersion, changeNote: versionNote, classification: versionClassification, ...note }),
  z.object({ rowVersion, changeNote: versionNote, classification: versionClassification, ...link }),
  z.object({ rowVersion, changeNote: versionNote, classification: versionClassification, ...file }),
]);
export type EvidenceVersionInput = z.infer<typeof evidenceVersionSchema>;

/** Required flag, legal hold and retention date. Anything changed needs a reason. */
export const evidenceControlsSchema = z
  .object({
    rowVersion,
    reason: text(10, 1000),
    required: z.preprocess(blank, flag.optional()),
    legalHold: z.preprocess(blank, flag.optional()),
    retainUntil: z.preprocess((v) => (v === "" ? null : v), isoDate.nullable().optional()),
  })
  .refine((v) => v.required !== undefined || v.legalHold !== undefined || v.retainUntil !== undefined, {
    message: "Change at least one of: required, legal hold, retention date.",
  });
export type EvidenceControlsInput = z.infer<typeof evidenceControlsSchema>;

export const evidenceSupersedeSchema = z.object({ rowVersion, reason: text(10, 1000) });

export const evidenceIdSchema = z.string().min(1).max(64);
export const versionNumberSchema = z.coerce.number().int().min(1).max(10_000);

/**
 * A change to a document's catalog fields. The title is part of the document's identity and does
 * not change. Undefined leaves a field as it is; blank or null clears it.
 */
export const evidenceCatalogSchema = z.object({
  rowVersion,
  description: patchText(2000),
  labels: z.preprocess((v) => (v === undefined ? undefined : v), labels.optional()),
  evidenceType: patchEnum(EvidenceType),
  sourceSystem: patchText(200),
  collectionMethod: patchEnum(EvidenceCollectionMethod),
  collectedAt: patchDate,
  ownerId: patchId,
  reportingPeriodStart: patchDate,
  reportingPeriodEnd: patchDate,
  expiresOn: patchDate,
});
export type EvidenceCatalogInput = z.infer<typeof evidenceCatalogSchema>;

export const subjectTypeSchema = z.enum(enumValues(EvidenceSubjectType));

/** Linking an existing document to another record. */
export const evidenceLinkSchema = z.object({
  subjectType: subjectTypeSchema,
  subjectId: z.string({ error: "Select a record." }).trim().min(1, "Select a record.").max(64),
  role: meta.role,
  required: z.preprocess(blank, flag.optional()),
});

/** A review of one version. A rejection says why. */
export const evidenceReviewSchema = z.object({
  version: z.coerce.number().int().min(1).max(10_000),
  status: z.enum(enumValues(EvidenceReviewStatus), { error: "Choose accept or reject." }),
  note: optionalText(2000),
});

/** The text fields an evidence upload may carry next to its file. */
export const EVIDENCE_UPLOAD_FIELDS = [
  "role",
  "title",
  "description",
  "labels",
  "classification",
  "required",
  "retainUntil",
  "rowVersion",
  "changeNote",
  "subjectType",
  "subjectId",
  "evidenceType",
  "sourceSystem",
  "collectionMethod",
  "collectedAt",
  "ownerId",
  "reportingPeriodStart",
  "reportingPeriodEnd",
  "expiresOn",
] as const;

// ───────────────────────────── Library register ─────────────────────────────

export const LIBRARY_REVIEW_FILTERS = ["NOT_REVIEWED", "ACCEPTED", "REJECTED"] as const;
export const LIBRARY_EXPIRY_FILTERS = ["EXPIRED", "EXPIRING_SOON", "VALID", "NO_EXPIRY"] as const;
export const LIBRARY_STATUS_FILTERS = ["CURRENT", "SUPERSEDED"] as const;

export const EVIDENCE_SORT_FIELDS = ["evidenceNumber", "title", "expiresOn", "collectedAt", "createdAt"] as const;

export const EVIDENCE_COLUMNS = [
  { key: "evidenceNumber", label: "Evidence ID", sort: "evidenceNumber", firstDir: "desc", required: true },
  { key: "title", label: "Title", sort: "title", firstDir: "asc" },
  { key: "evidenceType", label: "Type" },
  { key: "owner", label: "Owner" },
  { key: "classification", label: "Classification" },
  { key: "review", label: "Review" },
  { key: "expiry", label: "Expiry", sort: "expiresOn", firstDir: "asc" },
  { key: "links", label: "Linked records" },
  { key: "collectedAt", label: "Collected", sort: "collectedAt", firstDir: "desc" },
  { key: "sourceSystem", label: "Source system" },
  { key: "status", label: "Status" },
  { key: "createdAt", label: "Added", sort: "createdAt", firstDir: "desc" },
] as const satisfies readonly RegisterColumn<(typeof EVIDENCE_SORT_FIELDS)[number]>[];

export const evidenceFilterSchema = z.object({
  q: z.preprocess(blank, z.string().trim().max(200).optional()),
  evidenceType: optionalEnum(EvidenceType),
  review: z.preprocess(blank, z.enum(LIBRARY_REVIEW_FILTERS).optional()),
  expiry: z.preprocess(blank, z.enum(LIBRARY_EXPIRY_FILTERS).optional()),
  ownerId: optionalId,
  subjectType: optionalEnum(EvidenceSubjectType),
  status: z.preprocess(blank, z.enum(LIBRARY_STATUS_FILTERS).optional()),
});
export type EvidenceFilters = z.infer<typeof evidenceFilterSchema>;

export const evidenceListQuerySchema = evidenceFilterSchema.extend({
  page: z.preprocess(blank, z.coerce.number().int().min(1).max(100000).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(100).default(25)),
  sort: z.preprocess(blank, z.enum(EVIDENCE_SORT_FIELDS).default("evidenceNumber")),
  dir: z.preprocess(blank, z.enum(["asc", "desc"]).default("desc")),
});

export const evidenceNumberSchema = z.string().regex(/^EVD-\d{4}-\d{4,}$/);
