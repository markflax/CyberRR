import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { listAuditEvents } from "@/server/audit/query";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { getDashboard } from "@/server/domains/dashboard/metrics";
import {
  createExceptionDraft,
  exportExceptions,
  getExceptionByNumber,
  listExceptions,
  saveExceptionDraft,
} from "@/server/domains/exception/service";
import { assignOwner, createRisk, exportRisks, getRiskByNumber, listRisks, updateRisk } from "@/server/domains/risk/service";
import { captureSnapshot } from "@/server/domains/snapshot/service";
import { getUserScopeSettings, loadUserScope, setUserRoles, setUserScope } from "@/server/domains/user/service";
import { createTestOrg, riskInput } from "./helpers";

type Org = Awaited<ReturnType<typeof createTestOrg>>;

let a: Org;
let b: Org;
let admin: RequestContext;
let admin2: RequestContext;
let ciso: RequestContext;
let manager: RequestContext;
let bAdmin: RequestContext;
let owner: RequestContext;
let categoryId: string;
let exceptionCategoryId: string;

let emea: { id: string };
let amer: { id: string };
let leUk: { id: string };
let buUk: { id: string };
let buDe: { id: string };
let buUs: { id: string };
let bRegion: { id: string };

const REASON = "Regional lead for EMEA from 1 December.";
const expectError = (promise: Promise<unknown>, code: string, pattern?: RegExp) =>
  expect(promise).rejects.toMatchObject({ code, ...(pattern ? { message: expect.stringMatching(pattern) } : {}) });
const auditFor = (recordId: string, action: string) => getDb().auditEvent.findMany({ where: { recordId, action } });

/** A person with the given roles, limited to the given scope the way an administrator would set it. */
async function scopedUser(label: string, roles: Parameters<Org["user"]>[1], scope: { businessUnitIds?: string[]; legalEntityIds?: string[]; regionIds?: string[] }) {
  const person = await a.user(label, roles);
  await setUserScope(admin, person.userId, { businessUnitIds: [], legalEntityIds: [], regionIds: [], ...scope, rationale: REASON });
  return { ...person, scope: await loadUserScope(getDb(), a.organizationId, person.userId) };
}

beforeAll(async () => {
  a = await createTestOrg("Scope Org A");
  b = await createTestOrg("Scope Org B");
  admin = await a.user("admin", ["SYSTEM_ADMINISTRATOR"]);
  admin2 = await a.user("admin2", ["SYSTEM_ADMINISTRATOR"]);
  ciso = await a.user("ciso", ["CISO"]);
  manager = await a.user("manager", ["CYBER_RISK_MANAGER"]);
  owner = await a.user("owner", ["BUSINESS_RISK_OWNER"]);
  bAdmin = await b.user("b-admin", ["SYSTEM_ADMINISTRATOR"]);
  const db = getDb();
  const org = { organizationId: a.organizationId };
  emea = await db.region.create({ data: { ...org, name: "EMEA" } });
  amer = await db.region.create({ data: { ...org, name: "Americas" } });
  leUk = await db.legalEntity.create({ data: { ...org, name: "Meridian UK Ltd", country: "GB" } });
  buUk = await db.businessUnit.create({ data: { ...org, name: "UK Events", regionId: emea.id, legalEntityId: leUk.id } });
  buDe = await db.businessUnit.create({ data: { ...org, name: "German Events", regionId: emea.id } });
  buUs = await db.businessUnit.create({ data: { ...org, name: "US Events", regionId: amer.id } });
  bRegion = await db.region.create({ data: { organizationId: b.organizationId, name: "B Region" } });
  categoryId = a.category("Ransomware").id;
  exceptionCategoryId = (await db.exceptionCategory.findFirstOrThrow({ where: { organizationId: a.organizationId, code: "ENDPOINT" } })).id;
});

