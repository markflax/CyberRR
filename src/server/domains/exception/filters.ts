import type { ExceptionStatus } from "@/generated/prisma/enums";
import type { Prisma } from "@/generated/prisma/client";
import { addDays, EXPIRES_BY_DATE, REVIEWABLE } from "./lifecycle";
import type { ExceptionFilters } from "./schemas";

/**
 * Register filters as a query. Pure: builds a Prisma filter and reads nothing.
 *
 * Effective status and validity are expressed as date predicates, the same rules as
 * effectiveStatus and isValidAuthorization in lifecycle.ts, so lists, counts and exports are
 * correct even when the stored status has not yet been updated. Does not include visibility;
 * the service adds exceptionVisibilityWhere.
 */

/** Authorized and inside the dated period on `today`. */
export function validOnWhere(today: Date): Prisma.ExceptionWhereInput {
  return {
    OR: [{ status: { in: ["ACTIVE", "APPROVED", "RENEWAL_PENDING"] } }, { status: "PENDING_CLOSURE_VALIDATION", statusBeforeClosure: "ACTIVE" }],
    approvedEffectiveDate: { lte: today },
    currentExpirationDate: { gte: today },
  };
}

/** Effective status in REVIEWABLE, with the next review date before `today`. */
export function reviewOverdueWhere(today: Date): Prisma.ExceptionWhereInput {
  const reviewable: ExceptionStatus[] = REVIEWABLE.filter((s) => s !== "ACTIVE");
  return {
    nextReviewDate: { lt: today },
    currentExpirationDate: { gte: today },
    OR: [{ status: { in: reviewable } }, { status: { in: ["ACTIVE", "APPROVED"] }, approvedEffectiveDate: { lte: today } }],
  };
}

export function effectiveStatusWhere(status: ExceptionStatus, today: Date): Prisma.ExceptionWhereInput {
  switch (status) {
    case "ACTIVE":
      return { status: { in: ["ACTIVE", "APPROVED"] }, approvedEffectiveDate: { lte: today }, currentExpirationDate: { gte: today } };
    case "APPROVED":
      return { status: "APPROVED", approvedEffectiveDate: { gt: today }, currentExpirationDate: { gte: today } };
    case "RENEWAL_PENDING":
      return { status: "RENEWAL_PENDING", currentExpirationDate: { gte: today } };
    case "SUSPENDED":
      return { status: "SUSPENDED", currentExpirationDate: { gte: today } };
    case "EXPIRED":
      return { OR: [{ status: "EXPIRED" }, { status: { in: [...EXPIRES_BY_DATE] }, currentExpirationDate: { lt: today } }] };
    default:
      return { status };
  }
}

export function exceptionFilterWhere(f: ExceptionFilters, today: Date): Prisma.ExceptionWhereInput {
  const and: Prisma.ExceptionWhereInput[] = [];
  if (f.q) {
    and.push({
      OR: [
        { exceptionNumber: { contains: f.q, mode: "insensitive" } },
        { title: { contains: f.q, mode: "insensitive" } },
        { description: { contains: f.q, mode: "insensitive" } },
        { policyReference: { contains: f.q, mode: "insensitive" } },
      ],
    });
  }
  if (f.status) and.push(effectiveStatusWhere(f.status, today));
  if (f.validity === "valid") and.push(validOnWhere(today));
  if (f.validity === "not_valid") and.push({ NOT: validOnWhere(today) });
  if (f.residualRating === "UNASSESSED") and.push({ OR: [{ assessment: null }, { assessment: { residualRating: null } }] });
  else if (f.residualRating) and.push({ assessment: { residualRating: f.residualRating } });
  if (f.appetiteStatus) and.push({ assessment: { appetiteStatus: f.appetiteStatus } });
  if (f.categoryId) and.push({ OR: [{ categoryId: f.categoryId }, { subcategoryId: f.categoryId }] });
  if (f.businessUnitId) and.push({ businessUnitId: f.businessUnitId });
  if (f.regionId) and.push({ regionId: f.regionId });
  if (f.ownerId) {
    and.push({
      OR: [
        { requesterId: f.ownerId },
        { exceptionOwnerId: f.ownerId },
        { businessOwnerId: f.ownerId },
        { riskOwnerId: f.ownerId },
        { technicalOwnerId: f.ownerId },
        { controlOwnerId: f.ownerId },
      ],
    });
  }
  if (f.riskNumber) and.push({ riskLinks: { some: { risk: { riskNumber: f.riskNumber } } } });
  if (f.expiringWithinDays !== undefined) {
    and.push({ ...validOnWhere(today), currentExpirationDate: { gte: today, lte: addDays(today, f.expiringWithinDays) } });
  }
  if (f.emergency) and.push({ emergency: true });
  if (f.reviewOverdue) and.push(reviewOverdueWhere(today));
  if (f.overdue) and.push({ OR: [effectiveStatusWhere("EXPIRED", today), reviewOverdueWhere(today)] });
  if (f.reassessment) and.push({ riskLinks: { some: { reassessmentRequired: true } } });
  return { AND: and };
}

/** Requested, owned or assessed by the user. */
export function mineWhere(userId: string): Prisma.ExceptionWhereInput {
  return {
    OR: [
      { requesterId: userId },
      { exceptionOwnerId: userId },
      { businessOwnerId: userId },
      { riskOwnerId: userId },
      { technicalOwnerId: userId },
      { controlOwnerId: userId },
      { assessment: { assessorId: userId } },
    ],
  };
}
