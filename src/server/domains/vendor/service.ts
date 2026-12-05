import { Prisma } from "@/generated/prisma/client";
import type { VendorTier, VendorTierFactorLevel } from "@/generated/prisma/enums";
import { diff, recordAudit } from "@/server/audit/audit";
import {
  RISK_ACCESS_SELECT,
  VENDOR_ACCESS_SELECT,
  can,
  canViewRisk,
  canViewVendor,
  requireOnRisk,
  requireOnVendor,
  requirePermission,
  vendorVisibilityWhere,
  type RequestContext,
} from "@/server/authz/authorize";
import { recordInScope } from "@/server/authz/scope";
import { getDb, type Db, type Tx } from "@/server/db";
import { allocateIdentifier } from "@/server/domains/ids";
import { linkSchema } from "@/server/domains/inventory/schemas";
import { riskLinkBlocker } from "@/server/domains/inventory/rules";
import { loadRiskAccess } from "@/server/domains/risk/service";
import { conflict, notFound, validation, workflow, type FieldIssue } from "@/server/errors";
import { parse } from "@/server/validation";
import { z } from "zod";
import { editBlocker, linkTargetBlocker } from "./rules";
import {
  tierConfirmSchema,
  tierFactorsSchema,
  tierOverrideSchema,
  vendorContactInputSchema,
  vendorFilterSchema,
  vendorInputSchema,
  vendorListQuerySchema,
  vendorRetirementSchema,
  vendorServiceInputSchema,
  vendorUpdateSchema,
  type VendorFilters,
  type VendorInput,
} from "./schemas";
import { recommendVendorTier } from "./tiering/engine";
import type { TierFactorInputs } from "./tiering/model";

/**
 * Third-party vendor inventory (G21): vendors, services, contacts, tiering and risk links.
 *
 * - Visibility follows vendor rules in authorize.ts: organization, `vendor.view`, then named party or
 *   clearance plus business-unit scope. A record the caller may not see is reported as not found.
 * - `vendor.manage` maintains records; party-scoped holders maintain only vendors they are named on.
 * - `vendor.tier` confirms or overrides tier recommendations; procurement may manage vendors but not tier.
 * - Linking a risk to a vendor is a risk edit (`risk.edit` on the risk), audited on the risk.
 * - Every change is audited in its transaction. Updates carry `rowVersion`; a stale one is refused.
 */

const PERSON = { select: { id: true, name: true, title: true } } as const;
const LINK_LIMIT = 500;
const stale = (kind: string) => conflict(`This ${kind} was changed by someone else while you were editing. Reload the page and reapply your changes.`);
const isDuplicate = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

const serviceUpdateSchema = vendorServiceInputSchema.extend({
  rowVersion: z.coerce.number({ error: "Reload the page and try again." }).int().min(1),
});

// ───────────────────────────── Tier helpers ─────────────────────────────

const CURRENT_TIER_SELECT = {
  id: true,
  modelVersion: true,
  businessCriticality: true,
  dataSensitivity: true,
  dataVolume: true,
  privilegedAccessFactor: true,
  operationalDependency: true,
  financialExposure: true,
  regulatoryExposure: true,
  geographicRisk: true,
  supplyChainConcentration: true,
  alternativeProviders: true,
  recoveryCapabilities: true,
  recommendedTier: true,
  recommendedScore: true,
  recommendedMaxScore: true,
  recommendationComplete: true,
  recommendationExplanation: true,
  confirmedTier: true,
  confirmedAt: true,
  confirmedById: true,
  overrideTier: true,
  overrideJustification: true,
  overriddenAt: true,
  overriddenById: true,
  createdAt: true,
} satisfies Prisma.VendorTierAssessmentSelect;

export type CurrentTierAssessment = Prisma.VendorTierAssessmentGetPayload<{ select: typeof CURRENT_TIER_SELECT }>;

export async function currentTierAssessment(db: Db | Tx, organizationId: string, vendorId: string): Promise<CurrentTierAssessment | null> {
  return db.vendorTierAssessment.findFirst({
    where: { organizationId, vendorId },
    orderBy: { createdAt: "desc" },
    select: CURRENT_TIER_SELECT,
  });
}

function factorsFromInput(input: z.infer<typeof tierFactorsSchema>): TierFactorInputs {
  return {
    businessCriticality: input.businessCriticality,
    dataSensitivity: input.dataSensitivity,
    dataVolume: input.dataVolume,
    privilegedAccess: input.privilegedAccessFactor,
    operationalDependency: input.operationalDependency,
    financialExposure: input.financialExposure,
    regulatoryExposure: input.regulatoryExposure,
    geographicRisk: input.geographicRisk,
    supplyChainConcentration: input.supplyChainConcentration,
    alternativeProviders: input.alternativeProviders,
    recoveryCapabilities: input.recoveryCapabilities,
  };
}

function assessmentFactorData(input: z.infer<typeof tierFactorsSchema>) {
  return {
    businessCriticality: input.businessCriticality,
    dataSensitivity: input.dataSensitivity,
    dataVolume: input.dataVolume,
    privilegedAccessFactor: input.privilegedAccessFactor,
    operationalDependency: input.operationalDependency,
    financialExposure: input.financialExposure,
    regulatoryExposure: input.regulatoryExposure,
    geographicRisk: input.geographicRisk,
    supplyChainConcentration: input.supplyChainConcentration,
    alternativeProviders: input.alternativeProviders,
    recoveryCapabilities: input.recoveryCapabilities,
  } satisfies Record<string, VendorTierFactorLevel>;
}