describe("administering a user's scope", () => {
  it("replaces the scope, expands it on the next request and audits the previous and new scope with the reason", async () => {
    const person = await a.user("analyst", ["SECURITY_ANALYST"]);
    expect(await loadUserScope(getDb(), a.organizationId, person.userId)).toBeNull();

    await setUserScope(admin, person.userId, { regionIds: [emea.id], rationale: REASON });
    const scope = await loadUserScope(getDb(), a.organizationId, person.userId);
    expect(scope).toEqual({ businessUnitIds: [buUk.id, buDe.id].sort(), legalEntityIds: [], regionIds: [emea.id] });

    await setUserScope(admin, person.userId, { businessUnitIds: [buUs.id], legalEntityIds: [leUk.id], rationale: "Moved to the US team." });
    const changed = await loadUserScope(getDb(), a.organizationId, person.userId);
    expect([...(changed?.businessUnitIds ?? [])].sort()).toEqual([buUk.id, buUs.id].sort());
    expect(changed?.regionIds).toEqual([]);

    const events = await auditFor(person.userId, "user.scope_changed");
    expect(events).toHaveLength(2);
    const second = events.find((e) => e.rationale === "Moved to the US team.")!;
    expect(second.actorId).toBe(admin.userId);
    expect(second.previousValues).toMatchObject({ regions: [{ id: emea.id, name: "EMEA" }] });
    expect(second.newValues).toMatchObject({ organizationWide: false, businessUnits: [{ id: buUs.id, name: "US Events" }] });
  });

  it("returns a user to organization-wide with an empty selection", async () => {
    const person = await a.user("clear", ["SECURITY_ANALYST"]);
    await setUserScope(admin, person.userId, { regionIds: [emea.id], rationale: REASON });
    await setUserScope(admin, person.userId, { rationale: "No longer limited to EMEA." });
    expect(await loadUserScope(getDb(), a.organizationId, person.userId)).toBeNull();
    const last = (await auditFor(person.userId, "user.scope_changed")).find((e) => e.rationale === "No longer limited to EMEA.")!;
    expect(last.newValues).toMatchObject({ organizationWide: true });
  });

  it("offers the administrator the current scope and the units of the organization only", async () => {
    const person = await scopedUser("settings", ["SECURITY_ANALYST"], { regionIds: [emea.id] });
    const settings = await getUserScopeSettings(admin, person.userId);
    expect(settings.assigned.regionIds).toEqual([emea.id]);
    expect(settings.options.regions.map((r) => r.name)).toEqual(["Americas", "EMEA"]);
    expect(settings.options.regions.map((r) => r.id)).not.toContain(bRegion.id);
  });

  it("refuses roles that do not administer users, and the administrator's own scope", async () => {
    const person = await a.user("target", ["SECURITY_ANALYST"]);
    for (const who of [ciso, manager, owner]) {
      await expectError(setUserScope(who, person.userId, { regionIds: [emea.id], rationale: REASON }), "FORBIDDEN");
      await expectError(getUserScopeSettings(who, person.userId), "FORBIDDEN");
    }
    await expectError(setUserScope(admin, admin.userId, { regionIds: [emea.id], rationale: REASON }), "FORBIDDEN", /own scope/);
    expect(await loadUserScope(getDb(), a.organizationId, admin.userId)).toBeNull();
    await setUserScope(admin2, admin.userId, { regionIds: [emea.id], rationale: REASON });
    expect(await loadUserScope(getDb(), a.organizationId, admin.userId)).not.toBeNull();
    await setUserScope(admin2, admin.userId, { rationale: "Administrator stays organization-wide." });
  });

  it("refuses a missing reason, an unchanged scope and units from another organization", async () => {
    const person = await a.user("validation", ["SECURITY_ANALYST"]);
    await expectError(setUserScope(admin, person.userId, { regionIds: [emea.id] }), "VALIDATION");
    await expectError(setUserScope(admin, person.userId, { regionIds: [emea.id], rationale: "short" }), "VALIDATION");
    await expect(setUserScope(admin, person.userId, { rationale: REASON })).rejects.toMatchObject({
      code: "VALIDATION",
      issues: [{ message: expect.stringMatching(/already has/) }],
    });
    await expectError(setUserScope(admin, person.userId, { regionIds: [bRegion.id], rationale: REASON }), "VALIDATION");
    await expectError(setUserScope(admin, person.userId, { businessUnitIds: ["does-not-exist"], rationale: REASON }), "VALIDATION");
    expect(await loadUserScope(getDb(), a.organizationId, person.userId)).toBeNull();
  });

  it("reports a user of another organization as not found", async () => {
    await expectError(setUserScope(bAdmin, manager.userId, { regionIds: [bRegion.id], rationale: REASON }), "NOT_FOUND");
    await expectError(getUserScopeSettings(bAdmin, manager.userId), "NOT_FOUND");
  });
});

