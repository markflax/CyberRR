import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import type { FindingStatus } from "@/generated/prisma/enums";
import { diff, recordAudit } from "@/server/audit/audit";
import {
  can,
  canViewException,
  canViewFinding,
  canViewRemediation,
  EXCEPTION_ACCESS_SELECT,
  FINDING_ACCESS_SELECT,
  remediationVisibilityWhere,
  requirePermission,
  type RequestContext,
} from "@/server/authz/authorize";
import { getDb, type Db, type Tx } from "@/server/db";
import { conflict, forbidden, notFound, validation, workflow } from "@/server/errors";
import { findExceptionForEvidence, lockExceptionForEvidence } from "@/server/domains/exception/service";
import { TERMINAL } from "@/server/domains/exception/lifecycle";
import { statusAfterActionAdded } from "@/server/domains/finding/rules";
import { remediationFilterSchema, remediationListQuerySchema, type RemediationFilters } from "@/server/domains/finding/schemas";
import { findVisibleFinding, lockVisibleFinding } from "@/server/domains/finding/service";
import { allocateIdentifier } from "@/server/domains/ids";
import { isoDay, parse, toDate, todayUtc } from "@/server/validation";
import {
  dependencyBlocker,
  dueDateChangeBlocker,
  initialDueDateBlocker,
  nextRemediationStatus,
  remediationActionBlocker,
  SETTLED_REMEDIATION,
  type RemediationActionFacts,
  type RemediationProgressAction,
} from "./rules";
import { actionNumberSchema, dependencySchema, remediationInputSchema, remediationProgressSchema, remediationUpdateSchema, removeDependencySchema } from "./schemas";

/**
 * Remediation actions (G11, plan section 5.5). One model for the remediation of findings and the
 * remediation plans of exceptions; risk treatments keep their own model (ADR-032).
 *
 * - An action is visible with its parent finding or exception, and always to its owner. One the
 *   caller cannot see is reported as not found.
 * - `remediation.manage` adds actions, edits them, changes due dates, cancels and manages
 *   dependencies. The owner reports progress and completion. `remediation.validate` validates or
 *   rejects completion, never for work the same person owns or reported (service and check
 *   constraint). The owner cannot move their own deadline or cancel their own action.
 * - The original due date never changes (trigger); every change of the current due date is a
 *   recorded change with a reason. Every mutation is audited in its transaction and carries
 *   `rowVersion`; a stale one is refused.
 * - Cost and risk reduction are estimates and feed no score. Validating an action never changes a
 *   risk rating; only a new approved assessment does.
 */

const ID_FORMAT = z.string().min(1).max(64);
const stale = () => conflict("This remediation action was changed by someone else. Reload the page and try again.");

const AUDIT_ACTION: Record<RemediationProgressAction, string> = {
  START: "remediation.started",
  COMPLETE: "remediation.completion_reported",
  VALIDATE: "remediation.validated",
  REJECT_COMPLETION: "remediation.completion_rejected",
  CANCEL: "remediation.cancelled",
  CHANGE_DUE_DATE: "remediation.due_date_changed",
};

const PARENT_SELECT = {
  finding: { select: { ...FINDING_ACCESS_SELECT, id: true, findingNumber: true, title: true, status: true } },
  exception: { select: { ...EXCEPTION_ACCESS_SELECT, id: true, exceptionNumber: true, title: true, status: true } },
  auditRequest: { select: { id: true, requestNumber: true, title: true, organizationId: true } },
} as const;

type WithParent = Prisma.RemediationActionGetPayload<{ include: typeof PARENT_SELECT }>;

export function parentVisible(
  ctx: RequestContext,
  action: { finding?: WithParent["finding"]; exception?: WithParent["exception"]; auditRequest?: WithParent["auditRequest"] },
): boolean {
  if (action.finding) return canViewFinding(ctx, action.finding);
  if (action.exception) return canViewException(ctx, action.exception);
  if (action.auditRequest) return can(ctx, "audit.engagement.view");
  return false;
}

export type ParentRef = { kind: "finding"; number: string; title: string } | { kind: "exception"; number: string; title: string };

export function parentRef(action: Pick<WithParent, "finding" | "exception">): ParentRef | null {
  if (action.finding) return { kind: "finding", number: action.finding.findingNumber, title: action.finding.title };
  if (action.exception) return { kind: "exception", number: action.exception.exceptionNumber, title: action.exception.title };
  return null;
}

