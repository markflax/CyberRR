import { z } from "zod";
import { VendorContractClauseRequirement, VendorContractClauseStatus } from "@/generated/prisma/enums";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const createVendorContractSchema = z.object({
  vendorNumber: z.string().trim().min(1),
  title: z.string().trim().max(200).optional(),
  contractEndDate: date.optional(),
  renewalDate: date.optional(),
});

export const updateVendorContractDatesSchema = z.object({
  rowVersion: z.coerce.number().int().min(1),
  contractEndDate: date.nullable().optional(),
  renewalDate: date.nullable().optional(),
  title: z.string().trim().max(200).nullable().optional(),
});

export const clauseReviewSchema = z.object({
  rowVersion: z.coerce.number().int().min(1),
  requirement: z.nativeEnum(VendorContractClauseRequirement),
  status: z.nativeEnum(VendorContractClauseStatus),
  notes: z.string().trim().max(4000).optional(),
});

export const legalSignOffSchema = z.object({
  rowVersion: z.coerce.number().int().min(1),
  notes: z.string().trim().max(4000).optional(),
});