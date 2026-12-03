import { recordAudit } from "@/server/audit/audit";
import type { RequestContext } from "@/server/authz/authorize";
import type { Tx } from "@/server/db";

/**
 * Clears the reassessment flags exception links hold for a risk once a new assessment of it is
 * approved, inside the approving transaction. Called by the assessment domain; the risk's scores
 * come from that approved assessment, never from an exception.
 */
export async function resolveReassessmentFlags(tx: Tx, ctx: RequestContext, risk: { id: string; riskNumber: string }, assessmentId: string) {
  const flagged = await tx.exceptionRiskLink.findMany({
    where: { organizationId: ctx.organizationId, riskId: risk.id, reassessmentRequired: true },
    select: { id: true, exception: { select: { id: true, exceptionNumber: true } } },
  });
  if (flagged.length === 0) return 0;
  await tx.exceptionRiskLink.updateMany({ where: { id: { in: flagged.map((l) => l.id) } }, data: { reassessmentRequired: false } });
  await recordAudit(tx, ctx, {
    action: "risk.reassessment_resolved",
    recordType: "Risk",
    recordId: risk.id,
    recordLabel: risk.riskNumber,
    previousValues: { reassessmentRequired: true },
    newValues: { reassessmentRequired: false, assessmentId, exceptionNumbers: flagged.map((l) => l.exception.exceptionNumber) },
  });
  for (const l of flagged) {
    await recordAudit(tx, ctx, {
      action: "exception.reassessment_resolved",
      recordType: "Exception",
      recordId: l.exception.id,
      recordLabel: l.exception.exceptionNumber,
      newValues: { riskNumber: risk.riskNumber, assessmentId, reassessmentRequired: false },
    });
  }
  return flagged.length;
}
