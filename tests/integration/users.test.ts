import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { RequestContext } from "@/server/authz/authorize";
import { bootstrapOrganization, bootstrapProblems } from "@/server/bootstrap/organization";
import { getDb } from "@/server/db";
import { assignOwner, createRisk } from "@/server/domains/risk/service";
import { createUser, getUser, listUsers, setUserActive, setUserRoles } from "@/server/domains/user/service";
import { createTestOrg, riskInput } from "./helpers";

type Org = Awaited<ReturnType<typeof createTestOrg>>;

let a: Org;
let b: Org;
let admin: RequestContext;
let admin2: RequestContext;
let ciso: RequestContext;
let manager: RequestContext;
let bAdmin: RequestContext;
let bUser: RequestContext;

const REASON = "Joined the cyber risk team on 1 December.";
const email = (label: string) => `${label}-${randomUUID()}@example.test`;
const expectError = (promise: Promise<unknown>, code: string) => expect(promise).rejects.toMatchObject({ code });
const rolesOf = async (userId: string) =>
  (await getDb().roleAssignment.findMany({ where: { userId } })).map((r) => r.role).sort();
const auditFor = (recordId: string, action: string) => getDb().auditEvent.findMany({ where: { recordId, action } });

beforeAll(async () => {
  a = await createTestOrg("Users Org A");
  b = await createTestOrg("Users Org B");
  admin = await a.user("admin", ["SYSTEM_ADMINISTRATOR"]);
  admin2 = await a.user("admin2", ["SYSTEM_ADMINISTRATOR"]);
  ciso = await a.user("ciso", ["CISO"]);
  manager = await a.user("manager", ["CYBER_RISK_MANAGER"]);
  bAdmin = await b.user("b-admin", ["SYSTEM_ADMINISTRATOR"]);
  bUser = await b.user("b-user", ["RISK_ASSESSOR"]);
});

describe("organization bootstrap with a first administrator", () => {
  it("creates the organization, its administrator and the first audit entry together", async () => {
    const slug = `boot-${randomUUID()}`;
    const address = email("First.Admin");
    const result = await bootstrapOrganization(getDb(), { name: "Bootstrapped Org", slug, administrator: { name: "First Admin", email: ` ${address} ` } });
    expect(result.organization.isDemo).toBe(false);
    expect(result.administrator).toMatchObject({ email: address.toLowerCase(), name: "First Admin" });
    expect(await rolesOf(result.administrator!.id)).toEqual(["SYSTEM_ADMINISTRATOR"]);
    const events = await getDb().auditEvent.findMany({ where: { organizationId: result.organization.id } });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ action: "organization.bootstrapped", actorId: result.administrator!.id, sourceSystem: "bootstrap-command" });

    // The new administrator can then add the people who will hold risk authority.
    const ctx: RequestContext = { userId: result.administrator!.id, organizationId: result.organization.id, roles: ["SYSTEM_ADMINISTRATOR"], scope: null, name: "First Admin", email: address.toLowerCase(), correlationId: randomUUID() };
    const user = await createUser(ctx, { name: "First Ciso", email: email("ciso"), roles: ["CISO"] });
    expect(user.organizationId).toBe(result.organization.id);
  });

  it("creates nothing when the administrator cannot be created", async () => {
    const slug = `boot-${randomUUID()}`;
    await expect(bootstrapOrganization(getDb(), { name: "Half Org", slug, administrator: { name: "Dup", email: manager.email } })).rejects.toThrow(/already in use/);
    expect(await getDb().organization.count({ where: { slug } })).toBe(0);
  });

  it("rejects malformed options before touching the database", async () => {
    expect(bootstrapProblems({ name: "Ok Name", slug: "ok-slug", administrator: { name: "Ok Name", email: "a@b.co" } })).toEqual([]);
    expect(bootstrapProblems({ name: "X", slug: "Bad Slug!", administrator: { name: "", email: "nope" } })).toHaveLength(4);
    await expect(bootstrapOrganization(getDb(), { name: "Ok Name", slug: "Bad Slug!" })).rejects.toThrow(/slug/);
  });
});

