import type { Prisma } from "@/generated/prisma/client";
import { recordAudit } from "@/server/audit/audit";
import { can, canViewFinding, FINDING_ACCESS_SELECT, findingVisibilityWhere, requirePermission, type RequestContext } from "@/server/authz/authorize";
import { getDb, type Tx } from "@/server/db";
import { conflict, forbidden, validation, workflow } from "@/server/errors";
import { parse, toDate } from "@/server/validation";
import { readCitation } from "./evaluate";
import { mergeTargetBlocker, targetDateBlocker, triageBlocker } from "./rules";
import { findingAcceptSchema, findingDismissSchema, findingMergeSchema } from "./schemas";
import { findVisibleFinding, lockVisibleFinding } from "./service";

/**
 * Triage of findings an assessment's finding rules proposed (G16, ADR-037).
 *
 * - `finding.triage` (the CISO, the cyber risk manager, the compliance manager) on a finding the
 *   caller can see. Never by the assessment's submitter, answerers or owner (service, and the
 *   `Finding_triager_not_excluded` check constraint).
 * - Accept: the finding becomes Open with a named owner, and from then on is an ordinary finding
 *   (edit, link, remediate, propose a Draft risk through G11).
 * - Merge: into an open or in-remediation finding the caller can see, with a reason.
 * - Dismiss: with a reason.
 * - Each carries `rowVersion` and is audited in its transaction. A decision is never changed.
 */

const stale = () => conflict("This finding was changed by someone else while you were working on it. Reload the page and try again.");

const TRIAGE_SELECT = { ...FINDING_ACCESS_SELECT, id: true, findingNumber: true, status: true, rowVersion: true, triageExcludedIds: true, identifiedOn: true, severity: true, kind: true, assessmentRuleKey: true, assessment: { select: { assessmentNumber: true } } } satisfies Prisma.FindingSelect;

async function lockForTriage(tx: Tx, ctx: RequestContext, findingId: string, rowVersion: number) {
  requirePermission(ctx, "finding.triage");
  const visible = await lockVisibleFinding(tx, ctx, findingId);
  const f = await tx.finding.findUniqueOrThrow({ where: { id: visible.id }, select: TRIAGE_SELECT });
  if (f.status !== "PROPOSED") throw workflow("This finding has already been triaged. Reload the page.");
  const blocker = triageBlocker(f, ctx.userId);
  if (blocker) throw forbidden(blocker);
  if (f.rowVersion !== rowVersion) throw stale();
  return f;
}

export async function acceptProposedFinding(ctx: RequestContext, findingId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(findingAcceptSchema, raw);
  return getDb().$transaction(async (tx) => {
    const f = await lockForTriage(tx, ctx, findingId, input.rowVersion);
    if ((await tx.user.count({ where: { organizationId: ctx.organizationId, id: input.ownerId, isActive: true } })) !== 1) {
      throw validation("Some fields need attention.", [{ path: "ownerId", message: "Choose an active person in this organization." }]);
    }
    const targetDate = input.targetDate ? toDate(input.targetDate) : null;
    const dateProblem = targetDateBlocker(targetDate, f.identifiedOn);
    if (dateProblem) throw validation("Some fields need attention.", [{ path: "targetDate", message: dateProblem }]);
    const severity = input.severity ?? f.severity;
    await tx.finding.update({
      where: { id: f.id },
      data: { status: "OPEN", ownerId: input.ownerId, targetDate, kind: input.kind, severity, triagedAt: now, triagedById: ctx.userId, triageReason: input.rationale ?? null, rowVersion: { increment: 1 } },
    });
    await recordAudit(tx, ctx, {
      action: "finding.accepted",
      recordType: "Finding",
      recordId: f.id,
      recordLabel: f.findingNumber,
      previousValues: { status: "PROPOSED", severity: f.severity, kind: f.kind },
      newValues: { status: "OPEN", ownerId: input.ownerId, targetDate: input.targetDate ?? null, kind: input.kind, severity, assessmentNumber: f.assessment?.assessmentNumber ?? null, rule: f.assessmentRuleKey },
      rationale: input.rationale ?? null,
    });
    return { findingNumber: f.findingNumber };
  });
}

