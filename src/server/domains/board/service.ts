import type { Prisma } from "@/generated/prisma/client";
import type { BoardRecordStatus, RoleKey } from "@/generated/prisma/enums";
import { recordAudit } from "@/server/audit/audit";
import { can, requirePermission, type RequestContext } from "@/server/authz/authorize";
import { getDb, type Tx } from "@/server/db";
import { conflict, notFound, validation, workflow } from "@/server/errors";
import { allocateIdentifier } from "@/server/domains/ids";
import { excludedParties, route } from "@/server/platform/workflow/definition";
import { activeDefinition, decideStep, startRun } from "@/server/platform/workflow/engine";
import { stepDecisionSchema } from "@/server/domains/policy/schemas";
import { roleLabel } from "@/lib/roles";
import { parse } from "@/server/validation";
import {
  boardContentSha256,
  boardRecordCreateSchema,
  boardRecordDraftSchema,
  boardRecordSubmitSchema,
  composeBoardTopics,
  parseBoardContent,
  type BoardContent,
  BOARD_CONTENT_FORMAT,
  BOARD_CONTENT_FORMAT_VERSION,
} from "./rules";
import { BOARD_WORKFLOW } from "./workflow";

const AUDIT_TYPE = "BoardRecord";
const stale = () => conflict("This board record was changed by someone else while you were working on it. Reload the page and try again.");

async function eligibleApproverCount(tx: Tx, ctx: RequestContext, roles: readonly RoleKey[], excluded: readonly string[]) {
  return tx.user.count({
    where: {
      organizationId: ctx.organizationId,
      isActive: true,
      id: { notIn: [...excluded] },
      roles: { some: { organizationId: ctx.organizationId, role: { in: [...roles] } } },
    },
  });
}

const CORE = {
  id: true,
  boardNumber: true,
  title: true,
  status: true,
  meetingOn: true,
  reportSnapshotId: true,
  managementActions: true,
  decisionsRequiringAttention: true,
  rowVersion: true,
  createdAt: true,
  updatedAt: true,
  createdById: true,
  reportSnapshot: { select: { id: true, label: true, capturedAt: true, metricsVersion: true } },
} as const satisfies Prisma.BoardRecordSelect;

type BoardCore = Prisma.BoardRecordGetPayload<{ select: typeof CORE }>;

function labelOf(row: { boardNumber: string; title: string }) {
  return `${row.boardNumber} ${row.title}`;
}

function canViewDrafts(ctx: RequestContext): boolean {
  return can(ctx, "reporting.board.prepare") || can(ctx, "reporting.board.approve");
}

async function loadSnapshotForCompose(tx: Tx, ctx: RequestContext, snapshotId: string) {
  const snap = await tx.reportSnapshot.findFirst({
    where: { id: snapshotId, organizationId: ctx.organizationId },
    include: { sections: true, riskRows: true },
  });
  if (!snap) throw notFound("Reporting snapshot");
  return snap;
}

async function buildContent(tx: Tx, ctx: RequestContext, row: BoardCore): Promise<BoardContent> {
  const snap = await loadSnapshotForCompose(tx, ctx, row.reportSnapshotId);
  const topics = composeBoardTopics({
    snapshot: {
      id: snap.id,
      label: snap.label,
      capturedAt: snap.capturedAt.toISOString(),
      metricsVersion: snap.metricsVersion,
    },
    sections: snap.sections.map((s) => ({
      domainKey: s.domainKey,
      metrics: s.metrics as Record<string, number | null>,
      unavailable: s.unavailable as { key: string; label: string; reason: string }[],
    })),
    risks: snap.riskRows.map((r) => ({
      riskNumber: r.riskNumber,
      title: r.title,
      classification: r.classification,
      categoryName: r.categoryName,
      lifecycleStatus: r.lifecycleStatus,
      residualScore: r.residualScore,
      residualRating: r.residualRating,
      appetiteStatus: r.appetiteStatus,
      treatmentStrategy: r.treatmentStrategy,
    })),
    managementActions: row.managementActions,
    decisionsRequiringAttention: row.decisionsRequiringAttention,
  });
  return {
    format: BOARD_CONTENT_FORMAT,
    formatVersion: BOARD_CONTENT_FORMAT_VERSION,
    title: row.title,
    meetingOn: row.meetingOn ? row.meetingOn.toISOString().slice(0, 10) : null,
    snapshot: {
      id: snap.id,
      label: snap.label,
      capturedAt: snap.capturedAt.toISOString(),
      metricsVersion: snap.metricsVersion,
    },
    managementActions: row.managementActions,
    decisionsRequiringAttention: row.decisionsRequiringAttention,
    topics,
  };
}

