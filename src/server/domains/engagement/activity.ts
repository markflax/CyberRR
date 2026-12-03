import { ENGAGEMENT_ACCESS_SELECT, requireOnEngagement, type RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { notFound } from "@/server/errors";

const AUDIT_TYPE = "EngagementAssessment";

export async function listEngagementActivity(ctx: RequestContext, assessmentId: string, take = 200) {
  const row = await getDb().engagementAssessment.findFirst({
    where: { id: assessmentId, organizationId: ctx.organizationId },
    select: ENGAGEMENT_ACCESS_SELECT,
  });
  if (!row) throw notFound("Assessment");
  requireOnEngagement(ctx, "engagement.view", row);
  return getDb().auditEvent.findMany({
    where: { organizationId: ctx.organizationId, recordType: AUDIT_TYPE, recordId: assessmentId },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    take,
  });
}