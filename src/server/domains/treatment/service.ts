import { z } from "zod";
import { recordAudit } from "@/server/audit/audit";
import type { Prisma } from "@/generated/prisma/client";
import {
  RISK_ACCESS_SELECT,
  can,
  canOnRisk,
  canViewRisk,
  requirePermission,
  riskVisibilityWhere,
  type RequestContext,
} from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { conflict, forbidden, notFound, validation, workflow } from "@/server/errors";
import { WORKFLOW_VERSION, canTransition } from "@/server/domains/workflow/lifecycle";
import { isoDate, parse, text, toDate, todayUtc } from "@/server/validation";
import { lifecycleForTreatments, nextStatus, treatmentActionBlocker, type TreatmentAction, type TreatmentActionFacts } from "./rules";

const rowVersion = z.coerce.number().int().positive();
const rationale = text(10, 1000);

export const treatmentActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("START"), rowVersion }),
  z.object({ action: z.literal("COMPLETE"), rowVersion, summary: text(20, 2000), evidence: text(3, 500) }),
  z.object({ action: z.literal("VALIDATE"), rowVersion, rationale }),
  z.object({ action: z.literal("REJECT_COMPLETION"), rowVersion, rationale }),
  z.object({ action: z.literal("CANCEL"), rowVersion, rationale }),
  z.object({ action: z.literal("CHANGE_DUE_DATE"), rowVersion, newDueDate: isoDate, rationale }),
]);

const AUDIT_ACTION: Record<TreatmentAction, string> = {
  START: "treatment.started",
  COMPLETE: "treatment.completion_reported",
  VALIDATE: "treatment.validated",
  REJECT_COMPLETION: "treatment.completion_rejected",
  CANCEL: "treatment.cancelled",
  CHANGE_DUE_DATE: "treatment.due_date_changed",
};

type TreatmentForAction = { status: TreatmentActionFacts["status"]; ownerId: string; completedById: string | null };
type RiskForAction = Parameters<typeof canViewRisk>[1] & { isArchived: boolean; lifecycleStatus: string };

/** Facts for the pure rules. Shared by the service and by pages deciding which actions to offer. */
export function treatmentFacts(ctx: RequestContext, treatment: TreatmentForAction, risk: RiskForAction): TreatmentActionFacts {
  return {
    status: treatment.status,
    riskLocked: risk.isArchived || risk.lifecycleStatus === "CLOSED",
    isTreatmentOwner: treatment.ownerId === ctx.userId,
    isCompleter: treatment.completedById === ctx.userId,
    canEditRisk: canOnRisk(ctx, "risk.edit", risk),
    canReviewRisk: canOnRisk(ctx, "risk.review", risk),
  };
}

/**
 * Applies one progress action to a treatment. Every action is audited, and the risk lifecycle
 * is kept in step with its treatments. The risk rating is never changed here.
 */
export async function progressTreatment(ctx: RequestContext, treatmentId: string, raw: unknown) {
  const input = parse(treatmentActionSchema, raw);
  const db = getDb();
  const treatment = await db.riskTreatment.findFirst({
    where: { id: treatmentId, organizationId: ctx.organizationId },
    include: { risk: { select: { ...RISK_ACCESS_SELECT, id: true, riskNumber: true, isArchived: true, lifecycleStatus: true } } },
  });
  // A treatment on a risk the caller cannot see is reported as not found.
  if (!treatment || !canViewRisk(ctx, treatment.risk)) throw notFound("Treatment");
  const { risk } = treatment;

  const blocker = treatmentActionBlocker(input.action, treatmentFacts(ctx, treatment, risk));
  if (blocker) {
    const stateProblem = risk.isArchived || risk.lifecycleStatus === "CLOSED" || blocker.startsWith("This action is not available");
    throw stateProblem ? workflow(blocker) : forbidden(blocker);
  }

  const now = new Date();
  let newDueDate: Date | null = null;
  if (input.action === "CHANGE_DUE_DATE") {
    newDueDate = toDate(input.newDueDate);
    const issue = (message: string) => validation("Some fields need attention.", [{ path: "newDueDate", message }]);
    if (newDueDate <= todayUtc(now)) throw issue("The new due date must be in the future.");
    if (newDueDate.getTime() === treatment.currentDueDate.getTime()) throw issue("This is already the due date.");
  }

  const status = nextStatus(input.action, treatment.status);
  const data = {
    status,
    rowVersion: { increment: 1 },
    ...(input.action === "START" ? { startedAt: now } : {}),
    ...(input.action === "COMPLETE"
      ? {
          startedAt: treatment.startedAt ?? now,
          completedAt: now,
          completedById: ctx.userId,
          completionSummary: input.summary,
          completionEvidence: input.evidence,
        }
      : {}),
    ...(input.action === "VALIDATE" ? { validatedAt: now, validatedById: ctx.userId } : {}),
    // A rejected completion claim is withdrawn; the claim and the rejection stay in audit history.
    ...(input.action === "REJECT_COMPLETION" ? { completedAt: null, completedById: null, completionSummary: null, completionEvidence: null } : {}),
    ...(input.action === "CANCEL" ? { cancellationReason: input.rationale } : {}),
    ...(newDueDate ? { currentDueDate: newDueDate } : {}),
  };

  return db.$transaction(async (tx) => {
    const updated = await tx.riskTreatment.updateMany({
      where: { id: treatment.id, organizationId: ctx.organizationId, rowVersion: input.rowVersion },
      data,
    });
    if (updated.count !== 1) throw conflict("This treatment was changed by someone else. Reload the page and try again.");

    if (newDueDate) {
      await tx.treatmentDueDateChange.create({
        data: {
          organizationId: ctx.organizationId,
          treatmentId: treatment.id,
          previousDueDate: treatment.currentDueDate,
          newDueDate,
          reason: "rationale" in input ? input.rationale : "",
          changedById: ctx.userId,
        },
      });
    }

    await recordAudit(tx, ctx, {
      action: AUDIT_ACTION[input.action],
      recordType: "RiskTreatment",
      recordId: treatment.id,
      recordLabel: treatment.treatmentNumber,
      previousValues: {
        status: treatment.status,
        ...(newDueDate ? { currentDueDate: treatment.currentDueDate } : {}),
        ...(input.action === "REJECT_COMPLETION"
          ? { completedById: treatment.completedById, completionSummary: treatment.completionSummary, completionEvidence: treatment.completionEvidence }
          : {}),
      },
      newValues: {
        status,
        ...(newDueDate ? { currentDueDate: newDueDate, originalDueDate: treatment.originalDueDate } : {}),
        ...(input.action === "COMPLETE" ? { completionSummary: input.summary, completionEvidence: input.evidence } : {}),
      },
      rationale: "rationale" in input ? input.rationale : null,
    });

    // Keep the risk lifecycle in step with its treatments.
    const current = await tx.risk.findUniqueOrThrow({ where: { id: risk.id }, select: { lifecycleStatus: true } });
    const statuses = (await tx.riskTreatment.findMany({ where: { riskId: risk.id }, select: { status: true } })).map((t) => t.status);
    const target = lifecycleForTreatments(current.lifecycleStatus, statuses);
    if (target && canTransition(current.lifecycleStatus, target)) {
      await tx.risk.update({
        where: { id: risk.id },
        data: {
          lifecycleStatus: target,
          ...(target === "MONITORING" ? { monitoringStatus: "ACTIVE" as const } : {}),
          rowVersion: { increment: 1 },
        },
      });
      await recordAudit(tx, ctx, {
        action: "risk.lifecycle_changed",
        recordType: "Risk",
        recordId: risk.id,
        recordLabel: risk.riskNumber,
        previousValues: { lifecycleStatus: current.lifecycleStatus },
        newValues: { lifecycleStatus: target, workflowVersion: WORKFLOW_VERSION, cause: `${treatment.treatmentNumber} ${AUDIT_ACTION[input.action]}` },
      });
    }
    return { id: treatment.id, status, riskNumber: risk.riskNumber, riskLifecycle: target ?? current.lifecycleStatus };
  });
}

