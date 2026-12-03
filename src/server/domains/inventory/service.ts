import { Prisma } from "@/generated/prisma/client";
import type { Confidence, VerificationStatus } from "@/generated/prisma/enums";
import { diff, recordAudit } from "@/server/audit/audit";
import {
  ASSET_ACCESS_SELECT,
  PROCESS_ACCESS_SELECT,
  RISK_ACCESS_SELECT,
  assetVisibilityWhere,
  can,
  canOnRisk,
  canViewAsset,
  canViewProcess,
  canViewRisk,
  processVisibilityWhere,
  requireOnAsset,
  requireOnProcess,
  requireOnRisk,
  requirePermission,
  type RequestContext,
} from "@/server/authz/authorize";
import { scopeWriteBlocker } from "@/server/authz/scope";
import { getDb, type Db, type Tx } from "@/server/db";
import { allocateIdentifier } from "@/server/domains/ids";
import { loadRiskAccess } from "@/server/domains/risk/service";
import { conflict, forbidden, notFound, validation, workflow, type FieldIssue } from "@/server/errors";
import { parse } from "@/server/validation";
import { editBlocker, linkTargetBlocker, reactivateBlocker, retireBlocker, riskLinkBlocker, verificationBlocker } from "./rules";
import {
  assetFilterSchema,
  assetInputSchema,
  assetListQuerySchema,
  assetUpdateSchema,
  linkSchema,
  processFilterSchema,
  processInputSchema,
  processListQuerySchema,
  processUpdateSchema,
  retirementSchema,
  type AssetFilters,
  type AssetInput,
  type ProcessFilters,
  type ProcessInput,
} from "./schemas";

/**
 * Organization context and inventory (G3): assets (including applications), business processes
 * and the links between them and risks.
 *
 * - Visibility follows the risk rules (authorize.ts): organization, `inventory.view`, then named
 *   party (owners and creator) or clearance on the record's classification and business unit,
 *   legal entity and region scope. A record the caller may not see is reported as not found.
 * - `inventory.manage` creates and maintains records; party-scoped holders maintain only records
 *   they own or created. A record cannot be created or moved outside the caller's scope.
 * - Records are retired, never deleted. Retirement and reactivation need a rationale.
 * - Every change is audited in its transaction. Updates carry `rowVersion`; a stale one is refused.
 * - A link needs view access to both sides. Risk links are a risk edit (`risk.edit` on the risk) and
 *   are audited on the risk; process-to-asset links are audited on the process. Audit values name the
 *   other side only by its internal id, so a history reader is not shown a record they may not see.
 */

const PERSON = { select: { id: true, name: true, title: true } } as const;
const LINK_LIMIT = 500;

export interface Provenance {
  sourceSystem: string;
  sourceRecordId?: string | null;
  observedAt?: Date | null;
  retrievedAt?: Date | null;
  verificationStatus: VerificationStatus;
  confidence?: Confidence | null;
}

const kindLabel = { asset: "asset", process: "business process" } as const;

// ───────────────────────────── Reference checks ─────────────────────────────

async function assertReferences(
  db: Db | Tx,
  organizationId: string,
  refs: { businessUnitId?: string | null; legalEntityId?: string | null; regionId?: string | null; people: [string, string | null | undefined][] },
): Promise<void> {
  const org = { organizationId };
  const issues: FieldIssue[] = [];
  if (refs.businessUnitId && (await db.businessUnit.count({ where: { ...org, id: refs.businessUnitId } })) !== 1) issues.push({ path: "businessUnitId", message: "Choose a business unit from the list." });
  if (refs.legalEntityId && (await db.legalEntity.count({ where: { ...org, id: refs.legalEntityId } })) !== 1) issues.push({ path: "legalEntityId", message: "Choose a legal entity from the list." });
  if (refs.regionId && (await db.region.count({ where: { ...org, id: refs.regionId } })) !== 1) issues.push({ path: "regionId", message: "Choose a region from the list." });
  for (const [path, id] of refs.people) {
    if (id && (await db.user.count({ where: { ...org, id, isActive: true } })) !== 1) issues.push({ path, message: "Choose an active person in this organization." });
  }
  if (issues.length > 0) throw validation("Some fields need attention.", issues);
}

const placementOf = (input: { businessUnitId?: string | null; legalEntityId?: string | null; regionId?: string | null }) => ({
  businessUnitId: input.businessUnitId ?? null,
  legalEntityId: input.legalEntityId ?? null,
  regionId: input.regionId ?? null,
});

async function assertProvenanceAllowed(tx: Tx, ctx: RequestContext, provenance: Provenance | undefined): Promise<void> {
  if (!provenance) return;
  const org = await tx.organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { isDemo: true } });
  const blocker = verificationBlocker(provenance.verificationStatus, org);
  if (blocker) throw forbidden(blocker);
}

function provenanceData(p: Provenance | undefined) {
  if (!p) return {};
  return {
    sourceSystem: p.sourceSystem,
    sourceRecordId: p.sourceRecordId ?? null,
    observedAt: p.observedAt ?? null,
    retrievedAt: p.retrievedAt ?? null,
    verificationStatus: p.verificationStatus,
    confidence: p.confidence ?? null,
  };
}

const stale = (kind: string) => conflict(`This ${kind} was changed by someone else while you were editing. Reload the page and reapply your changes.`);

// ───────────────────────────── Assets ─────────────────────────────