describe("what the database refuses", () => {
  const base = () => ({ organizationId: a.organizationId, userId: manager.userId, createdById: admin.userId });

  it("rejects a row with no unit, entity or region, or with more than one", async () => {
    const db = getDb();
    await expect(db.userScopeAssignment.create({ data: base() })).rejects.toThrow();
    await expect(db.userScopeAssignment.create({ data: { ...base(), regionId: emea.id, businessUnitId: buUk.id } })).rejects.toThrow();
  });

  it("rejects a person setting their own scope", async () => {
    await expect(getDb().userScopeAssignment.create({ data: { ...base(), createdById: manager.userId, regionId: emea.id } })).rejects.toThrow();
  });

  it("rejects a unit, user or organization that do not belong together", async () => {
    const db = getDb();
    await expect(db.userScopeAssignment.create({ data: { ...base(), regionId: bRegion.id } })).rejects.toThrow(/another organization/);
    await expect(db.userScopeAssignment.create({ data: { ...base(), organizationId: b.organizationId, regionId: bRegion.id } })).rejects.toThrow(/another organization/);
  });

  it("rejects the same unit twice for one user", async () => {
    const db = getDb();
    const person = await a.user("duplicate", ["SECURITY_ANALYST"]);
    const data = { organizationId: a.organizationId, userId: person.userId, createdById: admin.userId, regionId: amer.id };
    await db.userScopeAssignment.create({ data });
    await expect(db.userScopeAssignment.create({ data })).rejects.toThrow();
  });
});

