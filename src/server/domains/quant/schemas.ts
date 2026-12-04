import { z } from "zod";
import { QUANT_DEFAULT_ITERATIONS, QUANT_MAX_ITERATIONS } from "./engine";

const decimal = z.coerce.number().finite();
const id = z.string().min(1).max(64);

export const quantAnalysisNumberSchema = z.string().regex(/^QNT-\d{4}-\d{4}$/);

export const createQuantAnalysisSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(4000).optional(),
  riskNumber: z.string().trim().max(32).optional(),
  iterationCount: z.coerce.number().int().min(1000).max(QUANT_MAX_ITERATIONS).default(QUANT_DEFAULT_ITERATIONS),
});

export const updateQuantAnalysisSchema = z.object({
  rowVersion: z.coerce.number().int().positive(),
  title: z.string().trim().min(1).max(200).optional(),
  description: z.union([z.string().trim().max(4000), z.literal("")]).optional(),
  iterationCount: z.coerce.number().int().min(1000).max(QUANT_MAX_ITERATIONS).optional(),
});

export const quantInputSchema = z.object({
  inputKind: z.enum(["THREAT_EVENT_FREQUENCY", "VULNERABILITY", "PRIMARY_LOSS", "SECONDARY_LOSS"]),
  minimum: decimal,
  mostLikely: decimal,
  maximum: decimal,
  distribution: z.enum(["PERT", "LOGNORMAL", "TRIANGULAR"]).default("PERT"),
  valueBasis: z.enum(["ESTIMATED", "MEASURED"]).default("ESTIMATED"),
  sourceNote: z.string().trim().max(500).optional(),
});

export const saveScenarioInputsSchema = z.object({
  rowVersion: z.coerce.number().int().positive(),
  scenarioId: id,
  inputs: z.array(quantInputSchema).length(4),
});

export const addMitigationScenarioSchema = z.object({
  rowVersion: z.coerce.number().int().positive(),
  label: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).optional(),
  mitigationCost: decimal.nonnegative().optional(),
  copyFromScenarioId: id.optional(),
});

export const runSimulationSchema = z.object({
  rowVersion: z.coerce.number().int().positive(),
  seed: z.coerce.number().int().optional(),
});

export const submitQuantAnalysisSchema = z.object({
  rowVersion: z.coerce.number().int().positive(),
});

export const approveQuantAnalysisSchema = z.object({
  rowVersion: z.coerce.number().int().positive(),
});

export const returnQuantAnalysisSchema = z.object({
  rowVersion: z.coerce.number().int().positive(),
  reason: z.string().trim().min(1).max(2000),
});

export const deleteMitigationScenarioSchema = z.object({
  rowVersion: z.coerce.number().int().positive(),
  scenarioId: id,
});