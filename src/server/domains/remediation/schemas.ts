import { z } from "zod";
import { isoDate, optionalText, text } from "@/server/validation";

const blank = (v: unknown) => (v === "" || v == null ? undefined : v);
const rowVersion = z.coerce.number({ error: "Reload the page and try again." }).int().min(1);
const rationale = text(10, 1000);

export const actionNumberSchema = z.string().regex(/^RMD-\d{4}-\d{4,}$/);

const estimatedCost = z.preprocess(
  blank,
  z.coerce
    .number({ error: "Enter an amount, or leave it blank." })
    .min(0, "An estimated cost cannot be negative.")
    .max(999_999_999_999, "Enter a smaller amount.")
    .refine((n) => Math.round(n * 100) === n * 100, "Use at most two decimal places.")
    .optional(),
);

export const remediationInputSchema = z.object({
  title: text(3, 200),
  description: optionalText(4000),
  ownerId: z.string({ error: "Choose the person who will do the work." }).min(1, "Choose the person who will do the work.").max(64),
  dueDate: isoDate,
  estimatedCost,
  estimatedRiskReduction: optionalText(500),
});
export type RemediationInput = z.infer<typeof remediationInputSchema>;

/** Edits while the action is planned or in progress. The due date changes only through CHANGE_DUE_DATE. */
export const remediationUpdateSchema = remediationInputSchema.omit({ dueDate: true }).extend({ rowVersion });

export const remediationProgressSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("START"), rowVersion }),
  z.object({ action: z.literal("COMPLETE"), rowVersion, summary: text(20, 2000), evidence: text(3, 500) }),
  z.object({ action: z.literal("VALIDATE"), rowVersion, rationale }),
  z.object({ action: z.literal("REJECT_COMPLETION"), rowVersion, rationale }),
  z.object({ action: z.literal("CANCEL"), rowVersion, rationale }),
  z.object({ action: z.literal("CHANGE_DUE_DATE"), rowVersion, newDueDate: isoDate, rationale }),
]);

export const dependencySchema = z.object({
  dependsOn: z
    .string({ error: "Enter the identifier of the action this one depends on." })
    .trim()
    .regex(/^RMD-\d{4}-\d{4,}$/, "Enter an action identifier such as RMD-2026-0001."),
});

export const removeDependencySchema = z.object({ dependencyId: z.string().min(1).max(64) });