async function lockBoard(tx: Tx, ctx: RequestContext, boardNumber: string): Promise<BoardCore> {
  const found = await tx.boardRecord.findFirst({
    where: { organizationId: ctx.organizationId, boardNumber },
    select: { id: true },
  });
  if (!found) throw notFound("Board record");
  return tx.boardRecord.findFirstOrThrow({ where: { id: found.id }, select: CORE });
}

function requireDraft(row: { status: BoardRecordStatus }) {
  if (row.status === "PUBLISHED") throw conflict("Published board records cannot be changed.");
  if (row.status !== "DRAFT") throw conflict("This board record is not in draft. Reload the page.");
}

function requireInReview(row: { status: BoardRecordStatus }) {
  if (row.status !== "IN_REVIEW") throw conflict("This board record is not in review.");
}

export async function createBoardRecord(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  requirePermission(ctx, "reporting.board.prepare");
  const input = parse(boardRecordCreateSchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    await loadSnapshotForCompose(tx, ctx, input.reportSnapshotId);
    const boardNumber = await allocateIdentifier(tx, ctx.organizationId, "BOARD_RECORD", now);
    const row = await tx.boardRecord.create({
      data: {
        organizationId: ctx.organizationId,
        boardNumber,
        title: input.title,
        status: "DRAFT",
        meetingOn: input.meetingOn ?? null,
        reportSnapshotId: input.reportSnapshotId,
        managementActions: "",
        decisionsRequiringAttention: "",
        createdById: ctx.userId,
      },
      select: CORE,
    });
    await recordAudit(tx, ctx, {
      action: "board.created",
      recordType: AUDIT_TYPE,
      recordId: row.id,
      recordLabel: labelOf(row),
      newValues: { boardNumber, title: row.title, reportSnapshotId: row.reportSnapshotId },
    });
    return { boardNumber: row.boardNumber, id: row.id };
  });
}

export async function updateBoardRecordDraft(ctx: RequestContext, boardNumber: string, raw: unknown) {
  requirePermission(ctx, "reporting.board.prepare");
  const input = parse(boardRecordDraftSchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    const row = await lockBoard(tx, ctx, boardNumber);
    requireDraft(row);
    if (row.rowVersion !== input.rowVersion) throw stale();
    const updated = await tx.boardRecord.update({
      where: { id: row.id },
      data: {
        ...(input.title ? { title: input.title } : {}),
        managementActions: input.managementActions,
        decisionsRequiringAttention: input.decisionsRequiringAttention,
        rowVersion: { increment: 1 },
      },
      select: CORE,
    });
    await recordAudit(tx, ctx, {
      action: "board.draft_updated",
      recordType: AUDIT_TYPE,
      recordId: row.id,
      recordLabel: labelOf(row),
    });
    return { boardNumber, rowVersion: updated.rowVersion };
  });
}

