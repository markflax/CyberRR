import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { diff, recordAudit } from "@/server/audit/audit";
import {
  ASSET_ACCESS_SELECT,
  can,
  canViewAsset,
  canViewException,
  canViewPolicy,
  canViewRisk,
  EXCEPTION_ACCESS_SELECT,
  POLICY_ACCESS_SELECT,
  requirePermission,
  RISK_ACCESS_SELECT,
  type RequestContext,
} from "@/server/authz/authorize";
import { getDb, type Db, type Tx } from "@/server/db";
import { conflict, notFound, validation, type FieldIssue } from "@/server/errors";
import { allocateIdentifier } from "@/server/domains/ids";
import { parse } from "@/server/validation";
import { compensationBlocker, designationFromValue, parseSelections, reassignmentBlocker, SCOPE_TARGET_FIELD } from "./rules";
import {
  applicabilitySchema,
  bulkReassignSchema,
  compensationSchema,
  controlFilterSchema,
  controlInputSchema,
  controlListQuerySchema,
  controlUpdateSchema,
  designationSchema,
  DESIGNATION_FIELDS,
  NOT_RECORDED,
  removeApplicabilitySchema,
  removeCompensationSchema,
  type ControlFilters,
  type ControlInput,
} from "./schemas";

/**
 * The master control library (G9). Controls are independent of frameworks and carry no
 * classification: everyone who holds `control.view` sees every control of the organization.
 *
 * - `control.manage` creates and edits controls, records where they apply and which controls
 *   compensate for them, and reassigns owners in bulk. `control.classify` alone sets the key control
 *   and SOX designations, with a rationale.
 * - Every change is audited in its transaction. Edits carry `rowVersion`; a stale one is refused.
 * - Effectiveness is not stored on the control. It is asserted per assessment, with evidence,
 *   because a deployed control is not assumed to be an effective one.
 * - Related risks, exceptions, policies and assets are listed only when the caller can see them;
 *   the others are counted, never described. Audit values name an asset only by its internal id.
 */

const PERSON = { select: { id: true, name: true, title: true } } as const;
const ID_FORMAT = z.string().min(1).max(64);

export const controlCodeSchema = z.string().regex(/^CTL-\d{4}-\d{4,}$/);

const stale = () => conflict("This control was changed by someone else while you were working on it. Reload the page and reapply your changes.");

// ───────────────────────────── Register ─────────────────────────────

const CONTROL_LIST_SELECT = {
  id: true,
  controlCode: true,
  name: true,
  objective: true,
  domain: true,
  category: true,
  controlType: true,
  nature: true,
  automation: true,
  implementationStatus: true,
  keyControl: true,
  soxRelevant: true,
  frequency: true,
  testingFrequency: true,
  maturity: true,
  rowVersion: true,
  createdAt: true,
  updatedAt: true,
  owner: { select: { id: true, name: true } },
  operator: { select: { id: true, name: true } },
  businessOwner: { select: { id: true, name: true } },
  _count: { select: { risks: true } },
} satisfies Prisma.ControlSelect;

export type ControlListRow = Prisma.ControlGetPayload<{ select: typeof CONTROL_LIST_SELECT }>;

const flagWhere = (value: string): boolean | null => (value === "YES" ? true : value === "NO" ? false : null);
const nullable = <T extends string>(value: T) => (value === NOT_RECORDED ? null : value);

