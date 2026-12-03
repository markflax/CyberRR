import { z } from "zod";
import { isoDate, text } from "@/server/validation";

const id = z.string({ error: "Select a person." }).trim().min(1, "Select a person.").max(64);

export const createDelegationSchema = z.object({
  delegateId: id,
  startsOn: isoDate,
  endsOn: isoDate,
  reason: text(10, 2000),
});

export const revokeDelegationSchema = z.object({
  delegationId: z.string().trim().min(1).max(64),
  reason: text(10, 2000),
});