export async function submitBoardRecord(ctx: RequestContext, boardNumber: string, raw: unknown, now: Date = new Date()) {
  requirePermission(ctx, "reporting.board.prepare");
  const input = parse(boardRecordSubmitSchema, raw);
  const db = getDb();
  return db.$transaction(
    async (tx) => {
      const row = await lockBoard(tx, ctx, boardNumber);
      requireDraft(row);
      if (row.rowVersion !== input.rowVersion) throw stale();
      const content = await buildContent(tx, ctx, row);
      const sha = boardContentSha256(content);
      if (sha !== input.contentSha256) throw stale();
      if (!content.managementActions.trim() || !content.decisionsRequiringAttention.trim()) {
        throw validation("Management actions and decisions requiring board attention must be recorded before submission.", [
          { path: "managementActions", message: "Required." },
          { path: "decisionsRequiringAttention", message: "Required." },
        ]);
      }
      const definition = await activeDefinition(tx, ctx.organizationId, "BOARD_RECORD");
      const facts = {};
      const parties = { SUBMITTER: ctx.userId };
      const routed = route(definition.definition, BOARD_WORKFLOW, facts);
      if (!routed.ok) throw workflow(routed.problems.join(" "));
      const excluded = excludedParties(definition.definition, parties);
      for (const step of routed.stages.flatMap((st) => st.steps)) {
        if ((await eligibleApproverCount(tx, ctx, step.eligibleRoles, excluded)) === 0) {
          throw workflow(
            `No one can decide "${step.label}": it needs an active ${step.eligibleRoles.map(roleLabel).join(" or ")} who did not submit this board record.`,
          );
        }
      }
      const run = await startRun(tx, ctx, {
        subject: { type: "BOARD_RECORD", boardRecordId: row.id },
        content: content as unknown as Record<string, unknown>,
        facts,
        parties,
        definition,
        now,
      });
      await tx.boardRecord.update({ where: { id: row.id }, data: { status: "IN_REVIEW", rowVersion: { increment: 1 } } });
      await recordAudit(tx, ctx, {
        action: "board.submitted",
        recordType: AUDIT_TYPE,
        recordId: row.id,
        recordLabel: labelOf(row),
        previousValues: { status: "DRAFT" },
        newValues: {
          status: "IN_REVIEW",
          recordVersion: run.recordVersion.version,
          contentSha256: run.recordVersion.contentSha256,
          workflowDefinitionVersion: run.definitionVersion,
        },
      });
      return { boardNumber, instanceId: run.instanceId };
    },
    { timeout: 60_000 },
  );
}

export async function decideBoardStep(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  requirePermission(ctx, "reporting.board.approve");
  const input = parse(stepDecisionSchema, raw);
  const db = getDb();
  const step = await db.approvalStep.findFirst({
    where: { id: input.stepId, organizationId: ctx.organizationId },
    select: { instance: { select: { boardRecordId: true } } },
  });
  const boardRecordId = step?.instance.boardRecordId;
  if (!boardRecordId) throw notFound("Approval step");
  return db.$transaction(async (tx) => {
    const row = await tx.boardRecord.findFirstOrThrow({ where: { id: boardRecordId, organizationId: ctx.organizationId }, select: CORE });
    requireInReview(row);
    const decided = await decideStep(tx, ctx, { ...input, now });
    if (decided.subject.type !== "BOARD_RECORD" || decided.subject.boardRecordId !== row.id) throw notFound("Approval step");
    const common = { recordType: AUDIT_TYPE, recordId: row.id, recordLabel: labelOf(row), rationale: input.rationale };
    await recordAudit(tx, ctx, {
      ...common,
      action: input.decision === "APPROVE" ? "board.step_approved" : "board.step_returned",
      newValues: { step: decided.step.key, outcome: decided.outcome, contentSha256: decided.recordVersion.contentSha256 },
    });
    let publicationVersion: number | null = null;
    if (decided.outcome === "APPROVED") {
      publicationVersion = 1;
      const prior = await tx.boardRecordPublication.findFirst({
        where: { boardRecordId: row.id },
        orderBy: { version: "desc" },
        select: { version: true },
      });
      publicationVersion = (prior?.version ?? 0) + 1;
      await tx.boardRecordPublication.create({
        data: {
          organizationId: ctx.organizationId,
          boardRecordId: row.id,
          version: publicationVersion,
          recordVersionId: decided.recordVersion.id,
          contentSha256: decided.recordVersion.contentSha256,
          publishedById: ctx.userId,
          publishedAt: now,
        },
      });
      await tx.boardRecord.update({ where: { id: row.id }, data: { status: "PUBLISHED", rowVersion: { increment: 1 } } });
      await recordAudit(tx, ctx, {
        ...common,
        action: "board.published",
        previousValues: { status: "IN_REVIEW" },
        newValues: { status: "PUBLISHED", version: publicationVersion, contentSha256: decided.recordVersion.contentSha256 },
      });
    } else if (decided.outcome === "RETURNED") {
      await tx.boardRecord.update({ where: { id: row.id }, data: { status: "DRAFT", rowVersion: { increment: 1 } } });
    }
    return { boardNumber: row.boardNumber, outcome: decided.outcome, version: publicationVersion };
  });
}