describe("user administration", () => {
  it("lets an administrator add a user with roles, and records it", async () => {
    const address = email("New.Person");
    const user = await createUser(admin, { name: "New Person", email: `  ${address.toUpperCase()} `, title: "Analyst", roles: ["SECURITY_ANALYST", "RISK_ASSESSOR", "RISK_ASSESSOR"] });
    expect(user.email).toBe(address.toLowerCase());
    expect(user.organizationId).toBe(a.organizationId);
    expect(await rolesOf(user.id)).toEqual(["RISK_ASSESSOR", "SECURITY_ANALYST"]);
    const [event] = await auditFor(user.id, "user.created");
    expect(event).toMatchObject({ actorId: admin.userId, organizationId: a.organizationId, recordType: "User", recordLabel: address.toLowerCase() });
    expect((event!.newValues as { roles: string[] }).roles).toEqual(["SECURITY_ANALYST", "RISK_ASSESSOR"]);
  });

  it("rejects invalid input: bad email, no roles, unknown role, duplicate email", async () => {
    await expectError(createUser(admin, { name: "X Y", email: "not-an-email", roles: ["EXECUTIVE"] }), "VALIDATION");
    await expectError(createUser(admin, { name: "X Y", email: email("x"), roles: [] }), "VALIDATION");
    await expectError(createUser(admin, { name: "X Y", email: email("x"), roles: ["SUPERUSER"] }), "VALIDATION");
    await expectError(createUser(admin, { name: "X Y", email: manager.email, roles: ["EXECUTIVE"] }), "VALIDATION");
    // An address used in another organization is also refused: email is the sign-in identity.
    await expectError(createUser(admin, { name: "X Y", email: bUser.email, roles: ["EXECUTIVE"] }), "VALIDATION");
  });

  it("refuses every operation to people without user administration rights, including the CISO", async () => {
    for (const ctx of [ciso, manager]) {
      await expectError(listUsers(ctx), "FORBIDDEN");
      await expectError(getUser(ctx, manager.userId), "FORBIDDEN");
      await expectError(createUser(ctx, { name: "X Y", email: email("x"), roles: ["EXECUTIVE"] }), "FORBIDDEN");
      await expectError(setUserRoles(ctx, admin.userId, { roles: ["CISO"], rationale: REASON }), "FORBIDDEN");
      await expectError(setUserActive(ctx, admin.userId, { isActive: false, rationale: REASON }), "FORBIDDEN");
    }
  });

  it("changes roles only with a reason, and records previous and new roles", async () => {
    const user = await createUser(admin, { name: "Role Change", email: email("role"), roles: ["READ_ONLY_USER"] });
    await expectError(setUserRoles(admin, user.id, { roles: ["RISK_APPROVER"] }), "VALIDATION");
    await expectError(setUserRoles(admin, user.id, { roles: ["RISK_APPROVER"], rationale: "short" }), "VALIDATION");
    await expectError(setUserRoles(admin, user.id, { roles: ["READ_ONLY_USER"], rationale: REASON }), "VALIDATION");
    expect(await rolesOf(user.id)).toEqual(["READ_ONLY_USER"]);

    await setUserRoles(admin, user.id, { roles: ["RISK_APPROVER", "EXECUTIVE"], rationale: REASON });
    expect(await rolesOf(user.id)).toEqual(["RISK_APPROVER", "EXECUTIVE"].sort());
    const [event] = await auditFor(user.id, "user.roles_changed");
    expect(event).toMatchObject({ actorId: admin.userId, rationale: REASON });
    expect(event!.previousValues).toEqual({ roles: ["READ_ONLY_USER"] });
    expect(event!.newValues).toMatchObject({ added: ["RISK_APPROVER", "EXECUTIVE"], removed: ["READ_ONLY_USER"] });
  });

  it("does not let administrators change their own roles or status", async () => {
    await expectError(setUserRoles(admin, admin.userId, { roles: ["SYSTEM_ADMINISTRATOR", "CISO"], rationale: REASON }), "FORBIDDEN");
    await expectError(setUserActive(admin, admin.userId, { isActive: false, rationale: REASON }), "FORBIDDEN");
    expect(await rolesOf(admin.userId)).toEqual(["SYSTEM_ADMINISTRATOR"]);
  });

  it("cannot see or change users of another organization", async () => {
    expect((await listUsers(admin)).some((u) => u.id === bUser.userId)).toBe(false);
    await expectError(getUser(admin, bUser.userId), "NOT_FOUND");
    await expectError(setUserRoles(admin, bUser.userId, { roles: ["CISO"], rationale: REASON }), "NOT_FOUND");
    await expectError(setUserActive(admin, bUser.userId, { isActive: false, rationale: REASON }), "NOT_FOUND");
    expect(await rolesOf(bUser.userId)).toEqual(["RISK_ASSESSOR"]);
    expect((await listUsers(bAdmin)).map((u) => u.id).sort()).toEqual([bAdmin.userId, bUser.userId].sort());
  });

  it("deactivates and reactivates with a reason, keeps the user, and reports the risks they own", async () => {
    const owner = await a.user("leaver", ["BUSINESS_RISK_OWNER"]);
    const risk = await createRisk(manager, riskInput(a.category("Malware").id));
    await assignOwner(manager, risk.id, { ownerId: owner.userId });

    await expectError(setUserActive(admin, owner.userId, { isActive: false }), "VALIDATION");
    const result = await setUserActive(admin, owner.userId, { isActive: false, rationale: "Left the company on 30 November." });
    expect(result).toMatchObject({ isActive: false, openRisksOwned: 1 });
    expect((await getDb().user.findUniqueOrThrow({ where: { id: owner.userId } })).isActive).toBe(false);
    const [event] = await auditFor(owner.userId, "user.deactivated");
    expect(event!.newValues).toEqual({ isActive: false, openRisksOwned: 1 });

    // An inactive person cannot be given new accountability.
    const another = await createRisk(manager, riskInput(a.category("Malware").id));
    await expectError(assignOwner(manager, another.id, { ownerId: owner.userId }), "VALIDATION");
    await expectError(setUserActive(admin, owner.userId, { isActive: false, rationale: REASON }), "VALIDATION");

    await setUserActive(admin, owner.userId, { isActive: true, rationale: "Deactivated in error; still employed." });
    expect((await auditFor(owner.userId, "user.reactivated")).length).toBe(1);
    expect((await getUser(admin, owner.userId)).isActive).toBe(true);
  });

  it("re-checks the administrator's authority at the moment of the change", async () => {
    const target = await a.user("target", ["READ_ONLY_USER"]);
    // admin2 still holds a context that says administrator, but the role has just been removed.
    await setUserRoles(admin, admin2.userId, { roles: ["READ_ONLY_USER"], rationale: "Moved out of the platform team." });
    await expectError(setUserRoles(admin2, target.userId, { roles: ["CISO"], rationale: REASON }), "FORBIDDEN");
    await expectError(createUser(admin2, { name: "X Y", email: email("stale"), roles: ["CISO"] }), "FORBIDDEN");
    await expectError(setUserActive(admin2, admin.userId, { isActive: false, rationale: REASON }), "FORBIDDEN");
    expect(await rolesOf(target.userId)).toEqual(["READ_ONLY_USER"]);
  });
});