function effectiveTier(assessment: { confirmedTier: VendorTier | null; recommendedTier: VendorTier } | null | undefined): VendorTier | null {
  if (!assessment) return null;
  return assessment.confirmedTier ?? assessment.recommendedTier;
}

async function vendorIdsWithEffectiveTier(db: Db, organizationId: string, tier: VendorTier): Promise<string[]> {
  const rows = await db.vendorTierAssessment.findMany({
    where: { organizationId },
    orderBy: { createdAt: "desc" },
    distinct: ["vendorId"],
    select: { vendorId: true, confirmedTier: true, recommendedTier: true },
  });
  return rows.filter((r) => effectiveTier(r) === tier).map((r) => r.vendorId);
}

// ───────────────────────────── Reference checks ─────────────────────────────

async function assertVendorReferences(db: Db | Tx, ctx: RequestContext, input: VendorInput, excludeVendorId?: string): Promise<void> {
  const org = { organizationId: ctx.organizationId };
  const issues: FieldIssue[] = [];
  const people: [string, string | null | undefined][] = [
    ["businessOwnerId", input.businessOwnerId],
    ["relationshipManagerId", input.relationshipManagerId],
    ["procurementOwnerId", input.procurementOwnerId],
    ["securityOwnerId", input.securityOwnerId],
    ["legalOwnerId", input.legalOwnerId],
  ];
  for (const [path, id] of people) {
    if (id && (await db.user.count({ where: { ...org, id, isActive: true } })) !== 1) issues.push({ path, message: "Choose an active person in this organization." });
  }
  if (input.parentVendorId) {
    if (input.parentVendorId === excludeVendorId) issues.push({ path: "parentVendorId", message: "A vendor cannot be its own parent." });
    else {
      const parent = await db.vendor.findFirst({ where: { ...org, id: input.parentVendorId }, select: VENDOR_ACCESS_SELECT });
      if (!parent || !canViewVendor(ctx, parent)) issues.push({ path: "parentVendorId", message: "Choose a parent vendor from the list." });
    }
  }
  const unitIds = input.businessUnitIds ? [...new Set(input.businessUnitIds)] : [];
  if (unitIds.length > 0) {
    const n = await db.businessUnit.count({ where: { ...org, id: { in: unitIds } } });
    if (n !== unitIds.length) issues.push({ path: "businessUnitIds", message: "Choose business units from the list." });
    if (ctx.scope) {
      const units = await db.businessUnit.findMany({ where: { ...org, id: { in: unitIds } }, select: { id: true, legalEntityId: true, regionId: true } });
      const inScope = units.some((bu) => recordInScope(ctx.scope, { businessUnitId: bu.id, legalEntityId: bu.legalEntityId, regionId: bu.regionId }));
      if (!inScope) {
        issues.push({ path: "businessUnitIds", message: "Choose at least one business unit inside your access." });
      }
    }
  } else if (ctx.scope) {
    issues.push({ path: "businessUnitIds", message: "Choose at least one business unit inside your access." });
  }
  if (issues.length > 0) throw validation("Some fields need attention.", issues);
}

export async function syncVendorBusinessUnits(tx: Tx, ctx: RequestContext, vendorId: string, businessUnitIds: string[] | undefined): Promise<void> {
  if (businessUnitIds === undefined) return;
  const ids = [...new Set(businessUnitIds)].sort();
  await tx.vendorBusinessUnit.deleteMany({ where: { organizationId: ctx.organizationId, vendorId } });
  if (ids.length > 0) {
    await tx.vendorBusinessUnit.createMany({
      data: ids.map((businessUnitId) => ({ organizationId: ctx.organizationId, vendorId, businessUnitId })),
    });
  }
}

export function vendorScalarData(input: VendorInput) {
  return {
    legalName: input.legalName,
    tradingName: input.tradingName ?? null,
    parentVendorId: input.parentVendorId ?? null,
    website: input.website ?? null,
    headquarters: input.headquarters ?? null,
    geographicLocations: input.geographicLocations ?? [],
    category: input.category ?? null,
    classification: input.classification,
    contractSummary: input.contractSummary ?? null,
    processesPersonalInfo: input.processesPersonalInfo ?? false,
    privilegedAccess: input.privilegedAccess ?? false,
    networkConnectivity: input.networkConnectivity ?? false,
    productionAccess: input.productionAccess ?? false,
    usesSubprocessors: input.usesSubprocessors ?? false,
    businessOwnerId: input.businessOwnerId ?? null,
    relationshipManagerId: input.relationshipManagerId ?? null,
    procurementOwnerId: input.procurementOwnerId ?? null,
    securityOwnerId: input.securityOwnerId ?? null,
    legalOwnerId: input.legalOwnerId ?? null,
  };
}

function retireBlocker(vendor: { retiredAt: Date | null; lifecycleStatus: string }): string | null {
  if (vendor.retiredAt) return "This vendor is already retired.";
  if (vendor.lifecycleStatus === "ARCHIVED") return "This vendor is archived.";
  return null;
}

function reactivateBlocker(vendor: { retiredAt: Date | null }): string | null {
  if (!vendor.retiredAt) return "This vendor is not retired.";
  return null;
}

// ───────────────────────────── List and export ─────────────────────────────

