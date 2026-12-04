import type { AssessmentType } from "@/generated/prisma/enums";
import type { RequestContext } from "@/server/authz/authorize";
import type { Tx } from "@/server/db";
import { allocateIdentifier } from "@/server/domains/ids";

/** Original vendor questionnaire starters (G23). SIG and CAIQ are not shipped; import under licence separately. */
const VENDOR_QUESTIONNAIRES: {
  assessmentType: AssessmentType;
  name: string;
  description: string;
  questions: string[];
}[] = [
  {
    assessmentType: "THIRD_PARTY",
    name: "Vendor questionnaire: NIST CSF alignment",
    description: "Starter vendor questionnaire aligned to NIST CSF outcomes. Review before use. Not a licensed SIG or CAIQ copy.",
    questions: [
      "Does the vendor identify and prioritize cybersecurity risks?",
      "Are security controls implemented and monitored for critical services?",
      "Is there a documented process to detect and respond to security events?",
    ],
  },
  {
    assessmentType: "DATA_PRIVACY",
    name: "Vendor questionnaire: privacy and data protection",
    description: "Starter questionnaire for vendors processing personal or sensitive data. Review before use.",
    questions: [
      "Is the legal basis for processing documented for each purpose?",
      "Can data subjects exercise access and erasure rights through a defined process?",
      "Are subprocessors disclosed and contractually bound to the same protections?",
    ],
  },
  {
    assessmentType: "AI_ML",
    name: "Vendor questionnaire: AI security",
    description: "Starter questionnaire for vendors using AI on your data or in your services. Review before use.",
    questions: [
      "Is training and inference data documented and access-controlled?",
      "Are model outputs reviewed before high-impact automated decisions?",
      "Can the vendor confirm your data is not used to train general-purpose models without consent?",
    ],
  },
  {
    assessmentType: "BCDR",
    name: "Vendor questionnaire: business continuity",
    description: "Starter questionnaire for continuity and recovery capabilities. Review before use.",
    questions: [
      "Are recovery time and point objectives stated for the service you receive?",
      "Was a failover or table-top test completed in the last twelve months?",
      "Are dependencies on single regions or providers documented?",
    ],
  },
  {
    assessmentType: "VULNERABILITY",
    name: "Vendor questionnaire: software supply chain",
    description: "Starter questionnaire for software supply chain and secure development practices. Review before use.",
    questions: [
      "Does the vendor maintain a software bill of materials for releases you consume?",
      "Are critical vulnerabilities remediated within the vendor's published SLA?",
      "Is secure development training required for engineers who build your integration?",
    ],
  },
  {
    assessmentType: "SECURITY_ARCHITECTURE",
    name: "Vendor questionnaire: secure development",
    description: "Starter questionnaire for secure engineering practices. Review before use.",
    questions: [
      "Is threat modeling performed before material architecture changes?",
      "Are production changes gated by code review and automated security testing?",
      "Are secrets and keys stored in a dedicated vault, not in source code?",
    ],
  },
];

export async function seedVendorQuestionnaireTemplates(tx: Tx, ctx: RequestContext) {
  for (const q of VENDOR_QUESTIONNAIRES) {
    const existing = await tx.assessmentTemplate.findFirst({
      where: { organizationId: ctx.organizationId, name: q.name, isStarter: true },
    });
    if (existing) continue;
    const templateNumber = await allocateIdentifier(tx, ctx.organizationId, "ASSESSMENT_TEMPLATE");
    const template = await tx.assessmentTemplate.create({
      data: {
        organizationId: ctx.organizationId,
        templateNumber,
        name: q.name,
        description: q.description,
        assessmentType: q.assessmentType,
        isStarter: true,
        createdById: ctx.userId,
      },
    });
    const section = await tx.templateSection.create({
      data: {
        organizationId: ctx.organizationId,
        templateId: template.id,
        title: "Vendor questionnaire",
        description: "Recorded by staff on the vendor's behalf until the vendor portal is enabled.",
        sortOrder: 1,
        createdById: ctx.userId,
      },
    });
    await tx.templateQuestion.createMany({
      data: q.questions.map((prompt, i) => ({
        organizationId: ctx.organizationId,
        templateId: template.id,
        sectionId: section.id,
        questionKey: `vq_${i + 1}`,
        prompt,
        questionType: "YES_NO" as const,
        sortOrder: i + 1,
        isMandatory: true,
        createdById: ctx.userId,
      })),
    });
  }
}