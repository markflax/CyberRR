import { z } from "zod";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const nonBlank = z.string().trim().min(1);
const severity = z.enum(["LOW", "MODERATE", "HIGH", "CRITICAL"]);
const confidence = z.enum(["LOW", "MEDIUM", "HIGH"]);
const signalType = z.enum([
  "RATING_DETERIORATION",
  "BREACH_REPORT",
  "RANSOMWARE_INCIDENT",
  "KEV_EXPOSURE",
  "EVIDENCE_EXPIRY",
  "CONTRACT_EXPIRY",
  "REMEDIATION_OVERDUE",
  "OWNERSHIP_CHANGE",
  "SERVICE_CHANGE",
  "SUBPROCESSOR_CHANGE",
  "OTHER",
]);

const subjectSchema = z
  .object({
    vendorNumber: z.string().optional(),
    assetNumber: z.string().optional(),
    controlCode: z.string().optional(),
  })
  .refine((v) => [v.vendorNumber, v.assetNumber, v.controlCode].filter(Boolean).length === 1, {
    message: "Exactly one of vendor, asset or control is required.",
  });

export const createMonitoringSignalSchema = subjectSchema.and(
  z.object({
    title: nonBlank,
    description: z.string().max(4000).optional(),
    signalType,
    severity,
    confidence: confidence.default("MEDIUM"),
    observedAt: date,
  }),
);

export const verifyMonitoringSignalSchema = z.object({
  signalNumber: z.string().trim().min(1),
  rowVersion: z.number().int().positive(),
  verificationStatus: z.enum(["VERIFIED", "DISPUTED"]),
  notes: z.string().max(2000).optional(),
});

export const vendorDependencyInputSchema = z.object({
  vendorNumber: nonBlank,
  kind: z.enum(["SUBPROCESSOR", "HOSTING_PROVIDER", "SHARED_INFRASTRUCTURE", "TECHNOLOGY", "OTHER"]),
  providerVendorNumber: z.string().optional(),
  providerName: nonBlank,
  description: z.string().max(2000).optional(),
  geography: z.string().max(200).optional(),
  criticality: z.enum(["LOW", "MODERATE", "HIGH", "CRITICAL"]).optional(),
  hasViableAlternative: z.boolean().default(true),
  notes: z.string().max(2000).optional(),
});

export const vendorProductMappingSchema = z.object({
  vendorNumber: nonBlank,
  vendorProjectPattern: nonBlank,
  productPattern: z.string().max(200).optional(),
  rowVersion: z.number().int().positive().optional(),
});

export const monitoringImportRowSchema = z.object({
  vendorNumber: nonBlank,
  signalType,
  title: nonBlank,
  description: z.string().max(4000).optional(),
  severity,
  confidence: confidence.optional(),
  observedAt: date,
});