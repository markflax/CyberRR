import { Client } from "pg";
import { beforeAll, describe, expect, it } from "vitest";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { parseTemplateContent } from "@/server/domains/template/rules";
import {
  createTemplate,
  createTemplateQuestion,
  createTemplateSection,
  decideTemplateStep,
  getTemplateDetail,
  submitTemplate,
  updateTemplateMeta,
} from "@/server/domains/template/service";
import { createTestOrg } from "./helpers";

type Org = Awaited<ReturnType<typeof createTestOrg>>;

let org: Org;
let author: RequestContext;
let author2: RequestContext;
let ciso: RequestContext;
let ciso2: RequestContext;
const DECIDE = "Reviewed the structure and wording.";

async function expectError(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toMatchObject({ code });
}

const asApp = async <T>(run: (client: Client) => Promise<T>): Promise<T> => {
  const client = new Client({ connectionString: process.env.TEST_DATABASE_URL });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
};

beforeAll(async () => {
  org = await createTestOrg();
  author = await org.user("Author One", ["CYBER_RISK_MANAGER"]);
  author2 = await org.user("Author Two", ["CYBER_RISK_MANAGER"]);
  ciso = await org.user("Ciso One", ["CISO"]);
  ciso2 = await org.user("Ciso Two", ["CISO"]);
});

describe("assessment templates", () => {
  it("publishes through approval and refuses identical resubmission", async () => {
    const created = await createTemplate(author, { name: "Integration template", description: "At least ten characters here.", assessmentType: "VULNERABILITY" });
    const section = await createTemplateSection(author, created.id, { title: "Scope", description: "", sortOrder: 1, rowVersion: 1 });
    await createTemplateQuestion(author, created.id, section.id, {
      questionKey: "patching",
      prompt: "Are critical patches applied within SLA?",
      questionType: "YES_NO",
      sortOrder: 1,
      isMandatory: true,
      rowVersion: 1,
    });
    let detail = await getTemplateDetail(author, created.id);
    await submitTemplate(author, created.id, { rowVersion: detail.template.rowVersion, contentSha256: detail.contentSha256 });
    const step = await getDb().approvalStep.findFirstOrThrow({
      where: { status: "PENDING", instance: { assessmentTemplateId: created.id } },
      select: { id: true, recordVersionId: true, contentSha256: true },
    });
    await decideTemplateStep(ciso2, { stepId: step.id, recordVersionId: step.recordVersionId, contentSha256: step.contentSha256, decision: "APPROVE", rationale: DECIDE });
    const pub = await getDb().templatePublication.findFirstOrThrow({ where: { templateId: created.id } });
    detail = await getTemplateDetail(author, created.id);
    await expectError(submitTemplate(author, created.id, { rowVersion: detail.template.rowVersion, contentSha256: detail.contentSha256 }), "VALIDATION");
    const rv = await getDb().recordVersion.findUniqueOrThrow({ where: { id: pub.recordVersionId } });
    expect(parseTemplateContent(rv.content).name).toBe("Integration template");
    await asApp(async (client) => {
      await expect(client.query(`UPDATE "TemplatePublication" SET "version" = 2 WHERE "id" = $1`, [pub.id])).rejects.toThrow();
    });
  });

  it("enforces segregation: the author cannot approve", async () => {
    const created = await createTemplate(author2, { name: "Segregation template", description: "Ten characters minimum.", assessmentType: "IAM" });
    const section = await createTemplateSection(author2, created.id, { title: "IAM", description: "", sortOrder: 1, rowVersion: 1 });
    await createTemplateQuestion(author2, created.id, section.id, { questionKey: "mfa", prompt: "Is MFA enforced?", questionType: "YES_NO", sortOrder: 1, isMandatory: true, rowVersion: 1 });
    const detail = await getTemplateDetail(author2, created.id);
    await submitTemplate(author2, created.id, { rowVersion: detail.template.rowVersion, contentSha256: detail.contentSha256 });
    const step = await getDb().approvalStep.findFirstOrThrow({ where: { instance: { assessmentTemplateId: created.id, status: "IN_PROGRESS" } }, select: { id: true, recordVersionId: true, contentSha256: true } });
    await expectError(decideTemplateStep(author2, { stepId: step.id, recordVersionId: step.recordVersionId, contentSha256: step.contentSha256, decision: "APPROVE", rationale: DECIDE }), "FORBIDDEN");
    await decideTemplateStep(ciso, { stepId: step.id, recordVersionId: step.recordVersionId, contentSha256: step.contentSha256, decision: "APPROVE", rationale: DECIDE });
  });

  it("blocks edits while in review", async () => {
    const created = await createTemplate(author, { name: "Review lock template", description: "Ten characters minimum.", assessmentType: "CLOUD_SECURITY" });
    const section = await createTemplateSection(author, created.id, { title: "Cloud", description: "", sortOrder: 1, rowVersion: 1 });
    await createTemplateQuestion(author, created.id, section.id, { questionKey: "csp", prompt: "Is the shared responsibility documented?", questionType: "YES_NO", sortOrder: 1, isMandatory: true, rowVersion: 1 });
    let detail = await getTemplateDetail(author, created.id);
    await submitTemplate(author, created.id, { rowVersion: detail.template.rowVersion, contentSha256: detail.contentSha256 });
    detail = await getTemplateDetail(author, created.id);
    await expectError(updateTemplateMeta(author, created.id, { rowVersion: detail.template.rowVersion, name: "Changed" }), "WORKFLOW");
  });

});