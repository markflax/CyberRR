import { z } from "zod";
import { recordAudit } from "@/server/audit/audit";
import { can, canViewException, canViewRisk, EXCEPTION_ACCESS_SELECT, requirePermission, RISK_ACCESS_SELECT, type RequestContext } from "@/server/authz/authorize";
import { getDb, type Db, type Tx } from "@/server/db";
import { notFound, validation } from "@/server/errors";
import { controlInputSchema } from "@/server/domains/assessment/schemas";
import { allocateIdentifier } from "@/server/domains/ids";
import { parse } from "@/server/validation";

/**
 * Controls library, Phase 1 subset: a catalogue that assessments draw from.
 * Effectiveness is not stored on the control. It is asserted per assessment, with evidence,
 * because a deployed control is not assumed to be an effective one.
 */
export async function listControls(ctx: RequestContext) {
  requirePermission(ctx, "risk.view");
  return getDb().control.findMany({
    where: { organizationId: ctx.organizationId },
    orderBy: { controlCode: "asc" },
    include: { owner: { select: { name: true } }, _count: { select: { risks: true } } },
  });
}

export async function createControl(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "control.manage");
  const input = parse(controlInputSchema, raw);
  const db = getDb();
  if (input.ownerId) {
    const owner = await db.user.count({ where: { id: input.ownerId, organizationId: ctx.organizationId, isActive: true } });
    if (owner !== 1) throw validation("Some fields need attention.", [{ path: "ownerId", message: "Select an active user." }]);
  }
  return db.$transaction(async (tx) => {
    const controlCode = await allocateIdentifier(tx, ctx.organizationId, "CONTROL");
    const control = await tx.control.create({
      data: {
        organizationId: ctx.organizationId,
        controlCode,
        name: input.name,
        description: input.description,
        objective: input.objective,
        nature: input.nature,
        automation: input.automation,
        implementationStatus: input.implementationStatus,
        ownerId: input.ownerId,
      },
    });
    await recordAudit(tx, ctx, {
      action: "control.created",
      recordType: "Control",
      recordId: control.id,
      recordLabel: controlCode,
      newValues: { name: control.name, nature: control.nature, automation: control.automation, ownerId: control.ownerId },
    });
    return control;
  });
}

export const controlCodeSchema = z.string().regex(/^CTL-\d{4}-\d{4,}$/);

const CONTROL_EVIDENCE_SELECT = { id: true, organizationId: true, controlCode: true, name: true } as const;
export type EvidenceControlRecord = { id: string; organizationId: string; controlCode: string; name: string };

/**
 * The control an evidence operation applies to. Controls carry no classification; anyone who can
 * read the controls library (`risk.view`) sees every control in the organization. A control in
 * another organization, or a caller without the library, is not found.
 */
export async function findControlForEvidence(db: Db | Tx, ctx: RequestContext, where: { id: string } | { controlCode: string }): Promise<EvidenceControlRecord> {
  if (!can(ctx, "risk.view")) throw notFound("Control");
  if ("controlCode" in where && !controlCodeSchema.safeParse(where.controlCode).success) throw notFound("Control");
  if ("id" in where && (typeof where.id !== "string" || where.id.length === 0 || where.id.length > 64)) throw notFound("Control");
  const control = await db.control.findFirst({ where: { organizationId: ctx.organizationId, ...where }, select: CONTROL_EVIDENCE_SELECT });
  if (!control) throw notFound("Control");
  return control;
}

/** Locks the control row for the rest of the transaction, so concurrent evidence changes on it are serialized. */
export async function lockControlForEvidence(tx: Tx, ctx: RequestContext, controlId: string): Promise<EvidenceControlRecord> {
  await tx.$queryRaw`SELECT "id" FROM "Control" WHERE "id" = ${controlId} AND "organizationId" = ${ctx.organizationId} FOR UPDATE`;
  return findControlForEvidence(tx, ctx, { id: controlId });
}

/**
 * One control with the risks and exceptions that rely on it. Only the risks and exceptions the
 * caller can see are listed; the others are counted, never described.
 */
export async function getControlDetail(ctx: RequestContext, controlCode: string) {
  const db = getDb();
  const found = await findControlForEvidence(db, ctx, { controlCode });
  const control = await db.control.findFirstOrThrow({
    where: { id: found.id },
    include: {
      owner: { select: { id: true, name: true, title: true } },
      risks: { include: { risk: { select: { ...RISK_ACCESS_SELECT, id: true, riskNumber: true, title: true } } }, orderBy: { createdAt: "asc" } },
      exceptions: { include: { exception: { select: { ...EXCEPTION_ACCESS_SELECT, id: true, exceptionNumber: true, title: true, status: true } } } },
    },
  });
  const risks = control.risks.filter((r) => canViewRisk(ctx, r.risk)).map((r) => r.risk);
  const exceptions = control.exceptions.filter((e) => canViewException(ctx, e.exception)).map((e) => ({ ...e.exception, controlStatus: e.status }));
  const { risks: allRisks, exceptions: allExceptions, ...rest } = control;
  return {
    control: rest,
    risks: { rows: risks, hidden: allRisks.length - risks.length },
    exceptions: { rows: exceptions, hidden: allExceptions.length - exceptions.length },
    can: { manage: can(ctx, "control.manage") },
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

/** Controls matching a free-text query on code or name, for record search. */
export async function searchControls(ctx: RequestContext, q: string, limit: number) {
  if (!can(ctx, "risk.view")) return [];
  return getDb().control.findMany({
    where: {
      organizationId: ctx.organizationId,
      OR: [{ controlCode: { contains: q, mode: "insensitive" } }, { name: { contains: q, mode: "insensitive" } }],
    },
    select: { id: true, controlCode: true, name: true },
    orderBy: { controlCode: "asc" },
    take: limit,
  });
}

/** Controls the caller may link library evidence to: all of them, for someone who maintains the controls library. */
export async function listControlsForEvidence(ctx: RequestContext, limit = 300) {
  if (!can(ctx, "risk.view") || !can(ctx, "control.manage")) return [];
  return getDb().control.findMany({ where: { organizationId: ctx.organizationId }, select: { id: true, controlCode: true, name: true }, orderBy: { controlCode: "asc" }, take: limit });
}
