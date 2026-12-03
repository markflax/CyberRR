import type { AssessmentType } from "@/generated/prisma/enums";
import type { RequestContext } from "@/server/authz/authorize";
import type { Tx } from "@/server/db";
import { allocateIdentifier } from "@/server/domains/ids";

/** Original starter templates (18). Each is labelled isStarter and ships with one section and two questions. */
const STARTERS: { assessmentType: AssessmentType; name: string; description: string; q1: string; q2: string }[] = [
  { assessmentType: "ENTERPRISE_CYBER", name: "Enterprise cybersecurity risk", description: "Starter template for enterprise-wide cyber risk identification. Review before use.", q1: "Has the organization defined its risk appetite for cyber risk?", q2: "Are crown-jewel assets identified and maintained?" },
  { assessmentType: "BUSINESS_APPLICATION", name: "Business application risk", description: "Starter template for in-house and SaaS applications. Review before use.", q1: "Is data classification recorded for this application?", q2: "Are privileged access rights reviewed at least quarterly?" },
  { assessmentType: "CLOUD_SECURITY", name: "Cloud security risk", description: "Starter template for IaaS and PaaS workloads. Review before use.", q1: "Is the cloud shared responsibility model documented?", q2: "Are storage buckets restricted from public access by default?" },
  { assessmentType: "INFRASTRUCTURE", name: "Infrastructure risk", description: "Starter template for servers, networks and platforms. Review before use.", q1: "Is patching performed within the defined SLA?", q2: "Are administrative interfaces reachable only over managed networks?" },
  { assessmentType: "DATA_PRIVACY", name: "Data privacy risk", description: "Starter template for personal data processing. Review before use.", q1: "Is a lawful basis recorded for each processing purpose?", q2: "Can individuals exercise access and erasure rights through a defined process?" },
  { assessmentType: "AI_ML", name: "AI and machine learning risk", description: "Starter template for models in production. Review before use.", q1: "Is training data documented and versioned?", q2: "Are model outputs reviewed before high-impact decisions?" },
  { assessmentType: "THIRD_PARTY", name: "Third-party risk", description: "Starter template for material vendors. Review before use.", q1: "Is the vendor tier recorded and justified?", q2: "Does the contract require notification of security incidents?" },
  { assessmentType: "BCDR", name: "Business continuity and disaster recovery", description: "Starter template for continuity planning. Review before use.", q1: "Are recovery time objectives stated for critical processes?", q2: "Was a table-top or failover test completed in the last year?" },
  { assessmentType: "RANSOMWARE_READINESS", name: "Ransomware readiness", description: "Starter template for ransomware preparedness. Review before use.", q1: "Are immutable backups tested on a schedule?", q2: "Is multifactor authentication required on remote access?" },
  { assessmentType: "IAM", name: "Identity and access management", description: "Starter template for workforce and machine identity. Review before use.", q1: "Are dormant accounts disabled within the defined period?", q2: "Is privileged access session-recorded where required?" },
  { assessmentType: "DATA_PROTECTION", name: "Data protection", description: "Starter template for data at rest and in transit. Review before use.", q1: "Is encryption applied to sensitive data at rest?", q2: "Are TLS settings reviewed when services change?" },
  { assessmentType: "MERGERS_ACQUISITIONS", name: "Mergers and acquisitions", description: "Starter template for due diligence on acquisitions. Review before use.", q1: "Has cyber due diligence scope been agreed with legal?", q2: "Are integration risks tracked until closure?" },
  { assessmentType: "REGULATORY_COMPLIANCE", name: "Regulatory compliance", description: "Starter template for applicable regulations. Review before use.", q1: "Are applicable regulations recorded with scope?", q2: "Are material compliance gaps owned with target dates?" },
  { assessmentType: "SECURITY_ARCHITECTURE", name: "Security architecture review", description: "Starter template for solution design reviews. Review before use.", q1: "Is threat modeling performed before production?", q2: "Are security controls traceable to requirements?" },
  { assessmentType: "NEW_TECHNOLOGY", name: "New technology deployment", description: "Starter template for emerging technology adoption. Review before use.", q1: "Is a security review required before production use?", q2: "Are data flows to external models or APIs documented?" },
  { assessmentType: "VULNERABILITY", name: "Vulnerability risk", description: "Starter template for vulnerability exposure. Review before use.", q1: "Are critical vulnerabilities remediated within SLA?", q2: "Is scanning coverage documented for in-scope assets?" },
  { assessmentType: "CROWN_JEWEL", name: "Crown jewel assessment", description: "Starter template for crown-jewel assets. Review before use.", q1: "Is the crown-jewel designation approved by the business owner?", q2: "Are additional controls applied beyond the standard baseline?" },
  { assessmentType: "PROJECT_SECURITY", name: "Project security assessment", description: "Starter template for project delivery. Review before use.", q1: "Is a security representative named on the project?", q2: "Are security requirements in the acceptance criteria?" },
];

export async function seedStarterTemplates(tx: Tx, ctx: RequestContext) {
  const existing = await tx.assessmentTemplate.count({ where: { organizationId: ctx.organizationId, isStarter: true } });
  if (existing >= STARTERS.length) return;
  for (const s of STARTERS) {
    const found = await tx.assessmentTemplate.findFirst({ where: { organizationId: ctx.organizationId, name: s.name, isStarter: true } });
    if (found) continue;
    const templateNumber = await allocateIdentifier(tx, ctx.organizationId, "ASSESSMENT_TEMPLATE");
    const template = await tx.assessmentTemplate.create({
      data: {
        organizationId: ctx.organizationId,
        templateNumber,
        name: s.name,
        description: s.description,
        assessmentType: s.assessmentType,
        isStarter: true,
        createdById: ctx.userId,
      },
    });
    const section = await tx.templateSection.create({
      data: { organizationId: ctx.organizationId, templateId: template.id, title: "Scope", description: "Initial questions", sortOrder: 1, createdById: ctx.userId },
    });
    await tx.templateQuestion.createMany({
      data: [
        {
          organizationId: ctx.organizationId,
          templateId: template.id,
          sectionId: section.id,
          questionKey: "scope_1",
          prompt: s.q1,
          questionType: "YES_NO",
          sortOrder: 1,
          isMandatory: true,
          createdById: ctx.userId,
        },
        {
          organizationId: ctx.organizationId,
          templateId: template.id,
          sectionId: section.id,
          questionKey: "scope_2",
          prompt: s.q2,
          questionType: "YES_NO",
          sortOrder: 2,
          isMandatory: false,
          createdById: ctx.userId,
        },
      ],
    });
  }
}