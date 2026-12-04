import { beforeAll, describe, expect, it } from "vitest";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { createRisk } from "@/server/domains/risk/service";
import { linkRiskVendor } from "@/server/domains/vendor/service";
import {
  advanceVendorOnboarding,
  approveVendorOnboarding,
  completeVendorIntakeQuestionnaire,
  recordVendorRiskAcceptance,
  saveVendorIntakeResponse,
  startVendorIntake,
} from "@/server/domains/vendor/intake/service";
import { listRiskAcceptanceRecords } from "@/server/domains/exception/service";
import { completeVendorContractGate, createTestOrg, riskInput } from "./helpers";

let org: Awaited<ReturnType<typeof createTestOrg>>;
let manager: RequestContext;
let ciso: RequestContext;
let requester: RequestContext;
let legal: RequestContext;
let ownerId: string;

const expectError = (promise: Promise<unknown>, code: string) => expect(promise).rejects.toMatchObject({ code });

beforeAll(async () => {
  org = await createTestOrg("G22 Vendor Intake Org");
  manager = await org.user("mgr", ["CYBER_RISK_MANAGER"]);
  ciso = await org.user("ciso", ["CISO"]);
  requester = await org.user("req", ["PROCUREMENT"]);
  legal = await org.user("legal", ["LEGAL_REVIEWER"]);
  ownerId = (await org.user("owner", ["BUSINESS_RISK_OWNER"])).userId;
});

async function fillIntake(vendorNumber: string) {
  await saveVendorIntakeResponse(requester, vendorNumber, "service_purchased", "Cloud analytics platform");
  await saveVendorIntakeResponse(requester, vendorNumber, "business_relationship_owner", "Nicole Brandt");
  await saveVendorIntakeResponse(requester, vendorNumber, "systems_data_access", "CRM and data warehouse");
  await saveVendorIntakeResponse(requester, vendorNumber, "personal_sensitive_info", true);
  await saveVendorIntakeResponse(requester, vendorNumber, "production_access", true);
  await saveVendorIntakeResponse(requester, vendorNumber, "uses_ai", true);
  await saveVendorIntakeResponse(requester, vendorNumber, "subcontractors", true);
  await saveVendorIntakeResponse(requester, vendorNumber, "storage_locations", "US and EU");
  await saveVendorIntakeResponse(requester, vendorNumber, "critical_process", true);
  await saveVendorIntakeResponse(requester, vendorNumber, "outage_impact", "HIGH");
  await saveVendorIntakeResponse(requester, vendorNumber, "regulatory_obligations", true);
  await saveVendorIntakeResponse(requester, vendorNumber, "material_exposure", true);
}

describe("vendor intake and risk acceptance", () => {
  it("refuses approval with open linked risks and no acceptance record", async () => {
    const started = await startVendorIntake(requester, {
      legalName: "No Acceptance Vendor",
      businessOwnerId: ownerId,
      businessUnitIds: [],
    });
    await fillIntake(started.vendorNumber);
    let intake = await getDb().vendorIntake.findFirstOrThrow({ where: { vendorId: started.vendorId } });
    await completeVendorIntakeQuestionnaire(requester, started.vendorNumber, { rowVersion: intake.rowVersion });
    intake = await getDb().vendorIntake.findFirstOrThrow({ where: { vendorId: started.vendorId } });
    while ((await getDb().vendor.findUniqueOrThrow({ where: { id: started.vendorId } })).lifecycleStatus !== "PENDING_APPROVAL") {
      const status = (await getDb().vendor.findUniqueOrThrow({ where: { id: started.vendorId } })).lifecycleStatus;
      if (status === "CONTRACT_REVIEW") await completeVendorContractGate(manager, legal, started.vendorNumber);
      await advanceVendorOnboarding(manager, started.vendorNumber, { rowVersion: intake.rowVersion });
      intake = await getDb().vendorIntake.findFirstOrThrow({ where: { vendorId: started.vendorId } });
    }
    const risk = await createRisk(manager, riskInput(org.category("Ransomware").id, { title: "Linked vendor risk", ownerId }));
    await getDb().risk.update({
      where: { id: risk.id },
      data: { lifecycleStatus: "MONITORING", residualScore: 16, residualRating: "HIGH", appetiteStatus: "OUTSIDE_TOLERANCE" },
    });
    await linkRiskVendor(manager, risk.id, { targetId: started.vendorId });
    await expectError(approveVendorOnboarding(ciso, started.vendorNumber, { rowVersion: intake.rowVersion }), "WORKFLOW");
  });

  it("refuses the intake requester as risk acceptor and leaves exception acceptances unchanged", async () => {
    const before = await listRiskAcceptanceRecords(manager);
    const started = await startVendorIntake(requester, {
      legalName: "Segregation Vendor",
      businessOwnerId: ownerId,
      businessUnitIds: [],
    });
    await fillIntake(started.vendorNumber);
    let intake = await getDb().vendorIntake.findFirstOrThrow({ where: { vendorId: started.vendorId } });
    await completeVendorIntakeQuestionnaire(requester, started.vendorNumber, { rowVersion: intake.rowVersion });
    intake = await getDb().vendorIntake.findFirstOrThrow({ where: { vendorId: started.vendorId } });
    while ((await getDb().vendor.findUniqueOrThrow({ where: { id: started.vendorId } })).lifecycleStatus !== "PENDING_APPROVAL") {
      const status = (await getDb().vendor.findUniqueOrThrow({ where: { id: started.vendorId } })).lifecycleStatus;
      if (status === "CONTRACT_REVIEW") await completeVendorContractGate(manager, legal, started.vendorNumber);
      await advanceVendorOnboarding(manager, started.vendorNumber, { rowVersion: intake.rowVersion });
      intake = await getDb().vendorIntake.findFirstOrThrow({ where: { vendorId: started.vendorId } });
    }
    const risk = await createRisk(manager, riskInput(org.category("Ransomware").id, { title: "Vendor segregation risk", ownerId }));
    await getDb().risk.update({
      where: { id: risk.id },
      data: { lifecycleStatus: "MONITORING", residualScore: 12, residualRating: "HIGH", appetiteStatus: "OUTSIDE_APPETITE" },
    });
    await linkRiskVendor(manager, risk.id, { targetId: started.vendorId });
    await expectError(
      recordVendorRiskAcceptance(requester, started.vendorNumber, {
        rowVersion: intake.rowVersion,
        rationale: "Requester must not accept.",
        validTo: "2099-12-31",
      }),
      "FORBIDDEN",
    );
    await recordVendorRiskAcceptance(ciso, started.vendorNumber, {
      rowVersion: intake.rowVersion,
      rationale: "CISO accepts residual vendor risk for onboarding test.",
      validTo: "2099-12-31",
    });
    intake = await getDb().vendorIntake.findFirstOrThrow({ where: { vendorId: started.vendorId } });
    const approved = await approveVendorOnboarding(ciso, started.vendorNumber, { rowVersion: intake.rowVersion });
    expect(approved.lifecycleStatus).toBe("ACTIVE");
    expect(await listRiskAcceptanceRecords(manager)).toEqual(before);
  });
});