/** Facts for the pure rules. Shared by the service and by pages deciding which actions to offer. */
export function remediationFacts(
  ctx: RequestContext,
  action: Pick<WithParent, "status" | "ownerId" | "completedById" | "finding" | "exception">,
  unsettledPrerequisites: readonly string[],
): RemediationActionFacts {
  const visible = parentVisible(ctx, action);
  return {
    status: action.status,
    parentLocked: action.finding?.status === "CLOSED",
    isOwner: action.ownerId === ctx.userId,
    isCompleter: action.completedById === ctx.userId,
    canManage: visible && can(ctx, "remediation.manage"),
    canValidate: visible && can(ctx, "remediation.validate"),
    unsettledPrerequisites,
  };
}

const unsettled = (deps: readonly { dependsOn: { actionNumber: string; status: WithParent["status"] } }[]) =>
  deps.filter((d) => !SETTLED_REMEDIATION.includes(d.dependsOn.status)).map((d) => d.dependsOn.actionNumber);

async function loadAction(db: Db | Tx, ctx: RequestContext, where: { id: string } | { actionNumber: string }) {
  if ("id" in where && !ID_FORMAT.safeParse(where.id).success) throw notFound("Remediation action");
  if ("actionNumber" in where && !actionNumberSchema.safeParse(where.actionNumber).success) throw notFound("Remediation action");
  const action = await db.remediationAction.findFirst({
    where: { organizationId: ctx.organizationId, ...where },
    include: { ...PARENT_SELECT, dependsOn: { include: { dependsOn: { select: { id: true, actionNumber: true, status: true } } } } },
  });
  if (!action || !canViewRemediation(ctx, action, parentVisible(ctx, action))) throw notFound("Remediation action");
  return action;
}

async function lockAction(tx: Tx, ctx: RequestContext, actionId: string) {
  if (!ID_FORMAT.safeParse(actionId).success) throw notFound("Remediation action");
  await tx.$queryRaw`SELECT "id" FROM "RemediationAction" WHERE "id" = ${actionId} AND "organizationId" = ${ctx.organizationId} FOR UPDATE`;
  return loadAction(tx, ctx, { id: actionId });
}

async function assertOwner(db: Db | Tx, ctx: RequestContext, ownerId: string): Promise<void> {
  if ((await db.user.count({ where: { organizationId: ctx.organizationId, id: ownerId, isActive: true } })) !== 1) {
    throw validation("Some fields need attention.", [{ path: "ownerId", message: "Choose an active person in this organization." }]);
  }
}

const estimate = (n: number | undefined) => (n === undefined ? null : n.toFixed(2));

// ───────────────────────────── Create and edit ─────────────────────────────

export type RemediationParent = { findingId: string } | { exceptionId: string };

type ParentAudit = { recordType: "Finding" | "Exception"; recordId: string; recordLabel: string };

/** Moves a finding to In Remediation when an action is added to it, audited. Refuses a closed finding. */
async function advanceFinding(tx: Tx, ctx: RequestContext, finding: { id: string; findingNumber: string; status: FindingStatus }) {
  const next = statusAfterActionAdded(finding.status);
  if ("blocker" in next) throw workflow(next.blocker);
  if (next.status === finding.status) return;
  await tx.finding.update({ where: { id: finding.id }, data: { status: next.status, rowVersion: { increment: 1 } } });
  await recordAudit(tx, ctx, {
    action: "finding.status_changed",
    recordType: "Finding",
    recordId: finding.id,
    recordLabel: finding.findingNumber,
    previousValues: { status: finding.status },
    newValues: { status: next.status, cause: "remediation action added" },
  });
}

