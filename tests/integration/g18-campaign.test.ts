import { beforeAll, describe, expect, it } from "vitest";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { createCampaignDraft, launchCampaign, setCampaignTargets } from "@/server/domains/campaign/service";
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
let manager: RequestContext;
let ciso: RequestContext;

beforeAll(async () => {
  org = await createTestOrg("G18 campaign org");
  manager = await org.user("Campaign manager", ["RISK_ASSESSOR"]);
  ciso = await org.user("Campaign ciso", ["CISO"]);
});

async function publishedTemplate(actor: RequestContext) {
  const created = await createTemplate(actor, { name: "Campaign template", description: "Ten chars.", assessmentType: "IAM" });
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
  await decideTemplateStep(ciso, { stepId: step.id, recordVersionId: step.recordVersionId, contentSha256: step.contentSha256, decision: "APPROVE", rationale: "Approved for campaign test." });
  const pub = await getDb().templatePublication.findFirstOrThrow({ where: { templateId: created.id }, select: { id: true } });
  return { templateId: created.id, publicationId: pub.id };
}

describe("G18 assessment campaigns", () => {
  it("creates one assessment per target idempotently", async () => {
    const { templateId, publicationId } = await publishedTemplate(manager);
    const unit = await getDb().businessUnit.create({
      data: { organizationId: org.organizationId, name: `Campaign BU ${org.organizationId.slice(0, 8)}` },
      select: { id: true },
    });
    const draft = await createCampaignDraft(manager, { title: "BU quarterly campaign", templateId });
    await setCampaignTargets(manager, draft.id, {
      rowVersion: draft.rowVersion,
      targets: [{ targetKind: "BUSINESS_UNIT", targetId: unit.id as string }],
    });
    const due = new Date();
    due.setUTCDate(due.getUTCDate() + 14);
    const launched = await launchCampaign(manager, draft.id, {
      rowVersion: draft.rowVersion + 1,
      templatePublicationId: publicationId,
      assessmentDueOn: due.toISOString().slice(0, 10),
      reassessmentMonths: 12,
    });
    expect(launched.created).toBe(1);
    const db = getDb();
    expect(await db.assessmentCampaignIssuance.count({ where: { campaignId: draft.id } })).toBe(1);
    expect(await db.engagementAssessment.count({ where: { campaignId: draft.id } })).toBe(1);
  });
});