const ASSET_LIST_SELECT = {
  id: true,
  assetNumber: true,
  name: true,
  kind: true,
  status: true,
  crownJewel: true,
  dataClassification: true,
  classification: true,
  sourceSystem: true,
  verificationStatus: true,
  updatedAt: true,
  businessOwner: { select: { id: true, name: true } },
  technicalOwner: { select: { id: true, name: true } },
  businessUnit: { select: { id: true, name: true } },
  region: { select: { id: true, name: true } },
} satisfies Prisma.AssetSelect;

export type AssetListRow = Prisma.AssetGetPayload<{ select: typeof ASSET_LIST_SELECT }>;

export function assetFilterWhere(f: AssetFilters): Prisma.AssetWhereInput {
  const and: Prisma.AssetWhereInput[] = [];
  if (f.q) {
    and.push({
      OR: [
        { assetNumber: { contains: f.q, mode: "insensitive" } },
        { name: { contains: f.q, mode: "insensitive" } },
        { description: { contains: f.q, mode: "insensitive" } },
      ],
    });
  }
  if (f.kind) and.push({ kind: f.kind });
  if (f.status) and.push({ status: f.status });
  if (f.dataClassification) and.push({ dataClassification: f.dataClassification === "NOT_RECORDED" ? null : f.dataClassification });
  if (f.businessUnitId) and.push({ businessUnitId: f.businessUnitId });
  if (f.regionId) and.push({ regionId: f.regionId });
  if (f.ownerId) and.push({ OR: [{ businessOwnerId: f.ownerId }, { technicalOwnerId: f.ownerId }] });
  if (f.crownJewel) and.push({ crownJewel: true });
  return { AND: and };
}

/** The caller's visibility combined with register filters. Lists, exports and counts all use this. */
export function assetScopeWhere(ctx: RequestContext, filters: AssetFilters): Prisma.AssetWhereInput {
  return { AND: [assetVisibilityWhere(ctx), assetFilterWhere(filters)] };
}

function assetOrderBy(sort: string, dir: "asc" | "desc"): Prisma.AssetOrderByWithRelationInput[] {
  const primary =
    sort === "dataClassification"
      ? ({ dataClassification: { sort: dir, nulls: "last" } } as Prisma.AssetOrderByWithRelationInput)
      : ({ [sort]: dir } as Prisma.AssetOrderByWithRelationInput);
  return sort === "assetNumber" ? [primary] : [primary, { assetNumber: "asc" }];
}

