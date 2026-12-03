import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import {
  createBusinessUnit,
  createLegalEntity,
  createRegion,
  listOrganizationStructure,
  updateBusinessUnit,
  updateLegalEntity,
  updateRegion,
} from "@/server/domains/organization/service";
import { loadUserScope, setUserScope } from "@/server/domains/user/service";
import { createTestOrg } from "./helpers";

type Org = Awaited<ReturnType<typeof createTestOrg>>;

let org: Org;
let other: Org;
let admin: RequestContext;
let manager: RequestContext;
let outsiderAdmin: RequestContext;

const REASON = "Restructured under the new regional model.";
const expectError = (promise: Promise<unknown>, code: string, pattern?: RegExp) =>
  expect(promise).rejects.toMatchObject({ code, ...(pattern ? { message: expect.stringMatching(pattern) } : {}) });
const auditOf = (recordId: string, action: string) => getDb().auditEvent.findMany({ where: { recordId, action } });
const unique = (name: string) => `${name} ${randomUUID().slice(0, 6)}`;

beforeAll(async () => {
  org = await createTestOrg("Structure Org");
  other = await createTestOrg("Other Structure Org");
  admin = await org.user("admin", ["SYSTEM_ADMINISTRATOR"]);
  manager = await org.user("manager", ["CYBER_RISK_MANAGER", "CISO"]);
  outsiderAdmin = await other.user("outsider-admin", ["SYSTEM_ADMINISTRATOR"]);
});

describe("organization structure administration", () => {
  it("creates legal entities, regions and business units and audits each one", async () => {
    const le = await createLegalEntity(admin, { name: unique("Meridian UK Ltd"), country: "GB" });
    const region = await createRegion(admin, { name: unique("EMEA") });
    const bu = await createBusinessUnit(admin, { name: unique("UK Events"), legalEntityId: le.id, regionId: region.id });
    expect(bu).toMatchObject({ legalEntityId: le.id, regionId: region.id, organizationId: org.organizationId });
    expect((await auditOf(le.id, "organization.legal_entity_created"))[0]?.newValues).toMatchObject({ name: le.name, country: "GB" });
    expect(await auditOf(region.id, "organization.region_created")).toHaveLength(1);
    expect((await auditOf(bu.id, "organization.business_unit_created"))[0]?.newValues).toMatchObject({ legalEntityId: le.id, regionId: region.id });

    const structure = await listOrganizationStructure(admin);
    expect(structure.businessUnits.find((b) => b.id === bu.id)).toMatchObject({ legalEntity: { name: le.name }, region: { name: region.name } });
  });

  it("refuses a name already used, ignoring case", async () => {
    const name = unique("Finance");
    await createBusinessUnit(admin, { name });
    await expectError(createBusinessUnit(admin, { name: name.toUpperCase() }), "CONFLICT", /already exists/);
    const region = await createRegion(admin, { name: unique("APAC") });
    await expectError(createRegion(admin, { name: region.name.toLowerCase() }), "CONFLICT");
  });

  it("refuses roles without config.manage and administrators limited to part of the organization", async () => {
    await expectError(createRegion(manager, { name: unique("Americas") }), "FORBIDDEN");
    await expectError(listOrganizationStructure(manager), "FORBIDDEN");
    const bu = await createBusinessUnit(admin, { name: unique("Scoped admin unit") });
    const person = await org.user("scoped-admin", ["SYSTEM_ADMINISTRATOR"]);
    await setUserScope(admin, person.userId, { businessUnitIds: [bu.id], legalEntityIds: [], regionIds: [], rationale: "Administers one unit only from today." });
    const scopedAdmin = { ...person, scope: await loadUserScope(getDb(), org.organizationId, person.userId) };
    await expectError(createRegion(scopedAdmin, { name: unique("Scoped region") }), "FORBIDDEN");
  });

  it("re-reads the administrator's roles inside the change", async () => {
    const formerAdmin = await org.user("former-admin", ["SYSTEM_ADMINISTRATOR"]);
    await getDb().roleAssignment.deleteMany({ where: { userId: formerAdmin.userId } });
    await expectError(createRegion(formerAdmin, { name: unique("Stale session region") }), "FORBIDDEN");
  });

  it("needs a rationale for a change, refuses an unchanged save, and records the previous values", async () => {
    const le = await createLegalEntity(admin, { name: unique("Meridian Canada Ltd") });
    const region = await createRegion(admin, { name: unique("Canada") });
    const bu = await createBusinessUnit(admin, { name: unique("Toronto Events") });
    await expectError(updateBusinessUnit(admin, { id: bu.id, name: bu.name, regionId: region.id }), "VALIDATION");
    await expectError(updateBusinessUnit(admin, { id: bu.id, name: bu.name, rationale: REASON }), "VALIDATION", /Nothing has changed/);

    const moved = await updateBusinessUnit(admin, { id: bu.id, name: bu.name, legalEntityId: le.id, regionId: region.id, rationale: REASON });
    expect(moved).toMatchObject({ legalEntityId: le.id, regionId: region.id });
    const [event] = await auditOf(bu.id, "organization.business_unit_updated");
    expect(event).toMatchObject({ rationale: REASON, previousValues: { legalEntityId: null, regionId: null }, newValues: { legalEntityId: le.id, regionId: region.id } });

    const cleared = await updateBusinessUnit(admin, { id: bu.id, name: bu.name, regionId: "", rationale: REASON });
    expect(cleared).toMatchObject({ legalEntityId: le.id, regionId: null });

    const renamed = await updateLegalEntity(admin, { id: le.id, name: `${le.name} (renamed)`, country: "CA", rationale: REASON });
    expect(renamed).toMatchObject({ country: "CA" });
    const region2 = await updateRegion(admin, { id: region.id, name: `${region.name} East`, rationale: REASON });
    expect(region2.name).toMatch(/East$/);
    expect(await auditOf(region.id, "organization.region_updated")).toHaveLength(1);
  });

  it("treats another organization's rows as not found and refuses them as references", async () => {
    const foreignRegion = await createRegion(outsiderAdmin, { name: unique("Foreign region") });
    await expectError(updateRegion(admin, { id: foreignRegion.id, name: "Taken over", rationale: REASON }), "NOT_FOUND");
    await expectError(createBusinessUnit(admin, { name: unique("Unit in a foreign region"), regionId: foreignRegion.id }), "VALIDATION");
    const structure = await listOrganizationStructure(admin);
    expect(structure.regions.map((r) => r.id)).not.toContain(foreignRegion.id);
  });

  it("widens the reach of users scoped to a region when a business unit moves into it", async () => {
    const region = await createRegion(admin, { name: unique("Nordics") });
    const bu = await createBusinessUnit(admin, { name: unique("Oslo Events") });
    const person = await org.user("regional-lead", ["SECURITY_ANALYST"]);
    await setUserScope(admin, person.userId, { businessUnitIds: [], legalEntityIds: [], regionIds: [region.id], rationale: "Regional lead for the Nordics." });
    expect((await loadUserScope(getDb(), org.organizationId, person.userId))?.businessUnitIds).not.toContain(bu.id);
    await updateBusinessUnit(admin, { id: bu.id, name: bu.name, regionId: region.id, rationale: REASON });
    expect((await loadUserScope(getDb(), org.organizationId, person.userId))?.businessUnitIds).toContain(bu.id);
  });
});
