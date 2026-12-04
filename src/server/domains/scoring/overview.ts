import { requirePermission, type RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { getActiveScoringDefinition } from "./repository";

/**
 * Methodology in force, with its history and any proposals awaiting a decision. Requires risk.view.
 * Proposals are reviewed on the methodology page; this read model changes nothing.
 */
export async function getMethodologyOverview(ctx: RequestContext) {
  requirePermission(ctx, "risk.view");
  const db = getDb();
  const activeModel = await db.organization.findFirst({
    where: { id: ctx.organizationId },
    select: { activeRiskScoringModelId: true },
  });
  const scoringModelId = activeModel?.activeRiskScoringModelId;
  const [definition, versions, appetite, appetiteHistory] = await Promise.all([
    getActiveScoringDefinition(db, ctx.organizationId),
    scoringModelId
      ? db.scoringModelVersion.findMany({
      where: { organizationId: ctx.organizationId, scoringModelId },
      orderBy: [{ version: "desc" }],
      select: {
        id: true,
        version: true,
        isActive: true,
        status: true,
        effectiveFrom: true,
        changeSummary: true,
        decisionRationale: true,
        createdAt: true,
        createdById: true,
        scoringModel: { select: { name: true } },
        createdBy: { select: { name: true } },
        approvedBy: { select: { name: true } },
        rejectedBy: { select: { name: true } },
        levels: {
          select: { kind: true, value: true, label: true, definition: true },
          orderBy: [{ kind: "asc" }, { value: "asc" }],
        },
        bands: { select: { rating: true, minScore: true, maxScore: true }, orderBy: { minScore: "asc" } },
        _count: { select: { assessments: true } },
      },
    })
      : Promise.resolve([]),
    db.appetiteStatement.findMany({
      where: { organizationId: ctx.organizationId, isActive: true },
      orderBy: [{ categoryId: { sort: "asc", nulls: "first" } }, { name: "asc" }],
      include: { category: { select: { name: true } } },
    }),
    db.appetiteStatement.findMany({
      where: { organizationId: ctx.organizationId },
      orderBy: [{ createdAt: "desc" }],
      include: {
        category: { select: { name: true } },
        createdBy: { select: { name: true } },
        approvedBy: { select: { name: true } },
        rejectedBy: { select: { name: true } },
      },
    }),
  ]);
  return { definition, versions, appetite, appetiteHistory };
}