async function insertAction(
  tx: Tx,
  ctx: RequestContext,
  link: { findingId: string } | { exceptionId: string },
  parentAudit: ParentAudit,
  fields: { title: string; description: string | null; ownerId: string; dueDate: Date; estimatedCost: string | null; estimatedRiskReduction: string | null },
  now: Date,
) {
  const actionNumber = await allocateIdentifier(tx, ctx.organizationId, "REMEDIATION", now);
  const action = await tx.remediationAction.create({
    data: {
      organizationId: ctx.organizationId,
      actionNumber,
      ...link,
      title: fields.title,
      description: fields.description,
      ownerId: fields.ownerId,
      originalDueDate: fields.dueDate,
      currentDueDate: fields.dueDate,
      estimatedCost: fields.estimatedCost,
      estimatedRiskReduction: fields.estimatedRiskReduction,
      createdById: ctx.userId,
    },
  });
  const values = {
    title: action.title,
    ownerId: action.ownerId,
    originalDueDate: isoDay(fields.dueDate),
    parent: parentAudit.recordLabel,
    ...(fields.estimatedCost !== null ? { estimatedCost: fields.estimatedCost } : {}),
    ...(fields.estimatedRiskReduction ? { estimatedRiskReduction: fields.estimatedRiskReduction } : {}),
  };
  await recordAudit(tx, ctx, { action: "remediation.created", recordType: "RemediationAction", recordId: action.id, recordLabel: actionNumber, newValues: values });
  await recordAudit(tx, ctx, { action: `${parentAudit.recordType === "Finding" ? "finding" : "exception"}.remediation_added`, ...parentAudit, newValues: { actionId: action.id, actionNumber } });
  return action;
}

export async function createRemediationAction(ctx: RequestContext, parent: RemediationParent, raw: unknown, now: Date = new Date()) {
  const db = getDb();
  if ("findingId" in parent) await findVisibleFinding(db, ctx, { id: parent.findingId });
  else await findExceptionForEvidence(db, ctx, { id: parent.exceptionId });
  requirePermission(ctx, "remediation.manage");
  const input = parse(remediationInputSchema, raw);
  const dueDate = toDate(input.dueDate);
  const dueIssue = initialDueDateBlocker(dueDate, todayUtc(now));
  if (dueIssue) throw validation("Some fields need attention.", [{ path: "dueDate", message: dueIssue }]);
  await assertOwner(db, ctx, input.ownerId);

  return db.$transaction(async (tx) => {
    let parentAudit: ParentAudit;
    let link: { findingId: string } | { exceptionId: string };
    if ("findingId" in parent) {
      const finding = await lockVisibleFinding(tx, ctx, parent.findingId);
      await advanceFinding(tx, ctx, finding);
      parentAudit = { recordType: "Finding", recordId: finding.id, recordLabel: finding.findingNumber };
      link = { findingId: finding.id };
    } else {
      const ex = await lockExceptionForEvidence(tx, ctx, parent.exceptionId);
      const status = (await tx.exception.findUniqueOrThrow({ where: { id: ex.id }, select: { status: true } })).status;
      if (TERMINAL.includes(status)) throw workflow("Remediation actions cannot be added to a closed, rejected, revoked or withdrawn exception.");
      parentAudit = { recordType: "Exception", recordId: ex.id, recordLabel: ex.exceptionNumber };
      link = { exceptionId: ex.id };
    }
    return insertAction(
      tx,
      ctx,
      link,
      parentAudit,
      {
        title: input.title,
        description: input.description ?? null,
        ownerId: input.ownerId,
        dueDate,
        estimatedCost: estimate(input.estimatedCost),
        estimatedRiskReduction: input.estimatedRiskReduction ?? null,
      },
      now,
    );
  });
}

/**
 * The remediation action of a new control deficiency (G12), inside the reviewer's transaction and
 * under `control.reviewTest`: the reviewer names the owner and due date when concluding the test.
 * Same rules and audit as an action added by hand.
 */
export async function addDeficiencyRemediation(
  tx: Tx,
  ctx: RequestContext,
  finding: { id: string; findingNumber: string; status: FindingStatus },
  action: { title: string; description: string; ownerId: string; dueDate: Date },
  now: Date,
) {
  const dueIssue = initialDueDateBlocker(action.dueDate, todayUtc(now));
  if (dueIssue) throw validation("Some fields need attention.", [{ path: "remediationDueDate", message: dueIssue }]);
  await assertOwner(tx, ctx, action.ownerId);
  await advanceFinding(tx, ctx, finding);
  return insertAction(
    tx,
    ctx,
    { findingId: finding.id },
    { recordType: "Finding", recordId: finding.id, recordLabel: finding.findingNumber },
    { title: action.title, description: action.description, ownerId: action.ownerId, dueDate: action.dueDate, estimatedCost: null, estimatedRiskReduction: null },
    now,
  );
}

