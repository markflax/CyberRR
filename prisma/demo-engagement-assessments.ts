import type { RequestContext } from "@/server/authz/authorize";
import type { Tx } from "@/server/db";

/** One in-progress demo assessment on a published starter template (G15). */
export async function seedDemoEngagementAssessments(tx: Tx, ctx: RequestContext) {
  const existing = await tx.engagementAssessment.count({ where: { organizationId: ctx.organizationId } });
  if (existing > 0) return;
  const template = await tx.assessmentTemplate.findFirst({
    where: { organizationId: ctx.organizationId, publications: { some: {} } },
    orderBy: { updatedAt: "desc" },
    select: { id: true, assessmentType: true, publications: { orderBy: { version: "desc" }, take: 1, select: { id: true, version: true } } },
  });
  if (!template?.publications[0]) return;
  const scoring = await tx.scoringModelVersion.findFirst({ where: { organizationId: ctx.organizationId, isActive: true }, select: { id: true } });
  if (!scoring) return;
  const { allocateIdentifier } = await import("@/server/domains/ids");
  const assessmentNumber = await allocateIdentifier(tx, ctx.organizationId, "ENGAGEMENT_ASSESSMENT");
  const pub = template.publications[0];
  const created = await tx.engagementAssessment.create({
    data: {
      organizationId: ctx.organizationId,
      assessmentNumber,
      title: "Demo enterprise assessment",
      description: "Demonstration engagement in progress.",
      assessmentType: template.assessmentType,
      status: "DRAFT",
      templateId: template.id,
      templatePublicationId: pub.id,
      templatePublicationVersion: pub.version,
      scoringModelVersionId: scoring.id,
      scopeStatement: "Demo scope: sample business unit and crown-jewel assets.",
      executiveSummary: "Demonstration only; answers are not evidence of compliance.",
      assessorId: ctx.userId,
      createdById: ctx.userId,
    },
    select: { id: true },
  });
  await tx.engagementAssessment.update({ where: { id: created.id }, data: { status: "IN_PROGRESS" } });
}