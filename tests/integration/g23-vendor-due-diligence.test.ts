import { beforeAll, describe, expect, it } from "vitest";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { expiryState } from "@/server/domains/evidence/rules";
import { createEvidence } from "@/server/domains/evidence/service";
import { createFinding, linkFinding } from "@/server/domains/finding/service";
import { proposeRiskFromFinding } from "@/server/domains/finding/proposal";
import { createTemplate, getTemplateDetail, submitTemplate } from "@/server/domains/template/service";
import { saveAttestationDetail } from "@/server/domains/vendor/due-diligence/service";
import { seedVendorQuestionnaireTemplates } from "@/server/domains/vendor/questionnaire-starters";
import { createVendor } from "@/server/domains/vendor/service";
import { createTestOrg, riskInput } from "./helpers";
import { todayUtc } from "@/server/validation";

let org: Awaited<ReturnType<typeof createTestOrg>>;
let manager: RequestContext;
let ownerId: string;

const expectError = (promise: Promise<unknown>, code: string) => expect(promise).rejects.toMatchObject({ code });

beforeAll(async () => {
  org = await createTestOrg("G23 Vendor Due Diligence Org");
  manager = await org.user("mgr", ["CYBER_RISK_MANAGER", "VENDOR_MANAGER"]);
  ownerId = (await org.user("owner", ["BUSINESS_RISK_OWNER"])).userId;
  await getDb().$transaction(async (tx) => seedVendorQuestionnaireTemplates(tx, manager));
});

describe("vendor due diligence and assessments", () => {
  it("derives expiry from attestation and refuses licensed template submit without attestation", async () => {
    const vendor = await createVendor(manager, { legalName: "Attestation Vendor", businessOwnerId: ownerId, businessUnitIds: [] });
    const created = await createEvidence(
      manager,
      { type: "VENDOR", id: vendor.id },
      {
        contentKind: "NOTE",
        role: "SOC2_TYPE_II",
        title: "SOC 2 Type II (demo)",
        description: "Demo attestation document",
        classification: "INTERNAL",
        body: "Summary for integration test",
      },
    );
    const expires = "2030-06-30";
    await saveAttestationDetail(manager, created.evidenceNumber, {
      documentKind: "SOC2_TYPE_II",
      issuedOn: "2030-01-01",
      expiresOn: expires,
      scope: "US production services",
      limitations: "Subservice organizations carved out",
    });
    const row = await getDb().evidence.findFirstOrThrow({
      where: { organizationId: manager.organizationId, evidenceNumber: created.evidenceNumber },
      select: { expiresOn: true },
    });
    expect(expiryState(row.expiresOn, todayUtc())).toBe("VALID");

    const licensed = await createTemplate(manager, {
      name: "Customer SIG import (demo)",
      description: "Licensed questionnaire placeholder",
      assessmentType: "THIRD_PARTY",
    });
    await getDb().assessmentTemplate.update({ where: { id: licensed.id }, data: { requiresLicenceAttestation: true } });
    const detail = await getTemplateDetail(manager, licensed.id);
    await expectError(
      submitTemplate(manager, licensed.id, { rowVersion: detail.template.rowVersion, contentSha256: detail.contentSha256 }),
      "VALIDATION",
    );
  });

  it("links vendor findings to proposed risks on the vendor", async () => {
    const vendor = await createVendor(manager, { legalName: "Finding Chain Vendor", businessOwnerId: ownerId, businessUnitIds: [] });
    const finding = await createFinding(manager, {
      title: "Vendor control gap (integration)",
      description: "A material gap found during vendor review for integration test.",
      source: "VENDOR",
      severity: "HIGH",
      identifiedOn: "2026-12-01",
    });
    await linkFinding(manager, finding.id, { targetType: "VENDOR", reference: vendor.vendorNumber });
    const proposed = await proposeRiskFromFinding(
      manager,
      finding.id,
      riskInput(org.category("Ransomware").id, { title: "Vendor exposes customer data", ownerId }),
    );
    const risk = await getDb().risk.findFirstOrThrow({
      where: { organizationId: manager.organizationId, riskNumber: proposed.riskNumber },
      select: { id: true },
    });
    const link = await getDb().riskVendor.findFirst({ where: { organizationId: manager.organizationId, riskId: risk.id } });
    expect(link?.vendorId).toBe(vendor.id);
  });
});