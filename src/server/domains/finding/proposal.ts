import { recordAudit } from "@/server/audit/audit";
import { can, canOnException, canOnFinding, requireOnFinding, type RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { forbidden, notFound, workflow } from "@/server/errors";
import { findExceptionForEvidence, linkProposedRisk } from "@/server/domains/exception/service";
import { TERMINAL } from "@/server/domains/exception/lifecycle";
import { insertNewRisk, prepareNewRisk } from "@/server/domains/risk/service";
import { todayUtc } from "@/server/validation";
import { riskPrefillFromException, riskPrefillFromFinding } from "./rules";
import { findingNumberSchema } from "./schemas";
import { findVisibleVendor } from "@/server/domains/vendor/service";
import { loadRiskAccess } from "@/server/domains/risk/service";
import { requireOnRisk } from "@/server/authz/authorize";
import { findVisibleFinding, lockVisibleFinding } from "./service";

/**
 * "Propose a risk" (plan section 5.5): a person turns a finding or an exception into a Draft risk.
 *
 * Nothing is created automatically. The risk form is prefilled for the person to review and
 * complete, and the risk is written with `insertNewRisk`, so it starts as a Draft, unassessed, with
 * no score, exactly like a risk entered by hand. It is linked back to its source in the same
 * transaction, and both records are audited.
 *
 * Proposing needs `risk.create` and the right to link on the source: `finding.manage` on the
 * finding, or `exception.edit` on the exception.
 */

const SOURCE_LABEL: Record<string, string> = {
  ASSESSMENT: "assessment",
  CONTROL_TEST: "control test",
  VENDOR: "vendor review",
  AUDIT: "audit",
  MONITORING: "monitoring",
  MANUAL: "recorded by hand",
};

/** The finding and the prefilled risk form, if the caller may propose a risk from it. */
export async function getFindingRiskProposal(ctx: RequestContext, findingNumber: string) {
  if (!findingNumberSchema.safeParse(findingNumber).success) throw notFound("Finding");
  const db = getDb();
  const finding = await db.finding.findFirst({
    where: { organizationId: ctx.organizationId, findingNumber },
    include: { links: { where: { targetType: "ASSET" }, include: { asset: { select: { name: true } } } } },
  });
  requireOnFinding(ctx, "finding.manage", finding);
  if (!can(ctx, "risk.create")) throw forbidden("Your role does not allow creating risks.");
  if (finding.status === "CLOSED" || finding.status === "DISMISSED") throw workflow("Reopen the finding before proposing a risk from it.");
  if (finding.status === "PROPOSED") throw workflow("Accept the proposed finding before proposing a risk from it.");
  return {
    source: { kind: "finding" as const, id: finding.id, number: finding.findingNumber, title: finding.title },
    prefill: riskPrefillFromFinding({
      ...finding,
      sourceLabel: SOURCE_LABEL[finding.source] ?? finding.source,
      affectedAssets: finding.links.flatMap((l) => (l.asset ? [l.asset.name] : [])),
    }),
  };
}

export async function proposeRiskFromFinding(ctx: RequestContext, findingId: string, raw: unknown) {
  const db = getDb();
  const visible = await findVisibleFinding(db, ctx, { id: findingId });
  if (!canOnFinding(ctx, "finding.manage", visible)) throw forbidden();
  const input = await prepareNewRisk(ctx, raw);
  return db.$transaction(async (tx) => {
    const finding = await lockVisibleFinding(tx, ctx, findingId);
    if (!canOnFinding(ctx, "finding.manage", finding)) throw forbidden();
    if (finding.status === "CLOSED" || finding.status === "DISMISSED") throw workflow("Reopen the finding before proposing a risk from it.");
  if (finding.status === "PROPOSED") throw workflow("Accept the proposed finding before proposing a risk from it.");
    const vendorLink = await tx.findingLink.findFirst({
      where: { findingId: finding.id, targetType: "VENDOR" },
      select: { vendorId: true },
    });
    const risk = await insertNewRisk(tx, ctx, input);
    if (vendorLink?.vendorId) {
      const riskAccess = await loadRiskAccess(tx, ctx, risk.id);
      requireOnRisk(ctx, "risk.edit", riskAccess);
      const vendor = await findVisibleVendor(tx, ctx, vendorLink.vendorId);
      await tx.riskVendor.create({
        data: { organizationId: ctx.organizationId, riskId: risk.id, vendorId: vendor.id, createdById: ctx.userId },
      });
      await recordAudit(tx, ctx, {
        action: "risk.vendor_linked",
        recordType: "Risk",
        recordId: risk.id,
        recordLabel: risk.riskNumber,
        newValues: { vendorId: vendor.id, vendorNumber: vendor.vendorNumber, fromFindingId: finding.id },
      });
    }
    await tx.findingLink.create({
      data: { organizationId: ctx.organizationId, findingId: finding.id, targetType: "RISK", relation: "PROPOSED_RISK", riskId: risk.id, createdById: ctx.userId },
    });
    await tx.finding.update({ where: { id: finding.id }, data: { rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, {
      action: "finding.risk_proposed",
      recordType: "Finding",
      recordId: finding.id,
      recordLabel: finding.findingNumber,
      newValues: { riskId: risk.id, riskNumber: risk.riskNumber, lifecycleStatus: risk.lifecycleStatus },
    });
    await recordAudit(tx, ctx, {
      action: "risk.proposed_from_finding",
      recordType: "Risk",
      recordId: risk.id,
      recordLabel: risk.riskNumber,
      newValues: { findingId: finding.id, findingNumber: finding.findingNumber },
    });
    return { riskNumber: risk.riskNumber, findingNumber: finding.findingNumber };
  });
}

/** The exception and the prefilled risk form, if the caller may propose a risk from it. */
export async function getExceptionRiskProposal(ctx: RequestContext, exceptionNumber: string, now: Date = new Date()) {
  const db = getDb();
  const visible = await findExceptionForEvidence(db, ctx, { exceptionNumber });
  if (!canOnException(ctx, "exception.edit", visible)) throw forbidden("Proposing a risk from an exception requires authority to edit the exception.");
  if (!can(ctx, "risk.create")) throw forbidden("Your role does not allow creating risks.");
  const ex = await db.exception.findUniqueOrThrow({ where: { id: visible.id } });
  if (TERMINAL.includes(ex.status)) throw workflow("Risks cannot be proposed from a closed, rejected, revoked or withdrawn exception.");
  return {
    source: { kind: "exception" as const, id: ex.id, number: ex.exceptionNumber, title: ex.title },
    prefill: riskPrefillFromException({ ...ex, today: todayUtc(now) }),
  };
}

export async function proposeRiskFromException(ctx: RequestContext, exceptionId: string, raw: unknown, now: Date = new Date()) {
  const db = getDb();
  await findExceptionForEvidence(db, ctx, { id: exceptionId });
  const input = await prepareNewRisk(ctx, raw);
  return db.$transaction(async (tx) => {
    const created: { risk?: { id: string; riskNumber: string } } = {};
    const result = await linkProposedRisk(
      tx,
      ctx,
      exceptionId,
      async () => {
        const risk = await insertNewRisk(tx, ctx, input);
        created.risk = { id: risk.id, riskNumber: risk.riskNumber };
        return created.risk;
      },
      now,
    );
    if (!created.risk) throw notFound("Risk");
    await recordAudit(tx, ctx, {
      action: "risk.proposed_from_exception",
      recordType: "Risk",
      recordId: created.risk.id,
      recordLabel: created.risk.riskNumber,
      newValues: { exceptionId, exceptionNumber: result.exceptionNumber },
    });
    return result;
  });
}
