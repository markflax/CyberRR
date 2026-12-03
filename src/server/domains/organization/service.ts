import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { recordAudit } from "@/server/audit/audit";
import { requireOrganizationWide, requirePermission, type RequestContext } from "@/server/authz/authorize";
import { grantScope } from "@/server/authz/permissions";
import { getDb, type Tx } from "@/server/db";
import { conflict, forbidden, notFound, validation } from "@/server/errors";
import { optionalId, optionalText, parse, patchId, patchText, text } from "@/server/validation";

/**
 * Organization structure: legal entities, regions and business units.
 *
 * - Administered with `config.manage` (System Administrator), organization-wide only: a structure
 *   change moves records in and out of every scoped user's reach.
 * - A business unit may name its legal entity and region. A user assigned a legal entity or region
 *   reaches the business units that belong to it (scope.ts), so changing either is a scope change
 *   for those users and requires a written rationale, as does renaming.
 * - Names are unique per organization, ignoring case.
 * - Nothing is deleted: risks, exceptions, assets and scope assignments refer to these rows.
 * - The caller's authority is re-read inside the transaction after locking the organization, as in
 *   user administration, so structure changes are serialized.
 */

const name = text(2, 120);
const rationale = text(10, 1000);

export const legalEntityCreateSchema = z.object({ name, country: optionalText(80) });
export const legalEntityUpdateSchema = z.object({ id: z.string().min(1).max(64), name, country: patchText(80), rationale });
export const regionCreateSchema = z.object({ name });
export const regionUpdateSchema = z.object({ id: z.string().min(1).max(64), name, rationale });
export const businessUnitCreateSchema = z.object({ name, legalEntityId: optionalId, regionId: optionalId });
export const businessUnitUpdateSchema = z.object({
  id: z.string().min(1).max(64),
  name,
  legalEntityId: patchId,
  regionId: patchId,
  rationale,
});

type UnitKind = "legal entity" | "region" | "business unit";

