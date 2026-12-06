import { beforeAll, describe, expect, it } from "vitest";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import {
  createMonitoringSignal,
  createVendorDependency,
  getConcentrationFlags,
  upsertVendorProductMapping,
  verifyMonitoringSignal,
} from "@/server/domains/vendor/monitoring/service";
import { createVendor } from "@/server/domains/vendor/service";
import { createTestOrg } from "./helpers";

let manager: RequestContext;
let ownerId: string;

beforeAll(async () => {
  const org = await createTestOrg("G25 Monitoring Org");
  manager = await org.user("mgr", ["CYBER_RISK_MANAGER", "VENDOR_MANAGER"]);
  ownerId = (await org.user("owner", ["BUSINESS_RISK_OWNER"])).userId;
});

describe("G25 monitoring and fourth-party", () => {
  it("keeps signals unverified until a person verifies and creates idempotent review tasks", async () => {
    const vendor = await createVendor(manager, { legalName: "Monitor Vendor", businessOwnerId: ownerId, businessUnitIds: [] });
    const { signalNumber } = await createMonitoringSignal(manager, {
      vendorNumber: vendor.vendorNumber,
      signalType: "BREACH_REPORT",
      title: "Public breach notice",
      severity: "HIGH",
      observedAt: "2026-12-01",
    });
    const sig = await getDb().monitoringSignal.findFirstOrThrow({
      where: { organizationId: manager.organizationId, signalNumber },
    });
    expect(sig.verificationStatus).toBe("UNVERIFIED");

    const first = await verifyMonitoringSignal(manager, { signalNumber, rowVersion: sig.rowVersion, verificationStatus: "VERIFIED" });
    expect(first.reviewFinding).toBeTruthy();
    const links = await getDb().monitoringReviewLink.findMany({ where: { organizationId: manager.organizationId, monitoringSignalId: sig.id } });
    expect(links).toHaveLength(1);
    const findingId = links[0]!.findingId;
    const findingLinks = await getDb().monitoringReviewLink.count({
      where: { organizationId: manager.organizationId, findingId, ruleKey: links[0]!.ruleKey },
    });
    expect(findingLinks).toBe(1);
  });

  it("flags concentration when two critical vendors share a provider", async () => {
    const v1 = await createVendor(manager, { legalName: "Critical One", businessOwnerId: ownerId, businessUnitIds: [] });
    const v2 = await createVendor(manager, { legalName: "Critical Two", businessOwnerId: ownerId, businessUnitIds: [] });
    await getDb().vendor.updateMany({
      where: { id: { in: [v1.id, v2.id] } },
      data: { vendorCriticality: "CRITICAL" },
    });
    await createVendorDependency(manager, {
      vendorNumber: v1.vendorNumber,
      kind: "HOSTING_PROVIDER",
      providerName: "Shared Cloud Ltd",
      geography: "IE",
      criticality: "CRITICAL",
      hasViableAlternative: true,
    });
    await createVendorDependency(manager, {
      vendorNumber: v2.vendorNumber,
      kind: "HOSTING_PROVIDER",
      providerName: "Shared Cloud Ltd",
      geography: "IE",
      criticality: "CRITICAL",
      hasViableAlternative: true,
    });
    const flags = await getConcentrationFlags(manager);
    expect(flags.some((f) => f.kind === "SHARED_CRITICAL_PROVIDER" && f.vendorNumbers.length >= 2)).toBe(true);
  });

  it("stores product mappings for KEV matching", async () => {
    const vendor = await createVendor(manager, { legalName: "Kev Map Vendor", businessOwnerId: ownerId, businessUnitIds: [] });
    await upsertVendorProductMapping(manager, { vendorNumber: vendor.vendorNumber, vendorProjectPattern: "Apache" });
    const count = await getDb().vendorProductMapping.count({ where: { vendorId: vendor.id } });
    expect(count).toBe(1);
  });
});