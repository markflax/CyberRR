import { beforeAll, describe, expect, it } from "vitest";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { createRisk } from "@/server/domains/risk/service";
import {
  confirmVendorTier,
  createVendor,
  linkRiskVendor,
  overrideVendorTier,
  updateTierFactors,
  updateVendor,
} from "@/server/domains/vendor/service";
import { loadUserScope, setUserScope } from "@/server/domains/user/service";
import { createTestOrg, riskInput } from "./helpers";

type Org = Awaited<ReturnType<typeof createTestOrg>>;

let org: Org;
let admin: RequestContext;
let manager: RequestContext;
let procurement: RequestContext;
let scopedManager: RequestContext;
let buA: { id: string };
let buB: { id: string };
let ownerId: string;

const expectError = (promise: Promise<unknown>, code: string, pattern?: RegExp) =>
  expect(promise).rejects.toMatchObject({ code, ...(pattern ? { message: expect.stringMatching(pattern) } : {}) });

const tierFactors = (rowVersion: number) => ({
  rowVersion,
  businessCriticality: "HIGH" as const,
  dataSensitivity: "HIGH" as const,
  dataVolume: "MODERATE" as const,
  privilegedAccessFactor: "LOW" as const,
  operationalDependency: "MODERATE" as const,
  financialExposure: "LOW" as const,
  regulatoryExposure: "HIGH" as const,
  geographicRisk: "LOW" as const,
  supplyChainConcentration: "MODERATE" as const,
  alternativeProviders: "LOW" as const,
  recoveryCapabilities: "MODERATE" as const,
});

beforeAll(async () => {
  org = await createTestOrg("G21 Vendor Org");
  admin = await org.user("admin", ["SYSTEM_ADMINISTRATOR"]);
  manager = await org.user("crm", ["CYBER_RISK_MANAGER"]);
  ownerId = (await org.user("owner", ["BUSINESS_RISK_OWNER"])).userId;
  procurement = await org.user("proc", ["PROCUREMENT"]);
  const db = getDb();
  buA = await db.businessUnit.create({ data: { organizationId: org.organizationId, name: "Vendor BU A" } });
  buB = await db.businessUnit.create({ data: { organizationId: org.organizationId, name: "Vendor BU B" } });
  const scopedPerson = await org.user("scoped-vm", ["VENDOR_MANAGER"]);
  await setUserScope(admin, scopedPerson.userId, {
    businessUnitIds: [buA.id],
    legalEntityIds: [],
    regionIds: [],
    rationale: "Scoped to BU A for vendor tests.",
  });
  scopedManager = { ...scopedPerson, scope: await loadUserScope(db, org.organizationId, scopedPerson.userId) };
});

describe("vendor tiering and authorization", () => {
  it("refuses an override without justification", async () => {
    const vendor = await createVendor(manager, {
      legalName: "Override Test Vendor",
      businessOwnerId: ownerId,
      businessUnitIds: [buA.id],
    });
    await updateTierFactors(manager, vendor.id, tierFactors(vendor.rowVersion));
    const refreshed = await getDb().vendor.findUniqueOrThrow({ where: { id: vendor.id } });
    await expectError(
      overrideVendorTier(manager, vendor.id, {
        rowVersion: refreshed.rowVersion,
        overrideTier: "TIER_1_CRITICAL",
        justification: "   ",
      }),
      "VALIDATION",
    );
  });

  it("does not let procurement confirm or override tier", async () => {
    const vendor = await createVendor(manager, {
      legalName: "Procurement Tier Vendor",
      procurementOwnerId: procurement.userId,
      businessUnitIds: [buA.id],
    });
    let rowVersion = vendor.rowVersion;
    await updateVendor(procurement, vendor.id, { legalName: "Procurement Tier Vendor", rowVersion, businessUnitIds: [buA.id] });
    rowVersion = (await getDb().vendor.findUniqueOrThrow({ where: { id: vendor.id } })).rowVersion;
    await updateTierFactors(procurement, vendor.id, tierFactors(rowVersion));
    rowVersion = (await getDb().vendor.findUniqueOrThrow({ where: { id: vendor.id } })).rowVersion;
    await expectError(confirmVendorTier(procurement, vendor.id, { rowVersion, acceptRecommended: true }), "FORBIDDEN");
    await expectError(
      overrideVendorTier(procurement, vendor.id, { rowVersion, overrideTier: "TIER_2_HIGH", justification: "Procurement must not override tiers in production." }),
      "FORBIDDEN",
    );
  });

  it("enforces business-unit scope when a scoped vendor manager creates a vendor", async () => {
    await expectError(
      createVendor(scopedManager, {
        legalName: "Out of scope vendor",
        businessOwnerId: ownerId,
        businessUnitIds: [buB.id],
      }),
      "VALIDATION",
      /business unit/,
    );
    const vendor = await createVendor(scopedManager, {
      legalName: "In scope vendor",
      relationshipManagerId: scopedManager.userId,
      businessUnitIds: [buA.id],
    });
    expect(vendor.vendorNumber).toMatch(/^VND-\d{4}-\d{4}$/);
    await updateTierFactors(scopedManager, vendor.id, tierFactors(vendor.rowVersion));
    const latest = await getDb().vendor.findUniqueOrThrow({ where: { id: vendor.id } });
    const assessment = await confirmVendorTier(scopedManager, vendor.id, { rowVersion: latest.rowVersion, acceptRecommended: true });
    expect(assessment.confirmedTier).toBeTruthy();
  });

  it("links a vendor to a risk only when the editor can see both sides", async () => {
    const vendor = await createVendor(manager, { legalName: "Risk Link Vendor", businessUnitIds: [buA.id] });
    const risk = await createRisk(manager, riskInput(org.category("Ransomware").id, { title: "Vendor-linked risk", ownerId: ownerId }));
    await linkRiskVendor(manager, risk.id, { targetId: vendor.id });
    const links = await getDb().riskVendor.count({ where: { riskId: risk.id, vendorId: vendor.id } });
    expect(links).toBe(1);
  });
});