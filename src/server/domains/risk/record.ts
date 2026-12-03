import { label as words } from "@/lib/format";
import { listRiskActivity } from "@/server/audit/query";
import { can, canOnRisk, canViewRisk, requireOnRisk, RISK_ACCESS_SELECT, riskVisibilityWhere, type RequestContext } from "@/server/authz/authorize";
import { getDb, type Db, type Tx } from "@/server/db";
import { notFound } from "@/server/errors";
import { listExceptionsForRisk } from "@/server/domains/exception/service";
import { listRiskInventory } from "@/server/domains/inventory/service";
import type { RecordAdapter } from "@/server/platform/records/types";
import { searchVisible } from "@/server/platform/search/match";

/** The risk module's adapter in the record registry. Every answer comes from the risk module's own visibility rules. */

const href = (riskNumber: string) => `/risks/${riskNumber}`;

async function findVisible(db: Db | Tx, ctx: RequestContext, id: string) {
  const risk = await db.risk.findFirst({
    where: { id, organizationId: ctx.organizationId },
    select: { ...RISK_ACCESS_SELECT, id: true, riskNumber: true, title: true },
  });
  if (!risk || !canViewRisk(ctx, risk)) throw notFound("Risk");
  return risk;
}

export const riskRecords: RecordAdapter<"RISK"> = {
  type: "RISK",
  noun: "Risk",
  href,
  async find(db, ctx, id) {
    const risk = await findVisible(db, ctx, id);
    return {
      type: "RISK",
      id: risk.id,
      label: risk.riskNumber,
      title: risk.title,
      href: href(risk.riskNumber),
      classification: risk.classification,
      audit: { prefix: "risk", recordType: "Risk" },
      can: () => canOnRisk(ctx, "risk.comment", risk),
      require: () => requireOnRisk(ctx, "risk.comment", risk),
    };
  },
  async canView(ctx, id) {
    const risk = await getDb().risk.findFirst({ where: { id, organizationId: ctx.organizationId }, select: RISK_ACCESS_SELECT });
    return !!risk && canViewRisk(ctx, risk);
  },
  visibilityWhere: riskVisibilityWhere,
  async search(ctx, query, limit) {
    if (!can(ctx, "risk.view")) return [];
    const rows = await searchVisible("Risk", ctx.organizationId, query, limit, (ids) =>
      getDb().risk.findMany({ where: { AND: [riskVisibilityWhere(ctx), { id: { in: ids } }] }, select: { id: true, riskNumber: true, title: true, classification: true } }),
    );
    return rows.map((r) => ({ type: "RISK", id: r.id, label: r.riskNumber, title: r.title, href: href(r.riskNumber), classification: r.classification }));
  },
  async listRelated(ctx, id) {
    const [{ rows, hidden }, inventory] = await Promise.all([listExceptionsForRisk(ctx, id), listRiskInventory(ctx, id)]);
    return {
      rows: [
        ...rows.map(({ exception: e, relationship }) => ({
          type: "EXCEPTION" as const,
          id: e.id,
          label: e.exceptionNumber,
          title: e.title,
          href: `/exceptions/${e.exceptionNumber}`,
          classification: e.classification,
          relationship: words(relationship),
        })),
        ...inventory.assets.rows.map((a) => ({
          type: "ASSET" as const,
          id: a.id,
          label: a.assetNumber,
          title: a.name,
          href: `/inventory/assets/${a.assetNumber}`,
          classification: a.classification,
          relationship: "Affected asset",
        })),
        ...inventory.processes.rows.map((p) => ({
          type: "BUSINESS_PROCESS" as const,
          id: p.id,
          label: p.processNumber,
          title: p.name,
          href: `/inventory/processes/${p.processNumber}`,
          classification: p.classification,
          relationship: "Affected business process",
        })),
      ],
      hidden: hidden + inventory.assets.hidden + inventory.processes.hidden,
    };
  },
  activity: listRiskActivity,
  commentArc: (id) => ({ riskId: id }),
};
