import { recordAudit } from "@/server/audit/audit";
import { canOnFinding, requireOnFinding, type RequestContext } from "@/server/authz/authorize";
import { getDb, type Tx } from "@/server/db";
import { conflict, forbidden, notFound, workflow } from "@/server/errors";
import { findingNumberSchema } from "./schemas";
import { lockVisibleFinding } from "./service";
import { z } from "zod";
import { parse, text } from "@/server/validation";

const rowVersion = z.coerce.number({ error: "Reload the page and try again." }).int().min(1);
const stale = () => conflict("This finding was changed by someone else while you were working on it. Reload the page and reapply your changes.");

export const findingTriageAcceptSchema = z.object({
  rowVersion,
  severity: z.enum(["LOW", "MODERATE", "HIGH", "CRITICAL"]).optional(),
  ownerId: z.string().min(1).max(64).optional(),
});

export const findingTriageDismissSchema = z.object({
  rowVersion,
  rationale: text(10, 1000),
});

export const findingTriageMergeSchema = z.object({
  rowVersion,
  targetFindingNumber: findingNumberSchema,
  rationale: text(10, 1000),
});

/** Accept a proposed assessment finding into the register as Open. */
export async function acceptProposedFinding(ctx: RequestContext, findingId: string, raw: unknown) {
  const input = parse(findingTriageAcceptSchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    const finding = await lockVisibleFinding(tx, ctx, findingId);
    if (!canOnFinding(ctx, "finding.manage", finding)) throw forbidden();
    if (finding.rowVersion !== input.rowVersion) throw stale();
    if (finding.status !== "PROPOSED") throw workflow("Only a proposed finding can be accepted from triage.");
    const data: { status: "OPEN"; rowVersion: { increment: number }; severity?: typeof input.severity; ownerId?: string } = {
      status: "OPEN",
      rowVersion: { increment: 1 },
    };
    if (input.severity) data.severity = input.severity;
    if (input.ownerId) data.ownerId = input.ownerId;
    await tx.finding.update({ where: { id: finding.id }, data });
    await recordAudit(tx, ctx, {
      action: "finding.triage_accepted",
      recordType: "Finding",
      recordId: finding.id,
      recordLabel: finding.findingNumber,
      previousValues: { status: "PROPOSED" },
      newValues: { status: "OPEN" },
    });
    return { findingNumber: finding.findingNumber };
  });
}

/** Dismiss a proposed assessment finding with a reason. */
export async function dismissProposedFinding(ctx: RequestContext, findingId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(findingTriageDismissSchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    const finding = await lockVisibleFinding(tx, ctx, findingId);
    if (!canOnFinding(ctx, "finding.manage", finding)) throw forbidden();
    if (finding.rowVersion !== input.rowVersion) throw stale();
    if (finding.status !== "PROPOSED") throw workflow("Only a proposed finding can be dismissed.");
    await tx.finding.update({
      where: { id: finding.id },
      data: {
        status: "DISMISSED",
        closedAt: now,
        closedById: ctx.userId,
        closureReason: input.rationale,
        rowVersion: { increment: 1 },
      },
    });
    await recordAudit(tx, ctx, {
      action: "finding.triage_dismissed",
      recordType: "Finding",
      recordId: finding.id,
      recordLabel: finding.findingNumber,
      previousValues: { status: "PROPOSED" },
      newValues: { status: "DISMISSED" },
      rationale: input.rationale,
    });
    return { findingNumber: finding.findingNumber };
  });
}

/** Merge a proposed finding into an existing open finding; the proposal is dismissed. */
export async function mergeProposedFinding(ctx: RequestContext, findingId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(findingTriageMergeSchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    const proposed = await lockVisibleFinding(tx, ctx, findingId);
    if (!canOnFinding(ctx, "finding.manage", proposed)) throw forbidden();
    if (proposed.rowVersion !== input.rowVersion) throw stale();
    if (proposed.status !== "PROPOSED") throw workflow("Only a proposed finding can be merged.");
    const target = await tx.finding.findFirst({
      where: { organizationId: ctx.organizationId, findingNumber: input.targetFindingNumber },
    });
    if (!target) throw notFound("Finding");
    requireOnFinding(ctx, "finding.manage", target);
    if (target.id === proposed.id) throw workflow("Choose a different finding to merge into.");
    if (target.status === "CLOSED" || target.status === "DISMISSED") throw workflow("Merge into an open or in-remediation finding.");
    const citation = await tx.engagementAssessmentFinding.findFirst({ where: { findingId: proposed.id } });
    const mergeNote = `Merged proposed finding ${proposed.findingNumber}${citation ? ` (rule ${citation.ruleName})` : ""}. ${input.rationale}`;
    await tx.finding.update({
      where: { id: proposed.id },
      data: {
        status: "DISMISSED",
        closedAt: now,
        closedById: ctx.userId,
        closureReason: mergeNote,
        rowVersion: { increment: 1 },
      },
    });
    await recordAudit(tx, ctx, {
      action: "finding.triage_merged",
      recordType: "Finding",
      recordId: proposed.id,
      recordLabel: proposed.findingNumber,
      newValues: { mergedInto: target.findingNumber },
      rationale: input.rationale,
    });
    await recordAudit(tx, ctx, {
      action: "finding.merge_received",
      recordType: "Finding",
      recordId: target.id,
      recordLabel: target.findingNumber,
      newValues: { fromProposed: proposed.findingNumber },
      rationale: input.rationale,
    });
    return { findingNumber: proposed.findingNumber, mergedInto: target.findingNumber };
  });
}

export async function getEngagementFindingCitation(tx: Tx, organizationId: string, findingId: string) {
  return tx.engagementAssessmentFinding.findFirst({
    where: { organizationId, findingId },
    include: { engagementAssessment: { select: { assessmentNumber: true, title: true } } },
  });
}