export async function updateRemediationAction(ctx: RequestContext, actionId: string, raw: unknown) {
  const db = getDb();
  const current = await loadAction(db, ctx, { id: actionId });
  if (!parentVisible(ctx, current) || !can(ctx, "remediation.manage")) throw forbidden("Editing a remediation action requires remediation management authority.");
  if (current.finding?.status === "CLOSED") throw workflow("The finding is closed; reopen it before changing its remediation actions.");
  if (current.status !== "PLANNED" && current.status !== "IN_PROGRESS") throw workflow("Only planned or in-progress actions can be edited.");
  const input = parse(remediationUpdateSchema, raw);
  const next = {
    title: input.title,
    description: input.description ?? null,
    ownerId: input.ownerId,
    estimatedCost: estimate(input.estimatedCost),
    estimatedRiskReduction: input.estimatedRiskReduction ?? null,
  };
  const change = diff({ ...current, estimatedCost: current.estimatedCost === null ? null : current.estimatedCost.toFixed(2) } as unknown as Record<string, unknown>, next);
  if (!change.changed) return current;
  if ("ownerId" in change.next) await assertOwner(db, ctx, input.ownerId);
  return db.$transaction(async (tx) => {
    const updated = await tx.remediationAction.updateMany({
      where: { id: current.id, organizationId: ctx.organizationId, rowVersion: input.rowVersion },
      data: { ...next, rowVersion: { increment: 1 } },
    });
    if (updated.count !== 1) throw stale();
    await recordAudit(tx, ctx, { action: "remediation.updated", recordType: "RemediationAction", recordId: current.id, recordLabel: current.actionNumber, previousValues: change.previous, newValues: change.next });
    return tx.remediationAction.findUniqueOrThrow({ where: { id: current.id } });
  });
}

// ───────────────────────────── Progress ─────────────────────────────

/**
 * Applies one progress action. Every action is audited. Validating or cancelling never closes the
 * finding: a person closes it once every action is settled.
 */
export async function progressRemediation(ctx: RequestContext, actionId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(remediationProgressSchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    const action = await lockAction(tx, ctx, actionId);
    const blocker = remediationActionBlocker(input.action, remediationFacts(ctx, action, unsettled(action.dependsOn)));
    if (blocker) {
      const stateProblem = action.finding?.status === "CLOSED" || blocker.startsWith("This action is not available") || blocker.startsWith("This action depends on");
      throw stateProblem ? workflow(blocker) : forbidden(blocker);
    }
    if (action.rowVersion !== input.rowVersion) throw stale();

    let newDueDate: Date | null = null;
    if (input.action === "CHANGE_DUE_DATE") {
      newDueDate = toDate(input.newDueDate);
      const issue = dueDateChangeBlocker(newDueDate, action.currentDueDate, todayUtc(now));
      if (issue) throw validation("Some fields need attention.", [{ path: "newDueDate", message: issue }]);
      await tx.remediationDueDateChange.create({
        data: { organizationId: ctx.organizationId, actionId: action.id, previousDueDate: action.currentDueDate, newDueDate, reason: input.rationale, changedById: ctx.userId },
      });
    }

    const status = nextRemediationStatus(input.action, action.status);
    const data: Prisma.RemediationActionUpdateManyMutationInput = {
      status,
      rowVersion: { increment: 1 },
      ...(input.action === "START" ? { startedAt: now } : {}),
      ...(input.action === "COMPLETE"
        ? { startedAt: action.startedAt ?? now, completedAt: now, completedById: ctx.userId, completionSummary: input.summary, completionEvidence: input.evidence }
        : {}),
      ...(input.action === "VALIDATE" ? { validatedAt: now, validatedById: ctx.userId, validationNotes: input.rationale } : {}),
      // A rejected completion claim is withdrawn; the claim and the rejection stay in audit history.
      ...(input.action === "REJECT_COMPLETION" ? { completedAt: null, completedById: null, completionSummary: null, completionEvidence: null } : {}),
      ...(input.action === "CANCEL" ? { cancellationReason: input.rationale } : {}),
      ...(newDueDate ? { currentDueDate: newDueDate } : {}),
    };
    const updated = await tx.remediationAction.updateMany({ where: { id: action.id, organizationId: ctx.organizationId, rowVersion: input.rowVersion }, data });
    if (updated.count !== 1) throw stale();

    await recordAudit(tx, ctx, {
      action: AUDIT_ACTION[input.action],
      recordType: "RemediationAction",
      recordId: action.id,
      recordLabel: action.actionNumber,
      previousValues: {
        status: action.status,
        ...(newDueDate ? { currentDueDate: action.currentDueDate } : {}),
        ...(input.action === "REJECT_COMPLETION" ? { completedById: action.completedById, completionSummary: action.completionSummary, completionEvidence: action.completionEvidence } : {}),
      },
      newValues: {
        status,
        ...(newDueDate ? { currentDueDate: newDueDate, originalDueDate: action.originalDueDate } : {}),
        ...(input.action === "COMPLETE" ? { completionSummary: input.summary, completionEvidence: input.evidence } : {}),
      },
      rationale: "rationale" in input ? input.rationale : null,
    });
    return { actionNumber: action.actionNumber, status };
  });
}

