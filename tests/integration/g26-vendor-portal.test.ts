import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RoleKey } from "@/generated/prisma/enums";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { listRisks } from "@/server/domains/risk/service";
import { createVendor } from "@/server/domains/vendor/service";
import { createVendorAssessment } from "@/server/domains/vendor/assessments";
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

describe("G26 vendor respondent portal", () => {
  it("refuses internal risk APIs for vendor respondents", async () => {
    const org = await createTestOrg("G26 external");
    const respondent = await org.user("vendor-ext", ["VENDOR_RESPONDENT"]);
    await expect(listRisks(respondent, {})).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("accepts an invitation and saves vendor-labelled responses", async () => {
    const org = await createTestOrg("G26 flow");
    const staff = await org.user("staff", [RoleKey.CYBER_RISK_MANAGER, RoleKey.VENDOR_MANAGER]);
    const owner = await org.user("vo", ["BUSINESS_RISK_OWNER"]);
    const vendor = await createVendor(staff, { legalName: "Portal Vendor LLC", businessOwnerId: owner.userId, businessUnitIds: [] });
    const template = await getDb().assessmentTemplate.findFirstOrThrow({
      where: { organizationId: staff.organizationId, publications: { some: {} }, assessmentType: { not: "VENDOR_INTAKE" } },
      select: { id: true },
    });
    const questionKey = (
      await getDb().templateQuestion.findFirst({
        where: { organizationId: staff.organizationId, templateId: template.id },
        select: { questionKey: true },
      })
    )?.questionKey;
    expect(questionKey).toBeTruthy();
    const { assessmentNumber } = await createVendorAssessment(staff, {
      vendorNumber: vendor.vendorNumber,
      templateId: template.id,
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
    await saveVendorPortalResponse(respondent, { questionKey: questionKey!, value: "Provided by vendor." });
    const row = await getDb().engagementAssessmentResponse.findFirstOrThrow({
      where: { assessment: { assessmentNumber }, questionKey: questionKey! },
    });
    expect(row.responseSource).toBe("VENDOR_PORTAL");
  });
});