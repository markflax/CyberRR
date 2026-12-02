import { recordAudit } from "@/server/audit/audit";
import { requirePermission, type RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { validation } from "@/server/errors";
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