export async function listAssets(ctx: RequestContext, rawQuery: unknown) {
  requirePermission(ctx, "inventory.view");
  const query = parse(assetListQuerySchema, rawQuery);
  const where = assetScopeWhere(ctx, query);
  const db = getDb();
  const [total, rows] = await Promise.all([
    db.asset.count({ where }),
    db.asset.findMany({ where, select: ASSET_LIST_SELECT, orderBy: assetOrderBy(query.sort, query.dir), skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
  ]);
  return { rows, total, page: query.page, pageSize: query.pageSize, sort: query.sort, dir: query.dir, query };
}

/** All matching rows for export, capped, through the same filter as the register. */
export async function exportAssets(ctx: RequestContext, rawFilters: unknown, limit = 10_000) {
  requirePermission(ctx, "inventory.export");
  const filters = parse(assetFilterSchema, rawFilters);
  const db = getDb();
  const rows = await db.asset.findMany({
    where: assetScopeWhere(ctx, filters),
    select: { ...ASSET_LIST_SELECT, description: true, sourceRecordId: true, observedAt: true, retrievedAt: true, confidence: true, legalEntity: { select: { name: true } } },
    orderBy: { assetNumber: "asc" },
    take: limit,
  });
  await db.$transaction((tx) =>
    recordAudit(tx, ctx, { action: "asset.exported", recordType: "AssetInventory", recordId: ctx.organizationId, newValues: { format: "csv", rowCount: rows.length, filters } }),
  );
  return rows;
}

const ASSET_DETAIL_INCLUDE = {
  businessOwner: PERSON,
  technicalOwner: PERSON,
  businessUnit: { select: { id: true, name: true } },
  legalEntity: { select: { id: true, name: true } },
  region: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
  retiredBy: { select: { id: true, name: true } },
} satisfies Prisma.AssetInclude;

export type AssetDetail = Prisma.AssetGetPayload<{ include: typeof ASSET_DETAIL_INCLUDE }>;

export async function getAssetByNumber(ctx: RequestContext, assetNumber: string): Promise<AssetDetail> {
  const asset = await getDb().asset.findFirst({ where: { organizationId: ctx.organizationId, assetNumber }, include: ASSET_DETAIL_INCLUDE });
  if (!asset || !canViewAsset(ctx, asset)) throw notFound("Asset");
  return asset;
}

/** An asset the caller can see, by id, or not found. For other domains that point at assets. */
export async function findVisibleAsset(db: Db | Tx, ctx: RequestContext, assetId: string) {
  const asset = await db.asset.findFirst({
    where: { id: assetId, organizationId: ctx.organizationId },
    select: { ...ASSET_ACCESS_SELECT, id: true, assetNumber: true, name: true, kind: true, status: true },
  });
  if (!asset || !canViewAsset(ctx, asset)) throw notFound("Asset");
  return asset;
}

/** An asset the caller can see, by its permanent identifier, or not found. */
export async function findVisibleAssetByNumber(db: Db | Tx, ctx: RequestContext, assetNumber: string) {
  const asset = await db.asset.findFirst({
    where: { assetNumber, organizationId: ctx.organizationId },
    select: { ...ASSET_ACCESS_SELECT, id: true, assetNumber: true, name: true, kind: true, status: true },
  });
  if (!asset || !canViewAsset(ctx, asset)) throw notFound("Asset");
  return asset;
}

/**
 * Writes a new asset and its audit event inside the caller's transaction. The caller has
 * authorized the action and validated the input and its references. Provenance is set only by
 * imports and the demonstration seed, never from a form.
 */
export async function insertNewAsset(tx: Tx, ctx: RequestContext, input: AssetInput, provenance?: Provenance) {
  const placement = placementOf(input);
  const blocker = scopeWriteBlocker(ctx.scope, placement);
  if (blocker) throw forbidden(blocker);
  await assertProvenanceAllowed(tx, ctx, provenance);
  const assetNumber = await allocateIdentifier(tx, ctx.organizationId, "ASSET");
  const asset = await tx.asset.create({
    data: {
      organizationId: ctx.organizationId,
      assetNumber,
      name: input.name,
      description: input.description ?? null,
      kind: input.kind,
      crownJewel: input.crownJewel,
      dataClassification: input.dataClassification ?? null,
      classification: input.classification,
      businessOwnerId: input.businessOwnerId ?? null,
      technicalOwnerId: input.technicalOwnerId ?? null,
      ...placement,
      ...provenanceData(provenance),
      createdById: ctx.userId,
    },
  });
  await recordAudit(tx, ctx, {
    action: "asset.created",
    recordType: "Asset",
    recordId: asset.id,
    recordLabel: asset.assetNumber,
    newValues: {
      name: asset.name,
      kind: asset.kind,
      crownJewel: asset.crownJewel,
      dataClassification: asset.dataClassification,
      classification: asset.classification,
      businessOwnerId: asset.businessOwnerId,
      technicalOwnerId: asset.technicalOwnerId,
      ...placement,
      ...(provenance ? { sourceSystem: provenance.sourceSystem, sourceRecordId: provenance.sourceRecordId ?? null, verificationStatus: provenance.verificationStatus } : {}),
    },
    sourceSystem: provenance?.sourceSystem,
  });
  return asset;
}

export async function validateAssetReferences(db: Db | Tx, organizationId: string, input: AssetInput): Promise<void> {
  await assertReferences(db, organizationId, {
    ...input,
    people: [
      ["businessOwnerId", input.businessOwnerId],
      ["technicalOwnerId", input.technicalOwnerId],
    ],
  });
}

export async function createAsset(ctx: RequestContext, raw: unknown, provenance?: Provenance) {
  requirePermission(ctx, "inventory.manage");
  const input = parse(assetInputSchema, raw);
  const db = getDb();
  await validateAssetReferences(db, ctx.organizationId, input);
  return db.$transaction((tx) => insertNewAsset(tx, ctx, input, provenance));
}

export async function updateAsset(ctx: RequestContext, assetId: string, raw: unknown) {
  const input = parse(assetUpdateSchema, raw);
  const db = getDb();
  const asset = await db.asset.findFirst({ where: { id: assetId, organizationId: ctx.organizationId } });
  requireOnAsset(ctx, "inventory.manage", asset);
  const current = asset;
  const blocked = editBlocker("asset", current);
  if (blocked) throw workflow(blocked);
  await validateAssetReferences(db, ctx.organizationId, input);

  const next = {
    name: input.name,
    description: input.description ?? null,
    kind: input.kind,
    crownJewel: input.crownJewel,
    dataClassification: input.dataClassification ?? null,
    classification: input.classification,
    businessOwnerId: input.businessOwnerId ?? null,
    technicalOwnerId: input.technicalOwnerId ?? null,
    ...placementOf(input),
  };
  const change = diff(current as unknown as Record<string, unknown>, next);
  if (!change.changed) return current;
  const moved = next.businessUnitId !== current.businessUnitId || next.legalEntityId !== current.legalEntityId || next.regionId !== current.regionId;
  const placementBlocker = moved ? scopeWriteBlocker(ctx.scope, next) : null;
  if (placementBlocker) throw forbidden(placementBlocker);

  return db.$transaction(async (tx) => {
    const updated = await tx.asset.updateMany({
      where: { id: current.id, organizationId: ctx.organizationId, rowVersion: input.rowVersion },
      data: { ...next, rowVersion: { increment: 1 } },
    });
    if (updated.count !== 1) throw stale("asset");
    await recordAudit(tx, ctx, { action: "asset.updated", recordType: "Asset", recordId: current.id, recordLabel: current.assetNumber, previousValues: change.previous, newValues: change.next });
    return tx.asset.findUniqueOrThrow({ where: { id: current.id } });
  });
}

export async function retireAsset(ctx: RequestContext, assetId: string, raw: unknown) {
  const input = parse(retirementSchema, raw);
  const db = getDb();
  const asset = await db.asset.findFirst({ where: { id: assetId, organizationId: ctx.organizationId } });
  requireOnAsset(ctx, "inventory.manage", asset);
  const blocked = retireBlocker("asset", asset);
  if (blocked) throw workflow(blocked);
  return db.$transaction(async (tx) => {
    const now = new Date();
    const updated = await tx.asset.updateMany({
      where: { id: assetId, organizationId: ctx.organizationId, rowVersion: input.rowVersion, status: "ACTIVE" },
      data: { status: "RETIRED", retiredAt: now, retiredById: ctx.userId, retirementReason: input.rationale, rowVersion: { increment: 1 } },
    });
    if (updated.count !== 1) throw stale("asset");
    await recordAudit(tx, ctx, {
      action: "asset.retired",
      recordType: "Asset",
      recordId: assetId,
      recordLabel: asset.assetNumber,
      previousValues: { status: "ACTIVE" },
      newValues: { status: "RETIRED", retiredAt: now },
      rationale: input.rationale,
    });
    return tx.asset.findUniqueOrThrow({ where: { id: assetId } });
  });
}

export async function reactivateAsset(ctx: RequestContext, assetId: string, raw: unknown) {
  const input = parse(retirementSchema, raw);
  const db = getDb();
  const asset = await db.asset.findFirst({ where: { id: assetId, organizationId: ctx.organizationId } });
  requireOnAsset(ctx, "inventory.manage", asset);
  const blocked = reactivateBlocker("asset", asset);
  if (blocked) throw workflow(blocked);
  return db.$transaction(async (tx) => {
    const updated = await tx.asset.updateMany({
      where: { id: assetId, organizationId: ctx.organizationId, rowVersion: input.rowVersion, status: "RETIRED" },
      data: { status: "ACTIVE", retiredAt: null, retiredById: null, retirementReason: null, rowVersion: { increment: 1 } },
    });
    if (updated.count !== 1) throw stale("asset");
    await recordAudit(tx, ctx, {
      action: "asset.reactivated",
      recordType: "Asset",
      recordId: assetId,
      recordLabel: asset.assetNumber,
      previousValues: { status: "RETIRED", retiredAt: asset.retiredAt, retiredById: asset.retiredById, retirementReason: asset.retirementReason },
      newValues: { status: "ACTIVE" },
      rationale: input.rationale,
    });
    return tx.asset.findUniqueOrThrow({ where: { id: assetId } });
  });
}

// ───────────────────────────── Business processes ─────────────────────────────

const PROCESS_LIST_SELECT = {
  id: true,
  processNumber: true,
  name: true,
  status: true,
  criticality: true,
  rtoMinutes: true,
  rpoMinutes: true,
  crownJewel: true,
  classification: true,
  updatedAt: true,
  owner: { select: { id: true, name: true } },
  businessUnit: { select: { id: true, name: true } },
  region: { select: { id: true, name: true } },
  _count: { select: { assets: true } },
} satisfies Prisma.BusinessProcessSelect;

export type ProcessListRow = Prisma.BusinessProcessGetPayload<{ select: typeof PROCESS_LIST_SELECT }>;

export function processFilterWhere(f: ProcessFilters): Prisma.BusinessProcessWhereInput {
  const and: Prisma.BusinessProcessWhereInput[] = [];
  if (f.q) {
    and.push({
      OR: [
        { processNumber: { contains: f.q, mode: "insensitive" } },
        { name: { contains: f.q, mode: "insensitive" } },
        { description: { contains: f.q, mode: "insensitive" } },
      ],
    });
  }
  if (f.criticality) and.push({ criticality: f.criticality === "NOT_RECORDED" ? null : f.criticality });
  if (f.status) and.push({ status: f.status });
  if (f.businessUnitId) and.push({ businessUnitId: f.businessUnitId });
  if (f.regionId) and.push({ regionId: f.regionId });
  if (f.ownerId) and.push({ ownerId: f.ownerId });
  if (f.crownJewel) and.push({ crownJewel: true });
  return { AND: and };
}

export function processScopeWhere(ctx: RequestContext, filters: ProcessFilters): Prisma.BusinessProcessWhereInput {
  return { AND: [processVisibilityWhere(ctx), processFilterWhere(filters)] };
}

function processOrderBy(sort: string, dir: "asc" | "desc"): Prisma.BusinessProcessOrderByWithRelationInput[] {
  const nullable = ["criticality", "rtoMinutes", "rpoMinutes"];
  const primary = nullable.includes(sort)
    ? ({ [sort]: { sort: dir, nulls: "last" } } as Prisma.BusinessProcessOrderByWithRelationInput)
    : ({ [sort]: dir } as Prisma.BusinessProcessOrderByWithRelationInput);
  return sort === "processNumber" ? [primary] : [primary, { processNumber: "asc" }];
}

export async function listProcesses(ctx: RequestContext, rawQuery: unknown) {
  requirePermission(ctx, "inventory.view");
  const query = parse(processListQuerySchema, rawQuery);
  const where = processScopeWhere(ctx, query);
  const db = getDb();
  const [total, rows] = await Promise.all([
    db.businessProcess.count({ where }),
    db.businessProcess.findMany({ where, select: PROCESS_LIST_SELECT, orderBy: processOrderBy(query.sort, query.dir), skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
  ]);
  return { rows, total, page: query.page, pageSize: query.pageSize, sort: query.sort, dir: query.dir, query };
}

export async function exportProcesses(ctx: RequestContext, rawFilters: unknown, limit = 10_000) {
  requirePermission(ctx, "inventory.export");
  const filters = parse(processFilterSchema, rawFilters);
  const db = getDb();
  const rows = await db.businessProcess.findMany({
    where: processScopeWhere(ctx, filters),
    select: { ...PROCESS_LIST_SELECT, description: true, dataClassification: true, sourceSystem: true, verificationStatus: true, legalEntity: { select: { name: true } } },
    orderBy: { processNumber: "asc" },
    take: limit,
  });
  await db.$transaction((tx) =>
    recordAudit(tx, ctx, { action: "business_process.exported", recordType: "ProcessInventory", recordId: ctx.organizationId, newValues: { format: "csv", rowCount: rows.length, filters } }),
  );
  return rows;
}

const PROCESS_DETAIL_INCLUDE = {
  owner: PERSON,
  businessUnit: { select: { id: true, name: true } },
  legalEntity: { select: { id: true, name: true } },
  region: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
  retiredBy: { select: { id: true, name: true } },
} satisfies Prisma.BusinessProcessInclude;

export type ProcessDetail = Prisma.BusinessProcessGetPayload<{ include: typeof PROCESS_DETAIL_INCLUDE }>;

export async function getProcessByNumber(ctx: RequestContext, processNumber: string): Promise<ProcessDetail> {
  const process = await getDb().businessProcess.findFirst({ where: { organizationId: ctx.organizationId, processNumber }, include: PROCESS_DETAIL_INCLUDE });
  if (!process || !canViewProcess(ctx, process)) throw notFound("Business process");
  return process;
}

export async function findVisibleProcess(db: Db | Tx, ctx: RequestContext, processId: string) {
  const process = await db.businessProcess.findFirst({
    where: { id: processId, organizationId: ctx.organizationId },
    select: { ...PROCESS_ACCESS_SELECT, id: true, processNumber: true, name: true, status: true },
  });
  if (!process || !canViewProcess(ctx, process)) throw notFound("Business process");
  return process;
}

export async function insertNewProcess(tx: Tx, ctx: RequestContext, input: ProcessInput, provenance?: Provenance) {
  const placement = placementOf(input);
  const blocker = scopeWriteBlocker(ctx.scope, placement);
  if (blocker) throw forbidden(blocker);
  await assertProvenanceAllowed(tx, ctx, provenance);
  const processNumber = await allocateIdentifier(tx, ctx.organizationId, "BUSINESS_PROCESS");
  const process = await tx.businessProcess.create({
    data: {
      organizationId: ctx.organizationId,
      processNumber,
      name: input.name,
      description: input.description ?? null,
      criticality: input.criticality ?? null,
      rtoMinutes: input.rtoMinutes ?? null,
      rpoMinutes: input.rpoMinutes ?? null,
      crownJewel: input.crownJewel,
      dataClassification: input.dataClassification ?? null,
      classification: input.classification,
      ownerId: input.ownerId ?? null,
      ...placement,
      ...provenanceData(provenance),
      createdById: ctx.userId,
    },
  });
  await recordAudit(tx, ctx, {
    action: "business_process.created",
    recordType: "BusinessProcess",
    recordId: process.id,
    recordLabel: process.processNumber,
    newValues: {
      name: process.name,
      criticality: process.criticality,
      rtoMinutes: process.rtoMinutes,
      rpoMinutes: process.rpoMinutes,
      crownJewel: process.crownJewel,
      classification: process.classification,
      ownerId: process.ownerId,
      ...placement,
      ...(provenance ? { sourceSystem: provenance.sourceSystem, verificationStatus: provenance.verificationStatus } : {}),
    },
    sourceSystem: provenance?.sourceSystem,
  });
  return process;
}

export async function createProcess(ctx: RequestContext, raw: unknown, provenance?: Provenance) {
  requirePermission(ctx, "inventory.manage");
  const input = parse(processInputSchema, raw);
  const db = getDb();
  await assertReferences(db, ctx.organizationId, { ...input, people: [["ownerId", input.ownerId]] });
  return db.$transaction((tx) => insertNewProcess(tx, ctx, input, provenance));
}

export async function updateProcess(ctx: RequestContext, processId: string, raw: unknown) {
  const input = parse(processUpdateSchema, raw);
  const db = getDb();
  const process = await db.businessProcess.findFirst({ where: { id: processId, organizationId: ctx.organizationId } });
  requireOnProcess(ctx, "inventory.manage", process);
  const current = process;
  const blocked = editBlocker("business process", current);
  if (blocked) throw workflow(blocked);
  await assertReferences(db, ctx.organizationId, { ...input, people: [["ownerId", input.ownerId]] });

  const next = {
    name: input.name,
    description: input.description ?? null,
    criticality: input.criticality ?? null,
    rtoMinutes: input.rtoMinutes ?? null,
    rpoMinutes: input.rpoMinutes ?? null,
    crownJewel: input.crownJewel,
    dataClassification: input.dataClassification ?? null,
    classification: input.classification,
    ownerId: input.ownerId ?? null,
    ...placementOf(input),
  };
  const change = diff(current as unknown as Record<string, unknown>, next);
  if (!change.changed) return current;
  const moved = next.businessUnitId !== current.businessUnitId || next.legalEntityId !== current.legalEntityId || next.regionId !== current.regionId;
  const placementBlocker = moved ? scopeWriteBlocker(ctx.scope, next) : null;
  if (placementBlocker) throw forbidden(placementBlocker);

  return db.$transaction(async (tx) => {
    const updated = await tx.businessProcess.updateMany({
      where: { id: current.id, organizationId: ctx.organizationId, rowVersion: input.rowVersion },
      data: { ...next, rowVersion: { increment: 1 } },
    });
    if (updated.count !== 1) throw stale(kindLabel.process);
    await recordAudit(tx, ctx, {
      action: "business_process.updated",
      recordType: "BusinessProcess",
      recordId: current.id,
      recordLabel: current.processNumber,
      previousValues: change.previous,
      newValues: change.next,
    });
    return tx.businessProcess.findUniqueOrThrow({ where: { id: current.id } });
  });
}

export async function retireProcess(ctx: RequestContext, processId: string, raw: unknown) {
  const input = parse(retirementSchema, raw);
  const db = getDb();
  const process = await db.businessProcess.findFirst({ where: { id: processId, organizationId: ctx.organizationId } });
  requireOnProcess(ctx, "inventory.manage", process);
  const blocked = retireBlocker("business process", process);
  if (blocked) throw workflow(blocked);
  return db.$transaction(async (tx) => {
    const now = new Date();
    const updated = await tx.businessProcess.updateMany({
      where: { id: processId, organizationId: ctx.organizationId, rowVersion: input.rowVersion, status: "ACTIVE" },
      data: { status: "RETIRED", retiredAt: now, retiredById: ctx.userId, retirementReason: input.rationale, rowVersion: { increment: 1 } },
    });
    if (updated.count !== 1) throw stale(kindLabel.process);
    await recordAudit(tx, ctx, {
      action: "business_process.retired",
      recordType: "BusinessProcess",
      recordId: processId,
      recordLabel: process.processNumber,
      previousValues: { status: "ACTIVE" },
      newValues: { status: "RETIRED", retiredAt: now },
      rationale: input.rationale,
    });
    return tx.businessProcess.findUniqueOrThrow({ where: { id: processId } });
  });
}

export async function reactivateProcess(ctx: RequestContext, processId: string, raw: unknown) {
  const input = parse(retirementSchema, raw);
  const db = getDb();
  const process = await db.businessProcess.findFirst({ where: { id: processId, organizationId: ctx.organizationId } });
  requireOnProcess(ctx, "inventory.manage", process);
  const blocked = reactivateBlocker("business process", process);
  if (blocked) throw workflow(blocked);
  return db.$transaction(async (tx) => {
    const updated = await tx.businessProcess.updateMany({
      where: { id: processId, organizationId: ctx.organizationId, rowVersion: input.rowVersion, status: "RETIRED" },
      data: { status: "ACTIVE", retiredAt: null, retiredById: null, retirementReason: null, rowVersion: { increment: 1 } },
    });
    if (updated.count !== 1) throw stale(kindLabel.process);
    await recordAudit(tx, ctx, {
      action: "business_process.reactivated",
      recordType: "BusinessProcess",
      recordId: processId,
      recordLabel: process.processNumber,
      previousValues: { status: "RETIRED", retiredAt: process.retiredAt, retiredById: process.retiredById, retirementReason: process.retirementReason },
      newValues: { status: "ACTIVE" },
      rationale: input.rationale,
    });
    return tx.businessProcess.findUniqueOrThrow({ where: { id: processId } });
  });
}

// ───────────────────────────── Links ─────────────────────────────

const isDuplicate = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

async function requireLinkableAsset(db: Db | Tx, ctx: RequestContext, assetId: string) {
  const asset = await findVisibleAsset(db, ctx, assetId);
  const blocked = linkTargetBlocker("asset", asset);
  if (blocked) throw workflow(blocked);
  return asset;
}

async function requireLinkableProcess(db: Db | Tx, ctx: RequestContext, processId: string) {
  const process = await findVisibleProcess(db, ctx, processId);
  const blocked = linkTargetBlocker("business process", process);
  if (blocked) throw workflow(blocked);
  return process;
}

/** The risk side of a risk link: visible, editable by the caller, and open. */
async function requireRiskForLink(db: Db | Tx, ctx: RequestContext, riskId: string) {
  const risk = await loadRiskAccess(db, ctx, riskId);
  requireOnRisk(ctx, "risk.edit", risk);
  const blocked = riskLinkBlocker(risk);
  if (blocked) throw workflow(blocked);
  return risk;
}

export async function linkRiskAsset(ctx: RequestContext, riskId: string, raw: unknown) {
  const { targetId } = parse(linkSchema, raw);
  const db = getDb();
  const risk = await requireRiskForLink(db, ctx, riskId);
  const asset = await requireLinkableAsset(db, ctx, targetId);
  try {
    return await db.$transaction(async (tx) => {
      const link = await tx.riskAsset.create({ data: { organizationId: ctx.organizationId, riskId: risk.id, assetId: asset.id, createdById: ctx.userId } });
      await recordAudit(tx, ctx, { action: "risk.asset_linked", recordType: "Risk", recordId: risk.id, recordLabel: risk.riskNumber, newValues: { assetId: asset.id } });
      return { link, riskNumber: risk.riskNumber, assetNumber: asset.assetNumber };
    });
  } catch (e) {
    if (isDuplicate(e)) throw conflict("This asset is already linked to the risk.");
    throw e;
  }
}

export async function unlinkRiskAsset(ctx: RequestContext, riskId: string, assetId: string) {
  const db = getDb();
  const risk = await requireRiskForLink(db, ctx, riskId);
  const asset = await findVisibleAsset(db, ctx, assetId);
  return db.$transaction(async (tx) => {
    const removed = await tx.riskAsset.deleteMany({ where: { organizationId: ctx.organizationId, riskId: risk.id, assetId: asset.id } });
    if (removed.count !== 1) throw notFound("Link");
    await recordAudit(tx, ctx, { action: "risk.asset_unlinked", recordType: "Risk", recordId: risk.id, recordLabel: risk.riskNumber, previousValues: { assetId: asset.id } });
    return { riskNumber: risk.riskNumber, assetNumber: asset.assetNumber };
  });
}

export async function linkRiskProcess(ctx: RequestContext, riskId: string, raw: unknown) {
  const { targetId } = parse(linkSchema, raw);
  const db = getDb();
  const risk = await requireRiskForLink(db, ctx, riskId);
  const process = await requireLinkableProcess(db, ctx, targetId);
  try {
    return await db.$transaction(async (tx) => {
      const link = await tx.riskProcess.create({ data: { organizationId: ctx.organizationId, riskId: risk.id, processId: process.id, createdById: ctx.userId } });
      await recordAudit(tx, ctx, { action: "risk.process_linked", recordType: "Risk", recordId: risk.id, recordLabel: risk.riskNumber, newValues: { processId: process.id } });
      return { link, riskNumber: risk.riskNumber, processNumber: process.processNumber };
    });
  } catch (e) {
    if (isDuplicate(e)) throw conflict("This business process is already linked to the risk.");
    throw e;
  }
}

export async function unlinkRiskProcess(ctx: RequestContext, riskId: string, processId: string) {
  const db = getDb();
  const risk = await requireRiskForLink(db, ctx, riskId);
  const process = await findVisibleProcess(db, ctx, processId);
  return db.$transaction(async (tx) => {
    const removed = await tx.riskProcess.deleteMany({ where: { organizationId: ctx.organizationId, riskId: risk.id, processId: process.id } });
    if (removed.count !== 1) throw notFound("Link");
    await recordAudit(tx, ctx, { action: "risk.process_unlinked", recordType: "Risk", recordId: risk.id, recordLabel: risk.riskNumber, previousValues: { processId: process.id } });
    return { riskNumber: risk.riskNumber, processNumber: process.processNumber };
  });
}

async function requireProcessForLink(db: Db | Tx, ctx: RequestContext, processId: string) {
  const process = await db.businessProcess.findFirst({
    where: { id: processId, organizationId: ctx.organizationId },
    select: { ...PROCESS_ACCESS_SELECT, id: true, processNumber: true, status: true },
  });
  requireOnProcess(ctx, "inventory.manage", process);
  const blocked = editBlocker("business process", process);
  if (blocked) throw workflow(blocked);
  return process;
}

/** A process depends on an asset. Needs inventory.manage on the process and view access to the asset. */
export async function linkProcessAsset(ctx: RequestContext, processId: string, raw: unknown) {
  const { targetId } = parse(linkSchema, raw);
  const db = getDb();
  const process = await requireProcessForLink(db, ctx, processId);
  const asset = await requireLinkableAsset(db, ctx, targetId);
  try {
    return await db.$transaction(async (tx) => {
      const link = await tx.processAsset.create({ data: { organizationId: ctx.organizationId, processId: process.id, assetId: asset.id, createdById: ctx.userId } });
      await recordAudit(tx, ctx, {
        action: "business_process.asset_linked",
        recordType: "BusinessProcess",
        recordId: process.id,
        recordLabel: process.processNumber,
        newValues: { assetId: asset.id },
      });
      return { link, processNumber: process.processNumber, assetNumber: asset.assetNumber };
    });
  } catch (e) {
    if (isDuplicate(e)) throw conflict("This asset is already linked to the business process.");
    throw e;
  }
}

export async function unlinkProcessAsset(ctx: RequestContext, processId: string, assetId: string) {
  const db = getDb();
  const process = await requireProcessForLink(db, ctx, processId);
  const asset = await findVisibleAsset(db, ctx, assetId);
  return db.$transaction(async (tx) => {
    const removed = await tx.processAsset.deleteMany({ where: { organizationId: ctx.organizationId, processId: process.id, assetId: asset.id } });
    if (removed.count !== 1) throw notFound("Link");
    await recordAudit(tx, ctx, {
      action: "business_process.asset_unlinked",
      recordType: "BusinessProcess",
      recordId: process.id,
      recordLabel: process.processNumber,
      previousValues: { assetId: asset.id },
    });
    return { processNumber: process.processNumber, assetNumber: asset.assetNumber };
  });
}

// ───────────────────────────── Related records ─────────────────────────────

const LINKED_ASSET_SELECT = { ...ASSET_ACCESS_SELECT, id: true, assetNumber: true, name: true, kind: true, status: true, crownJewel: true, dataClassification: true } as const;
const LINKED_PROCESS_SELECT = { ...PROCESS_ACCESS_SELECT, id: true, processNumber: true, name: true, status: true, criticality: true, crownJewel: true } as const;
const LINKED_RISK_SELECT = { ...RISK_ACCESS_SELECT, id: true, riskNumber: true, title: true, lifecycleStatus: true, residualRating: true, residualScore: true, appetiteStatus: true } as const;

function partition<T>(rows: T[], visible: (row: T) => boolean): { rows: T[]; hidden: number } {
  const shown = rows.filter(visible);
  return { rows: shown, hidden: rows.length - shown.length };
}

/** Assets and processes linked to a risk the caller can see, with counts of those hidden from them. */
export async function listRiskInventory(ctx: RequestContext, riskId: string) {
  const db = getDb();
  const risk = await loadRiskAccess(db, ctx, riskId);
  if (!canViewRisk(ctx, risk)) throw notFound("Risk");
  const [assetLinks, processLinks] = await Promise.all([
    db.riskAsset.findMany({ where: { organizationId: ctx.organizationId, riskId }, select: { asset: { select: LINKED_ASSET_SELECT } }, orderBy: { createdAt: "asc" } }),
    db.riskProcess.findMany({ where: { organizationId: ctx.organizationId, riskId }, select: { process: { select: LINKED_PROCESS_SELECT } }, orderBy: { createdAt: "asc" } }),
  ]);
  const assets = partition(
    assetLinks.map((l) => l.asset),
    (a) => canViewAsset(ctx, a),
  );
  const processes = partition(
    processLinks.map((l) => l.process),
    (p) => canViewProcess(ctx, p),
  );
  const canEdit = canOnRisk(ctx, "risk.edit", risk) && riskLinkBlocker(risk) === null && can(ctx, "inventory.view");
  return { assets, processes, canEdit };
}

/** Active assets and processes the caller can see and could link to a risk, capped. */
export async function listRiskLinkChoices(ctx: RequestContext, riskId: string) {
  const db = getDb();
  const risk = await loadRiskAccess(db, ctx, riskId);
  if (!canViewRisk(ctx, risk)) throw notFound("Risk");
  if (!can(ctx, "inventory.view")) return { assets: [], processes: [] };
  const linked = await db.riskAsset.findMany({ where: { organizationId: ctx.organizationId, riskId }, select: { assetId: true } });
  const linkedProcesses = await db.riskProcess.findMany({ where: { organizationId: ctx.organizationId, riskId }, select: { processId: true } });
  const [assets, processes] = await Promise.all([
    db.asset.findMany({
      where: { AND: [assetVisibilityWhere(ctx), { status: "ACTIVE", id: { notIn: linked.map((l) => l.assetId) } }] },
      select: { id: true, assetNumber: true, name: true },
      orderBy: { assetNumber: "asc" },
      take: LINK_LIMIT,
    }),
    db.businessProcess.findMany({
      where: { AND: [processVisibilityWhere(ctx), { status: "ACTIVE", id: { notIn: linkedProcesses.map((l) => l.processId) } }] },
      select: { id: true, processNumber: true, name: true },
      orderBy: { processNumber: "asc" },
      take: LINK_LIMIT,
    }),
  ]);
  return { assets, processes };
}

/** Risks linked to an asset the caller can see. Risks the caller may not see are only counted. */
export async function listRisksForAsset(ctx: RequestContext, assetId: string) {
  const db = getDb();
  await findVisibleAsset(db, ctx, assetId);
  const links = await db.riskAsset.findMany({ where: { organizationId: ctx.organizationId, assetId }, select: { risk: { select: LINKED_RISK_SELECT } }, orderBy: { createdAt: "asc" } });
  return partition(
    links.map((l) => l.risk),
    (r) => canViewRisk(ctx, r),
  );
}

export async function listRisksForProcess(ctx: RequestContext, processId: string) {
  const db = getDb();
  await findVisibleProcess(db, ctx, processId);
  const links = await db.riskProcess.findMany({ where: { organizationId: ctx.organizationId, processId }, select: { risk: { select: LINKED_RISK_SELECT } }, orderBy: { createdAt: "asc" } });
  return partition(
    links.map((l) => l.risk),
    (r) => canViewRisk(ctx, r),
  );
}

export async function listProcessesForAsset(ctx: RequestContext, assetId: string) {
  const db = getDb();
  await findVisibleAsset(db, ctx, assetId);
  const links = await db.processAsset.findMany({ where: { organizationId: ctx.organizationId, assetId }, select: { process: { select: LINKED_PROCESS_SELECT } }, orderBy: { createdAt: "asc" } });
  return partition(
    links.map((l) => l.process),
    (p) => canViewProcess(ctx, p),
  );
}

export async function listAssetsForProcess(ctx: RequestContext, processId: string) {
  const db = getDb();
  await findVisibleProcess(db, ctx, processId);
  const links = await db.processAsset.findMany({ where: { organizationId: ctx.organizationId, processId }, select: { asset: { select: LINKED_ASSET_SELECT } }, orderBy: { createdAt: "asc" } });
  return partition(
    links.map((l) => l.asset),
    (a) => canViewAsset(ctx, a),
  );
}

/** Active assets the caller can see, for pickers (process links, exception scope), capped. */
export async function listAssetChoices(ctx: RequestContext, excludeIds: readonly string[] = []) {
  if (!can(ctx, "inventory.view")) return [];
  return getDb().asset.findMany({
    where: { AND: [assetVisibilityWhere(ctx), { status: "ACTIVE", ...(excludeIds.length > 0 ? { id: { notIn: [...excludeIds] } } : {}) }] },
    select: { id: true, assetNumber: true, name: true, kind: true },
    orderBy: { assetNumber: "asc" },
    take: LINK_LIMIT,
  });
}

/** Lookups for inventory forms and filters, scoped to the caller's organization. */
export async function getInventoryFormOptions(ctx: RequestContext) {
  requirePermission(ctx, "inventory.view");
  const db = getDb();
  const org = { organizationId: ctx.organizationId };
  const named = { orderBy: { name: "asc" as const }, select: { id: true, name: true } };
  const [legalEntities, regions, businessUnits, people] = await Promise.all([
    db.legalEntity.findMany({ where: org, ...named }),
    db.region.findMany({ where: org, ...named }),
    db.businessUnit.findMany({ where: org, ...named }),
    db.user.findMany({ where: { ...org, isActive: true }, ...named }),
  ]);
  return { legalEntities, regions, businessUnits, people };
}

// ───────────────────────────── History ─────────────────────────────

export async function listAssetActivity(ctx: RequestContext, assetId: string, take = 200) {
  const db = getDb();
  await findVisibleAsset(db, ctx, assetId);
  return db.auditEvent.findMany({
    where: { organizationId: ctx.organizationId, recordType: "Asset", recordId: assetId },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    take,
  });
}

export async function listProcessActivity(ctx: RequestContext, processId: string, take = 200) {
  const db = getDb();
  await findVisibleProcess(db, ctx, processId);
  return db.auditEvent.findMany({
    where: { organizationId: ctx.organizationId, recordType: "BusinessProcess", recordId: processId },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    take,
  });
}
