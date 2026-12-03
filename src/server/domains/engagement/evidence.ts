import type { Prisma } from "@/generated/prisma/client";
import { engagementVisibilityWhere, ENGAGEMENT_ACCESS_SELECT, requireOnEngagement, requirePermission, type RequestContext } from "@/server/authz/authorize";
import type { Db, Tx } from "@/server/db";
import { notFound } from "@/server/errors";

const SELECT = {
  ...ENGAGEMENT_ACCESS_SELECT,
  id: true,
  assessmentNumber: true,
  title: true,
  status: true,
  templatePublicationVersion: true,
} as const satisfies Prisma.EngagementAssessmentSelect;

export type EngagementEvidenceRecord = Prisma.EngagementAssessmentGetPayload<{ select: typeof SELECT }>;

export async function lockEngagementForEvidence(db: Db | Tx, ctx: RequestContext, id: string, forUpdate: boolean): Promise<EngagementEvidenceRecord> {
  requirePermission(ctx, "engagement.view");
  const found = await db.engagementAssessment.findFirst({ where: { id, organizationId: ctx.organizationId }, select: { id: true } });
  if (!found) throw notFound("Assessment");
  if (forUpdate && "$queryRaw" in db) await db.$queryRaw`SELECT 1 FROM "EngagementAssessment" WHERE "id" = ${found.id} FOR UPDATE`;
  const row = await db.engagementAssessment.findFirstOrThrow({ where: { id: found.id }, select: SELECT });
  requireOnEngagement(ctx, "engagement.view", row);
  return row;
}

export function engagementEvidenceVisibilityWhere(ctx: RequestContext): Prisma.EngagementAssessmentWhereInput {
  return engagementVisibilityWhere(ctx);
}