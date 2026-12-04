/**
 * DEMONSTRATION ASSESSMENT TEMPLATE (G14).
 *
 * The cyber risk manager builds a custom template with a conditional follow-up question, submits
 * it, and the CISO (who did not edit it) approves it, publishing version 1.
 */
import type { RequestContext } from "@/server/authz/authorize";
import type { Db } from "@/server/db";
import { createQuestionRule, createTemplate, createTemplateQuestion, createTemplateSection, decideTemplateStep, getTemplateDetail, submitTemplate } from "@/server/domains/template/service";
import { seedStarterTemplates } from "@/server/domains/template/starter-templates";
import { seedVendorQuestionnaireTemplates } from "@/server/domains/vendor/questionnaire-starters";

const DECIDE = "Reviewed the questionnaire structure and wording (demo).";

export async function seedDemoAssessmentTemplates(db: Db, as: (key: string) => RequestContext) {
  const prep = as("marcus");
  const ciso = as("dana");
  await db.$transaction(async (tx) => {
    await seedStarterTemplates(tx, prep);
    await seedVendorQuestionnaireTemplates(tx, prep);
  });

  const custom = await createTemplate(prep, {
    name: "Venue operations security review (demo)",
    description: "Custom template for the demonstration organization's venue technology operations. Fictional content.",
    assessmentType: "BUSINESS_APPLICATION",
  });

  const section = await createTemplateSection(prep, custom.id, { title: "Access and resilience", description: "Demo section", sortOrder: 1, rowVersion: 1 });
  const q1 = await createTemplateQuestion(prep, custom.id, section.id, {
    questionKey: "mfa_enabled",
    prompt: "Is multifactor authentication enforced for privileged access?",
    helpText: "",
    questionType: "YES_NO",
    sortOrder: 1,
    isMandatory: true,
    rowVersion: 1,
  });
  const q2 = await createTemplateQuestion(prep, custom.id, section.id, {
    questionKey: "mfa_gap_detail",
    prompt: "Which systems still lack MFA on privileged accounts?",
    helpText: "Shown when MFA is not enforced everywhere.",
    questionType: "FREE_TEXT",
    sortOrder: 2,
    isMandatory: false,
    rowVersion: 1,
  });
  await createQuestionRule(prep, custom.id, {
    kind: "FOLLOW_UP",
    targetQuestionId: q1.id,
    followUpQuestionId: q2.id,
    condition: { op: "eq", questionKey: "mfa_enabled", value: false },
  });

  const detail = await getTemplateDetail(prep, custom.id);
  await submitTemplate(prep, custom.id, { rowVersion: detail.template.rowVersion, contentSha256: detail.contentSha256 });
  const step = await db.approvalStep.findFirstOrThrow({
    where: { status: "PENDING", instance: { assessmentTemplateId: custom.id, status: "IN_PROGRESS" } },
    select: { id: true, recordVersionId: true, contentSha256: true },
  });
  await decideTemplateStep(ciso, { stepId: step.id, recordVersionId: step.recordVersionId, contentSha256: step.contentSha256, decision: "APPROVE", rationale: DECIDE });
  return custom.id;
}