export function controlFilterWhere(f: ControlFilters): Prisma.ControlWhereInput {
  const and: Prisma.ControlWhereInput[] = [];
  if (f.q) {
    and.push({
      OR: [
        { controlCode: { contains: f.q, mode: "insensitive" } },
        { name: { contains: f.q, mode: "insensitive" } },
        { description: { contains: f.q, mode: "insensitive" } },
        { objective: { contains: f.q, mode: "insensitive" } },
      ],
    });
  }
  if (f.domain) and.push({ domain: nullable(f.domain) as Prisma.ControlWhereInput["domain"] });
  if (f.controlType) and.push({ controlType: nullable(f.controlType) as Prisma.ControlWhereInput["controlType"] });
  if (f.frequency) and.push({ frequency: nullable(f.frequency) as Prisma.ControlWhereInput["frequency"] });
  if (f.nature) and.push({ nature: f.nature });
  if (f.automation) and.push({ automation: f.automation });
  if (f.implementationStatus) and.push({ implementationStatus: f.implementationStatus });
  if (f.keyControl) and.push({ keyControl: flagWhere(f.keyControl) });
  if (f.soxRelevant) and.push({ soxRelevant: flagWhere(f.soxRelevant) });
  if (f.ownerId) and.push({ ownerId: f.ownerId });
  if (f.businessUnitId) and.push({ applicability: { some: { businessUnitId: f.businessUnitId } } });
  if (f.legalEntityId) and.push({ applicability: { some: { legalEntityId: f.legalEntityId } } });
  if (f.regionId) and.push({ applicability: { some: { regionId: f.regionId } } });
  return { AND: and };
}

/** Controls carry no classification: the library permission and the organization decide. */
export function controlVisibilityWhere(ctx: RequestContext): Prisma.ControlWhereInput {
  return can(ctx, "control.view") ? { organizationId: ctx.organizationId } : { id: "__none__" };
}

/** The caller's visibility combined with register filters. Lists, exports and counts all use this. */
export function controlScopeWhere(ctx: RequestContext, filters: ControlFilters): Prisma.ControlWhereInput {
  return { AND: [controlVisibilityWhere(ctx), controlFilterWhere(filters)] };
}

function controlOrderBy(sort: string, dir: "asc" | "desc"): Prisma.ControlOrderByWithRelationInput[] {
  const primary =
    sort === "domain" || sort === "frequency"
      ? ({ [sort]: { sort: dir, nulls: "last" } } as Prisma.ControlOrderByWithRelationInput)
      : ({ [sort]: dir } as Prisma.ControlOrderByWithRelationInput);
  return sort === "controlCode" ? [primary] : [primary, { controlCode: "asc" }];
}

