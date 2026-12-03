import { z } from "zod";
import { canViewRisk, requireOrganizationWide, requirePermission, RISK_ACCESS_SELECT, type RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { notFound } from "@/server/errors";
import { parse } from "@/server/validation";

const blank = (v: unknown) => (v === "" || v == null ? undefined : v);

export const auditQuerySchema = z.object({
  page: z.preprocess(blank, z.coerce.number().int().min(1).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(100).default(50)),
  recordType: z.preprocess(blank, z.string().max(64).optional()),
  action: z.preprocess(blank, z.string().max(64).optional()),
  q: z.preprocess(blank, z.string().trim().max(100).optional()),
  actorType: z.preprocess(blank, z.enum(["USER", "SYSTEM", "INTEGRATION"]).optional()),
});

/**
 * Organization-wide audit history. Requires audit.view. `recordTypes`, when given, limits the
 * history to those record types (a module's own history); a record type filter outside them
 * matches nothing.
 */
export async function listAuditEvents(ctx: RequestContext, raw: unknown, recordTypes?: readonly string[]) {
  requirePermission(ctx, "audit.view");
  requireOrganizationWide(ctx);
  const query = parse(auditQuerySchema, raw);
  const recordType = recordTypes
    ? query.recordType
      ? recordTypes.includes(query.recordType)
        ? query.recordType
        : "__none__"
      : { in: [...recordTypes] }
    : query.recordType;
  const where = {
    organizationId: ctx.organizationId,
    ...(recordType ? { recordType } : {}),
    ...(query.action ? { action: { startsWith: query.action } } : {}),
    ...(query.actorType ? { actorType: query.actorType } : {}),
    ...(query.q
      ? {
          OR: [
            { recordLabel: { contains: query.q, mode: "insensitive" as const } },
            { actorLabel: { contains: query.q, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };
  const db = getDb();
  const [total, rows] = await Promise.all([
    db.auditEvent.count({ where }),
    db.auditEvent.findMany({
      where,
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);
  return { rows, total, page: query.page, pageSize: query.pageSize };
}

/**
 * Activity history for one risk: events on the risk itself and on its assessments,
 * approvals and treatments. Available to anyone who can view the risk.
 */
export async function listRiskActivity(ctx: RequestContext, riskId: string, take = 200) {
  const db = getDb();
  const risk = await db.risk.findFirst({
    where: { id: riskId, organizationId: ctx.organizationId },
    select: {
      ...RISK_ACCESS_SELECT,
      assessments: { select: { id: true, controls: { select: { id: true } } } },
      approvals: { select: { id: true } },
      treatments: { select: { id: true } },
    },
  });
  if (!risk || !canViewRisk(ctx, risk)) throw notFound("Risk");
  const ids = [riskId, ...risk.assessments.flatMap((a) => [a.id, ...a.controls.map((c) => c.id)]), ...risk.approvals.map((a) => a.id), ...risk.treatments.map((t) => t.id)];
  return db.auditEvent.findMany({
    where: { organizationId: ctx.organizationId, recordId: { in: ids } },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    take,
  });
}
