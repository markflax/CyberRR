import type { ExceptionStatus } from "@/generated/prisma/enums";

/**
 * Exception lifecycle, workflow `exception-v2`. Pure, recorded in audit events.
 *
 * Version 2 adds revocation before the effective date, renewal after a lapse (EXPIRED to ACTIVE),
 * suspension running out (SUSPENDED to EXPIRED) and a closure request sent back to a suspension.
 *
 * Validity is derived from dates whenever a record is read (effectiveStatus), so an exception is
 * never treated as valid after its expiration date even if no job has updated the stored status.
 */
export const EXCEPTION_WORKFLOW_VERSION = "exception-v2";

export const EXCEPTION_TRANSITIONS: Record<ExceptionStatus, readonly ExceptionStatus[]> = {
  DRAFT: ["SUBMITTED", "WITHDRAWN"],
  SUBMITTED: ["UNDER_REVIEW", "PENDING_APPROVAL", "WITHDRAWN"],
  UNDER_REVIEW: ["INFORMATION_REQUIRED", "PENDING_APPROVAL", "REJECTED", "WITHDRAWN"],
  INFORMATION_REQUIRED: ["SUBMITTED", "WITHDRAWN"],
  PENDING_APPROVAL: ["INFORMATION_REQUIRED", "APPROVED", "ACTIVE", "REJECTED", "WITHDRAWN"],
  APPROVED: ["ACTIVE", "EXPIRED", "REVOKED"],
  ACTIVE: ["RENEWAL_PENDING", "EXPIRED", "SUSPENDED", "REVOKED", "PENDING_CLOSURE_VALIDATION"],
  RENEWAL_PENDING: ["ACTIVE", "EXPIRED", "SUSPENDED", "REVOKED"],
  EXPIRED: ["ACTIVE", "REVOKED", "PENDING_CLOSURE_VALIDATION"],
  SUSPENDED: ["ACTIVE", "RENEWAL_PENDING", "EXPIRED", "REVOKED", "PENDING_CLOSURE_VALIDATION"],
  PENDING_CLOSURE_VALIDATION: ["CLOSED", "ACTIVE", "EXPIRED", "SUSPENDED", "REVOKED"],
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
/** Stored statuses that become EXPIRED once the expiration date has passed. */
export const EXPIRES_BY_DATE: readonly ExceptionStatus[] = [...AUTHORIZED, "SUSPENDED"];
export const TERMINAL: readonly ExceptionStatus[] = ["REVOKED", "REJECTED", "WITHDRAWN", "CLOSED"];

/** Effective statuses from which each phase 2 action may be taken. */
export const RENEWABLE: readonly ExceptionStatus[] = ["ACTIVE"];
export const SUSPENDABLE: readonly ExceptionStatus[] = ["ACTIVE", "RENEWAL_PENDING"];
export const REVOCABLE: readonly ExceptionStatus[] = ["APPROVED", "ACTIVE", "RENEWAL_PENDING", "SUSPENDED", "EXPIRED", "PENDING_CLOSURE_VALIDATION"];
export const CLOSURE_REQUESTABLE: readonly ExceptionStatus[] = ["ACTIVE", "SUSPENDED", "EXPIRED"];
export const REVIEWABLE: readonly ExceptionStatus[] = ["ACTIVE", "RENEWAL_PENDING", "SUSPENDED"];

export interface ValidityFields {
  status: ExceptionStatus;
  approvedEffectiveDate: Date | null;
  currentExpirationDate: Date | null;
  /** Set while closure awaits validation: the status the exception had when closure was requested. */
  statusBeforeClosure?: ExceptionStatus | null;
}

/**
 * The status as of `today` (UTC midnight). An approved exception becomes active on its effective
 * date; an authorized one is expired from the day after its expiration date. The day of expiry is
 * still inside the authorization.
 */
export function effectiveStatus(x: ValidityFields, today: Date): ExceptionStatus {
  if (!EXPIRES_BY_DATE.includes(x.status)) return x.status;
  if (x.currentExpirationDate && x.currentExpirationDate.getTime() < today.getTime()) return "EXPIRED";
  if (x.status === "APPROVED" && x.approvedEffectiveDate && x.approvedEffectiveDate.getTime() <= today.getTime()) return "ACTIVE";
  return x.status;
}

/**
 * True only when the exception is an authorized deviation on `today`. A suspended exception is not.
 * While closure awaits validation the authorization continues only if it was active when closure
 * was requested, so a rejected closure leaves no unauthorized gap.
 */
export function isValidAuthorization(x: ValidityFields, today: Date): boolean {
  const status = effectiveStatus(x, today);
  const authorizing =
    status === "ACTIVE" || status === "RENEWAL_PENDING" || (status === "PENDING_CLOSURE_VALIDATION" && x.statusBeforeClosure === "ACTIVE");
  if (!authorizing) return false;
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

const later = (a: Date, b: Date) => (a.getTime() >= b.getTime() ? a : b);
const earlier = (a: Date, b: Date) => (a.getTime() <= b.getTime() ? a : b);

/**
 * First day of a renewed authorization: the day after the previous expiry, or the approval day if
 * the previous authorization has already lapsed. Never backdated, so a lapse stays a visible gap.
 */
export function renewalPeriodStart(previousExpiry: Date, today: Date): Date {
  return later(addDays(previousExpiry, 1), today);
}

/** Days without authorization between the previous expiry and a renewed period, 0 when contiguous. */
export function renewalGapDays(previousExpiry: Date, periodStart: Date): number {
  return Math.max(0, daysBetween(previousExpiry, periodStart) - 1);
}

/** Next periodic review: the category's frequency from `from`, never after the expiration date. */
export function nextReviewDue(from: Date, frequencyDays: number, expiry: Date): Date {
  return earlier(addDays(from, frequencyDays), expiry);
}

/** An authorized exception whose next review date has passed. */
export function isReviewOverdue(x: ValidityFields & { nextReviewDate: Date | null }, today: Date): boolean {
  if (!x.nextReviewDate || !REVIEWABLE.includes(effectiveStatus(x, today))) return false;
  return x.nextReviewDate.getTime() < today.getTime();
}

/**
 * Where a closure request goes back to when the validator returns it: the status it came from,
 * or EXPIRED if the authorization ran out meanwhile.
 */
export function statusAfterReturnedClosure(before: ExceptionStatus, expiry: Date | null, today: Date): ExceptionStatus {
  if (before === "EXPIRED") return "EXPIRED";
  if (expiry && expiry.getTime() < today.getTime()) return "EXPIRED";
  return before;
}

export interface PeriodFields {
  effectiveFrom: Date;
  expiresOn: Date;
  termination: { terminatedOn: Date } | null;
}

/** Whether an authorization period covered `day`. A terminated period stops the day it was terminated. */
export function periodCovers(p: PeriodFields, day: Date): boolean {
  const t = day.getTime();
  if (t < p.effectiveFrom.getTime() || t > p.expiresOn.getTime()) return false;
  return !p.termination || t < p.termination.terminatedOn.getTime();
}
