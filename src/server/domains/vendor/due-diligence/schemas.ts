import { z } from "zod";
import { EvidenceReviewStatus, VendorDueDiligenceKind } from "@/generated/prisma/enums";
import { isoDate, optionalText } from "@/server/validation";

const enumValues = <T extends Record<string, string>>(e: T) => Object.values(e) as [T[keyof T], ...T[keyof T][]];
const rowVersion = z.coerce.number({ error: "Reload the page and try again." }).int().min(1);

export const attestationDetailSchema = z.object({
  documentKind: z.enum(enumValues(VendorDueDiligenceKind), { error: "Choose the document type." }),
  issuedOn: z.preprocess((v) => (v === "" || v == null ? undefined : v), isoDate.optional()),
  expiresOn: z.preprocess((v) => (v === "" || v == null ? undefined : v), isoDate.optional()),
  scope: optionalText(4000),
  limitations: optionalText(4000),
});

export const attestationUpdateSchema = attestationDetailSchema.extend({ rowVersion });

export const attestationReviewSchema = z.object({
  rowVersion,
  status: z.enum(enumValues(EvidenceReviewStatus), { error: "Choose accept or reject." }),
  note: optionalText(2000),
});