const VENDOR_LIST_SELECT = {
  id: true,
  vendorNumber: true,
  legalName: true,
  lifecycleStatus: true,
  category: true,
  vendorCriticality: true,
  dataClassification: true,
  assessmentStatus: true,
  classification: true,
  updatedAt: true,
  businessOwner: PERSON,
  relationshipManager: PERSON,
  businessUnits: { select: { businessUnit: { select: { id: true, name: true } } } },
  tierAssessments: { orderBy: { createdAt: "desc" }, take: 1, select: { confirmedTier: true, recommendedTier: true } },
} satisfies Prisma.VendorSelect;

export type VendorListRow = Omit<Prisma.VendorGetPayload<{ select: typeof VENDOR_LIST_SELECT }>, "tierAssessments"> & {
  confirmedTier: VendorTier | null;
  recommendedTier: VendorTier | null;
};

export type VendorExportRow = VendorListRow & {
  tradingName: string | null;
  headquarters: string | null;
  contractSummary: string | null;
};

export function vendorFilterWhere(f: VendorFilters): Prisma.VendorWhereInput {
  const and: Prisma.VendorWhereInput[] = [];
  if (f.q) {
    and.push({
      OR: [
        { vendorNumber: { contains: f.q, mode: "insensitive" } },
        { legalName: { contains: f.q, mode: "insensitive" } },
        { tradingName: { contains: f.q, mode: "insensitive" } },
        { contractSummary: { contains: f.q, mode: "insensitive" } },
      ],
    });
  }
  if (f.lifecycleStatus) and.push({ lifecycleStatus: f.lifecycleStatus });
  if (f.category) and.push({ category: f.category });
  if (f.businessUnitId) and.push({ businessUnits: { some: { businessUnitId: f.businessUnitId } } });
  if (f.ownerId) {
    and.push({
      OR: [
        { businessOwnerId: f.ownerId },
        { relationshipManagerId: f.ownerId },
        { procurementOwnerId: f.ownerId },
        { securityOwnerId: f.ownerId },
        { legalOwnerId: f.ownerId },
      ],
    });
  }
  return { AND: and };
}

export async function vendorScopeWhere(ctx: RequestContext, filters: VendorFilters): Promise<Prisma.VendorWhereInput> {
  const tier = filters.tier;
  const base = vendorFilterWhere({ ...filters, tier: undefined });
  if (!tier) return { AND: [vendorVisibilityWhere(ctx), base] };
  const db = getDb();
  const tierIds = await vendorIdsWithEffectiveTier(db, ctx.organizationId, tier);
  return {
    AND: [vendorVisibilityWhere(ctx), base, { id: { in: tierIds.length > 0 ? tierIds : ["__none__"] } }],
  };
}

function vendorOrderBy(sort: string, dir: "asc" | "desc"): Prisma.VendorOrderByWithRelationInput[] {
  const nullable = ["category", "vendorCriticality", "dataClassification"];
  const primary = nullable.includes(sort)
    ? ({ [sort]: { sort: dir, nulls: "last" } } as Prisma.VendorOrderByWithRelationInput)
    : ({ [sort]: dir } as Prisma.VendorOrderByWithRelationInput);
  return sort === "vendorNumber" ? [primary] : [primary, { vendorNumber: "asc" }];
}

function mapListRow(row: Prisma.VendorGetPayload<{ select: typeof VENDOR_LIST_SELECT }>): VendorListRow {
  const tier = row.tierAssessments[0];
  const { tierAssessments: _t, ...rest } = row;
  return {
    ...rest,
    confirmedTier: tier?.confirmedTier ?? null,
    recommendedTier: tier?.recommendedTier ?? null,
  };
}

