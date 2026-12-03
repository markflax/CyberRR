import { beforeAll, describe, expect, it } from "vitest";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import {
  createEngagementAssessment,
  decideEngagementStep,
  getEngagementDetail,
  saveEngagementResponse,
  submitEngagement,
  updateEngagementMetadata,
} from "@/server/domains/engagement/service";
import {
  createTemplate,
  createTemplateQuestion,
  createTemplateSection,
  decideTemplateStep,
  getTemplateDetail,
  submitTemplate,
} from "@/server/domains/template/service";
import { createTestOrg } from "./helpers";

let org: Awaited<ReturnType<typeof createTestOrg>>;
let assessor: RequestContext;
let ciso: RequestContext;
const DECIDE = "Reviewed answers and scope for the demonstration assessment.";

beforeAll(async () => {
  org = await createTestOrg();
  assessor = await org.user("Eng Assessor", ["RISK_ASSESSOR"]);
  ciso = await org.user("Eng Ciso", ["CISO"]);
});

async function publishedTemplate(actor: RequestContext) {
  const created = await createTemplate(actor, { name: "Engagement integration template", description: "At least ten characters.", assessmentType: "IAM" });
  const section = await createTemplateSection(actor, created.id, { title: "IAM", description: "", sortOrder: 1, rowVersion: 1 });
  await createTemplateQuestion(actor, created.id, section.id, {
    questionKey: "mfa",
    prompt: "Is MFA enforced?",
    questionType: "YES_NO",
    sortOrder: 1,
    isMandatory: true,
    rowVersion: 1,
  });
  const detail = await getTemplateDetail(actor, created.id);
  await submitTemplate(actor, created.id, { rowVersion: detail.template.rowVersion, contentSha256: detail.contentSha256 });
  const step = await getDb().approvalStep.findFirstOrThrow({
    where: { instance: { assessmentTemplateId: created.id, status: "IN_PROGRESS" } },
    select: { id: true, recordVersionId: true, contentSha256: true },
  });
  await decideTemplateStep(ciso, { stepId: step.id, recordVersionId: step.recordVersionId, contentSha256: step.contentSha256, decision: "APPROVE", rationale: DECIDE });
  return created.id;
}

describe("engagement assessments", () => {
  it("creates, answers, submits and approves with version binding", async () => {
    const templateId = await publishedTemplate(assessor);
    const created = await createEngagementAssessment(assessor, { title: "Integration engagement", templateId });
    const detail0 = await getEngagementDetail(assessor, created.assessmentNumber);
    await updateEngagementMetadata(assessor, created.assessmentNumber, {
      rowVersion: detail0.assessment.rowVersion,
      scopeStatement: "Scope covers the IAM control set for this test.",
      executiveSummary: "Executive summary for integration test engagement.",
    });
    await saveEngagementResponse(assessor, created.assessmentNumber, { questionKey: "mfa", value: true });
    let detail = await getEngagementDetail(assessor, created.assessmentNumber);
    await submitEngagement(assessor, created.assessmentNumber, { rowVersion: detail.assessment.rowVersion, contentSha256: detail.contentSha256! });
    const step = await getDb().approvalStep.findFirstOrThrow({
      where: { instance: { engagementAssessmentId: created.id, status: "IN_PROGRESS" } },
      select: { id: true, recordVersionId: true, contentSha256: true },
    });
    await decideEngagementStep(ciso, { stepId: step.id, recordVersionId: step.recordVersionId, contentSha256: step.contentSha256, decision: "APPROVE", rationale: DECIDE });
    detail = await getEngagementDetail(assessor, created.assessmentNumber);
    expect(detail.assessment.status).toBe("APPROVED");
    expect(detail.assessment.approvedRecordVersionId).toBeTruthy();
    expect(detail.assessment.scoringModelVersionId).toBeTruthy();
  });

  it("refuses stale responses", async () => {
    const templateId = await publishedTemplate(assessor);
    const created = await createEngagementAssessment(assessor, { title: "Stale engagement", templateId });
    await saveEngagementResponse(assessor, created.assessmentNumber, { questionKey: "mfa", value: false, rowVersion: 1 });
    const row = await getDb().engagementAssessmentResponse.findFirstOrThrow({ where: { assessmentId: created.id } });
    await getDb().engagementAssessmentResponse.update({ where: { id: row.id }, data: { rowVersion: 2 } });
    await expect(saveEngagementResponse(assessor, created.assessmentNumber, { questionKey: "mfa", value: true, rowVersion: 1 })).rejects.toMatchObject({ code: "CONFLICT" });
  });
});