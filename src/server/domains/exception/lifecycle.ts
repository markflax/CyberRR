import type { ExceptionStatus } from "@/generated/prisma/enums";

/**
 * Exception lifecycle, workflow `exception-v1`. Pure, recorded in audit events.
 *
 * The table is complete; Phase 1 enables the actions up to approval, withdrawal and rejection.
 * Renewal, suspension, revocation and closure (Phase 2) use transitions already listed here.
 *
 * Validity is derived from dates whenever a record is read (effectiveStatus), so an exception is
 * never treated as valid after its expiration date even if no job has updated the stored status.
 */
export const EXCEPTION_WORKFLOW_VERSION = "exception-v1";

export const EXCEPTION_TRANSITIONS: Record<ExceptionStatus, readonly ExceptionStatus[]> = {
  DRAFT: ["SUBMITTED", "WITHDRAWN"],
  SUBMITTED: ["UNDER_REVIEW", "PENDING_APPROVAL", "WITHDRAWN"],
  UNDER_REVIEW: ["INFORMATION_REQUIRED", "PENDING_APPROVAL", "REJECTED", "WITHDRAWN"],
  INFORMATION_REQUIRED: ["SUBMITTED", "WITHDRAWN"],
  PENDING_APPROVAL: ["INFORMATION_REQUIRED", "APPROVED", "ACTIVE", "REJECTED", "WITHDRAWN"],
  APPROVED: ["ACTIVE", "EXPIRED"],
  ACTIVE: ["RENEWAL_PENDING", "EXPIRED", "SUSPENDED", "REVOKED", "PENDING_CLOSURE_VALIDATION"],
  RENEWAL_PENDING: ["ACTIVE", "EXPIRED", "SUSPENDED", "REVOKED"],
  EXPIRED: ["REVOKED", "PENDING_CLOSURE_VALIDATION"],
  SUSPENDED: ["ACTIVE", "REVOKED", "PENDING_CLOSURE_VALIDATION"],
  PENDING_CLOSURE_VALIDATION: ["CLOSED", "ACTIVE", "EXPIRED"],
  REVOKED: [],
  REJECTED: [],
  WITHDRAWN: [],
  CLOSED: [],
};

export function canTransitionException(from: ExceptionStatus, to: ExceptionStatus): boolean {
  return EXCEPTION_TRANSITIONS[from].includes(to);
}

/** Awaiting a review decision. */
export const IN_REVIEW: readonly ExceptionStatus[] = ["SUBMITTED", "UNDER_REVIEW", "INFORMATION_REQUIRED", "PENDING_APPROVAL"];
/** Content can be edited by the requester or owner. */
export const EDITABLE: readonly ExceptionStatus[] = ["DRAFT", "INFORMATION_REQUIRED"];
/** Can be withdrawn by the requester or owner. */
export const WITHDRAWABLE: readonly ExceptionStatus[] = ["DRAFT", ...IN_REVIEW];
/** Stored statuses whose authorization is derived from dates. */
export const AUTHORIZED: readonly ExceptionStatus[] = ["APPROVED", "ACTIVE", "RENEWAL_PENDING"];
export const TERMINAL: readonly ExceptionStatus[] = ["REVOKED", "REJECTED", "WITHDRAWN", "CLOSED"];

export interface ValidityFields {
  status: ExceptionStatus;
  approvedEffectiveDate: Date | null;
  currentExpirationDate: Date | null;
}

/**
 * The status as of `today` (UTC midnight). An approved exception becomes active on its effective
 * date; an authorized one is expired from the day after its expiration date. The day of expiry is
 * still inside the authorization.
 */
export function effectiveStatus(x: ValidityFields, today: Date): ExceptionStatus {
  if (!AUTHORIZED.includes(x.status)) return x.status;
  if (x.currentExpirationDate && x.currentExpirationDate.getTime() < today.getTime()) return "EXPIRED";
  if (x.status === "APPROVED" && x.approvedEffectiveDate && x.approvedEffectiveDate.getTime() <= today.getTime()) return "ACTIVE";
  return x.status;
}

/** True only when the exception is an authorized deviation on `today`. */
export function isValidAuthorization(x: ValidityFields, today: Date): boolean {
  const status = effectiveStatus(x, today);
  if (status !== "ACTIVE" && status !== "RENEWAL_PENDING") return false;
  if (!x.approvedEffectiveDate || !x.currentExpirationDate) return false;
  const t = today.getTime();
  return x.approvedEffectiveDate.getTime() <= t && t <= x.currentExpirationDate.getTime();
}

const DAY = 86_400_000;

/** Whole days from `today` to the expiration date: 0 on the day of expiry, negative once expired. */
export function daysRemaining(expiry: Date | null, today: Date): number | null {
  if (!expiry) return null;
  return Math.round((expiry.getTime() - today.getTime()) / DAY);
}

export function addDays(d: Date, days: number): Date {
  return new Date(d.getTime() + days * DAY);
}

export function daysBetween(from: Date, to: Date): number {
  return Math.round((to.getTime() - from.getTime()) / DAY);
}
