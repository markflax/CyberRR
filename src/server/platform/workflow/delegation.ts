import type { WorkflowRecordType } from "@/generated/prisma/enums";
import type { RequestContext } from "@/server/authz/authorize";
import type { Db, Tx } from "@/server/db";
import type { DelegatedAuthority } from "./definition";

/**
 * Delegations in force for the caller as delegate, for one kind of record, with the roles each
 * delegator holds now. A delegator who has been deactivated lends nothing. Read inside the
 * decision's transaction by the engine, and by the screens that offer a decision.
 */
export async function delegationsInForce(db: Db | Tx, ctx: RequestContext, recordType: WorkflowRecordType, now: Date): Promise<DelegatedAuthority[]> {
  const rows = await db.approvalDelegation.findMany({
    where: {
      organizationId: ctx.organizationId,
      delegateId: ctx.userId,
      revokedAt: null,
      startsAt: { lte: now },
      endsAt: { gt: now },
      OR: [{ recordType: null }, { recordType }],
      delegator: { isActive: true, organizationId: ctx.organizationId },
    },
    orderBy: { startsAt: "asc" },
    select: { id: true, delegatorId: true, delegator: { select: { name: true, roles: { where: { organizationId: ctx.organizationId }, select: { role: true } } } } },
  });
  return rows.map((d) => ({
    delegationId: d.id,
    delegatorId: d.delegatorId,
    delegatorName: d.delegator.name,
    delegatorRoles: d.delegator.roles.map((r) => r.role),
  }));
}

/** Everyone whose authority a run's decisions used: each decider, and each delegator decided for. */
export function authoritiesUsed(decisions: readonly { decidedById: string; onBehalfOfId: string | null }[]): string[] {
  return decisions.flatMap((d) => (d.onBehalfOfId ? [d.decidedById, d.onBehalfOfId] : [d.decidedById]));
}
