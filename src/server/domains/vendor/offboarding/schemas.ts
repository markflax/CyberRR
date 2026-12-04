import { VendorOffboardingItemKind } from "@/generated/prisma/enums";
import { z } from "zod";

export const startOffboardingSchema = z.object({
  vendorNumber: z.string().trim().min(1),
  rowVersion: z.coerce.number().int().min(1),
});

export const assignOffboardingOwnerSchema = z.object({
  rowVersion: z.coerce.number().int().min(1),
  kind: z.nativeEnum(VendorOffboardingItemKind),
  assignedOwnerId: z.string().trim().min(1),
});

export const completeOffboardingItemSchema = z.object({
  rowVersion: z.coerce.number().int().min(1),
  kind: z.nativeEnum(VendorOffboardingItemKind),
  completionNotes: z.string().trim().min(3).max(4000),
  evidenceNumber: z.string().trim().optional(),
});

export const validateOffboardingItemSchema = z.object({
  rowVersion: z.coerce.number().int().min(1),
  kind: z.nativeEnum(VendorOffboardingItemKind),
  validationNotes: z.string().trim().min(3).max(4000),
});