export async function listControls(ctx: RequestContext, rawQuery: unknown = {}) {
  requirePermission(ctx, "control.view");
  const query = parse(controlListQuerySchema, rawQuery);
  const where = controlScopeWhere(ctx, query);
  const db = getDb();
  const [total, rows] = await Promise.all([
    db.control.count({ where }),
    db.control.findMany({ where, select: CONTROL_LIST_SELECT, orderBy: controlOrderBy(query.sort, query.dir), skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
  ]);
  return { rows, total, page: query.page, pageSize: query.pageSize, sort: query.sort, dir: query.dir };
}

/** All matching rows for export, capped, through the same filter as the register. Audited. */
export async function exportControls(ctx: RequestContext, rawFilters: unknown, limit = 10_000) {
  requirePermission(ctx, "control.view");
  requirePermission(ctx, "control.export");
  const filters = parse(controlFilterSchema, rawFilters);
  const db = getDb();
  const rows = await db.control.findMany({
    where: controlScopeWhere(ctx, filters),
    select: { ...CONTROL_LIST_SELECT, description: true, implementationDescription: true, evidenceRequirements: true },
    orderBy: { controlCode: "asc" },
    take: limit,
  });
  await db.$transaction((tx) =>
    recordAudit(tx, ctx, { action: "control.exported", recordType: "ControlLibrary", recordId: ctx.organizationId, newValues: { format: "csv", rowCount: rows.length, filters } }),
  );
  return rows;
}

/** The people, organization structure, controls and assets the library's forms offer. */
export async function getControlFormOptions(ctx: RequestContext) {
  requirePermission(ctx, "control.view");
  const db = getDb();
  const org = { organizationId: ctx.organizationId };
  const named = { orderBy: { name: "asc" as const }, select: { id: true, name: true } };
  const [people, businessUnits, legalEntities, regions] = await Promise.all([
    db.user.findMany({ where: { ...org, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, title: true } }),
    db.businessUnit.findMany({ where: org, ...named }),
    db.legalEntity.findMany({ where: org, ...named }),
    db.region.findMany({ where: org, ...named }),
  ]);
  return { people, businessUnits, legalEntities, regions };
}

// ───────────────────────────── Create and edit ─────────────────────────────

/** Key control and SOX relevance are set only through the designation action, never by an edit. */
function refuseDesignationFields(raw: unknown): void {
  if (!raw || typeof raw !== "object") return;
  const sent = DESIGNATION_FIELDS.filter((f) => f in raw);
  if (sent.length > 0) {
    throw validation(
      "Key control and SOX relevance are set with Change designation, by someone authorized to designate controls.",
      sent.map((path) => ({ path, message: "Set with Change designation." })),
    );
  }
}

async function assertPeople(db: Db | Tx, organizationId: string, people: [string, string | null | undefined][]): Promise<void> {
  const issues: FieldIssue[] = [];
  for (const [path, id] of people) {
    if (id && (await db.user.count({ where: { organizationId, id, isActive: true } })) !== 1) issues.push({ path, message: "Choose an active person in this organization." });
  }
  if (issues.length > 0) throw validation("Some fields need attention.", issues);
}

function fieldsOf(input: ControlInput) {
  return {
    name: input.name,
    description: input.description ?? null,
    objective: input.objective ?? null,
    nature: input.nature,
    automation: input.automation,
    implementationStatus: input.implementationStatus,
    ownerId: input.ownerId ?? null,
    domain: input.domain ?? null,
    category: input.category ?? null,
    controlType: input.controlType ?? null,
    operatorId: input.operatorId ?? null,
    businessOwnerId: input.businessOwnerId ?? null,
    frequency: input.frequency ?? null,
    testingFrequency: input.testingFrequency ?? null,
    implementationDescription: input.implementationDescription ?? null,
    maturity: input.maturity ?? null,
    evidenceRequirements: input.evidenceRequirements ?? null,
  };
}

/** The fields a new control was created with; empty ones are left out. */
function auditValues(fields: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== null));
}

export async function createControl(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "control.manage");
  refuseDesignationFields(raw);
  const input = parse(controlInputSchema, raw);
  const db = getDb();
  await assertPeople(db, ctx.organizationId, [
    ["ownerId", input.ownerId],
    ["operatorId", input.operatorId],
    ["businessOwnerId", input.businessOwnerId],
  ]);
  const fields = fieldsOf(input);
  return db.$transaction(async (tx) => {
    const controlCode = await allocateIdentifier(tx, ctx.organizationId, "CONTROL");
    const control = await tx.control.create({ data: { organizationId: ctx.organizationId, controlCode, createdById: ctx.userId, ...fields } });
    await recordAudit(tx, ctx, { action: "control.created", recordType: "Control", recordId: control.id, recordLabel: controlCode, newValues: auditValues(fields) });
    return control;
  });
}

async function findControl(db: Db | Tx, ctx: RequestContext, controlId: string) {
  if (!ID_FORMAT.safeParse(controlId).success) throw notFound("Control");
  const control = await db.control.findFirst({ where: { id: controlId, organizationId: ctx.organizationId } });
  if (!control) throw notFound("Control");
  return control;
}

