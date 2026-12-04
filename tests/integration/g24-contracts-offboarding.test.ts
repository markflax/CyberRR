import { beforeAll, describe, expect, it } from "vitest";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { contractExpiryState } from "@/server/domains/vendor/contracts/rules";
import { createVendorContract, recordContractLegalSignOff, reviewContractClause } from "@/server/domains/vendor/contracts/service";
import { completeOffboardingItem, startVendorOffboarding, validateOffboardingItem } from "@/server/domains/vendor/offboarding/service";
import { createVendor } from "@/server/domains/vendor/service";
import { createTestOrg } from "./helpers";
import { todayUtc, toDate } from "@/server/validation";
import { VENDOR_CONTRACT_REQUIREMENTS } from "@/server/domains/vendor/contracts/requirements";

let org: Awaited<ReturnType<typeof createTestOrg>>;
let manager: RequestContext;
let legal: RequestContext;
let validator: RequestContext;
let ownerId: string;

const expectError = (promise: Promise<unknown>, code: string) => expect(promise).rejects.toMatchObject({ code });

beforeAll(async () => {
  org = await createTestOrg("G24 Contracts Offboarding Org");
  manager = await org.user("mgr", ["CYBER_RISK_MANAGER", "VENDOR_MANAGER"]);
  legal = await org.user("legal", ["LEGAL_REVIEWER"]);
  validator = await org.user("val", ["CYBER_RISK_MANAGER"]);
  ownerId = (await org.user("owner", ["BUSINESS_RISK_OWNER"])).userId;
});

describe("G24 contract and offboarding", () => {
  it("refuses legal sign-off from non-legal roles and derives contract expiry when read", async () => {
    const vendor = await createVendor(manager, { legalName: "Contract Legal Vendor", businessOwnerId: ownerId, businessUnitIds: [] });
    const { contractNumber } = await createVendorContract(manager, { vendorNumber: vendor.vendorNumber });
    await getDb().vendorContract.update({
      where: { organizationId_contractNumber: { organizationId: manager.organizationId, contractNumber } },
      data: { contractEndDate: toDate("2030-12-31"), renewalDate: toDate("2030-06-01") },
    });
    const row = await getDb().vendorContract.findFirstOrThrow({
      where: { organizationId: manager.organizationId, contractNumber },
      select: { contractEndDate: true, renewalDate: true },
    });
    expect(contractExpiryState(row.contractEndDate, row.renewalDate, todayUtc())).toBe("VALID");

    for (const requirement of VENDOR_CONTRACT_REQUIREMENTS) {
      const clause = await getDb().vendorContractClauseReview.findFirstOrThrow({
        where: { organizationId: manager.organizationId, contract: { contractNumber }, requirement },
      });
      await reviewContractClause(manager, contractNumber, {
        requirement,
        status: "PRESENT",
        rowVersion: clause.rowVersion,
      });
    }
    const contract = await getDb().vendorContract.findFirstOrThrow({
      where: { organizationId: manager.organizationId, contractNumber },
      select: { rowVersion: true },
    });
    await expectError(recordContractLegalSignOff(manager, contractNumber, { rowVersion: contract.rowVersion }), "FORBIDDEN");
    await recordContractLegalSignOff(legal, contractNumber, { rowVersion: contract.rowVersion, notes: "Reviewed for integration test" });
  });

  it("enforces segregation of duties on offboarding validation", async () => {
    const vendor = await createVendor(manager, { legalName: "Offboard Vendor", businessOwnerId: ownerId, businessUnitIds: [] });
    await getDb().vendor.update({
      where: { id: vendor.id },
      data: { lifecycleStatus: "ACTIVE", securityOwnerId: manager.userId, relationshipManagerId: manager.userId },
    });
    const fresh = await getDb().vendor.findFirstOrThrow({ where: { id: vendor.id }, select: { vendorNumber: true, rowVersion: true } });
    await startVendorOffboarding(manager, { vendorNumber: fresh.vendorNumber, rowVersion: fresh.rowVersion });
    const item = await getDb().vendorOffboardingItem.findFirstOrThrow({
      where: { offboarding: { vendorId: vendor.id }, kind: "ACCESS_REVOCATION" },
    });
    await completeOffboardingItem(manager, fresh.vendorNumber, {
      kind: "ACCESS_REVOCATION",
      rowVersion: item.rowVersion,
      completionNotes: "Access removed in integration test",
    });
  const item2 = await getDb().vendorOffboardingItem.findFirstOrThrow({
      where: { id: item.id },
    });
    await expectError(
      validateOffboardingItem(manager, fresh.vendorNumber, {
        kind: "ACCESS_REVOCATION",
        rowVersion: item2.rowVersion,
        validationNotes: "Cannot validate own work",
      }),
      "FORBIDDEN",
    );
    await validateOffboardingItem(validator, fresh.vendorNumber, {
      kind: "ACCESS_REVOCATION",
      rowVersion: item2.rowVersion,
      validationNotes: "Independently verified",
    });
  });
});