import { z } from "zod";
import { Confidence, EffectivenessState, ImpactDimension, TreatmentStrategy } from "@/generated/prisma/enums";
import { optionalText, patchDate, patchId, patchText, text } from "@/server/validation";

const enumValues = <T extends Record<string, string>>(e: T) => Object.values(e) as [T[keyof T], ...T[keyof T][]];
const blankToNull = (v: unknown) => (v === "" ? null : v);
const patchLevel = z.preprocess(blankToNull, z.coerce.number().int().min(1).max(10).nullable().optional());
const patchEnum = <T extends Record<string, string>>(e: T) =>
  z.preprocess(blankToNull, z.enum(enumValues(e)).nullable().optional());

/**
 * Draft patch. Every field is optional: undefined leaves the stored value unchanged,
 * null or blank clears it. Drafts may be incomplete; completeness is enforced at submission.
 */
export const assessmentDraftSchema = z.object({
  rowVersion: z.coerce.number().int().positive(),
  wizardStep: z.coerce.number().int().min(1).max(13).optional(),

  scenario: patchText(4000),
  affectedContext: patchText(4000),
  threats: patchText(4000),
  vulnerabilities: patchText(4000),
  predisposingConditions: patchText(4000),

  inherentLikelihood: patchLevel,
  inherentLikelihoodRationale: patchText(4000),
  inherentImpactRatings: z
    .array(z.object({ dimension: z.enum(enumValues(ImpactDimension)), level: z.coerce.number().int().min(1).max(10) }))
    .max(Object.keys(ImpactDimension).length)
    .optional(),
  inherentImpactRationale: patchText(4000),

  controls: z
    .array(
      z.object({
        controlId: z.string().min(1).max(64),
        designEffectiveness: z.enum(enumValues(EffectivenessState)),
        operatingEffectiveness: z.enum(enumValues(EffectivenessState)),
        evidenceReference: patchText(1000),
        /** A library evidence item; undefined keeps the current one, blank or null clears it. */
        evidenceId: patchId,
      }),
    )
    .max(100)
    .optional(),

  residualLikelihood: patchLevel,
  residualImpact: patchLevel,
  residualRationale: patchText(4000),
  overrideRationale: patchText(4000),

  treatmentStrategy: patchEnum(TreatmentStrategy),
  treatmentRationale: patchText(4000),
  treatmentAction: patchText(4000),
  treatmentOwnerId: patchId,
  treatmentTargetDate: patchDate,

  targetLikelihood: patchLevel,
  targetImpact: patchLevel,
  targetRationale: patchText(4000),

  confidence: patchEnum(Confidence),
  assumptions: patchText(4000),
  evidenceSummary: patchText(4000),
  rationale: patchText(8000),
  nextAssessmentDate: patchDate,
});
export type AssessmentDraftInput = z.infer<typeof assessmentDraftSchema>;

export const approvalDecisionSchema = z
  .object({
    decision: z.enum(["APPROVE", "REJECT"]),
    rationale: optionalText(4000),
  })
  .refine((v) => v.decision === "APPROVE" || (v.rationale ?? "").length >= 10, {
    path: ["rationale"],
    message: "Explain why the assessment is being returned (at least 10 characters).",
  });

export const controlInputSchema = z.object({
  name: text(3, 200),
  description: optionalText(4000),
  objective: optionalText(2000),
  nature: z.enum(["PREVENTIVE", "DETECTIVE", "CORRECTIVE"]),
  automation: z.enum(["MANUAL", "AUTOMATED", "HYBRID"]).default("MANUAL"),
  implementationStatus: z.enum(["PLANNED", "PARTIALLY_IMPLEMENTED", "IMPLEMENTED", "RETIRED"]).default("IMPLEMENTED"),
  ownerId: z.preprocess((v) => (v === "" ? undefined : v), z.string().max(64).optional()),
});
