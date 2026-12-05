import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RoleKey } from "@/generated/prisma/enums";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { listRisks } from "@/server/domains/risk/service";
import { createVendor } from "@/server/domains/vendor/service";
import { createVendorAssessment } from "@/server/domains/vendor/assessments";
import {
  createTemplate,
  createTemplateQuestion,
  createTemplateSection,
  decideTemplateStep,
  getTemplateDetail,
  submitTemplate,
} from "@/server/domains/template/service";
import {
  acceptVendorPortalInvitation,
  createVendorPortalInvitation,
  getVendorPortalHome,
  saveVendorPortalResponse,
} from "@/server/domains/vendor/portal/service";
import { createTestOrg } from "./helpers";

let prevFlag: string | undefined;

beforeAll(() => {
  prevFlag = process.env.VENDOR_PORTAL_ENABLED;
  process.env.VENDOR_PORTAL_ENABLED = "true";
});

afterAll(() => {
  process.env.VENDOR_PORTAL_ENABLED = prevFlag;
});

async function respondentContext(organizationId: string, userId: string): Promise<RequestContext> {
  const u = await getDb().user.findFirstOrThrow({ where: { id: userId } });
  return {
    userId: u.id,
    organizationId,
    roles: ["VENDOR_RESPONDENT"],
    scope: null,
    name: u.name,
    email: u.email,
    correlationId: "g26-test",
  };
}

async function publishedVendorTemplate(staff: RequestContext, ciso: RequestContext) {
  const created = await createTemplate(staff, {
    name: "Vendor portal template",
    description: "At least ten characters.",
    assessmentType: "THIRD_PARTY",
  });
  const section = await createTemplateSection(staff, created.id, { title: "Due diligence", description: "", sortOrder: 1, rowVersion: 1 });
  await createTemplateQuestion(staff, created.id, section.id, {
    questionKey: "encryption",
    prompt: "Describe encryption at rest.",
    questionType: "FREE_TEXT",
    sortOrder: 1,
    isMandatory: true,
    rowVersion: 1,
  });
  const detail = await getTemplateDetail(staff, created.id);
  await submitTemplate(staff, created.id, { rowVersion: detail.template.rowVersion, contentSha256: detail.contentSha256 });
  const step = await getDb().approvalStep.findFirstOrThrow({
    where: { instance: { assessmentTemplateId: created.id, status: "IN_PROGRESS" } },
    select: { id: true, recordVersionId: true, contentSha256: true },
  });
  await decideTemplateStep(ciso, {
    stepId: step.id,
    recordVersionId: step.recordVersionId,
    contentSha256: step.contentSha256,
    decision: "APPROVE",
    rationale: "Approved for vendor portal integration test.",
  });
  return created.id;
}

describe("G26 vendor respondent portal", () => {
  it("refuses internal risk APIs for vendor respondents", async () => {
    const org = await createTestOrg("G26 external");
    const respondent = await org.user("vendor-ext", ["VENDOR_RESPONDENT"]);
    await expect(listRisks(respondent, {})).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("accepts an invitation and saves vendor-labelled responses", async () => {
    const org = await createTestOrg("G26 flow");
    const staff = await org.user("staff", [RoleKey.CYBER_RISK_MANAGER, RoleKey.VENDOR_MANAGER]);
    const ciso = await org.user("ciso", [RoleKey.CISO]);
    const owner = await org.user("vo", [RoleKey.BUSINESS_RISK_OWNER]);
    const templateId = await publishedVendorTemplate(staff, ciso);
    const vendor = await createVendor(staff, { legalName: "Portal Vendor LLC", businessOwnerId: owner.userId, businessUnitIds: [] });
    const { assessmentNumber } = await createVendorAssessment(staff, {
      vendorNumber: vendor.vendorNumber,
      templateId,
      title: "Due diligence questionnaire",
    });
    const invited = await createVendorPortalInvitation(staff, {
      assessmentNumber,
      inviteeEmail: `portal-${randomUUID()}@example.test`,
      expiresInDays: 7,
    });
    const token = new URL(invited.acceptUrl).searchParams.get("token");
    const accepted = await acceptVendorPortalInvitation({
      invitationId: invited.invitationId,
      token: token!,
      inviteeName: "Alex Vendor",
    });
    const respondent = await respondentContext(accepted.organizationId, accepted.userId);
    const home = await getVendorPortalHome(respondent);
    expect(home.vendor.vendorNumber).toBe(vendor.vendorNumber);
    await saveVendorPortalResponse(respondent, { questionKey: "encryption", value: "Provided by vendor." });
    const row = await getDb().engagementAssessmentResponse.findFirstOrThrow({
      where: { assessment: { assessmentNumber }, questionKey: "encryption" },
    });
    expect(row.responseSource).toBe("VENDOR_PORTAL");
  });
});