// ───────────────────────────── Dependencies ─────────────────────────────

/**
 * Adds "this action depends on that one". Both must be visible to the caller. An organization lock
 * serializes dependency changes, so two concurrent additions cannot form a cycle between them; the
 * database trigger checks again.
 */
export async function addRemediationDependency(ctx: RequestContext, actionId: string, raw: unknown) {
  const input = parse(dependencySchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`remediation-dependency:${ctx.organizationId}`}))`;
    const action = await lockAction(tx, ctx, actionId);
    if (!parentVisible(ctx, action) || !can(ctx, "remediation.manage")) throw forbidden("Managing dependencies requires remediation management authority.");
    if (action.finding?.status === "CLOSED") throw workflow("The finding is closed; reopen it before changing its remediation actions.");
    const prerequisite = await loadAction(tx, ctx, { actionNumber: input.dependsOn });
    const edges = await tx.remediationDependency.findMany({ where: { organizationId: ctx.organizationId }, select: { actionId: true, dependsOnId: true } });
    const blocker = dependencyBlocker(edges, action, prerequisite);
    if (blocker) throw validation(blocker, [{ path: "dependsOn", message: blocker }]);
    const dependency = await tx.remediationDependency.create({
      data: { organizationId: ctx.organizationId, actionId: action.id, dependsOnId: prerequisite.id, createdById: ctx.userId },
    });
    await tx.remediationAction.update({ where: { id: action.id }, data: { rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, {
      action: "remediation.dependency_added",
      recordType: "RemediationAction",
      recordId: action.id,
      recordLabel: action.actionNumber,
      newValues: { dependencyId: dependency.id, dependsOnId: prerequisite.id, dependsOn: prerequisite.actionNumber },
    });
    return { actionNumber: action.actionNumber };
  });
}

export async function removeRemediationDependency(ctx: RequestContext, actionId: string, raw: unknown) {
  const input = parse(removeDependencySchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`remediation-dependency:${ctx.organizationId}`}))`;
    const action = await lockAction(tx, ctx, actionId);
    if (!parentVisible(ctx, action) || !can(ctx, "remediation.manage")) throw forbidden("Managing dependencies requires remediation management authority.");
    const dependency = action.dependsOn.find((d) => d.id === input.dependencyId);
    if (!dependency) throw notFound("Dependency");
    await tx.remediationDependency.delete({ where: { id: dependency.id } });
    await tx.remediationAction.update({ where: { id: action.id }, data: { rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, {
      action: "remediation.dependency_removed",
      recordType: "RemediationAction",
      recordId: action.id,
      recordLabel: action.actionNumber,
      previousValues: { dependencyId: dependency.id, dependsOnId: dependency.dependsOnId, dependsOn: dependency.dependsOn.actionNumber },
    });
    return { actionNumber: action.actionNumber };
  });
}

// ───────────────────────────── Reads ─────────────────────────────

const LIST_SELECT = {
  id: true,
  organizationId: true,
  actionNumber: true,
  title: true,
  status: true,
  ownerId: true,
  completedById: true,
  originalDueDate: true,
  currentDueDate: true,
  estimatedCost: true,
  rowVersion: true,
  owner: { select: { id: true, name: true } },
  ...PARENT_SELECT,
} satisfies Prisma.RemediationActionSelect;

export type RemediationListRow = Prisma.RemediationActionGetPayload<{ select: typeof LIST_SELECT }>;

