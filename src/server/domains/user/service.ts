import { z } from "zod";
import { RoleKey } from "@/generated/prisma/enums";
import { recordAudit } from "@/server/audit/audit";
import { requirePermission, type RequestContext } from "@/server/authz/authorize";
import { grantScope } from "@/server/authz/permissions";
import { getDb, type Tx } from "@/server/db";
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