async function lockAndReauthorize(tx: Tx, ctx: RequestContext): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "Organization" WHERE "id" = ${ctx.organizationId} FOR UPDATE`;
  const actor = await tx.user.findFirst({
    where: { id: ctx.userId, organizationId: ctx.organizationId, isActive: true },
    select: { roles: { select: { role: true } } },
  });
  if (!actor || grantScope(actor.roles.map((r) => r.role), "config.manage") === null) throw forbidden();
}

function authorize(ctx: RequestContext): void {
  requirePermission(ctx, "config.manage");
  requireOrganizationWide(ctx);
}

async function requireUniqueName(tx: Tx, ctx: RequestContext, kind: UnitKind, value: string, exceptId?: string): Promise<void> {
  const where = { organizationId: ctx.organizationId, name: { equals: value, mode: "insensitive" as const }, ...(exceptId ? { id: { not: exceptId } } : {}) };
  const taken =
    kind === "legal entity"
      ? await tx.legalEntity.count({ where })
      : kind === "region"
        ? await tx.region.count({ where })
        : await tx.businessUnit.count({ where });
  if (taken > 0) throw conflict(`A ${kind} named "${value}" already exists.`);
}

/** The unique index still decides a race between two administrators. */
function rethrowDuplicate(kind: UnitKind, value: string) {
  return (e: unknown): never => {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw conflict(`A ${kind} named "${value}" already exists.`);
    throw e;
  };
}

export async function listOrganizationStructure(ctx: RequestContext) {
  authorize(ctx);
  const db = getDb();
  const org = { organizationId: ctx.organizationId };
  const [legalEntities, regions, businessUnits] = await Promise.all([
    db.legalEntity.findMany({ where: org, orderBy: { name: "asc" }, select: { id: true, name: true, country: true, _count: { select: { businessUnits: true } } } }),
    db.region.findMany({ where: org, orderBy: { name: "asc" }, select: { id: true, name: true, _count: { select: { businessUnits: true } } } }),
    db.businessUnit.findMany({
      where: org,
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        legalEntityId: true,
        regionId: true,
        legalEntity: { select: { name: true } },
        region: { select: { name: true } },
        _count: { select: { risks: true, assets: true, businessProcesses: true, scopeAssignments: true } },
      },
    }),
  ]);
  return { legalEntities, regions, businessUnits };
}

export async function createLegalEntity(ctx: RequestContext, raw: unknown) {
  authorize(ctx);
  const input = parse(legalEntityCreateSchema, raw);
  return getDb()
    .$transaction(async (tx) => {
      await lockAndReauthorize(tx, ctx);
      await requireUniqueName(tx, ctx, "legal entity", input.name);
      const row = await tx.legalEntity.create({ data: { organizationId: ctx.organizationId, name: input.name, country: input.country ?? null } });
      await recordAudit(tx, ctx, {
        action: "organization.legal_entity_created",
        recordType: "LegalEntity",
        recordId: row.id,
        recordLabel: row.name,
        newValues: { name: row.name, country: row.country },
      });
      return row;
    })
    .catch(rethrowDuplicate("legal entity", input.name));
}

export async function updateLegalEntity(ctx: RequestContext, raw: unknown) {
  authorize(ctx);
  const input = parse(legalEntityUpdateSchema, raw);
  return getDb()
    .$transaction(async (tx) => {
      await lockAndReauthorize(tx, ctx);
      const current = await tx.legalEntity.findFirst({ where: { id: input.id, organizationId: ctx.organizationId } });
      if (!current) throw notFound("Legal entity");
      const country = input.country === undefined ? current.country : input.country;
      if (current.name === input.name && current.country === country) throw validation("Nothing has changed.");
      if (current.name.toLowerCase() !== input.name.toLowerCase()) await requireUniqueName(tx, ctx, "legal entity", input.name, current.id);
      const row = await tx.legalEntity.update({ where: { id: current.id }, data: { name: input.name, country } });
      await recordAudit(tx, ctx, {
        action: "organization.legal_entity_updated",
        recordType: "LegalEntity",
        recordId: row.id,
        recordLabel: row.name,
        previousValues: { name: current.name, country: current.country },
        newValues: { name: row.name, country: row.country },
        rationale: input.rationale,
      });
      return row;
    })
    .catch(rethrowDuplicate("legal entity", input.name));
}

export async function createRegion(ctx: RequestContext, raw: unknown) {
  authorize(ctx);
  const input = parse(regionCreateSchema, raw);
  return getDb()
    .$transaction(async (tx) => {
      await lockAndReauthorize(tx, ctx);
      await requireUniqueName(tx, ctx, "region", input.name);
      const row = await tx.region.create({ data: { organizationId: ctx.organizationId, name: input.name } });
      await recordAudit(tx, ctx, { action: "organization.region_created", recordType: "Region", recordId: row.id, recordLabel: row.name, newValues: { name: row.name } });
      return row;
    })
    .catch(rethrowDuplicate("region", input.name));
}

export async function updateRegion(ctx: RequestContext, raw: unknown) {
  authorize(ctx);
  const input = parse(regionUpdateSchema, raw);
  return getDb()
    .$transaction(async (tx) => {
      await lockAndReauthorize(tx, ctx);
      const current = await tx.region.findFirst({ where: { id: input.id, organizationId: ctx.organizationId } });
      if (!current) throw notFound("Region");
      if (current.name === input.name) throw validation("Nothing has changed.");
      if (current.name.toLowerCase() !== input.name.toLowerCase()) await requireUniqueName(tx, ctx, "region", input.name, current.id);
      const row = await tx.region.update({ where: { id: current.id }, data: { name: input.name } });
      await recordAudit(tx, ctx, {
        action: "organization.region_updated",
        recordType: "Region",
        recordId: row.id,
        recordLabel: row.name,
        previousValues: { name: current.name },
        newValues: { name: row.name },
        rationale: input.rationale,
      });
      return row;
    })
    .catch(rethrowDuplicate("region", input.name));
}

async function requireUnits(tx: Tx, ctx: RequestContext, legalEntityId: string | null | undefined, regionId: string | null | undefined): Promise<void> {
  const org = { organizationId: ctx.organizationId };
  const issues = [];
  if (legalEntityId && (await tx.legalEntity.count({ where: { ...org, id: legalEntityId } })) === 0) issues.push({ path: "legalEntityId", message: "Choose a legal entity from the list." });
  if (regionId && (await tx.region.count({ where: { ...org, id: regionId } })) === 0) issues.push({ path: "regionId", message: "Choose a region from the list." });
  if (issues.length > 0) throw validation("Some fields need attention.", issues);
}

export async function createBusinessUnit(ctx: RequestContext, raw: unknown) {
  authorize(ctx);
  const input = parse(businessUnitCreateSchema, raw);
  return getDb()
    .$transaction(async (tx) => {
      await lockAndReauthorize(tx, ctx);
      await requireUnits(tx, ctx, input.legalEntityId, input.regionId);
      await requireUniqueName(tx, ctx, "business unit", input.name);
      const row = await tx.businessUnit.create({
        data: { organizationId: ctx.organizationId, name: input.name, legalEntityId: input.legalEntityId ?? null, regionId: input.regionId ?? null },
      });
      await recordAudit(tx, ctx, {
        action: "organization.business_unit_created",
        recordType: "BusinessUnit",
        recordId: row.id,
        recordLabel: row.name,
        newValues: { name: row.name, legalEntityId: row.legalEntityId, regionId: row.regionId },
      });
      return row;
    })
    .catch(rethrowDuplicate("business unit", input.name));
}

/** Renaming or moving a business unit. Moving it changes which scoped users reach it. */
export async function updateBusinessUnit(ctx: RequestContext, raw: unknown) {
  authorize(ctx);
  const input = parse(businessUnitUpdateSchema, raw);
  return getDb()
    .$transaction(async (tx) => {
      await lockAndReauthorize(tx, ctx);
      const current = await tx.businessUnit.findFirst({ where: { id: input.id, organizationId: ctx.organizationId } });
      if (!current) throw notFound("Business unit");
      const legalEntityId = input.legalEntityId === undefined ? current.legalEntityId : input.legalEntityId;
      const regionId = input.regionId === undefined ? current.regionId : input.regionId;
      if (current.name === input.name && current.legalEntityId === legalEntityId && current.regionId === regionId) throw validation("Nothing has changed.");
      await requireUnits(tx, ctx, legalEntityId, regionId);
      if (current.name.toLowerCase() !== input.name.toLowerCase()) await requireUniqueName(tx, ctx, "business unit", input.name, current.id);
      const row = await tx.businessUnit.update({ where: { id: current.id }, data: { name: input.name, legalEntityId, regionId } });
      await recordAudit(tx, ctx, {
        action: "organization.business_unit_updated",
        recordType: "BusinessUnit",
        recordId: row.id,
        recordLabel: row.name,
        previousValues: { name: current.name, legalEntityId: current.legalEntityId, regionId: current.regionId },
        newValues: { name: row.name, legalEntityId: row.legalEntityId, regionId: row.regionId },
        rationale: input.rationale,
      });
      return row;
    })
    .catch(rethrowDuplicate("business unit", input.name));
}
