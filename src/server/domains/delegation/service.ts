import { recordAudit } from "@/server/audit/audit";
import { can, requirePermission, type RequestContext } from "@/server/authz/authorize";
import { grantScope } from "@/server/authz/permissions";
import { getDb } from "@/server/db";
import { conflict, notFound, validation, workflow } from "@/server/errors";
import { isoDay, parse, toDate, todayUtc } from "@/server/validation";
import { delegationPeriod, delegationState } from "./rules";
import { createDelegationSchema, revokeDelegationSchema } from "./schemas";

/**
 * Approval delegations (G6, ADR-027). A person who may approve policies lends that authority to
 * another approver for a bounded period, for example while away. The engine lets the delegate
 * decide a policy approval step that needs a role the delegator holds; the decision records both
 * people, and both must be free of the run's excluded parties. Delegation applies to policy
 * approvals only: risk assessments and exceptions keep their own approval rules.
 *
 * Only the delegator creates a delegation; the delegator or the delegate may revoke it. One
 * delegation per delegator at a time. Every change is audited (record type ApprovalDelegation).
 */

const AUDIT_TYPE = "ApprovalDelegation";

const mayApprove = (roles: readonly Parameters<typeof grantScope>[0][number][]) => grantScope(roles, "policy.approve") !== null;

export async function createDelegation(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  requirePermission(ctx, "policy.approve");
  const input = parse(createDelegationSchema, raw);
  if (input.delegateId === ctx.userId) throw validation("Choose someone other than yourself.", [{ path: "delegateId", message: "Choose someone other than yourself." }]);
  const period = delegationPeriod(toDate(input.startsOn), toDate(input.endsOn), todayUtc(now));
  if (typeof period === "string") throw validation(period, [{ path: "endsOn", message: period }]);

  const db = getDb();
  const delegate = await db.user.findFirst({
    where: { id: input.delegateId, organizationId: ctx.organizationId, isActive: true },
    select: { id: true, name: true, roles: { where: { organizationId: ctx.organizationId }, select: { role: true } } },
  });
  if (!delegate) throw notFound("Person");
  if (!mayApprove(delegate.roles.map((r) => r.role))) {
    throw validation("The person you delegate to must be able to approve policies themselves.", [{ path: "delegateId", message: "This person cannot approve policies." }]);
  }

  return db.$transaction(async (tx) => {
    // One delegator's delegations are created one at a time, so the overlap check holds.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`delegation:${ctx.userId}`}))`;
    const clash = await tx.approvalDelegation.findFirst({
      where: { organizationId: ctx.organizationId, delegatorId: ctx.userId, revokedAt: null, startsAt: { lt: period.endsAt }, endsAt: { gt: period.startsAt } },
      select: { id: true },
    });
    if (clash) throw conflict("You already have a delegation covering part of this period. Revoke it first.");
    const created = await tx.approvalDelegation.create({
      data: {
        organizationId: ctx.organizationId,
        delegatorId: ctx.userId,
        delegateId: delegate.id,
        recordType: "POLICY_VERSION",
        startsAt: period.startsAt,
        endsAt: period.endsAt,
        reason: input.reason,
        createdById: ctx.userId,
      },
      select: { id: true },
    });
    await recordAudit(tx, ctx, {
      action: "delegation.created",
      recordType: AUDIT_TYPE,
      recordId: created.id,
      recordLabel: `Policy approvals delegated to ${delegate.name}`,
      newValues: { delegateId: delegate.id, delegate: delegate.name, recordType: "POLICY_VERSION", startsOn: input.startsOn, endsOn: input.endsOn },
      rationale: input.reason,
    });
    return { id: created.id };
  });
}

export async function revokeDelegation(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  const input = parse(revokeDelegationSchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    const d = await tx.approvalDelegation.findFirst({
      where: { id: input.delegationId, organizationId: ctx.organizationId, OR: [{ delegatorId: ctx.userId }, { delegateId: ctx.userId }] },
      select: { id: true, startsAt: true, endsAt: true, revokedAt: true, delegator: { select: { name: true } }, delegate: { select: { name: true } } },
    });
    if (!d) throw notFound("Delegation");
    const state = delegationState(d, now);
    if (state === "REVOKED") throw conflict("This delegation has already been revoked. Reload the page.");
    if (state === "ENDED") throw workflow("This delegation has already ended.");
    const updated = await tx.approvalDelegation.updateMany({
      where: { id: d.id, revokedAt: null },
      data: { revokedAt: now, revokedById: ctx.userId, revocationReason: input.reason },
    });
    if (updated.count !== 1) throw conflict("This delegation has already been revoked. Reload the page.");
    await recordAudit(tx, ctx, {
      action: "delegation.revoked",
      recordType: AUDIT_TYPE,
      recordId: d.id,
      recordLabel: `Policy approvals delegated by ${d.delegator.name} to ${d.delegate.name}`,
      previousValues: { state },
      newValues: { state: "REVOKED" },
      rationale: input.reason,
    });
    return { id: d.id };
  });
}

/**
 * The caller's delegations, given and received, that are upcoming or in force, plus those that
 * ended or were revoked in the last 30 days. Also the people the caller could delegate to.
 */
export async function listMyDelegations(ctx: RequestContext, now: Date = new Date()) {
  const db = getDb();
  const since = new Date(now.getTime() - 30 * 86_400_000);
  const select = {
    id: true,
    startsAt: true,
    endsAt: true,
    reason: true,
    revokedAt: true,
    revocationReason: true,
    delegator: { select: { id: true, name: true } },
    delegate: { select: { id: true, name: true } },
    _count: { select: { decisions: true } },
  } as const;
  const recent = { OR: [{ endsAt: { gt: since }, revokedAt: null }, { revokedAt: { gt: since } }] };
  const [given, received, candidates] = await Promise.all([
    db.approvalDelegation.findMany({ where: { organizationId: ctx.organizationId, delegatorId: ctx.userId, ...recent }, orderBy: { startsAt: "desc" }, select, take: 50 }),
    db.approvalDelegation.findMany({ where: { organizationId: ctx.organizationId, delegateId: ctx.userId, ...recent }, orderBy: { startsAt: "desc" }, select, take: 50 }),
    can(ctx, "policy.approve")
      ? db.user.findMany({
          where: { organizationId: ctx.organizationId, isActive: true, id: { not: ctx.userId } },
          select: { id: true, name: true, title: true, roles: { where: { organizationId: ctx.organizationId }, select: { role: true } } },
          orderBy: { name: "asc" },
        })
      : Promise.resolve([]),
  ]);
  const decorate = (rows: typeof given) =>
    rows.map((d) => ({
      id: d.id,
      delegator: d.delegator,
      delegate: d.delegate,
      firstDay: isoDay(d.startsAt),
      lastDay: isoDay(new Date(d.endsAt.getTime() - 86_400_000)),
      reason: d.reason,
      revocationReason: d.revocationReason,
      decisions: d._count.decisions,
      state: delegationState(d, now),
    }));
  return {
    canDelegate: can(ctx, "policy.approve"),
    given: decorate(given),
    received: decorate(received),
    candidates: candidates.filter((u) => mayApprove(u.roles.map((r) => r.role))).map((u) => ({ id: u.id, name: u.name, title: u.title })),
  };
}