export function remediationFilterWhere(ctx: RequestContext, f: RemediationFilters, today: Date = todayUtc()): Prisma.RemediationActionWhereInput {
  const and: Prisma.RemediationActionWhereInput[] = [];
  if (f.q) {
    and.push({
      OR: [
        { actionNumber: { contains: f.q, mode: "insensitive" } },
        { title: { contains: f.q, mode: "insensitive" } },
        { description: { contains: f.q, mode: "insensitive" } },
      ],
    });
  }
  if (f.status) and.push({ status: f.status });
  if (f.unfinished) and.push({ status: { in: ["PLANNED", "IN_PROGRESS", "COMPLETED_SELF_REPORTED"] } });
  if (f.parent === "FINDING") and.push({ findingId: { not: null } });
  if (f.parent === "EXCEPTION") and.push({ exceptionId: { not: null } });
  if (f.ownerId) and.push({ ownerId: f.ownerId });
  if (f.mine) and.push({ ownerId: ctx.userId });
  if (f.overdue) and.push({ status: { in: ["PLANNED", "IN_PROGRESS"] }, currentDueDate: { lt: today } });
  if (f.awaitingValidation) and.push({ status: "COMPLETED_SELF_REPORTED" });
  return { AND: and };
}

export function remediationScopeWhere(ctx: RequestContext, filters: RemediationFilters): Prisma.RemediationActionWhereInput {
  return { AND: [remediationVisibilityWhere(ctx), remediationFilterWhere(ctx, filters)] };
}

function orderBy(sort: string, dir: "asc" | "desc"): Prisma.RemediationActionOrderByWithRelationInput[] {
  const primary = { [sort]: dir } as Prisma.RemediationActionOrderByWithRelationInput;
  return sort === "actionNumber" ? [primary] : [primary, { actionNumber: "asc" }];
}