export async function listVendors(ctx: RequestContext, rawQuery: unknown) {
  requirePermission(ctx, "vendor.view");
  const query = parse(vendorListQuerySchema, rawQuery);
  const where = await vendorScopeWhere(ctx, query);
  const db = getDb();
  const [total, rawRows] = await Promise.all([
    db.vendor.count({ where }),
    db.vendor.findMany({
      where,
      select: VENDOR_LIST_SELECT,
      orderBy: vendorOrderBy(query.sort, query.dir),
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);
  return { rows: rawRows.map(mapListRow), total, page: query.page, pageSize: query.pageSize, sort: query.sort, dir: query.dir, query };
}

export async function exportVendors(ctx: RequestContext, rawFilters: unknown, limit = 10_000): Promise<VendorExportRow[]> {
  requirePermission(ctx, "vendor.export");
  const filters = parse(vendorFilterSchema, rawFilters);
  const where = await vendorScopeWhere(ctx, filters);
  const db = getDb();
  const rawRows = await db.vendor.findMany({
    where,
    select: { ...VENDOR_LIST_SELECT, tradingName: true, headquarters: true, contractSummary: true },
    orderBy: { vendorNumber: "asc" },
    take: limit,
  });
  const rows = rawRows.map((row) => {
    const base = mapListRow(row);
    return { ...base, tradingName: row.tradingName, headquarters: row.headquarters, contractSummary: row.contractSummary };
  });
  await db.$transaction((tx) =>
    recordAudit(tx, ctx, {
      action: "vendor.exported",
      recordType: "VendorInventory",
      recordId: ctx.organizationId,
      newValues: { format: "csv", rowCount: rows.length, filters },
    }),
  );
  return rows;
}

// ───────────────────────────── Detail ─────────────────────────────

const VENDOR_DETAIL_INCLUDE = {
  businessOwner: PERSON,
  relationshipManager: PERSON,
  procurementOwner: PERSON,
  securityOwner: PERSON,
  legalOwner: PERSON,
  parentVendor: { select: { id: true, vendorNumber: true, legalName: true } },
  businessUnits: { select: { businessUnitId: true, businessUnit: { select: { id: true, name: true, legalEntityId: true, regionId: true } } } },
  services: { orderBy: { name: "asc" } },
  contacts: { orderBy: [{ isPrimary: "desc" }, { name: "asc" }] },
  createdBy: PERSON,
  retiredBy: PERSON,
} satisfies Prisma.VendorInclude;

export type VendorDetail = Prisma.VendorGetPayload<{ include: typeof VENDOR_DETAIL_INCLUDE }> & {
  tierAssessment: CurrentTierAssessment | null;
};

export async function getVendorByNumber(ctx: RequestContext, vendorNumber: string): Promise<VendorDetail> {
  const db = getDb();
  const row = await db.vendor.findFirst({
    where: { organizationId: ctx.organizationId, vendorNumber },
    select: { id: true, ...VENDOR_ACCESS_SELECT },
  });
  if (!row || !canViewVendor(ctx, row)) throw notFound("Vendor");
  return getVendorDetail(ctx, row.id);
}

export async function getVendorDetail(ctx: RequestContext, vendorId: string): Promise<VendorDetail> {
  const db = getDb();
  const access = await db.vendor.findFirst({
    where: { id: vendorId, organizationId: ctx.organizationId },
    select: { ...VENDOR_ACCESS_SELECT, id: true },
  });
  if (!access || !canViewVendor(ctx, access)) throw notFound("Vendor");
  const vendor = await db.vendor.findFirst({
    where: { id: vendorId, organizationId: ctx.organizationId },
    include: VENDOR_DETAIL_INCLUDE,
  });
  if (!vendor) throw notFound("Vendor");
  const tierAssessment = await currentTierAssessment(db, ctx.organizationId, vendor.id);
  return { ...vendor, tierAssessment };
}

const VENDOR_EVIDENCE_SELECT = {
  ...VENDOR_ACCESS_SELECT,
  id: true,
  vendorNumber: true,
  legalName: true,
  lifecycleStatus: true,
  retiredAt: true,
} as const;

export type VendorEvidenceRecord = Prisma.VendorGetPayload<{ select: typeof VENDOR_EVIDENCE_SELECT }>;

export async function findVisibleVendorByNumber(db: Db | Tx, ctx: RequestContext, vendorNumber: string) {
  return findVendorForEvidence(db, ctx, { vendorNumber });
}

export async function findVendorForEvidence(db: Db | Tx, ctx: RequestContext, where: { id: string } | { vendorNumber: string }) {
  const vendor = await db.vendor.findFirst({
    where: { organizationId: ctx.organizationId, ...where },
    select: VENDOR_EVIDENCE_SELECT,
  });
  if (!vendor) throw notFound("Vendor");
  if (can(ctx, "vendorPortal.upload")) return vendor;
  if (!canViewVendor(ctx, vendor)) throw notFound("Vendor");
  return vendor;
}

export async function lockVendorForEvidence(tx: Tx, ctx: RequestContext, vendorId: string) {
  await tx.$queryRaw`SELECT "id" FROM "Vendor" WHERE "id" = ${vendorId} AND "organizationId" = ${ctx.organizationId} FOR UPDATE`;
  return findVendorForEvidence(tx, ctx, { id: vendorId });
}

export async function findVisibleVendor(db: Db | Tx, ctx: RequestContext, vendorId: string) {
  const vendor = await db.vendor.findFirst({
    where: { id: vendorId, organizationId: ctx.organizationId },
    select: {
      ...VENDOR_ACCESS_SELECT,
      id: true,
      vendorNumber: true,
      legalName: true,
      lifecycleStatus: true,
      retiredAt: true,
    },
  });
  if (!vendor || !canViewVendor(ctx, vendor)) throw notFound("Vendor");
  return vendor;
}

// ───────────────────────────── Create and update ─────────────────────────────

export async function createVendor(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "vendor.manage");
  const input = parse(vendorInputSchema, raw);
  const db = getDb();
  await assertVendorReferences(db, ctx, input);
  return db.$transaction(async (tx) => {
    const vendorNumber = await allocateIdentifier(tx, ctx.organizationId, "VENDOR");
    const vendor = await tx.vendor.create({
      data: {
        organizationId: ctx.organizationId,
        vendorNumber,
        lifecycleStatus: "ACTIVE",
        ...vendorScalarData(input),
        createdById: ctx.userId,
      },
    });
    await syncVendorBusinessUnits(tx, ctx, vendor.id, input.businessUnitIds);
    await recordAudit(tx, ctx, {
      action: "vendor.created",
      recordType: "Vendor",
      recordId: vendor.id,
      recordLabel: vendor.vendorNumber,
      newValues: { legalName: vendor.legalName, lifecycleStatus: vendor.lifecycleStatus, classification: vendor.classification, businessUnitIds: input.businessUnitIds ?? [] },
    });
    return vendor;
  });
}

export async function updateVendor(ctx: RequestContext, vendorId: string, raw: unknown) {
  const input = parse(vendorUpdateSchema, raw);
  const db = getDb();
  const vendor = await db.vendor.findFirst({
    where: { id: vendorId, organizationId: ctx.organizationId },
    include: { businessUnits: { select: { businessUnitId: true, businessUnit: { select: { id: true, legalEntityId: true, regionId: true } } } } },
  });
  requireOnVendor(ctx, "vendor.manage", vendor);
  const current = vendor;
  const blocked = editBlocker(current.lifecycleStatus, current.retiredAt);
  if (blocked) throw workflow(blocked);
  await assertVendorReferences(db, ctx, input, vendorId);

  const next = vendorScalarData(input);
  const change = diff(
    {
      ...current,
      businessUnitIds: current.businessUnits.map((b) => b.businessUnitId).sort(),
    } as unknown as Record<string, unknown>,
    { ...next, businessUnitIds: input.businessUnitIds ? [...new Set(input.businessUnitIds)].sort() : current.businessUnits.map((b) => b.businessUnitId).sort() },
  );
  if (!change.changed) return current;

  return db.$transaction(async (tx) => {
    const updated = await tx.vendor.updateMany({
      where: { id: current.id, organizationId: ctx.organizationId, rowVersion: input.rowVersion },
      data: { ...next, rowVersion: { increment: 1 } },
    });
    if (updated.count !== 1) throw stale("vendor");
    await syncVendorBusinessUnits(tx, ctx, current.id, input.businessUnitIds);
    await recordAudit(tx, ctx, {
      action: "vendor.updated",
      recordType: "Vendor",
      recordId: current.id,
      recordLabel: current.vendorNumber,
      previousValues: change.previous,
      newValues: change.next,
    });
    return tx.vendor.findUniqueOrThrow({ where: { id: current.id } });
  });
}

export async function retireVendor(ctx: RequestContext, vendorId: string, raw: unknown) {
  const input = parse(vendorRetirementSchema, raw);
  const db = getDb();
  const vendor = await db.vendor.findFirst({ where: { id: vendorId, organizationId: ctx.organizationId }, select: { ...VENDOR_ACCESS_SELECT, id: true, vendorNumber: true, lifecycleStatus: true, retiredAt: true } });
  requireOnVendor(ctx, "vendor.manage", vendor);
  const blocked = retireBlocker(vendor);
  if (blocked) throw workflow(blocked);
  return db.$transaction(async (tx) => {
    const now = new Date();
    const updated = await tx.vendor.updateMany({
      where: { id: vendorId, organizationId: ctx.organizationId, rowVersion: input.rowVersion, retiredAt: null },
      data: {
        lifecycleStatus: "ARCHIVED",
        retiredAt: now,
        retiredById: ctx.userId,
        retirementReason: input.reason,
        rowVersion: { increment: 1 },
      },
    });
    if (updated.count !== 1) throw stale("vendor");
    await recordAudit(tx, ctx, {
      action: "vendor.retired",
      recordType: "Vendor",
      recordId: vendorId,
      recordLabel: vendor.vendorNumber,
      previousValues: { lifecycleStatus: vendor.lifecycleStatus, retiredAt: null },
      newValues: { lifecycleStatus: "ARCHIVED", retiredAt: now },
      rationale: input.reason,
    });
    return tx.vendor.findUniqueOrThrow({ where: { id: vendorId } });
  });
}

export async function reactivateVendor(ctx: RequestContext, vendorId: string, raw: unknown) {
  const input = parse(vendorRetirementSchema, raw);
  const db = getDb();
  const vendor = await db.vendor.findFirst({
    where: { id: vendorId, organizationId: ctx.organizationId },
    select: { ...VENDOR_ACCESS_SELECT, id: true, vendorNumber: true, lifecycleStatus: true, retiredAt: true, retiredById: true, retirementReason: true },
  });
  requireOnVendor(ctx, "vendor.manage", vendor);
  const blocked = reactivateBlocker(vendor);
  if (blocked) throw workflow(blocked);
  return db.$transaction(async (tx) => {
    const updated = await tx.vendor.updateMany({
      where: { id: vendorId, organizationId: ctx.organizationId, rowVersion: input.rowVersion, retiredAt: { not: null } },
      data: {
        lifecycleStatus: "ACTIVE",
        retiredAt: null,
        retiredById: null,
        retirementReason: null,
        rowVersion: { increment: 1 },
      },
    });
    if (updated.count !== 1) throw stale("vendor");
    await recordAudit(tx, ctx, {
      action: "vendor.reactivated",
      recordType: "Vendor",
      recordId: vendorId,
      recordLabel: vendor.vendorNumber,
      previousValues: { lifecycleStatus: vendor.lifecycleStatus, retiredAt: vendor.retiredAt, retiredById: vendor.retiredById, retirementReason: vendor.retirementReason },
      newValues: { lifecycleStatus: "ACTIVE" },
      rationale: input.reason,
    });
    return tx.vendor.findUniqueOrThrow({ where: { id: vendorId } });
  });
}

// ───────────────────────────── Tiering ─────────────────────────────

export async function updateTierFactors(ctx: RequestContext, vendorId: string, raw: unknown) {
  const input = parse(tierFactorsSchema, raw);
  const db = getDb();
  const vendor = await db.vendor.findFirst({ where: { id: vendorId, organizationId: ctx.organizationId }, select: { ...VENDOR_ACCESS_SELECT, id: true, vendorNumber: true, lifecycleStatus: true, retiredAt: true, rowVersion: true } });
  requireOnVendor(ctx, "vendor.manage", vendor);
  const blocked = editBlocker(vendor.lifecycleStatus, vendor.retiredAt);
  if (blocked) throw workflow(blocked);
  const recommendation = recommendVendorTier(factorsFromInput(input));

  return db.$transaction(async (tx) => {
    const updated = await tx.vendor.updateMany({
      where: { id: vendorId, organizationId: ctx.organizationId, rowVersion: input.rowVersion },
      data: { rowVersion: { increment: 1 } },
    });
    if (updated.count !== 1) throw stale("vendor");
    const assessment = await tx.vendorTierAssessment.create({
      data: {
        organizationId: ctx.organizationId,
        vendorId,
        modelVersion: recommendation.modelVersion,
        ...assessmentFactorData(input),
        recommendedTier: recommendation.recommendedTier,
        recommendedScore: recommendation.weightedScore,
        recommendedMaxScore: recommendation.maxScore,
        recommendationComplete: recommendation.complete,
        recommendationExplanation: recommendation.explanation,
      },
      select: CURRENT_TIER_SELECT,
    });
    await recordAudit(tx, ctx, {
      action: "vendor.tier_factors_updated",
      recordType: "Vendor",
      recordId: vendor.id,
      recordLabel: vendor.vendorNumber,
      newValues: { assessmentId: assessment.id, recommendedTier: recommendation.recommendedTier, modelVersion: recommendation.modelVersion },
    });
    return assessment;
  });
}

export async function confirmVendorTier(ctx: RequestContext, vendorId: string, raw: unknown) {
  const input = parse(tierConfirmSchema, raw);
  const db = getDb();
  const vendor = await db.vendor.findFirst({ where: { id: vendorId, organizationId: ctx.organizationId }, select: { ...VENDOR_ACCESS_SELECT, id: true, vendorNumber: true, lifecycleStatus: true, retiredAt: true } });
  requireOnVendor(ctx, "vendor.tier", vendor);
  const blocked = editBlocker(vendor.lifecycleStatus, vendor.retiredAt);
  if (blocked) throw workflow(blocked);
  const latest = await currentTierAssessment(db, ctx.organizationId, vendorId);
  if (!latest) throw workflow("Record tiering factors before confirming a tier.");

  return db.$transaction(async (tx) => {
    const updatedVendor = await tx.vendor.updateMany({
      where: { id: vendorId, organizationId: ctx.organizationId, rowVersion: input.rowVersion },
      data: { rowVersion: { increment: 1 } },
    });
    if (updatedVendor.count !== 1) throw stale("vendor");
    const assessment = await tx.vendorTierAssessment.update({
      where: { id: latest.id },
      data: {
        confirmedTier: latest.recommendedTier,
        confirmedById: ctx.userId,
        confirmedAt: new Date(),
        overrideTier: null,
        overrideJustification: null,
        overriddenById: null,
        overriddenAt: null,
      },
      select: CURRENT_TIER_SELECT,
    });
    await recordAudit(tx, ctx, {
      action: "vendor.tier_confirmed",
      recordType: "Vendor",
      recordId: vendor.id,
      recordLabel: vendor.vendorNumber,
      newValues: { assessmentId: assessment.id, confirmedTier: assessment.confirmedTier },
    });
    return assessment;
  });
}

export async function overrideVendorTier(ctx: RequestContext, vendorId: string, raw: unknown) {
  const input = parse(tierOverrideSchema, raw);
  if (!input.justification.trim()) {
    throw validation("A justification is required to override the recommended tier.", [{ path: "justification", message: "Explain why the recommended tier is not appropriate." }]);
  }
  const db = getDb();
  const vendor = await db.vendor.findFirst({ where: { id: vendorId, organizationId: ctx.organizationId }, select: { ...VENDOR_ACCESS_SELECT, id: true, vendorNumber: true, lifecycleStatus: true, retiredAt: true } });
  requireOnVendor(ctx, "vendor.tier", vendor);
  const blocked = editBlocker(vendor.lifecycleStatus, vendor.retiredAt);
  if (blocked) throw workflow(blocked);
  const latest = await currentTierAssessment(db, ctx.organizationId, vendorId);
  if (!latest) throw workflow("Record tiering factors before overriding a tier.");

  return db.$transaction(async (tx) => {
    const updatedVendor = await tx.vendor.updateMany({
      where: { id: vendorId, organizationId: ctx.organizationId, rowVersion: input.rowVersion },
      data: { rowVersion: { increment: 1 } },
    });
    if (updatedVendor.count !== 1) throw stale("vendor");
    const assessment = await tx.vendorTierAssessment.update({
      where: { id: latest.id },
      data: {
        overrideTier: input.overrideTier,
        overrideJustification: input.justification,
        overriddenById: ctx.userId,
        overriddenAt: new Date(),
        confirmedTier: input.overrideTier,
        confirmedById: ctx.userId,
        confirmedAt: new Date(),
      },
      select: CURRENT_TIER_SELECT,
    });
    await recordAudit(tx, ctx, {
      action: "vendor.tier_overridden",
      recordType: "Vendor",
      recordId: vendor.id,
      recordLabel: vendor.vendorNumber,
      newValues: { assessmentId: assessment.id, overrideTier: input.overrideTier },
      rationale: input.justification,
    });
    return assessment;
  });
}

// ───────────────────────────── Services and contacts ─────────────────────────────

export async function addVendorService(ctx: RequestContext, vendorId: string, raw: unknown) {
  const input = parse(vendorServiceInputSchema, raw);
  const db = getDb();
  const vendor = await db.vendor.findFirst({ where: { id: vendorId, organizationId: ctx.organizationId }, select: { ...VENDOR_ACCESS_SELECT, id: true, vendorNumber: true, lifecycleStatus: true, retiredAt: true } });
  requireOnVendor(ctx, "vendor.manage", vendor);
  const blocked = editBlocker(vendor.lifecycleStatus, vendor.retiredAt);
  if (blocked) throw workflow(blocked);
  try {
    return await db.$transaction(async (tx) => {
      const service = await tx.vendorService.create({
        data: { organizationId: ctx.organizationId, vendorId, name: input.name, description: input.description ?? null },
      });
      await recordAudit(tx, ctx, { action: "vendor.service_added", recordType: "Vendor", recordId: vendor.id, recordLabel: vendor.vendorNumber, newValues: { serviceId: service.id, name: service.name } });
      return service;
    });
  } catch (e) {
    if (isDuplicate(e)) throw conflict("This vendor already has a service with that name.");
    throw e;
  }
}

export async function updateVendorService(ctx: RequestContext, vendorId: string, serviceId: string, raw: unknown) {
  const input = parse(serviceUpdateSchema, raw);
  const db = getDb();
  const vendor = await db.vendor.findFirst({ where: { id: vendorId, organizationId: ctx.organizationId }, select: { ...VENDOR_ACCESS_SELECT, id: true, vendorNumber: true, lifecycleStatus: true, retiredAt: true } });
  requireOnVendor(ctx, "vendor.manage", vendor);
  const blocked = editBlocker(vendor.lifecycleStatus, vendor.retiredAt);
  if (blocked) throw workflow(blocked);
  const service = await db.vendorService.findFirst({ where: { id: serviceId, vendorId, organizationId: ctx.organizationId } });
  if (!service) throw notFound("Service");
  const next = { name: input.name, description: input.description ?? null };
  const change = diff(service as unknown as Record<string, unknown>, next);
  if (!change.changed) return service;
  try {
    return await db.$transaction(async (tx) => {
      const updated = await tx.vendorService.updateMany({
        where: { id: serviceId, organizationId: ctx.organizationId, rowVersion: input.rowVersion },
        data: { ...next, rowVersion: { increment: 1 } },
      });
      if (updated.count !== 1) throw stale("service");
      await recordAudit(tx, ctx, { action: "vendor.service_updated", recordType: "Vendor", recordId: vendor.id, recordLabel: vendor.vendorNumber, previousValues: change.previous, newValues: change.next });
      return tx.vendorService.findUniqueOrThrow({ where: { id: serviceId } });
    });
  } catch (e) {
    if (isDuplicate(e)) throw conflict("This vendor already has a service with that name.");
    throw e;
  }
}

export async function addVendorContact(ctx: RequestContext, vendorId: string, raw: unknown) {
  const input = parse(vendorContactInputSchema, raw);
  const db = getDb();
  const vendor = await db.vendor.findFirst({ where: { id: vendorId, organizationId: ctx.organizationId }, select: { ...VENDOR_ACCESS_SELECT, id: true, vendorNumber: true, lifecycleStatus: true, retiredAt: true } });
  requireOnVendor(ctx, "vendor.manage", vendor);
  const blocked = editBlocker(vendor.lifecycleStatus, vendor.retiredAt);
  if (blocked) throw workflow(blocked);
  return db.$transaction(async (tx) => {
    if (input.isPrimary) {
      await tx.vendorContact.updateMany({ where: { organizationId: ctx.organizationId, vendorId, isPrimary: true }, data: { isPrimary: false } });
    }
    const contact = await tx.vendorContact.create({
      data: {
        organizationId: ctx.organizationId,
        vendorId,
        name: input.name,
        email: input.email ?? null,
        phone: input.phone ?? null,
        role: input.role ?? null,
        isPrimary: input.isPrimary ?? false,
        createdById: ctx.userId,
      },
    });
    await recordAudit(tx, ctx, { action: "vendor.contact_added", recordType: "Vendor", recordId: vendor.id, recordLabel: vendor.vendorNumber, newValues: { contactId: contact.id, name: contact.name } });
    return contact;
  });
}

// ───────────────────────────── Risk links ─────────────────────────────

async function requireLinkableVendor(db: Db | Tx, ctx: RequestContext, vendorId: string) {
  const vendor = await findVisibleVendor(db, ctx, vendorId);
  const blocked = linkTargetBlocker("vendor", vendor.lifecycleStatus, vendor.retiredAt);
  if (blocked) throw workflow(blocked);
  return vendor;
}

async function requireRiskForLink(db: Db | Tx, ctx: RequestContext, riskId: string) {
  const risk = await loadRiskAccess(db, ctx, riskId);
  requireOnRisk(ctx, "risk.edit", risk);
  const blocked = riskLinkBlocker(risk);
  if (blocked) throw workflow(blocked);
  return risk;
}

export async function linkRiskVendor(ctx: RequestContext, riskId: string, raw: unknown) {
  const { targetId } = parse(linkSchema, raw);
  const db = getDb();
  const risk = await requireRiskForLink(db, ctx, riskId);
  const vendor = await requireLinkableVendor(db, ctx, targetId);
  try {
    return await db.$transaction(async (tx) => {
      const link = await tx.riskVendor.create({ data: { organizationId: ctx.organizationId, riskId: risk.id, vendorId: vendor.id, createdById: ctx.userId } });
      await recordAudit(tx, ctx, { action: "risk.vendor_linked", recordType: "Risk", recordId: risk.id, recordLabel: risk.riskNumber, newValues: { vendorId: vendor.id } });
      return { link, riskNumber: risk.riskNumber, vendorNumber: vendor.vendorNumber };
    });
  } catch (e) {
    if (isDuplicate(e)) throw conflict("This vendor is already linked to the risk.");
    throw e;
  }
}

export async function unlinkRiskVendor(ctx: RequestContext, riskId: string, vendorId: string) {
  const db = getDb();
  const risk = await requireRiskForLink(db, ctx, riskId);
  const vendor = await findVisibleVendor(db, ctx, vendorId);
  return db.$transaction(async (tx) => {
    const removed = await tx.riskVendor.deleteMany({ where: { organizationId: ctx.organizationId, riskId: risk.id, vendorId: vendor.id } });
    if (removed.count !== 1) throw notFound("Link");
    await recordAudit(tx, ctx, { action: "risk.vendor_unlinked", recordType: "Risk", recordId: risk.id, recordLabel: risk.riskNumber, previousValues: { vendorId: vendor.id } });
    return { riskNumber: risk.riskNumber, vendorNumber: vendor.vendorNumber };
  });
}

const LINKED_VENDOR_SELECT = {
  ...VENDOR_ACCESS_SELECT,
  id: true,
  vendorNumber: true,
  legalName: true,
  lifecycleStatus: true,
  retiredAt: true,
  category: true,
} as const;

const LINKED_RISK_SELECT = { ...RISK_ACCESS_SELECT, id: true, riskNumber: true, title: true, lifecycleStatus: true, residualRating: true, residualScore: true, appetiteStatus: true } as const;

function partition<T>(rows: T[], visible: (row: T) => boolean): { rows: T[]; hidden: number } {
  const shown = rows.filter(visible);
  return { rows: shown, hidden: rows.length - shown.length };
}

export async function listRisksForVendor(ctx: RequestContext, vendorId: string) {
  const db = getDb();
  await findVisibleVendor(db, ctx, vendorId);
  const links = await db.riskVendor.findMany({
    where: { organizationId: ctx.organizationId, vendorId },
    select: { risk: { select: LINKED_RISK_SELECT } },
    orderBy: { createdAt: "asc" },
  });
  return partition(
    links.map((l) => l.risk),
    (r) => canViewRisk(ctx, r),
  );
}

export async function listVendorLinkChoices(ctx: RequestContext, riskId: string) {
  const db = getDb();
  const risk = await loadRiskAccess(db, ctx, riskId);
  requireOnRisk(ctx, "risk.edit", risk);
  const linked = await db.riskVendor.findMany({ where: { organizationId: ctx.organizationId, riskId: risk.id }, select: { vendorId: true } });
  const linkedIds = linked.map((l) => l.vendorId);
  return db.vendor.findMany({
    where: {
      AND: [
        vendorVisibilityWhere(ctx),
        { retiredAt: null, lifecycleStatus: { not: "ARCHIVED" } },
        linkedIds.length ? { id: { notIn: linkedIds } } : {},
      ],
    },
    select: { id: true, vendorNumber: true, legalName: true },
    orderBy: { legalName: "asc" },
    take: LINK_LIMIT,
  });
}

export async function listVendorsForRisk(ctx: RequestContext, riskId: string) {
  const db = getDb();
  const risk = await loadRiskAccess(db, ctx, riskId);
  if (!canViewRisk(ctx, risk)) throw notFound("Risk");
  const links = await db.riskVendor.findMany({
    where: { organizationId: ctx.organizationId, riskId },
    select: { vendor: { select: LINKED_VENDOR_SELECT } },
    orderBy: { createdAt: "asc" },
  });
  return partition(
    links.map((l) => l.vendor),
    (v) => canViewVendor(ctx, v),
  );
}

// ───────────────────────────── Form options ─────────────────────────────

export async function listVendorActivity(ctx: RequestContext, vendorId: string, take = 200) {
  const db = getDb();
  await findVisibleVendor(db, ctx, vendorId);
  return db.auditEvent.findMany({
    where: { organizationId: ctx.organizationId, recordType: "Vendor", recordId: vendorId },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    take,
  });
}

export async function getVendorFormOptions(ctx: RequestContext) {
  requirePermission(ctx, "vendor.view");
  const db = getDb();
  const org = { organizationId: ctx.organizationId };
  const named = { orderBy: { name: "asc" as const }, select: { id: true, name: true } };
  const [businessUnits, people, parentVendors] = await Promise.all([
    db.businessUnit.findMany({ where: org, ...named }),
    db.user.findMany({ where: { ...org, isActive: true }, ...named }),
    db.vendor.findMany({
      where: { AND: [vendorVisibilityWhere(ctx), { retiredAt: null, lifecycleStatus: { not: "ARCHIVED" } }] },
      select: { id: true, vendorNumber: true, legalName: true },
      orderBy: { legalName: "asc" },
      take: LINK_LIMIT,
    }),
  ]);
  return { businessUnits, people, parentVendors };
}