const MY_TREATMENT_SELECT = {
  id: true,
  treatmentNumber: true,
  strategy: true,
  action: true,
  status: true,
  originalDueDate: true,
  currentDueDate: true,
  completedAt: true,
  ownerId: true,
  completedById: true,
  owner: { select: { name: true } },
  risk: { select: { ...RISK_ACCESS_SELECT, id: true, riskNumber: true, title: true, isArchived: true, lifecycleStatus: true } },
} satisfies Prisma.RiskTreatmentSelect;

const UNFINISHED: Prisma.RiskTreatmentWhereInput = { status: { in: ["PLANNED", "IN_PROGRESS", "COMPLETED_SELF_REPORTED"] } };

/**
 * The caller's treatment work: treatments they own that are not finished, and treatments whose
 * completion was reported and now waits for a validator, when the caller may validate them.
 * The validation list applies the same rule as the validation itself, so it never offers work
 * the caller owns or reported complete. Treatments on risks the caller cannot see, and on
 * archived risks, are left out.
 */
export async function listMyTreatments(ctx: RequestContext, limit: number, now: Date = new Date()) {
  requirePermission(ctx, "risk.view");
  const db = getDb();
  const visible: Prisma.RiskTreatmentWhereInput = {
    organizationId: ctx.organizationId,
    risk: { AND: [riskVisibilityWhere(ctx), { isArchived: false }] },
  };

  const owned: Prisma.RiskTreatmentWhereInput = { AND: [visible, UNFINISHED, { ownerId: ctx.userId }] };
  const overdue: Prisma.RiskTreatmentWhereInput = {
    AND: [owned, { status: { in: ["PLANNED", "IN_PROGRESS"] } }, { currentDueDate: { lt: todayUtc(now) } }],
  };
  const ownedPromise = Promise.all([
    db.riskTreatment.count({ where: owned }),
    db.riskTreatment.count({ where: overdue }),
    db.riskTreatment.findMany({ where: owned, select: MY_TREATMENT_SELECT, orderBy: [{ currentDueDate: "asc" }, { treatmentNumber: "asc" }], take: limit }),
  ]);

  const mayValidate = can(ctx, "risk.review");
  const toValidate: Prisma.RiskTreatmentWhereInput = {
    AND: [
      visible,
      { status: "COMPLETED_SELF_REPORTED" },
      { ownerId: { not: ctx.userId } },
      { OR: [{ completedById: null }, { completedById: { not: ctx.userId } }] },
    ],
  };
  const validatePromise = mayValidate
    ? Promise.all([
        db.riskTreatment.count({ where: toValidate }),
        db.riskTreatment.findMany({ where: toValidate, select: MY_TREATMENT_SELECT, orderBy: [{ completedAt: "asc" }, { treatmentNumber: "asc" }], take: limit }),
      ])
    : Promise.resolve([0, []] as const);

  const [[ownedTotal, ownedOverdue, ownedRows], [validateTotal, validateRows]] = await Promise.all([ownedPromise, validatePromise]);
  return {
    owned: { total: ownedTotal, overdue: ownedOverdue, rows: ownedRows },
    awaitingValidation: {
      total: validateTotal,
      rows: validateRows.filter((t) => treatmentActionBlocker("VALIDATE", treatmentFacts(ctx, t, t.risk)) === null),
    },
  };
}
