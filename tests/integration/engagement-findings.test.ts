import { beforeAll, describe, expect, it } from "vitest";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import {
  createEngagementAssessment,
  getEngagementDetail,
  saveEngagementResponse,
  submitEngagement,
  updateEngagementMetadata,
  withdrawEngagement,
} from "@/server/domains/engagement/service";
import { acceptProposedFinding, dismissProposedFinding } from "@/server/domains/finding/triage";
import { getFindingRiskProposal, proposeRiskFromFinding } from "@/server/domains/finding/proposal";
import {
  createFindingRule,
  createTemplate,
  createTemplateQuestion,
  createTemplateSection,
  decideTemplateStep,
  getTemplateDetail,
  submitTemplate,
} from "@/server/domains/template/service";
import { createTestOrg, riskInput } from "./helpers";

let org: Awaited<ReturnType<typeof createTestOrg>>;
let assessor: RequestContext;
let ciso: RequestContext;
const DECIDE = "Reviewed answers and scope for the demonstration assessment.";

beforeAll(async () => {
  org = await createTestOrg();
  assessor = await org.user("Eng Rule Assessor", ["RISK_ASSESSOR"]);
  ciso = await org.user("Eng Rule Ciso", ["CISO"]);
});

async function publishedTemplateWithFindingRule(actor: RequestContext) {
  const created = await createTemplate(actor, { name: "Finding rule template", description: "At least ten characters.", assessmentType: "IAM" });
  const section = await createTemplateSection(actor, created.id, { title: "IAM", description: "", sortOrder: 1, rowVersion: 1 });
  await createTemplateQuestion(actor, created.id, section.id, {
    questionKey: "mfa",
    prompt: "Is MFA enforced?",
    questionType: "YES_NO",
    sortOrder: 1,
    isMandatory: true,
    rowVersion: 1,
  });
  await createFindingRule(actor, created.id, {
    name: "mfa-gap",
    condition: { op: "eq", questionKey: "mfa", value: false },
    findingTitle: "MFA not enforced",
    findingText: "Multi-factor authentication is not enforced for this scope.",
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

describe("engagement finding rules runtime", () => {
  it("creates proposed findings on submit idempotently and supports triage", async () => {
    const templateId = await publishedTemplateWithFindingRule(assessor);
    const categoryId = org.category("Endpoint security").id;
    const created = await createEngagementAssessment(assessor, { title: "Finding rule engagement", templateId });
    const detail0 = await getEngagementDetail(assessor, created.assessmentNumber);
    await updateEngagementMetadata(assessor, created.assessmentNumber, {
      rowVersion: detail0.assessment.rowVersion,
      scopeStatement: "Scope covers the IAM control set for this test.",
      executiveSummary: "Executive summary for integration test engagement.",
    });
    await saveEngagementResponse(assessor, created.assessmentNumber, { questionKey: "mfa", value: false });
    const detail = await getEngagementDetail(assessor, created.assessmentNumber);
    await submitEngagement(assessor, created.assessmentNumber, { rowVersion: detail.assessment.rowVersion, contentSha256: detail.contentSha256! });
    const citations = await getDb().engagementAssessmentFinding.findMany({ where: { engagementAssessmentId: created.id } });
    expect(citations).toHaveLength(1);
    const finding = await getDb().finding.findUniqueOrThrow({ where: { id: citations[0]!.findingId } });
    expect(finding.status).toBe("PROPOSED");

    const manager = await org.user("Eng Rule Manager", ["CYBER_RISK_MANAGER"]);
    await acceptProposedFinding(manager, finding.id, { rowVersion: finding.rowVersion });
    const accepted = await getDb().finding.findUniqueOrThrow({ where: { id: finding.id } });
    expect(accepted.status).toBe("OPEN");

    const proposal = await getFindingRiskProposal(manager, accepted.findingNumber);
    const proposed = await proposeRiskFromFinding(manager, accepted.id, { ...proposal.prefill, ...riskInput(categoryId) });
    const risk = await getDb().risk.findFirstOrThrow({ where: { organizationId: org.organizationId, riskNumber: proposed.riskNumber } });
    expect(risk.lifecycleStatus).toBe("DRAFT");
    expect(risk.assessmentState).toBe("UNASSESSED");
    expect([risk.inherentScore, risk.residualScore, risk.targetScore, risk.currentAssessmentId]).toEqual([null, null, null, null]);
  });

  it("dismisses proposed findings when rules no longer match after re-evaluation", async () => {
    const templateId = await publishedTemplateWithFindingRule(assessor);
    const created = await createEngagementAssessment(assessor, { title: "Dismiss finding engagement", templateId });
    await updateEngagementMetadata(assessor, created.assessmentNumber, {
      rowVersion: 1,
      scopeStatement: "Scope covers the IAM control set for this test.",
      executiveSummary: "Executive summary for integration test engagement.",
    });
    await saveEngagementResponse(assessor, created.assessmentNumber, { questionKey: "mfa", value: false });
    let detail = await getEngagementDetail(assessor, created.assessmentNumber);
    await submitEngagement(assessor, created.assessmentNumber, { rowVersion: detail.assessment.rowVersion, contentSha256: detail.contentSha256! });
    const citation = await getDb().engagementAssessmentFinding.findFirstOrThrow({ where: { engagementAssessmentId: created.id } });
    detail = await getEngagementDetail(assessor, created.assessmentNumber);
    await withdrawEngagement(assessor, created.assessmentNumber, { rowVersion: detail.assessment.rowVersion, reason: "Update MFA answer before resubmitting for review." });
    await saveEngagementResponse(assessor, created.assessmentNumber, { questionKey: "mfa", value: true });
    detail = await getEngagementDetail(assessor, created.assessmentNumber);
    await submitEngagement(assessor, created.assessmentNumber, { rowVersion: detail.assessment.rowVersion, contentSha256: detail.contentSha256! });
    const finding = await getDb().finding.findUniqueOrThrow({ where: { id: citation.findingId } });
    expect(finding.status).toBe("DISMISSED");
  });

  it("refuses triage without manage permission", async () => {
    const templateId = await publishedTemplateWithFindingRule(assessor);
    const created = await createEngagementAssessment(assessor, { title: "Triage auth engagement", templateId });
    await updateEngagementMetadata(assessor, created.assessmentNumber, {
      rowVersion: 1,
      scopeStatement: "Scope covers the IAM control set for this test.",
      executiveSummary: "Executive summary for integration test engagement.",
    });
    await saveEngagementResponse(assessor, created.assessmentNumber, { questionKey: "mfa", value: false });
    const detail = await getEngagementDetail(assessor, created.assessmentNumber);
    await submitEngagement(assessor, created.assessmentNumber, { rowVersion: detail.assessment.rowVersion, contentSha256: detail.contentSha256! });
    const citation = await getDb().engagementAssessmentFinding.findFirstOrThrow({ where: { engagementAssessmentId: created.id } });
    const proposedFinding = await getDb().finding.findUniqueOrThrow({ where: { id: citation.findingId } });
    const reader = await org.user("Eng Rule Reader", ["SECURITY_ANALYST"]);
    await expect(
      dismissProposedFinding(reader, citation.findingId, { rowVersion: proposedFinding.rowVersion, rationale: "Should not allow reader to dismiss proposed findings." }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});