import { z } from "zod";
import { RoleKey } from "@/generated/prisma/enums";
import { recordAudit } from "@/server/audit/audit";
import { requirePermission, type RequestContext } from "@/server/authz/authorize";
import { grantScope } from "@/server/authz/permissions";
import { expandScope, type UserScope } from "@/server/authz/scope";
import { getDb, type Db, type Tx } from "@/server/db";
import { forbidden, notFound, validation } from "@/server/errors";
import { optionalText, parse, text } from "@/server/validation";

/**
 * User and role administration.
 *
 * Granting a role grants authority over risk decisions, so these rules apply:
 * - Only holders of `user.manage` (System Administrator) can administer users, and the
 *   System Administrator role itself cannot assess or approve risk.
 * - Nobody can change their own roles or their own active status. An administrator therefore
 *   cannot give themselves approval authority; another administrator has to do it, on record.
 * - Role changes and status changes require a written rationale and are audited with the
 *   previous and new values.
 * - The caller's authority is re-read inside the transaction, after taking a lock on the
 *   organization, so two administrators cannot act on stale authority at the same time.
 * - Users are deactivated, never deleted: their history must stay attributable.
 * - Scope (business units, legal entities, regions) narrows what a user's roles reach. It is
 *   administered like roles: by `user.manage` only, never on oneself, with a rationale and an
 *   audit entry holding the previous and new scope. No assignment means organization-wide.
 */

const ROLE_VALUES = Object.values(RoleKey) as [RoleKey, ...RoleKey[]];

const rolesSchema = z
  .array(z.enum(ROLE_VALUES), { error: "Select at least one role." })
  .min(1, "Select at least one role.")
  .max(ROLE_VALUES.length)
  .transform((roles) => ROLE_VALUES.filter((r) => roles.includes(r)));

const emailSchema = z
  .string({ error: "Enter an email address." })
  .trim()
  .toLowerCase()
  .max(254, "Keep this under 254 characters.")
  .pipe(z.email("Enter a valid email address."));

const rationale = text(10, 1000);

export const userCreateSchema = z.object({
  name: text(2, 120),
  email: emailSchema,
  title: optionalText(120),
  roles: rolesSchema,
});

export const userRolesSchema = z.object({ roles: rolesSchema, rationale });

const idList = z.array(z.string().min(1).max(64)).max(200).default([]).transform((ids) => [...new Set(ids)].sort());

export const userScopeSchema = z.object({
  businessUnitIds: idList,
  legalEntityIds: idList,
  regionIds: idList,
  rationale,
});

export const userActiveSchema = z.object({ isActive: z.boolean(), rationale });

const OPEN_OWNED_RISKS = { ownedRisks: { where: { isArchived: false, lifecycleStatus: { not: "CLOSED" as const } } } };

