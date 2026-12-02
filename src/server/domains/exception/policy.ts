import { z } from "zod";
import { RoleKey } from "@/generated/prisma/enums";

/**
 * The exception governance policy document stored in ExceptionPolicyVersion.policy.
 * Pure: no database access. Values are project defaults subject to organizational approval,
 * not requirements of NIST or any other framework.
 */

const roles = z.array(z.enum(RoleKey)).min(1);
const days = z.number().int().min(1).max(3650);

export const exceptionPolicySchema = z
  .object({
    /** Maximum authorization length by current residual rating. */
    maxDurationDays: z.object({ LOW: days, MODERATE: days, HIGH: days, CRITICAL: days }),
    /** Emergency exceptions (Phase 2). Recorded now so the governing version is complete. */
    emergencyMaxHours: z.number().int().min(1).max(168),
    /** Who may give security concurrence. */
    securityConcurrenceRoles: roles,
    /** Additional acceptance by residual rating or appetite status. Ratings not listed need none. */
    tierApproverRoles: z.object({
      HIGH: roles.optional(),
      CRITICAL: roles.optional(),
      OUTSIDE_TOLERANCE: roles.optional(),
    }),
    /** Who accepts in place of the named risk owner when that owner requested or submitted the exception. */
    riskAcceptanceFallbackRoles: roles,
    /** Target days for each approval step once it becomes pending. Shown, not enforced. */
    approvalSlaDays: z.number().int().min(1).max(90),
    /** Default window for "expiring soon". */
    expiringWindowDays: z.number().int().min(1).max(365),
  })
  .strict();

export type ExceptionPolicy = z.infer<typeof exceptionPolicySchema>;

export const DEFAULT_EXCEPTION_POLICY: ExceptionPolicy = {
  maxDurationDays: { LOW: 365, MODERATE: 180, HIGH: 90, CRITICAL: 30 },
  emergencyMaxHours: 72,
  securityConcurrenceRoles: ["CYBER_RISK_MANAGER", "CISO"],
  tierApproverRoles: { HIGH: ["RISK_APPROVER", "CISO"], CRITICAL: ["CISO"], OUTSIDE_TOLERANCE: ["CISO"] },
  riskAcceptanceFallbackRoles: ["RISK_APPROVER", "CISO"],
  approvalSlaDays: 5,
  expiringWindowDays: 30,
};

export const DEFAULT_POLICY_NAME = "exception-default-v1";

/** Parses a stored policy document. A document that fails validation is a configuration error. */
export function readPolicy(raw: unknown): ExceptionPolicy {
  const parsed = exceptionPolicySchema.safeParse(raw);
  if (!parsed.success) throw new Error("The stored exception policy is not valid. Contact the Cyber Risk Manager.");
  return parsed.data;
}