export async function updateControl(ctx: RequestContext, controlId: string, raw: unknown) {
  requirePermission(ctx, "control.view");
  const db = getDb();
  const current = await findControl(db, ctx, controlId);
  requirePermission(ctx, "control.manage");
  refuseDesignationFields(raw);
  const input = parse(controlUpdateSchema, raw);
  const next = fieldsOf(input);
  const change = diff(current as unknown as Record<string, unknown>, next);
  if (!change.changed) return current;
  // A person is checked only when changed, so an owner who has since left does not block other edits.
  await assertPeople(
    db,
    ctx.organizationId,
    (["ownerId", "operatorId", "businessOwnerId"] as const).filter((k) => k in change.next).map((k) => [k, next[k]]),
  );
  return db.$transaction(async (tx) => {
    const updated = await tx.control.updateMany({
      where: { id: current.id, organizationId: ctx.organizationId, rowVersion: input.rowVersion },
      data: { ...next, updatedAt: new Date(), rowVersion: { increment: 1 } },
    });
    if (updated.count !== 1) throw stale();
    await recordAudit(tx, ctx, { action: "control.updated", recordType: "Control", recordId: current.id, recordLabel: current.controlCode, previousValues: change.previous, newValues: change.next });
    return tx.control.findUniqueOrThrow({ where: { id: current.id } });
  });
}

/**
 * Designates a control as a key control and as SOX relevant (or records that it is not, or clears
 * the designation to not recorded). Only `control.classify` holders may, with a rationale.
 */
export async function setControlDesignation(ctx: RequestContext, controlId: string, raw: unknown) {
  requirePermission(ctx, "control.view");
  const db = getDb();
  const current = await findControl(db, ctx, controlId);
  requirePermission(ctx, "control.classify");
  const input = parse(designationSchema, raw);
  const next = { keyControl: designationFromValue(input.keyControl), soxRelevant: designationFromValue(input.soxRelevant) };
  const change = diff({ keyControl: current.keyControl, soxRelevant: current.soxRelevant }, next);
  if (!change.changed) throw validation("The designations are already set to these values.", [{ path: "keyControl", message: "Nothing to change." }]);
  return db.$transaction(async (tx) => {
    const updated = await tx.control.updateMany({
      where: { id: current.id, organizationId: ctx.organizationId, rowVersion: input.rowVersion },
      data: { ...next, updatedAt: new Date(), rowVersion: { increment: 1 } },
    });
    if (updated.count !== 1) throw stale();
    await recordAudit(tx, ctx, {
      action: "control.designated",
      recordType: "Control",
      recordId: current.id,
      recordLabel: current.controlCode,
      previousValues: change.previous,
      newValues: change.next,
      rationale: input.rationale,
    });
    return tx.control.findUniqueOrThrow({ where: { id: current.id } });
  });
}

/**
 * Reassigns the owner of the selected controls, all or none, in one transaction. Each selection
 * names the row version the person saw; any stale one refuses the whole action. Each control
 * that changes gets its own audit event with the reason. Controls already owned by the new owner
 * are left unchanged.
 */
export async function reassignControlOwners(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "control.view");
  requirePermission(ctx, "control.manage");
  const input = parse(bulkReassignSchema, raw);
  const { selections, duplicate } = parseSelections(input.selected);
  const db = getDb();
  const ids = selections.map((s) => s.id);
  const [found, owner] = await Promise.all([
    db.control.findMany({ where: { organizationId: ctx.organizationId, id: { in: ids } }, select: { id: true, controlCode: true, ownerId: true } }),
    db.user.findFirst({ where: { id: input.ownerId, organizationId: ctx.organizationId, isActive: true }, select: { id: true, name: true } }),
  ]);
  const blocker = reassignmentBlocker({ selected: selections.length, found: found.length, duplicate, ownerActive: !!owner });
  if (blocker) throw validation(blocker, [{ path: owner ? "selected" : "ownerId", message: blocker }]);
  const byId = new Map(found.map((c) => [c.id, c]));
  return db.$transaction(async (tx) => {
    let changed = 0;
    for (const s of selections) {
      const control = byId.get(s.id);
      if (!control) throw stale();
      if (control.ownerId === input.ownerId) {
        const same = await tx.control.count({ where: { id: s.id, rowVersion: s.rowVersion } });
        if (same !== 1) throw stale();
        continue;
      }
      const updated = await tx.control.updateMany({
        where: { id: s.id, organizationId: ctx.organizationId, rowVersion: s.rowVersion },
        data: { ownerId: input.ownerId, updatedAt: new Date(), rowVersion: { increment: 1 } },
      });
      if (updated.count !== 1) throw stale();
      await recordAudit(tx, ctx, {
        action: "control.owner_reassigned",
        recordType: "Control",
        recordId: control.id,
        recordLabel: control.controlCode,
        previousValues: { ownerId: control.ownerId },
        newValues: { ownerId: input.ownerId, bulkCount: selections.length },
        rationale: input.reason,
      });
      changed += 1;
    }
    return { changed, unchanged: selections.length - changed };
  });
}

