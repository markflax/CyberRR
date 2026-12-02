import { recordAudit } from "@/server/audit/audit";
import { requirePermission, type RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { conflict, notFound, workflow } from "@/server/errors";
import { parse } from "@/server/validation";
import { MAX_SAVED_VIEWS_PER_USER, createViewSchema, viewIdSchema, viewQuerySchema, type ViewQuery } from "./rules";

/**
 * Personal saved register views (backlog item 8).
 *
 * - A view belongs to one user. Every query here is restricted to the caller's organization and
 *   to the caller's own views; another person's view, or one in another organization, is
 *   reported as not found. There is no shared view and no administrator access to views.
 * - Any role that can view the register can keep views. A view grants nothing: applying it runs
 *   the register query again under the caller's own visibility and clearance.
 * - Creating and deleting a view are audited in the same transaction. Reading is not.
 */

export interface SavedViewSummary {
  id: string;
  name: string;
  createdAt: Date;
  /** Canonical register query, or null when the stored query no longer passes the register's validation. */
  query: ViewQuery | null;
}

export async function listSavedViews(ctx: RequestContext): Promise<SavedViewSummary[]> {
  requirePermission(ctx, "risk.view");
  const rows = await getDb().savedView.findMany({
    where: { organizationId: ctx.organizationId, userId: ctx.userId },
    select: { id: true, name: true, query: true, createdAt: true },
  });
  return rows
    .map((row) => {
      const parsed = viewQuerySchema.safeParse(row.query);
      return { id: row.id, name: row.name, createdAt: row.createdAt, query: parsed.success ? (parsed.data as ViewQuery) : null };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
}

export async function createSavedView(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "risk.view");
  const input = parse(createViewSchema, raw);
  const query = input.query as ViewQuery;

  return getDb().$transaction(async (tx) => {
    // Serializes this user's creates so that the limit and the name check cannot both be passed by two requests at once.
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${ctx.userId} AND "organizationId" = ${ctx.organizationId} FOR UPDATE`;

    const mine = { organizationId: ctx.organizationId, userId: ctx.userId };
    if ((await tx.savedView.count({ where: mine })) >= MAX_SAVED_VIEWS_PER_USER) {
      throw workflow(`You can keep up to ${MAX_SAVED_VIEWS_PER_USER} saved views. Delete one before saving another.`);
    }
    const taken = await tx.savedView.findFirst({ where: { ...mine, name: { equals: input.name, mode: "insensitive" } }, select: { id: true } });
    if (taken) throw conflict(`You already have a saved view named "${input.name}". Use a different name.`);

    const view = await tx.savedView.create({
      data: { ...mine, name: input.name, query },
      select: { id: true, name: true, createdAt: true },
    });
    await recordAudit(tx, ctx, {
      action: "saved_view.created",
      recordType: "SavedView",
      recordId: view.id,
      recordLabel: view.name,
      newValues: { name: view.name, query },
    });
    return { ...view, query };
  });
}

export async function deleteSavedView(ctx: RequestContext, rawId: unknown) {
  requirePermission(ctx, "risk.view");
  const id = parse(viewIdSchema, rawId);

  return getDb().$transaction(async (tx) => {
    const view = await tx.savedView.findFirst({
      where: { id, organizationId: ctx.organizationId, userId: ctx.userId },
      select: { id: true, name: true, query: true },
    });
    if (!view) throw notFound("Saved view");
    const removed = await tx.savedView.deleteMany({ where: { id: view.id, organizationId: ctx.organizationId, userId: ctx.userId } });
    if (removed.count !== 1) throw notFound("Saved view");
    await recordAudit(tx, ctx, {
      action: "saved_view.deleted",
      recordType: "SavedView",
      recordId: view.id,
      recordLabel: view.name,
      previousValues: { name: view.name, query: view.query },
    });
    return { id: view.id, name: view.name };
  });
}
