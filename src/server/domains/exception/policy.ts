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
    /** Longest emergency authorization. Whole days, inclusive: 72 hours is the effective day and two more. */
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

    // Phase 2. Optional so that version 1 documents still parse; requirePhase2 refuses to use a
    // version without them rather than filling in defaults the version never contained.
    /** Who may approve an emergency exception, in place of the normal steps. */
    emergencyApproverRoles: roles.optional(),
    /** Who performs the mandatory retrospective review of an emergency exception. */
    retrospectiveReviewRoles: roles.optional(),
    /** From this renewal on (1 = first renewal), acceptance needs one of these roles as well. */
    renewalEscalation: z.object({ fromRenewal: z.number().int().min(1).max(50), roles }).strict().optional(),
    /** Requirements no exception may be approved against, including an emergency exception. */
    nonWaivableRequirements: z
      .array(z.object({ reference: z.string().trim().min(1).max(200), title: z.string().trim().min(1).max(300) }).strict())
      .max(100)
      .optional(),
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
  emergencyApproverRoles: ["CISO"],
  retrospectiveReviewRoles: ["CYBER_RISK_MANAGER", "CISO"],
  renewalEscalation: { fromRenewal: 3, roles: ["CISO"] },
  nonWaivableRequirements: [],
};

export const DEFAULT_POLICY_NAME = "exception-default-v2";

export interface Phase2Policy {
  emergencyApproverRoles: RoleKey[];
  retrospectiveReviewRoles: RoleKey[];
  renewalEscalation: { fromRenewal: number; roles: RoleKey[] };
  nonWaivableRequirements: { reference: string; title: string }[];
}

/** The phase 2 settings of a policy version, or an error when the version predates them. */
export function requirePhase2(policy: ExceptionPolicy): Phase2Policy {
  const { emergencyApproverRoles, retrospectiveReviewRoles, renewalEscalation, nonWaivableRequirements } = policy;
  if (!emergencyApproverRoles || !retrospectiveReviewRoles || !renewalEscalation || !nonWaivableRequirements) {
    throw new Error("The exception policy in force predates renewals and emergency exceptions. Activate a policy version that defines them.");
  }
  return { emergencyApproverRoles, retrospectiveReviewRoles, renewalEscalation, nonWaivableRequirements };
}

/** Parses a stored policy document. A document that fails validation is a configuration error. */
export function readPolicy(raw: unknown): ExceptionPolicy {
  const parsed = exceptionPolicySchema.safeParse(raw);
  if (!parsed.success) throw new Error("The stored exception policy is not valid. Contact the Cyber Risk Manager.");
  return parsed.data;
}
