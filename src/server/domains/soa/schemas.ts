import { z } from "zod";
import { SOA_APPLICABILITIES, SOA_IMPLEMENTATION_STATUSES } from "@/lib/soa";
import { isoDate, text } from "@/server/validation";
import { ATTESTATION_MIN, MIN_JUSTIFICATION } from "./rules";

const blank = (v: unknown) => (v === "" || v == null ? undefined : v);
const blankToNull = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : v ?? null);
const id = z.string({ error: "Select a value." }).trim().min(1, "Select a value.").max(64);
const rowVersion = z.coerce.number({ error: "Reload the page and try again." }).int().min(0);
const nullableText = (min: number, max: number) =>
  z.preprocess(
    blankToNull,
    z.string().trim().min(min, `Enter at least ${min} characters.`).max(max, `Keep this under ${max} characters.`).nullable(),
  );

export const idSchema = id;

export const soaCreateSchema = z.object({
  frameworkVersionId: id,
  title: text(3, 200),
  scopeStatement: text(10, 4000),
});

export const soaUpdateSchema = z.object({ title: text(3, 200), scopeStatement: text(10, 4000), rowVersion });

export const soaAttestSchema = z.object({
  attestation: text(ATTESTATION_MIN, 2000),
  rowVersion,
});

/**
 * One entry's decision. The justification that does not match the decision, and an implementation
 * status for a not-applicable entry, are refused rather than dropped: the form sends only the
 * fields the decision uses.
 */
export const soaEntryUpdateSchema = z
  .object({
    applicability: z.preprocess(blankToNull, z.enum(SOA_APPLICABILITIES, { error: "Choose applicable or not applicable." }).nullable()),
    inclusionJustification: nullableText(MIN_JUSTIFICATION, 2000),
    exclusionJustification: nullableText(MIN_JUSTIFICATION, 2000),
    implementationStatus: z.preprocess(blankToNull, z.enum(SOA_IMPLEMENTATION_STATUSES, { error: "Choose an implementation status." }).nullable()),
    ownerId: z.preprocess(blankToNull, id.nullable()),
    reviewDueOn: z.preprocess(blankToNull, isoDate.nullable()),
    description: nullableText(1, 4000),
    rowVersion,
  })
  .superRefine((v, c) => {
    if (v.applicability !== "APPLICABLE" && v.inclusionJustification) {
      c.addIssue({ code: "custom", path: ["inclusionJustification"], message: "Only an applicable entry has a justification for inclusion." });
    }
    if (v.applicability !== "NOT_APPLICABLE" && v.exclusionJustification) {
      c.addIssue({ code: "custom", path: ["exclusionJustification"], message: "Only a not-applicable entry has a justification for exclusion." });
    }
    if (v.applicability === "NOT_APPLICABLE" && v.implementationStatus) {
      c.addIssue({ code: "custom", path: ["implementationStatus"], message: "A not-applicable entry has no implementation status." });
    }
  });
export type SoaEntryUpdate = z.infer<typeof soaEntryUpdateSchema>;

export const soaAddControlSchema = z.object({ controlId: id, rowVersion });

export const soaRemoveEntrySchema = z.object({ reason: text(10, 2000), rowVersion });

export const soaLinkRiskSchema = z.object({ riskId: id });
export const soaLinkEvidenceSchema = z.object({ evidenceId: id });

export const soaSubmitSchema = z.object({
  rowVersion,
  contentSha256: z.string().regex(/^[0-9a-f]{64}$/, "Reload the page and try again."),
});

export const soaWithdrawSchema = z.object({ reason: text(10, 1000), rowVersion });

export const soaVersionSchema = z.preprocess(blank, z.coerce.number({ error: "Choose a version." }).int().min(1).max(100_000).optional());

export const soaExportSchema = z.object({ version: soaVersionSchema });