export async function listBoardRecords(ctx: RequestContext) {
  requirePermission(ctx, "reporting.board.view");
  const onlyPublished = !canViewDrafts(ctx);
  const rows = await getDb().boardRecord.findMany({
    where: {
      organizationId: ctx.organizationId,
      ...(onlyPublished ? { status: "PUBLISHED" } : {}),
    },
    orderBy: [{ updatedAt: "desc" }, { boardNumber: "desc" }],
    select: {
      boardNumber: true,
      title: true,
      status: true,
      meetingOn: true,
      updatedAt: true,
      reportSnapshot: { select: { label: true, capturedAt: true } },
      publications: { orderBy: { version: "desc" }, take: 1, select: { version: true, publishedAt: true } },
    },
  });
  return { records: rows };
}

export async function getBoardRecord(ctx: RequestContext, boardNumber: string) {
  requirePermission(ctx, "reporting.board.view");
  const row = await getDb().boardRecord.findFirst({
    where: { organizationId: ctx.organizationId, boardNumber },
    select: {
      ...CORE,
      publications: {
        orderBy: { version: "desc" },
        select: {
          version: true,
          publishedAt: true,
          contentSha256: true,
          recordVersion: { select: { content: true } },
          publishedBy: { select: { name: true } },
        },
      },
      instances: {
        orderBy: { submittedAt: "desc" },
        take: 1,
        select: {
          id: true,
          status: true,
          steps: {
            orderBy: [{ stage: "asc" }, { activatedAt: "asc" }],
            select: { id: true, key: true, label: true, status: true, stage: true, eligibleRoles: true, recordVersionId: true, contentSha256: true },
          },
        },
      },
    },
  });
  if (!row) throw notFound("Board record");
  if (row.status !== "PUBLISHED" && !canViewDrafts(ctx)) throw notFound("Board record");

  let preview: BoardContent | null = null;
  if (row.status === "DRAFT" && canViewDrafts(ctx)) {
    preview = await getDb().$transaction((tx) => buildContent(tx, ctx, row));
  }

  const latest = row.publications[0];
  const published = latest ? parseBoardContent(latest.recordVersion.content) : null;

  return {
    record: {
      boardNumber: row.boardNumber,
      title: row.title,
      status: row.status,
      meetingOn: row.meetingOn,
      rowVersion: row.rowVersion,
      managementActions: row.managementActions,
      decisionsRequiringAttention: row.decisionsRequiringAttention,
      reportSnapshot: row.reportSnapshot,
    },
    published,
    publicationMeta: latest
      ? { version: latest.version, publishedAt: latest.publishedAt, publishedBy: latest.publishedBy.name, contentSha256: latest.contentSha256 }
      : null,
    preview,
    workflow: row.instances[0] ?? null,
    canPrepare: canViewDrafts(ctx),
  };
}

/** Lists report snapshots eligible for a new board record (prepare permission). */
export async function listSnapshotsForBoardPrepare(ctx: RequestContext) {
  requirePermission(ctx, "reporting.board.prepare");
  const rows = await getDb().reportSnapshot.findMany({
    where: { organizationId: ctx.organizationId },
    orderBy: { capturedAt: "desc" },
    take: 50,
    select: { id: true, label: true, capturedAt: true, metricsVersion: true },
  });
  return { snapshots: rows };
}

export async function assertPublishedBoardImmutable(db: Tx, boardRecordId: string): Promise<void> {
  const pub = await db.boardRecordPublication.findFirst({ where: { boardRecordId } });
  if (!pub) return;
  const row = await db.boardRecord.findFirst({ where: { id: boardRecordId }, select: { status: true } });
  if (row?.status === "PUBLISHED") {
    throw conflict("Published board records cannot be changed.");
  }
}