export async function mergeProposedFinding(ctx: RequestContext, findingId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(findingMergeSchema, raw);
  return getDb().$transaction(async (tx) => {
    const f = await lockForTriage(tx, ctx, findingId, input.rowVersion);
    const into = await findVisibleFinding(tx, ctx, { findingNumber: input.into });
    const target = await lockVisibleFinding(tx, ctx, into.id);
    const blocker = mergeTargetBlocker(f, target);
    if (blocker) throw validation(blocker, [{ path: "into", message: blocker }]);
    await tx.finding.update({
      where: { id: f.id },
      data: { status: "MERGED", mergedIntoId: target.id, triagedAt: now, triagedById: ctx.userId, triageReason: input.rationale, rowVersion: { increment: 1 } },
    });
    await recordAudit(tx, ctx, {
      action: "finding.merged",
      recordType: "Finding",
      recordId: f.id,
      recordLabel: f.findingNumber,
      previousValues: { status: "PROPOSED" },
      newValues: { status: "MERGED", mergedIntoId: target.id, mergedInto: target.findingNumber },
      rationale: input.rationale,
    });
    await recordAudit(tx, ctx, {
      action: "finding.merge_received",
      recordType: "Finding",
      recordId: target.id,
      recordLabel: target.findingNumber,
      newValues: { mergedFromId: f.id, mergedFrom: f.findingNumber, assessmentNumber: f.assessment?.assessmentNumber ?? null, rule: f.assessmentRuleKey },
      rationale: input.rationale,
    });
    return { findingNumber: f.findingNumber, into: target.findingNumber };
  });
}

export async function dismissProposedFinding(ctx: RequestContext, findingId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(findingDismissSchema, raw);
  return getDb().$transaction(async (tx) => {
    const f = await lockForTriage(tx, ctx, findingId, input.rowVersion);
    await tx.finding.update({ where: { id: f.id }, data: { status: "DISMISSED", triagedAt: now, triagedById: ctx.userId, triageReason: input.rationale, rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, {
      action: "finding.dismissed",
      recordType: "Finding",
      recordId: f.id,
      recordLabel: f.findingNumber,
      previousValues: { status: "PROPOSED" },
      newValues: { status: "DISMISSED", assessmentNumber: f.assessment?.assessmentNumber ?? null, rule: f.assessmentRuleKey },
      rationale: input.rationale,
    });
    return { findingNumber: f.findingNumber };
  });
}

// ───────────────────────────── Reads ─────────────────────────────

const GENERATED_ROW_SELECT = {
  ...FINDING_ACCESS_SELECT,
  id: true,
  findingNumber: true,
  title: true,
  severity: true,
  status: true,
  assessmentRuleKey: true,
  assessmentQuestionKey: true,
  generatedFromVersion: true,
  lastEvaluatedVersion: true,
  ruleStillMatches: true,
  generation: true,
  triagedAt: true,
  triageReason: true,
  triagedBy: { select: { name: true } },
  mergedInto: { select: { ...FINDING_ACCESS_SELECT, findingNumber: true } },
  owner: { select: { name: true } },
  _count: { select: { links: { where: { relation: "PROPOSED_RISK" } } } },
} satisfies Prisma.FindingSelect;

/**
 * The findings an assessment's rules generated, for its Findings tab. The caller has already been
 * shown the assessment; findings it cannot see are counted, never described.
 */
export async function listGeneratedFindings(ctx: RequestContext, assessmentId: string) {
  if (!can(ctx, "finding.view")) return { rows: [], hidden: 0, canView: false };
  const db = getDb();
  const all = await db.finding.findMany({ where: { organizationId: ctx.organizationId, assessmentId }, select: GENERATED_ROW_SELECT, orderBy: { findingNumber: "asc" } });
  const rows = all
    .filter((f) => canViewFinding(ctx, f))
    .map(({ generation, mergedInto, ...f }) => ({
      ...f,
      answer: readCitation(generation)?.question.shown ?? null,
      condition: readCitation(generation)?.rule.condition ?? null,
      mergedInto: mergedInto && canViewFinding(ctx, mergedInto) ? mergedInto.findingNumber : mergedInto ? "a finding you cannot see" : null,
    }));
  return { rows, hidden: all.length - rows.length, canView: true };
}

export type GeneratedFindingRow = Awaited<ReturnType<typeof listGeneratedFindings>>["rows"][number];

/** Proposed findings the caller may triage, for My Work and the Assessment Findings page. */
function triageQueueWhere(ctx: RequestContext): Prisma.FindingWhereInput {
  return { AND: [findingVisibilityWhere(ctx), { status: "PROPOSED" }, { NOT: { triageExcludedIds: { has: ctx.userId } } }] };
}

export async function listFindingsToTriage(ctx: RequestContext, limit: number) {
  if (!can(ctx, "finding.triage") || !can(ctx, "finding.view")) return { total: 0, rows: [] };
  const db = getDb();
  const where = triageQueueWhere(ctx);
  const [total, rows] = await Promise.all([
    db.finding.count({ where }),
    db.finding.findMany({
      where,
      select: { id: true, findingNumber: true, title: true, severity: true, identifiedOn: true, assessment: { select: { assessmentNumber: true } } },
      orderBy: [{ identifiedOn: "asc" }, { findingNumber: "asc" }],
      take: limit,
    }),
  ]);
  return { total, rows };
}