// ───────────────────────────── Applicability ─────────────────────────────

async function lockControl(tx: Tx, ctx: RequestContext, controlId: string): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "Control" WHERE "id" = ${controlId} AND "organizationId" = ${ctx.organizationId} FOR UPDATE`;
}

/** Records that a control applies to a business unit, legal entity, region or (visible, active) asset. */
export async function addControlApplicability(ctx: RequestContext, controlId: string, raw: unknown) {
  requirePermission(ctx, "control.view");
  const db = getDb();
  const control = await findControl(db, ctx, controlId);
  requirePermission(ctx, "control.manage");
  const input = parse(applicabilitySchema, raw);
  const org = { organizationId: ctx.organizationId, id: input.targetId };
  const choose = (what: string) => validation(`Choose ${what} from the list.`, [{ path: "targetId", message: `Choose ${what}.` }]);
  if (input.scopeType === "BUSINESS_UNIT" && (await db.businessUnit.count({ where: org })) !== 1) throw choose("a business unit");
  if (input.scopeType === "LEGAL_ENTITY" && (await db.legalEntity.count({ where: org })) !== 1) throw choose("a legal entity");
  if (input.scopeType === "REGION" && (await db.region.count({ where: org })) !== 1) throw choose("a region");
  if (input.scopeType === "ASSET") {
    const asset = await db.asset.findFirst({ where: org, select: { ...ASSET_ACCESS_SELECT, status: true } });
    if (!asset || !can(ctx, "inventory.view") || !canViewAsset(ctx, asset)) throw choose("an asset");
    if (asset.status === "RETIRED") throw validation("This asset is retired. Reactivate it before recording a control on it.", [{ path: "targetId", message: "Retired asset." }]);
  }
  const field = SCOPE_TARGET_FIELD[input.scopeType];
  return db.$transaction(async (tx) => {
    await lockControl(tx, ctx, control.id);
    const exists = await tx.controlApplicability.count({ where: { controlId: control.id, [field]: input.targetId } });
    if (exists > 0) throw conflict("This is already recorded as where the control applies.");
    const row = await tx.controlApplicability.create({
      data: { organizationId: ctx.organizationId, controlId: control.id, scopeType: input.scopeType, [field]: input.targetId, createdById: ctx.userId },
    });
    await recordAudit(tx, ctx, {
      action: "control.applicability_added",
      recordType: "Control",
      recordId: control.id,
      recordLabel: control.controlCode,
      newValues: { scopeType: input.scopeType, [field]: input.targetId },
    });
    return row;
  });
}

export async function removeControlApplicability(ctx: RequestContext, controlId: string, raw: unknown) {
  requirePermission(ctx, "control.view");
  const db = getDb();
  const control = await findControl(db, ctx, controlId);
  requirePermission(ctx, "control.manage");
  const input = parse(removeApplicabilitySchema, raw);
  return db.$transaction(async (tx) => {
    await lockControl(tx, ctx, control.id);
    const row = await tx.controlApplicability.findFirst({
      where: { id: input.applicabilityId, controlId: control.id, organizationId: ctx.organizationId },
      include: { asset: { select: ASSET_ACCESS_SELECT } },
    });
    if (!row || (row.asset && !(can(ctx, "inventory.view") && canViewAsset(ctx, row.asset)))) throw conflict("This applicability is not recorded. Reload the page.");
    await tx.controlApplicability.delete({ where: { id: row.id } });
    const field = SCOPE_TARGET_FIELD[row.scopeType];
    await recordAudit(tx, ctx, {
      action: "control.applicability_removed",
      recordType: "Control",
      recordId: control.id,
      recordLabel: control.controlCode,
      previousValues: { scopeType: row.scopeType, [field]: row[field] },
    });
    return { controlCode: control.controlCode };
  });
}

// ───────────────────────────── Compensation ─────────────────────────────

/** Records that another library control compensates for this one, and why it is relied on. */
export async function addControlCompensation(ctx: RequestContext, controlId: string, raw: unknown) {
  requirePermission(ctx, "control.view");
  const db = getDb();
  const control = await findControl(db, ctx, controlId);
  requirePermission(ctx, "control.manage");
  const input = parse(compensationSchema, raw);
  const compensating = await db.control.findFirst({
    where: { id: input.compensatingControlId, organizationId: ctx.organizationId },
    select: { id: true, controlCode: true, implementationStatus: true },
  });
  if (!compensating) throw validation("Choose a control from the library.", [{ path: "compensatingControlId", message: "Choose a control." }]);
  return db.$transaction(async (tx) => {
    await lockControl(tx, ctx, control.id);
    const [alreadyRecorded, reciprocal] = await Promise.all([
      tx.controlCompensation.count({ where: { controlId: control.id, compensatingControlId: compensating.id } }),
      tx.controlCompensation.count({ where: { controlId: compensating.id, compensatingControlId: control.id } }),
    ]);
    const blocker = compensationBlocker({
      controlId: control.id,
      compensatingControlId: compensating.id,
      alreadyRecorded: alreadyRecorded > 0,
      reciprocal: reciprocal > 0,
      compensatingRetired: compensating.implementationStatus === "RETIRED",
    });
    if (blocker) throw validation(blocker, [{ path: "compensatingControlId", message: blocker }]);
    const row = await tx.controlCompensation.create({
      data: { organizationId: ctx.organizationId, controlId: control.id, compensatingControlId: compensating.id, rationale: input.rationale, createdById: ctx.userId },
    });
    await recordAudit(tx, ctx, {
      action: "control.compensation_added",
      recordType: "Control",
      recordId: control.id,
      recordLabel: control.controlCode,
      newValues: { compensatingControl: compensating.controlCode },
      rationale: input.rationale,
    });
    return row;
  });
}

export async function removeControlCompensation(ctx: RequestContext, controlId: string, raw: unknown) {
  requirePermission(ctx, "control.view");
  const db = getDb();
  const control = await findControl(db, ctx, controlId);
  requirePermission(ctx, "control.manage");
  const input = parse(removeCompensationSchema, raw);
  return db.$transaction(async (tx) => {
    await lockControl(tx, ctx, control.id);
    const row = await tx.controlCompensation.findFirst({
      where: { id: input.compensationId, controlId: control.id, organizationId: ctx.organizationId },
      include: { compensatingControl: { select: { controlCode: true } } },
    });
    if (!row) throw conflict("This compensating control is not recorded. Reload the page.");
    await tx.controlCompensation.delete({ where: { id: row.id } });
    await recordAudit(tx, ctx, {
      action: "control.compensation_removed",
      recordType: "Control",
      recordId: control.id,
      recordLabel: control.controlCode,
      previousValues: { compensatingControl: row.compensatingControl.controlCode, rationale: row.rationale },
    });
    return { controlCode: control.controlCode };
  });
}

// ───────────────────────────── Evidence and record adapters ─────────────────────────────

const CONTROL_EVIDENCE_SELECT = { id: true, organizationId: true, controlCode: true, name: true } as const;
export type EvidenceControlRecord = { id: string; organizationId: string; controlCode: string; name: string };

/**
 * The control an evidence or record operation applies to. Controls carry no classification;
 * anyone who can read the controls library (`control.view`) sees every control in the
 * organization. A control in another organization, or a caller without the library, is not found.
 */
export async function findControlForEvidence(db: Db | Tx, ctx: RequestContext, where: { id: string } | { controlCode: string }): Promise<EvidenceControlRecord> {
  if (!can(ctx, "control.view")) throw notFound("Control");
  if ("controlCode" in where && !controlCodeSchema.safeParse(where.controlCode).success) throw notFound("Control");
  if ("id" in where && !ID_FORMAT.safeParse(where.id).success) throw notFound("Control");
  const control = await db.control.findFirst({ where: { organizationId: ctx.organizationId, ...where }, select: CONTROL_EVIDENCE_SELECT });
  if (!control) throw notFound("Control");
  return control;
}

/**
 * The controls of the caller's organization with these codes, for links a published template's
 * question mapping implies (G16 generated findings). Not a read on the caller's behalf: the
 * links are shown only to people who hold `control.view`.
 */
export async function controlsMappedByCode(db: Db | Tx, ctx: RequestContext, codes: readonly string[]): Promise<{ id: string; controlCode: string }[]> {
  const valid = codes.filter((c) => controlCodeSchema.safeParse(c).success);
  if (valid.length === 0) return [];
  return db.control.findMany({ where: { organizationId: ctx.organizationId, controlCode: { in: valid } }, select: { id: true, controlCode: true }, orderBy: { controlCode: "asc" } });
}

/** Locks the control row for the rest of the transaction, so concurrent evidence changes on it are serialized. */
export async function lockControlForEvidence(tx: Tx, ctx: RequestContext, controlId: string): Promise<EvidenceControlRecord> {
  await lockControl(tx, ctx, controlId);
  return findControlForEvidence(tx, ctx, { id: controlId });
}

const CONTROL_TESTING_SELECT = {
  id: true,
  organizationId: true,
  controlCode: true,
  name: true,
  ownerId: true,
  operatorId: true,
  implementationStatus: true,
  testingFrequency: true,
  compensatedBy: { select: { compensatingControl: { select: { controlCode: true, name: true } } }, orderBy: { createdAt: "asc" } },
} satisfies Prisma.ControlSelect;
export type TestingControlRecord = Prisma.ControlGetPayload<{ select: typeof CONTROL_TESTING_SELECT }>;

/** A control with what control testing needs (operator, owner, compensating controls), for the control testing domain. Not found unless the caller holds `control.view`. */
export async function findControlForTesting(db: Db | Tx, ctx: RequestContext, where: { id: string } | { controlCode: string }): Promise<TestingControlRecord> {
  const found = await findControlForEvidence(db, ctx, where);
  return db.control.findUniqueOrThrow({ where: { id: found.id }, select: CONTROL_TESTING_SELECT });
}

/** Locks the control row for the rest of the transaction and re-reads it, so its operator cannot change under a review. */
export async function lockControlForTesting(tx: Tx, ctx: RequestContext, controlId: string): Promise<TestingControlRecord> {
  await lockControl(tx, ctx, controlId);
  return findControlForTesting(tx, ctx, { id: controlId });
}

// ───────────────────────────── Detail ─────────────────────────────

const CONTROL_DETAIL_INCLUDE = {
  owner: PERSON,
  operator: PERSON,
  businessOwner: PERSON,
  createdBy: { select: { id: true, name: true } },
  risks: { include: { risk: { select: { ...RISK_ACCESS_SELECT, id: true, riskNumber: true, title: true } } }, orderBy: { createdAt: "asc" } },
  exceptions: { include: { exception: { select: { ...EXCEPTION_ACCESS_SELECT, id: true, exceptionNumber: true, title: true, status: true } } } },
  policies: {
    include: { policyDocument: { select: { ...POLICY_ACCESS_SELECT, id: true, policyNumber: true, title: true, documentType: true } } },
    orderBy: { createdAt: "asc" },
  },
  applicability: {
    include: {
      businessUnit: { select: { id: true, name: true } },
      legalEntity: { select: { id: true, name: true } },
      region: { select: { id: true, name: true } },
      asset: { select: { ...ASSET_ACCESS_SELECT, id: true, assetNumber: true, name: true, status: true } },
      createdBy: { select: { name: true } },
    },
    orderBy: { createdAt: "asc" },
  },
  compensatedBy: {
    include: { compensatingControl: { select: { id: true, controlCode: true, name: true, implementationStatus: true } }, createdBy: { select: { name: true } } },
    orderBy: { createdAt: "asc" },
  },
  compensates: {
    include: { control: { select: { id: true, controlCode: true, name: true, implementationStatus: true } }, createdBy: { select: { name: true } } },
    orderBy: { createdAt: "asc" },
  },
} satisfies Prisma.ControlInclude;

/**
 * One control with everything that relates to it: risks, exceptions, policies, where it applies
 * and compensating controls. Only the risks, exceptions, policies and assets the caller can see are
 * listed; the others are counted, never described.
 */
export async function getControlDetail(ctx: RequestContext, controlCode: string) {
  const db = getDb();
  const found = await findControlForEvidence(db, ctx, { controlCode });
  const control = await db.control.findFirstOrThrow({ where: { id: found.id }, include: CONTROL_DETAIL_INCLUDE });
  const { risks: allRisks, exceptions: allExceptions, policies: allPolicies, applicability: allScopes, compensatedBy, compensates, ...rest } = control;

  const risks = allRisks.filter((r) => canViewRisk(ctx, r.risk)).map((r) => r.risk);
  const exceptions = allExceptions.filter((e) => canViewException(ctx, e.exception)).map((e) => ({ ...e.exception, controlStatus: e.status }));
  const policies = allPolicies.filter((p) => canViewPolicy(ctx, p.policyDocument)).map((p) => ({ ...p.policyDocument, linkedAt: p.createdAt }));
  const assetVisible = (a: Parameters<typeof canViewAsset>[1]) => can(ctx, "inventory.view") && canViewAsset(ctx, a);
  const scopes = allScopes.filter((s) => !s.asset || assetVisible(s.asset));

  return {
    control: rest,
    risks: { rows: risks, hidden: allRisks.length - risks.length },
    exceptions: { rows: exceptions, hidden: allExceptions.length - exceptions.length },
    policies: { rows: policies, hidden: allPolicies.length - policies.length },
    applicability: { rows: scopes, hidden: allScopes.length - scopes.length },
    compensatedBy,
    compensates,
    can: { manage: can(ctx, "control.manage"), classify: can(ctx, "control.classify") },
  };
}

export type ControlDetail = Awaited<ReturnType<typeof getControlDetail>>;

export async function listControlActivity(ctx: RequestContext, controlId: string, take = 200) {
  const db = getDb();
  await findControlForEvidence(db, ctx, { id: controlId });
  return db.auditEvent.findMany({
    where: { organizationId: ctx.organizationId, recordType: "Control", recordId: controlId },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    take,
  });
}

/** Controls the caller may link library evidence to: all of them, for someone who maintains the controls library. */
export async function listControlsForEvidence(ctx: RequestContext, limit = 300) {
  if (!can(ctx, "control.view") || !can(ctx, "control.manage")) return [];
  return getDb().control.findMany({ where: { organizationId: ctx.organizationId }, select: { id: true, controlCode: true, name: true }, orderBy: { controlCode: "asc" }, take: limit });
}

/** The other controls of the library, for choosing a compensating control. */
export async function listCompensationCandidates(ctx: RequestContext, controlId: string, limit = 500) {
  if (!can(ctx, "control.view") || !can(ctx, "control.manage")) return [];
  return getDb().control.findMany({
    where: { organizationId: ctx.organizationId, id: { not: controlId }, implementationStatus: { not: "RETIRED" } },
    select: { id: true, controlCode: true, name: true },
    orderBy: { controlCode: "asc" },
    take: limit,
  });
}
