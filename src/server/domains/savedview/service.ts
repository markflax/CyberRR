import { recordAudit } from "@/server/audit/audit";
import { can, requirePermission, type RequestContext } from "@/server/authz/authorize";
import type { Permission } from "@/server/authz/permissions";
import { getDb } from "@/server/db";
import { conflict, forbidden, notFound, workflow } from "@/server/errors";
import { parse } from "@/server/validation";
import {
  MAX_SAVED_VIEWS_PER_USER,
  createViewSchema,
  viewColumnsSchemaFor,
  viewIdSchema,
  viewModuleSchema,
  viewQuerySchemaFor,
  type ViewModule,
  type ViewQuery,
} from "./rules";

/**
 * Personal saved register views (backlog item 8; per module since G2, ADR-023).
 *
 * - A view belongs to one user and one register. Every query here is restricted to the caller's
 *   organization and to the caller's own views; another person's view, or one in another
 *   organization, is reported as not found. There is no shared view and no administrator access.
 * - Any role that can view a register can keep views of it. A view grants nothing: applying it runs
 *   the register query again under the caller's own visibility, clearance and scope.
 * - Creating and deleting a view are audited in the same transaction. Reading is not.
 */

/** The permission that lets a caller see a register, and so keep views of it. */
const MODULE_PERMISSION: Record<ViewModule, Permission> = {
  risks: "risk.view",
  exceptions: "exception.view",
  assets: "inventory.view",
  processes: "inventory.view",
  evidence: "evidence.view",
  policies: "policy.view",
  controls: "control.view",
  findings: "finding.view",
  remediation: "finding.view",
  controltests: "control.view",
  deficiencies: "finding.view",
  engagements: "engagement.view",
  vendors: "vendor.view",
};

export interface SavedViewSummary {
  id: string;
  module: ViewModule;
  name: string;
  createdAt: Date;
  /** Canonical register query, or null when the stored query or columns no longer pass the register's validation. */
  query: ViewQuery | null;
  /** Canonical column selection; empty for the register's default columns. */
  columns: string[];
}

export async function listSavedViews(ctx: RequestContext, rawModule: unknown = "risks"): Promise<SavedViewSummary[]> {
  const viewModule = parse(viewModuleSchema, rawModule);
  requirePermission(ctx, MODULE_PERMISSION[viewModule]);
  const rows = await getDb().savedView.findMany({
    where: { organizationId: ctx.organizationId, userId: ctx.userId, module: viewModule },
    select: { id: true, name: true, query: true, columns: true, createdAt: true },
  });
  const querySchema = viewQuerySchemaFor(viewModule);
  const columnsSchema = viewColumnsSchemaFor(viewModule);
  return rows
    .map((row) => {
      const query = querySchema.safeParse(row.query);
      const columns = columnsSchema.safeParse(row.columns);
      const usable = query.success && columns.success;
      return {
        id: row.id,
        module: viewModule,
        name: row.name,
        createdAt: row.createdAt,
        query: usable ? (query.data as ViewQuery) : null,
        columns: usable ? columns.data : [],
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
}

export async function createSavedView(ctx: RequestContext, raw: unknown) {
  const input = parse(createViewSchema, raw);
  requirePermission(ctx, MODULE_PERMISSION[input.module]);

  return getDb().$transaction(async (tx) => {
    // Serializes this user's creates so that the limit and the name check cannot both be passed by two requests at once.
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${ctx.userId} AND "organizationId" = ${ctx.organizationId} FOR UPDATE`;

    const mine = { organizationId: ctx.organizationId, userId: ctx.userId, module: input.module };
    if ((await tx.savedView.count({ where: mine })) >= MAX_SAVED_VIEWS_PER_USER) {
      throw workflow(`You can keep up to ${MAX_SAVED_VIEWS_PER_USER} saved views of this register. Delete one before saving another.`);
    }
    const taken = await tx.savedView.findFirst({ where: { ...mine, name: { equals: input.name, mode: "insensitive" } }, select: { id: true } });
    if (taken) throw conflict(`You already have a saved view named "${input.name}" on this register. Use a different name.`);

    const view = await tx.savedView.create({
      data: { ...mine, name: input.name, query: input.query, columns: input.columns },
      select: { id: true, name: true, module: true, createdAt: true },
    });
    await recordAudit(tx, ctx, {
      action: "saved_view.created",
      recordType: "SavedView",
      recordId: view.id,
      recordLabel: view.name,
      newValues: { module: input.module, name: view.name, query: input.query, columns: input.columns },
    });
    return { ...view, module: input.module, query: input.query, columns: input.columns };
  });
}

export async function deleteSavedView(ctx: RequestContext, rawId: unknown) {
  if (!Object.values(MODULE_PERMISSION).some((p) => can(ctx, p))) throw forbidden();
  const id = parse(viewIdSchema, rawId);

  return getDb().$transaction(async (tx) => {
    const view = await tx.savedView.findFirst({
      where: { id, organizationId: ctx.organizationId, userId: ctx.userId },
      select: { id: true, name: true, module: true, query: true, columns: true },
    });
    const viewModule = viewModuleSchema.safeParse(view?.module);
    if (!view || !viewModule.success) throw notFound("Saved view");
    requirePermission(ctx, MODULE_PERMISSION[viewModule.data]);
    const removed = await tx.savedView.deleteMany({ where: { id: view.id, organizationId: ctx.organizationId, userId: ctx.userId } });
    if (removed.count !== 1) throw notFound("Saved view");
    await recordAudit(tx, ctx, {
      action: "saved_view.deleted",
      recordType: "SavedView",
      recordId: view.id,
      recordLabel: view.name,
      previousValues: { module: view.module, name: view.name, query: view.query, columns: view.columns },
    });
    return { id: view.id, name: view.name, module: viewModule.data };
  });
}
