import type { RequestContext } from "@/server/authz/authorize";
import type { Tx } from "@/server/db";
import { allocateIdentifier } from "@/server/domains/ids";
import { publishVendorIntakeStarterTemplate } from "@/server/domains/template/service";
import { VENDOR_INTAKE_QUESTIONS } from "@/lib/vendor-intake";

export const VENDOR_INTAKE_TEMPLATE_NAME = "Vendor intake";
export { VENDOR_INTAKE_QUESTIONS };

/** Ensures the organization has a published vendor intake template (idempotent). Returns template id and publication id. */
export async function ensureVendorIntakeTemplate(tx: Tx, ctx: RequestContext): Promise<{ templateId: string; publicationId: string }> {
  const existing = await tx.assessmentTemplate.findFirst({
    where: { organizationId: ctx.organizationId, assessmentType: "VENDOR_INTAKE", name: VENDOR_INTAKE_TEMPLATE_NAME },
    select: { id: true, publications: { orderBy: { version: "desc" }, take: 1, select: { id: true } } },
  });
  if (existing?.publications[0]) {
    return { templateId: existing.id, publicationId: existing.publications[0].id };
  }

  let templateId = existing?.id;
  if (!templateId) {
    const templateNumber = await allocateIdentifier(tx, ctx.organizationId, "ASSESSMENT_TEMPLATE");
    const template = await tx.assessmentTemplate.create({
      data: {
        organizationId: ctx.organizationId,
        templateNumber,
        name: VENDOR_INTAKE_TEMPLATE_NAME,
        description: "Standard third-party intake questionnaire. Routing for security, privacy and legal reviews is derived from answers.",
        assessmentType: "VENDOR_INTAKE",
        isStarter: true,
        status: "DRAFT",
        createdById: ctx.userId,
      },
    });
    templateId = template.id;
    const section = await tx.templateSection.create({
      data: {
        organizationId: ctx.organizationId,
        templateId: template.id,
        title: "Intake",
        description: "Vendor onboarding intake",
        sortOrder: 1,
        createdById: ctx.userId,
      },
    });
    await tx.templateQuestion.createMany({
      data: VENDOR_INTAKE_QUESTIONS.map((q, i) => ({
        organizationId: ctx.organizationId,
        templateId: template.id,
        sectionId: section.id,
        questionKey: q.questionKey,
        prompt: q.prompt,
        questionType: q.questionType,
        config: "choices" in q ? { choices: q.choices } : {},
        sortOrder: i + 1,
        isMandatory: q.isMandatory,
        createdById: ctx.userId,
      })),
    });
  }

  const publication = await tx.templatePublication.findFirst({
    where: { templateId },
    orderBy: { version: "desc" },
    select: { id: true },
  });
  if (publication) return { templateId, publicationId: publication.id };

  const { publicationId } = await publishVendorIntakeStarterTemplate(tx, ctx, templateId);
  return { templateId, publicationId };
}