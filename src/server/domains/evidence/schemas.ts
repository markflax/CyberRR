import { z } from "zod";
import { Classification } from "@/generated/prisma/enums";
import { isoDate, optionalText, text } from "@/server/validation";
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

const meta = {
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

/** The text fields an evidence upload may carry next to its file. */
export const EVIDENCE_UPLOAD_FIELDS = ["role", "title", "description", "labels", "classification", "required", "retainUntil", "rowVersion", "changeNote"] as const;
