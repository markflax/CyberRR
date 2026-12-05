import { z } from "zod";
import { engagementResponseSchema } from "@/server/domains/engagement/schemas";

const rowVersion = z.coerce.number({ error: "Reload the page and try again." }).int().min(1);

export const portalInvitationCreateSchema = z.object({
  assessmentNumber: z.string().trim().min(3).max(32),
  inviteeEmail: z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid email address.")),
  inviteeName: z.string().trim().min(2).max(120).optional(),
  expiresInDays: z.number().int().min(1).max(90).default(14),
});

export const portalAcceptSchema = z.object({
  invitationId: z.string().min(1).max(64),
  token: z.string().min(16).max(256),
  inviteeName: z.string().trim().min(2).max(120),
});

export const portalFollowUpSchema = z.object({
  invitationId: z.string().min(1).max(64),
  message: z.string().trim().min(10).max(2000),
});

export const portalFollowUpAnswerSchema = z.object({
  followUpId: z.string().min(1).max(64),
  responseNote: z.string().trim().min(10).max(2000),
  rowVersion: rowVersion,
});

export const portalSubmitSchema = z.object({
  rowVersion: rowVersion,
});

export const portalRevokeSchema = z.object({
  invitationId: z.string().min(1).max(64),
  rowVersion: rowVersion,
});

export const portalResponseSchema = engagementResponseSchema;