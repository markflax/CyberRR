const DAY_MS = 86_400_000;

/** Longest approval delegation, in calendar days including the first and last day. */
export const MAX_DELEGATION_DAYS = 90;

export interface DelegationPeriod {
  startsAt: Date;
  endsAt: Date;
}

/**
 * The period a delegation covers, from the start of its first calendar day to the end of its last
 * (UTC), or the reason it is refused. It starts today or later and lasts at most 90 days.
 */
export function delegationPeriod(startsOn: Date, endsOn: Date, today: Date): DelegationPeriod | string {
  if (startsOn.getTime() < today.getTime()) return "A delegation cannot start in the past.";
  if (endsOn.getTime() < startsOn.getTime()) return "The last day must be on or after the first day.";
  const days = Math.round((endsOn.getTime() - startsOn.getTime()) / DAY_MS) + 1;
  if (days > MAX_DELEGATION_DAYS) return `A delegation lasts at most ${MAX_DELEGATION_DAYS} days.`;
  return { startsAt: startsOn, endsAt: new Date(endsOn.getTime() + DAY_MS) };
}

/** Whether two half-open periods share any instant. */
export function overlaps(a: DelegationPeriod, b: DelegationPeriod): boolean {
  return a.startsAt.getTime() < b.endsAt.getTime() && b.startsAt.getTime() < a.endsAt.getTime();
}

export type DelegationState = "UPCOMING" | "IN_FORCE" | "ENDED" | "REVOKED";

export function delegationState(d: { startsAt: Date; endsAt: Date; revokedAt: Date | null }, now: Date): DelegationState {
  if (d.revokedAt) return "REVOKED";
  if (now.getTime() >= d.endsAt.getTime()) return "ENDED";
  if (now.getTime() < d.startsAt.getTime()) return "UPCOMING";
  return "IN_FORCE";
}