export async function listRemediation(ctx: RequestContext, rawQuery: unknown = {}) {
  requirePermission(ctx, "finding.view");
  const query = parse(remediationListQuerySchema, rawQuery);
  const where = remediationScopeWhere(ctx, query);
  const db = getDb();
  const [total, rows] = await Promise.all([
    db.remediationAction.count({ where }),
    db.remediationAction.findMany({ where, select: LIST_SELECT, orderBy: orderBy(query.sort, query.dir), skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
  ]);
  return { rows, total, page: query.page, pageSize: query.pageSize, sort: query.sort, dir: query.dir };
}

/** All matching rows for export, capped, through the same filter as the register. Audited. */
export async function exportRemediation(ctx: RequestContext, rawFilters: unknown, limit = 10_000) {
  requirePermission(ctx, "finding.view");
  requirePermission(ctx, "finding.export");
  const filters = parse(remediationFilterSchema, rawFilters);
  const db = getDb();
  const rows = await db.remediationAction.findMany({
    where: remediationScopeWhere(ctx, filters),
    select: { ...LIST_SELECT, estimatedRiskReduction: true, completedAt: true, validatedAt: true },
    orderBy: { actionNumber: "asc" },
    take: limit,
  });
  await db.$transaction((tx) =>
    recordAudit(tx, ctx, { action: "remediation.exported", recordType: "RemediationRegister", recordId: ctx.organizationId, newValues: { format: "csv", rowCount: rows.length, filters } }),
  );
  return rows;
}

const DETAIL_INCLUDE = {
  ...PARENT_SELECT,
  owner: { select: { id: true, name: true, title: true } },
  createdBy: { select: { id: true, name: true } },
  completedBy: { select: { id: true, name: true } },
  validatedBy: { select: { id: true, name: true } },
  dueDateChanges: { include: { changedBy: { select: { name: true } } }, orderBy: { changedAt: "asc" } },
  dependsOn: { include: { dependsOn: { select: { id: true, organizationId: true, actionNumber: true, title: true, status: true, ownerId: true, ...PARENT_SELECT } } }, orderBy: { createdAt: "asc" } },
  requiredBy: { include: { action: { select: { id: true, organizationId: true, actionNumber: true, title: true, status: true, ownerId: true, ...PARENT_SELECT } } }, orderBy: { createdAt: "asc" } },
} satisfies Prisma.RemediationActionInclude;

/** One action with its due-date history and dependencies. Dependencies the caller cannot see are counted, never described. */
export async function getRemediationDetail(ctx: RequestContext, actionNumber: string) {
  const db = getDb();
  const found = await loadAction(db, ctx, { actionNumber });
  const action = await db.remediationAction.findUniqueOrThrow({ where: { id: found.id }, include: DETAIL_INCLUDE });
  const { dependsOn: allPrereqs, requiredBy: allDependents, ...rest } = action;
  const visible = (a: { organizationId: string; ownerId: string } & Pick<WithParent, "finding" | "exception">) => canViewRemediation(ctx, a, parentVisible(ctx, a));
  const dependsOn = allPrereqs.filter((d) => visible(d.dependsOn));
  const requiredBy = allDependents.filter((d) => visible(d.action));
  const facts = remediationFacts(ctx, action, unsettled(allPrereqs));
  return {
    action: rest,
    parent: parentRef(action),
    parentVisible: parentVisible(ctx, action),
    dependsOn: { rows: dependsOn, hidden: allPrereqs.length - dependsOn.length },
    requiredBy: { rows: requiredBy, hidden: allDependents.length - requiredBy.length },
    facts,
    can: { manage: facts.canManage && !facts.parentLocked && (action.status === "PLANNED" || action.status === "IN_PROGRESS") },
  };
}

export type RemediationDetail = Awaited<ReturnType<typeof getRemediationDetail>>;

/** The actions of one finding or exception, for its record page. The caller has already been shown the parent. */
export async function listRemediationFor(ctx: RequestContext, parent: RemediationParent) {
  const db = getDb();
  if ("findingId" in parent) await findVisibleFinding(db, ctx, { id: parent.findingId });
  else await findExceptionForEvidence(db, ctx, { id: parent.exceptionId });
  if (!can(ctx, "finding.view")) return [];
  const rows = await db.remediationAction.findMany({
    where: { organizationId: ctx.organizationId, ...parent },
    select: { ...LIST_SELECT, completedAt: true, completionSummary: true, completionEvidence: true, startedAt: true, dependsOn: { include: { dependsOn: { select: { id: true, actionNumber: true, status: true } } } } },
    orderBy: [{ currentDueDate: "asc" }, { actionNumber: "asc" }],
  });
  return rows.map((r) => ({ ...r, facts: remediationFacts(ctx, r, unsettled(r.dependsOn)) }));
}

export async function listRemediationActivity(ctx: RequestContext, actionId: string, take = 200) {
  const db = getDb();
  await loadAction(db, ctx, { id: actionId });
  return db.auditEvent.findMany({
    where: { organizationId: ctx.organizationId, recordType: "RemediationAction", recordId: actionId },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    take,
  });
}

/**
 * The caller's remediation work: unfinished actions they own, and actions whose completion waits
 * for a validator, when the caller may validate them. The validation list applies the same rule as
 * validation itself, so it never offers work the caller owns or reported complete.
 */
export async function listMyRemediation(ctx: RequestContext, limit: number, now: Date = new Date()) {
  if (!can(ctx, "finding.view")) return { owned: { total: 0, overdue: 0, rows: [] }, awaitingValidation: { total: 0, rows: [] } };
  const db = getDb();
  const visible = remediationVisibilityWhere(ctx);
  const owned: Prisma.RemediationActionWhereInput = { AND: [visible, { ownerId: ctx.userId, status: { in: ["PLANNED", "IN_PROGRESS", "COMPLETED_SELF_REPORTED"] } }] };
  const overdue: Prisma.RemediationActionWhereInput = { AND: [owned, { status: { in: ["PLANNED", "IN_PROGRESS"] }, currentDueDate: { lt: todayUtc(now) } }] };
  const toValidate: Prisma.RemediationActionWhereInput = {
    AND: [visible, { status: "COMPLETED_SELF_REPORTED", ownerId: { not: ctx.userId } }, { OR: [{ completedById: null }, { completedById: { not: ctx.userId } }] }],
  };
  const mayValidate = can(ctx, "remediation.validate");
  const [ownedTotal, ownedOverdue, ownedRows, validateTotal, validateRows] = await Promise.all([
    db.remediationAction.count({ where: owned }),
    db.remediationAction.count({ where: overdue }),
    db.remediationAction.findMany({ where: owned, select: LIST_SELECT, orderBy: [{ currentDueDate: "asc" }, { actionNumber: "asc" }], take: limit }),
    mayValidate ? db.remediationAction.count({ where: toValidate }) : Promise.resolve(0),
    mayValidate ? db.remediationAction.findMany({ where: toValidate, select: LIST_SELECT, orderBy: [{ currentDueDate: "asc" }, { actionNumber: "asc" }], take: limit }) : Promise.resolve([]),
  ]);
  return {
    owned: { total: ownedTotal, overdue: ownedOverdue, rows: ownedRows },
    awaitingValidation: { total: validateTotal, rows: validateRows.filter((r) => remediationActionBlocker("VALIDATE", remediationFacts(ctx, r, [])) === null) },
  };
}