describe("risks and exceptions under a scope", () => {
  let ukRisk: Awaited<ReturnType<typeof createRisk>>;
  let deRisk: Awaited<ReturnType<typeof createRisk>>;
  let usRisk: Awaited<ReturnType<typeof createRisk>>;
  let loneRisk: Awaited<ReturnType<typeof createRisk>>;
  let usException: Awaited<ReturnType<typeof createExceptionDraft>>;
  let ukException: Awaited<ReturnType<typeof createExceptionDraft>>;
  let regional: RequestContext;

  beforeAll(async () => {
    ukRisk = await createRisk(manager, riskInput(categoryId, { title: "UK ticketing outage", businessUnitId: buUk.id }));
    deRisk = await createRisk(manager, riskInput(categoryId, { title: "German venue network compromise", regionId: emea.id }));
    usRisk = await createRisk(manager, riskInput(categoryId, { title: "US payment skimming", businessUnitId: buUs.id, regionId: amer.id }));
    loneRisk = await createRisk(manager, riskInput(categoryId, { title: "Risk with no organizational placement" }));
    usException = await createExceptionDraft(manager, { title: "US scanners without EDR", categoryId: exceptionCategoryId, riskNumber: usRisk.riskNumber });
    ukException = await createExceptionDraft(manager, { title: "UK scanners without EDR", categoryId: exceptionCategoryId, riskNumber: ukRisk.riskNumber });
    await getDb().exception.update({ where: { id: ukException.id }, data: { regionId: emea.id } });
    regional = await scopedUser("regional-manager", ["CYBER_RISK_MANAGER"], { regionIds: [emea.id] });
  });

  it("lists only risks in the scope, and an unscoped caller still sees all of them", async () => {
    const titles = (await listRisks(regional, {})).rows.map((r) => r.title);
    expect(titles).toContain("UK ticketing outage");
    expect(titles).toContain("German venue network compromise");
    expect(titles).not.toContain("US payment skimming");
    expect(titles).not.toContain("Risk with no organizational placement");
    const all = (await listRisks(manager, {})).rows.map((r) => r.title);
    expect(all).toEqual(expect.arrayContaining(["UK ticketing outage", "US payment skimming", "Risk with no organizational placement"]));
  });

  it("reports an out-of-scope risk as not found, as it would for a risk that does not exist", async () => {
    await expectError(getRiskByNumber(regional, usRisk.riskNumber), "NOT_FOUND");
    await expectError(getRiskByNumber(regional, loneRisk.riskNumber), "NOT_FOUND");
    await expect(getRiskByNumber(regional, ukRisk.riskNumber)).resolves.toMatchObject({ riskNumber: ukRisk.riskNumber });
    await expect(getRiskByNumber(regional, deRisk.riskNumber)).resolves.toMatchObject({ riskNumber: deRisk.riskNumber });
  });

  it("refuses changes to a risk outside the scope as not found", async () => {
    await expectError(updateRisk(regional, usRisk.id, { ...riskInput(categoryId, { businessUnitId: buUs.id }), rowVersion: usRisk.rowVersion }), "NOT_FOUND");
    await expectError(assignOwner(regional, usRisk.id, { ownerId: owner.userId, rationale: "Not mine to assign." }), "NOT_FOUND");
  });

  it("exports exactly what the list shows", async () => {
    const listed = (await listRisks(regional, { pageSize: 100 })).rows.map((r) => r.riskNumber).sort();
    const exported = (await exportRisks(regional, {})).map((r) => r.riskNumber).sort();
    expect(exported).toEqual(listed);
    expect(exported).not.toContain(usRisk.riskNumber);
  });

  it("counts the same risks on the dashboard as in the list", async () => {
    const dashboard = await getDashboard(regional);
    const total = dashboard.metrics.find((m) => m.key === "activeRisks");
    const open = (await listRisks(regional, { pageSize: 100 })).rows.filter((r) => r.lifecycleStatus !== "CLOSED");
    expect(total?.value).toBe(open.length);
    expect(dashboard.hiddenByAccess).toBeGreaterThan(0);
    const wide = await getDashboard(manager);
    expect(wide.metrics.find((m) => m.key === "activeRisks")?.value).toBeGreaterThan(total!.value);
  });

  it("lists, exports and opens only exceptions in the scope", async () => {
    const listed = (await listExceptions(regional, { pageSize: 100 })).rows.map((r) => r.exceptionNumber);
    expect(listed).toContain(ukException.exceptionNumber);
    expect(listed).not.toContain(usException.exceptionNumber);
    const exported = (await exportExceptions(regional, {})).map((r) => r.exceptionNumber);
    expect(exported).toContain(ukException.exceptionNumber);
    expect(exported).not.toContain(usException.exceptionNumber);
    await expectError(getExceptionByNumber(regional, usException.exceptionNumber), "NOT_FOUND");
    await expect(getExceptionByNumber(regional, ukException.exceptionNumber)).resolves.toMatchObject({ exceptionNumber: ukException.exceptionNumber });
  });

  it("keeps a named party's access to their own record outside the scope", async () => {
    const mine = await createRisk(regional, riskInput(categoryId, { title: "Created by the regional manager", businessUnitId: buUk.id }));
    await getDb().risk.update({ where: { id: mine.id }, data: { businessUnitId: buUs.id, regionId: amer.id } });
    await expect(getRiskByNumber(regional, mine.riskNumber)).resolves.toMatchObject({ riskNumber: mine.riskNumber });
    expect((await listRisks(regional, { pageSize: 100 })).rows.map((r) => r.riskNumber)).toContain(mine.riskNumber);

    const requested = await createExceptionDraft(regional, { title: "Requested by the regional manager", categoryId: exceptionCategoryId });
    await getDb().exception.update({ where: { id: requested.id }, data: { regionId: amer.id } });
    await expect(getExceptionByNumber(regional, requested.exceptionNumber)).resolves.toMatchObject({ exceptionNumber: requested.exceptionNumber });
  });

  it("does not let a scoped person place a record outside their scope", async () => {
    await expectError(createRisk(regional, riskInput(categoryId, { businessUnitId: buUs.id })), "FORBIDDEN", /inside your access/);
    await expectError(createRisk(regional, riskInput(categoryId, { regionId: amer.id })), "FORBIDDEN");
    await expectError(createRisk(regional, riskInput(categoryId)), "FORBIDDEN", /business unit, legal entity or region/);
    const inside = await createRisk(regional, riskInput(categoryId, { businessUnitId: buDe.id }));
    const current = await getDb().risk.findUniqueOrThrow({ where: { id: inside.id } });
    await expectError(
      updateRisk(regional, inside.id, { ...riskInput(categoryId, { businessUnitId: buUs.id }), rowVersion: current.rowVersion }),
      "FORBIDDEN",
      /inside your access/,
    );
    const draft = await createExceptionDraft(regional, { title: "Inside the regional scope", categoryId: exceptionCategoryId });
    await expectError(saveExceptionDraft(regional, draft.id, { rowVersion: 1, regionId: amer.id }), "FORBIDDEN", /inside your access/);
    await expect(saveExceptionDraft(regional, draft.id, { rowVersion: 1, regionId: emea.id })).resolves.toBeDefined();
  });

  it("applies a legal entity assignment to the business units under it", async () => {
    const legal = await scopedUser("legal-entity-analyst", ["SECURITY_ANALYST"], { legalEntityIds: [leUk.id] });
    const titles = (await listRisks(legal, { pageSize: 100 })).rows.map((r) => r.title);
    expect(titles).toContain("UK ticketing outage");
    expect(titles).not.toContain("German venue network compromise");
  });

  it("still applies the confidentiality clearance of the role inside the scope", async () => {
    const restricted = await createRisk(manager, riskInput(categoryId, { title: "Restricted UK matter", businessUnitId: buUk.id, classification: "RESTRICTED" }));
    const analyst = await scopedUser("regional-analyst", ["SECURITY_ANALYST"], { regionIds: [emea.id] });
    await expectError(getRiskByNumber(analyst, restricted.riskNumber), "NOT_FOUND");
    await expect(getRiskByNumber(regional, restricted.riskNumber)).resolves.toBeDefined();
  });

  it("does not change what an unscoped person sees", async () => {
    await expect(getRiskByNumber(ciso, usRisk.riskNumber)).resolves.toBeDefined();
    await expect(getExceptionByNumber(ciso, usException.exceptionNumber)).resolves.toBeDefined();
  });

  it("does not leak into another organization's users", async () => {
    const bUserCtx = await b.user("b-manager", ["CYBER_RISK_MANAGER"]);
    expect(bUserCtx.scope).toBeNull();
    expect((await listRisks(bUserCtx, {})).rows.map((r) => r.title)).not.toContain("UK ticketing outage");
  });

  it("refuses the whole-organization views to a scoped person", async () => {
    const scopedCiso = await scopedUser("regional-ciso", ["CISO"], { regionIds: [emea.id] });
    await expectError(listAuditEvents(scopedCiso, {}), "FORBIDDEN", /whole organization/);
    await expectError(captureSnapshot(scopedCiso, { label: `Scoped ${randomUUID()}`.slice(0, 40) }), "FORBIDDEN", /whole organization/);
    await expect(listAuditEvents(ciso, {})).resolves.toBeDefined();
  });
});

describe("the external roles", () => {
  it("read no internal record and cannot create one", async () => {
    for (const role of ["EXTERNAL_AUDITOR", "VENDOR_RESPONDENT"] as const) {
      const person = await a.user(`external-${role}`, [role]);
      await expectError(listRisks(person, {}), "FORBIDDEN");
      await expectError(listExceptions(person, {}), "FORBIDDEN");
      await expectError(getDashboard(person), "FORBIDDEN");
      await expectError(createRisk(person, riskInput(categoryId)), "FORBIDDEN");
      await expectError(createExceptionDraft(person, { title: "Raised by an outsider", categoryId: exceptionCategoryId }), "FORBIDDEN");
    }
  });

  it("can be granted to a user by an administrator like any other role", async () => {
    const person = await a.user("auditor-to-be", ["READ_ONLY_USER"]);
    await setUserRoles(admin, person.userId, { roles: ["READ_ONLY_USER", "EXTERNAL_AUDITOR"], rationale: "Engaged for the annual external audit." });
    const roles = (await getDb().roleAssignment.findMany({ where: { userId: person.userId } })).map((r) => r.role).sort();
    expect(roles).toEqual(["EXTERNAL_AUDITOR", "READ_ONLY_USER"]);
  });
});