/** Serializes user administration per organization and confirms the caller still holds the authority. */
async function lockAndReauthorize(tx: Tx, ctx: RequestContext): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "Organization" WHERE "id" = ${ctx.organizationId} FOR UPDATE`;
  const actor = await tx.user.findFirst({
    where: { id: ctx.userId, organizationId: ctx.organizationId, isActive: true },
    select: { roles: { select: { role: true } } },
  });
  if (!actor || grantScope(actor.roles.map((r) => r.role), "user.manage") === null) throw forbidden();
}

export async function listUsers(ctx: RequestContext) {
  requirePermission(ctx, "user.manage");
  return getDb().user.findMany({
    where: { organizationId: ctx.organizationId },
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      email: true,
      title: true,
      isActive: true,
      createdAt: true,
      entraObjectId: true,
      roles: { select: { role: true }, orderBy: { role: "asc" } },
      _count: { select: OPEN_OWNED_RISKS },
    },
  });
}

export async function getUser(ctx: RequestContext, userId: string) {
  requirePermission(ctx, "user.manage");
  const user = await getDb().user.findFirst({
    where: { id: userId, organizationId: ctx.organizationId },
    select: {
      id: true,
      name: true,
      email: true,
      title: true,
      isActive: true,
      roles: { select: { role: true }, orderBy: { role: "asc" } },
      _count: { select: OPEN_OWNED_RISKS },
    },
  });
  if (!user) throw notFound("User");
  return user;
}

export async function createUser(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "user.manage");
  const input = parse(userCreateSchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    await lockAndReauthorize(tx, ctx);
    // Email addresses identify a person across the platform, so they are unique globally.
    if ((await tx.user.count({ where: { email: input.email } })) > 0) {
      throw validation("Some fields need attention.", [{ path: "email", message: "This email address is already in use." }]);
    }
    const user = await tx.user.create({
      data: {
        organizationId: ctx.organizationId,
        name: input.name,
        email: input.email,
        title: input.title,
        roles: { create: input.roles.map((role) => ({ organizationId: ctx.organizationId, role })) },
      },
    });
    await recordAudit(tx, ctx, {
      action: "user.created",
      recordType: "User",
      recordId: user.id,
      recordLabel: user.email,
      newValues: { name: user.name, email: user.email, title: user.title, roles: input.roles, isActive: true },
    });
    return user;
  });
}

export async function setUserRoles(ctx: RequestContext, userId: string, raw: unknown) {
  requirePermission(ctx, "user.manage");
  const input = parse(userRolesSchema, raw);
  if (userId === ctx.userId) throw forbidden("You cannot change your own roles. Another administrator must do it.");
  const db = getDb();
  return db.$transaction(async (tx) => {
    await lockAndReauthorize(tx, ctx);
    const user = await tx.user.findFirst({
      where: { id: userId, organizationId: ctx.organizationId },
      select: { id: true, email: true, roles: { select: { role: true } } },
    });
    if (!user) throw notFound("User");
    const previous = ROLE_VALUES.filter((r) => user.roles.some((x) => x.role === r));
    const added = input.roles.filter((r) => !previous.includes(r));
    const removed = previous.filter((r) => !input.roles.includes(r));
    if (added.length === 0 && removed.length === 0) {
      throw validation("Some fields need attention.", [{ path: "roles", message: "These are the roles the user already holds." }]);
    }
    if (removed.length > 0) await tx.roleAssignment.deleteMany({ where: { userId, role: { in: removed } } });
    if (added.length > 0) {
      await tx.roleAssignment.createMany({ data: added.map((role) => ({ organizationId: ctx.organizationId, userId, role })) });
    }
    await recordAudit(tx, ctx, {
      action: "user.roles_changed",
      recordType: "User",
      recordId: user.id,
      recordLabel: user.email,
      previousValues: { roles: previous },
      newValues: { roles: input.roles, added, removed },
      rationale: input.rationale,
    });
    return { id: user.id, roles: input.roles };
  });
}

export async function setUserActive(ctx: RequestContext, userId: string, raw: unknown) {
  requirePermission(ctx, "user.manage");
  const input = parse(userActiveSchema, raw);
  if (userId === ctx.userId) throw forbidden("You cannot change your own account status. Another administrator must do it.");
  const db = getDb();
  return db.$transaction(async (tx) => {
    await lockAndReauthorize(tx, ctx);
    const user = await tx.user.findFirst({
      where: { id: userId, organizationId: ctx.organizationId },
      select: { id: true, email: true, isActive: true, _count: { select: OPEN_OWNED_RISKS } },
    });
    if (!user) throw notFound("User");
    if (user.isActive === input.isActive) {
      throw validation(`This user is already ${input.isActive ? "active" : "inactive"}.`);
    }
    await tx.user.update({ where: { id: user.id }, data: { isActive: input.isActive } });
    await recordAudit(tx, ctx, {
      action: input.isActive ? "user.reactivated" : "user.deactivated",
      recordType: "User",
      recordId: user.id,
      recordLabel: user.email,
      previousValues: { isActive: user.isActive },
      // Recorded so that risks left with an inactive owner can be traced to this decision.
      newValues: { isActive: input.isActive, openRisksOwned: user._count.ownedRisks },
      rationale: input.rationale,
    });
    return { id: user.id, isActive: input.isActive, openRisksOwned: user._count.ownedRisks };
  });
}

// ───────────────────────────── Scope ─────────────────────────────

/**
 * The scope a user is limited to, or null when organization-wide. Called when a request context
 * is built, so a scope change takes effect on the user's next request.
 */
export async function loadUserScope(db: Db | Tx, organizationId: string, userId: string): Promise<UserScope | null> {
  const rows = await db.userScopeAssignment.findMany({
    where: { organizationId, userId },
    select: { businessUnitId: true, legalEntityId: true, regionId: true },
  });
  if (rows.length === 0) return null;
  const businessUnitIds = rows.flatMap((r) => (r.businessUnitId ? [r.businessUnitId] : []));
  const legalEntityIds = rows.flatMap((r) => (r.legalEntityId ? [r.legalEntityId] : []));
  const regionIds = rows.flatMap((r) => (r.regionId ? [r.regionId] : []));
  const units =
    legalEntityIds.length + regionIds.length > 0
      ? await db.businessUnit.findMany({ where: { organizationId }, select: { id: true, legalEntityId: true, regionId: true } })
      : [];
  return expandScope({ businessUnitIds, legalEntityIds, regionIds }, units);
}

const named = { select: { id: true, name: true }, orderBy: { name: "asc" as const } };

/** What an administrator needs to set a user's scope: the current assignment and the units to choose from. */
export async function getUserScopeSettings(ctx: RequestContext, userId: string) {
  requirePermission(ctx, "user.manage");
  const db = getDb();
  const org = { organizationId: ctx.organizationId };
  const user = await db.user.findFirst({ where: { id: userId, ...org }, select: { id: true } });
  if (!user) throw notFound("User");
  const [assignments, businessUnits, legalEntities, regions] = await Promise.all([
    db.userScopeAssignment.findMany({ where: { ...org, userId }, select: { businessUnitId: true, legalEntityId: true, regionId: true } }),
    db.businessUnit.findMany({ where: org, ...named }),
    db.legalEntity.findMany({ where: org, ...named }),
    db.region.findMany({ where: org, ...named }),
  ]);
  return {
    assigned: {
      businessUnitIds: assignments.flatMap((a) => (a.businessUnitId ? [a.businessUnitId] : [])),
      legalEntityIds: assignments.flatMap((a) => (a.legalEntityId ? [a.legalEntityId] : [])),
      regionIds: assignments.flatMap((a) => (a.regionId ? [a.regionId] : [])),
    },
    options: { businessUnits, legalEntities, regions },
  };
}

type NamedUnit = { id: string; name: string };

/**
 * Replaces a user's scope with the given business units, legal entities and regions. An empty
 * selection makes the user organization-wide again. Identifiers from another organization are
 * refused as unknown, in the service and by a database trigger.
 */
export async function setUserScope(ctx: RequestContext, userId: string, raw: unknown) {
  requirePermission(ctx, "user.manage");
  const input = parse(userScopeSchema, raw);
  if (userId === ctx.userId) throw forbidden("You cannot change your own scope. Another administrator must do it.");
  const db = getDb();
  return db.$transaction(async (tx) => {
    await lockAndReauthorize(tx, ctx);
    const user = await tx.user.findFirst({ where: { id: userId, organizationId: ctx.organizationId }, select: { id: true, email: true } });
    if (!user) throw notFound("User");

    const org = { organizationId: ctx.organizationId };
    const [businessUnits, legalEntities, regions] = await Promise.all([
      tx.businessUnit.findMany({ where: { ...org, id: { in: input.businessUnitIds } }, select: { id: true, name: true } }),
      tx.legalEntity.findMany({ where: { ...org, id: { in: input.legalEntityIds } }, select: { id: true, name: true } }),
      tx.region.findMany({ where: { ...org, id: { in: input.regionIds } }, select: { id: true, name: true } }),
    ]);
    const unknown = (path: string, wanted: string[], found: NamedUnit[]) =>
      wanted.some((id) => !found.some((f) => f.id === id)) ? [{ path, message: "One of these is not in your organization." }] : [];
    const issues = [
      ...unknown("businessUnitIds", input.businessUnitIds, businessUnits),
      ...unknown("legalEntityIds", input.legalEntityIds, legalEntities),
      ...unknown("regionIds", input.regionIds, regions),
    ];
    if (issues.length > 0) throw validation("Some fields need attention.", issues);

    const existing = await tx.userScopeAssignment.findMany({
      where: { ...org, userId },
      select: {
        id: true,
        businessUnit: { select: { id: true, name: true } },
        legalEntity: { select: { id: true, name: true } },
        region: { select: { id: true, name: true } },
      },
    });
    const before = {
      businessUnits: existing.flatMap((e) => (e.businessUnit ? [e.businessUnit] : [])),
      legalEntities: existing.flatMap((e) => (e.legalEntity ? [e.legalEntity] : [])),
      regions: existing.flatMap((e) => (e.region ? [e.region] : [])),
    };
    const sameIds = (a: NamedUnit[], b: NamedUnit[]) => a.length === b.length && a.every((x) => b.some((y) => y.id === x.id));
    if (sameIds(before.businessUnits, businessUnits) && sameIds(before.legalEntities, legalEntities) && sameIds(before.regions, regions)) {
      throw validation("Some fields need attention.", [{ path: "businessUnitIds", message: "This is the scope the user already has." }]);
    }

    await tx.userScopeAssignment.deleteMany({ where: { ...org, userId } });
    await tx.userScopeAssignment.createMany({
      data: [
        ...businessUnits.map((u) => ({ ...org, userId, createdById: ctx.userId, businessUnitId: u.id })),
        ...legalEntities.map((u) => ({ ...org, userId, createdById: ctx.userId, legalEntityId: u.id })),
        ...regions.map((u) => ({ ...org, userId, createdById: ctx.userId, regionId: u.id })),
      ],
    });
    const after = { businessUnits, legalEntities, regions };
    await recordAudit(tx, ctx, {
      action: "user.scope_changed",
      recordType: "User",
      recordId: user.id,
      recordLabel: user.email,
      previousValues: before,
      newValues: { ...after, organizationWide: businessUnits.length + legalEntities.length + regions.length === 0 },
      rationale: input.rationale,
    });
    return { id: user.id, ...after };
  });
}
