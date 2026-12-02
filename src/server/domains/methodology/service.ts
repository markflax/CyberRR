import type { ChangeStatus } from "@/generated/prisma/enums";
import { recordAudit } from "@/server/audit/audit";
import { requirePermission, riskVisibilityWhere, type RequestContext } from "@/server/authz/authorize";
import { getDb, type Db, type Tx } from "@/server/db";
import { conflict, forbidden, notFound, validation, workflow } from "@/server/errors";
import type { AppetiteStatementDef } from "@/server/domains/appetite/evaluate";
import { validateDefinition } from "@/server/domains/scoring/engine";
import { getActiveScoringDefinition, loadScoringDefinition } from "@/server/domains/scoring/repository";
import { parse } from "@/server/validation";
import {
  ENTERPRISE_SCOPE,
  appetiteChanged,
  appetiteDraftProblems,
  appetiteDraftSchema,
  appetiteProposalSchema,
  applyScoringProposal,
  decisionProblem,
  decisionSchema,
  describeScoringChanges,
  nextVersion,
  scoringProposalProblems,
  scoringProposalSchema,
  simulateAppetiteImpact,
  type AppetiteDraft,
} from "./rules";

/**
 * Methodology and appetite governance.
 *
 * - Editing is proposing. A proposal is stored as a new version or statement in PENDING_APPROVAL
 *   and changes nothing else.
 * - Only a different person with methodology.approve can activate it. Activation supersedes the
 *   one in force for the same scope, in the same transaction, so there is never more than one.
 * - Assessments keep the version and statement they were scored with. Nothing is recalculated.
 * - The preview is a simulation. It reads risks and writes nothing.
 */

// ───────────────────────────── Scoring methodology ─────────────────────────────

export async function proposeScoringChange(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "methodology.edit");
  const input = parse(scoringProposalSchema, raw);
  const db = getDb();
  const active = await getActiveScoringDefinition(db, ctx.organizationId);
  const activeRow = await db.scoringModelVersion.findFirst({
    where: { organizationId: ctx.organizationId, isActive: true },
    select: { scoringModelId: true },
  });
  if (!activeRow) throw workflow("No active scoring methodology is configured for this organization.");

  const pending = await db.scoringModelVersion.findFirst({
    where: { scoringModelId: activeRow.scoringModelId, status: "PENDING_APPROVAL" },
    select: { version: true },
  });
  if (pending) {
    throw workflow(`Version ${pending.version} of the scoring methodology is already awaiting approval. Approve or reject it before proposing another change.`);
  }

  const proposed = applyScoringProposal(active, input);
  const problems = scoringProposalProblems(input, proposed);
  if (problems.length > 0) {
    throw validation("The proposed methodology is not valid.", problems.map((message) => ({ path: "methodology", message })));
  }
  const changes = describeScoringChanges(active, proposed);
  if (changes.length === 0) throw validation("The proposal does not change the methodology.", []);

  const now = new Date();
  return db.$transaction(async (tx) => {
    const latest = await tx.scoringModelVersion.findMany({
      where: { scoringModelId: activeRow.scoringModelId },
      select: { version: true },
    });
    const version = nextVersion(latest.map((v) => v.version));
    const row = await tx.scoringModelVersion.create({
      data: {
        organizationId: ctx.organizationId,
        scoringModelId: activeRow.scoringModelId,
        version,
        isActive: false,
        status: "PENDING_APPROVAL",
        effectiveFrom: now,
        changeSummary: input.changeSummary,
        createdById: ctx.userId,
        levels: {
          create: [
            ...input.likelihoodLevels.map((l) => ({ kind: "LIKELIHOOD" as const, value: l.value, label: l.label, definition: l.definition })),
            ...input.impactLevels.map((l) => ({ kind: "IMPACT" as const, value: l.value, label: l.label, definition: l.definition })),
          ],
        },
        bands: { create: proposed.bands.map((b) => ({ rating: b.rating, minScore: b.minScore, maxScore: b.maxScore })) },
      },
    });
    await recordAudit(tx, ctx, {
      action: "methodology.version_proposed",
      recordType: "ScoringModelVersion",
      recordId: row.id,
      recordLabel: `${active.modelName} v${version}`,
      newValues: { version, status: "PENDING_APPROVAL", changes, bands: proposed.bands },
      rationale: input.rationale,
    });
    return { id: row.id, version };
  });
}

export async function decideScoringChange(ctx: RequestContext, versionId: string, raw: unknown) {
  requirePermission(ctx, "methodology.approve");
  const input = parse(decisionSchema, raw);
  const db = getDb();
  const row = await db.scoringModelVersion.findFirst({
    where: { id: versionId, organizationId: ctx.organizationId },
    select: {
      id: true,
      version: true,
      status: true,
      createdById: true,
      scoringModelId: true,
      scoringModel: { select: { name: true } },
    },
  });
  if (!row) throw notFound("Methodology version");
  assertDecidable(row, ctx.userId);
  const label = `${row.scoringModel.name} v${row.version}`;

  if (input.decision === "REJECT") {
    return db.$transaction(async (tx) => {
      const rejected = await tx.scoringModelVersion.updateMany({
        where: { id: row.id, status: "PENDING_APPROVAL" },
        data: { status: "REJECTED", rejectedById: ctx.userId, rejectedAt: new Date(), decisionRationale: input.rationale },
      });
      if (rejected.count !== 1) throw conflict("This change has already been decided. Reload the page.");
      await recordAudit(tx, ctx, {
        action: "methodology.version_rejected",
        recordType: "ScoringModelVersion",
        recordId: row.id,
        recordLabel: label,
        previousValues: { status: "PENDING_APPROVAL" },
        newValues: { status: "REJECTED" },
        rationale: input.rationale,
      });
      return { id: row.id, version: row.version, decision: "REJECTED" as const };
    });
  }

  // Approving re-checks the stored definition, so a version that was never valid cannot be activated.
  const definition = await loadScoringDefinition(db, ctx.organizationId, row.id);
  const problems = validateDefinition(definition);
  if (problems.length > 0) throw workflow(`This version cannot be activated: ${problems.join(" ")}`);

  return db.$transaction(async (tx) => {
    const previous = await tx.scoringModelVersion.findFirst({
      where: { scoringModelId: row.scoringModelId, isActive: true },
      select: { id: true, version: true },
    });
    const now = new Date();
    // Supersede first: the partial unique index allows only one active version per model.
    await tx.scoringModelVersion.updateMany({
      where: { scoringModelId: row.scoringModelId, isActive: true },
      data: { isActive: false, status: "SUPERSEDED" },
    });
    const activated = await tx.scoringModelVersion.updateMany({
      where: { id: row.id, status: "PENDING_APPROVAL" },
      data: {
        status: "ACTIVE",
        isActive: true,
        effectiveFrom: now,
        approvedById: ctx.userId,
        approvedAt: now,
        decisionRationale: input.rationale,
      },
    });
    if (activated.count !== 1) throw conflict("This change has already been decided. Reload the page.");
    await recordAudit(tx, ctx, {
      action: "methodology.version_approved",
      recordType: "ScoringModelVersion",
      recordId: row.id,
      recordLabel: label,
      previousValues: { status: "PENDING_APPROVAL", supersedes: previous ? `v${previous.version}` : null },
      newValues: { status: "ACTIVE", isActive: true, supersededVersion: previous?.version ?? null },
      rationale: input.rationale,
    });
    return { id: row.id, version: row.version, decision: "APPROVED" as const };
  });
}

// ───────────────────────────── Appetite ─────────────────────────────

async function resolveScope(db: Db | Tx, organizationId: string, scope: string): Promise<string | null> {
  if (scope === ENTERPRISE_SCOPE) return null;
  const category = await db.riskCategory.findFirst({
    where: { id: scope, organizationId, status: "ACTIVE" },
    select: { id: true },
  });
  if (!category) {
    throw validation("Choose a category or the enterprise scope.", [{ path: "scope", message: "This category is not available in this organization." }]);
  }
  return category.id;
}

async function scopeLabel(db: Db | Tx, categoryId: string | null): Promise<string> {
  if (categoryId === null) return "All categories (enterprise)";
  const category = await db.riskCategory.findUnique({ where: { id: categoryId }, select: { name: true } });
  return category?.name ?? "Unknown category";
}

export async function proposeAppetiteChange(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "methodology.edit");
  const input = parse(appetiteProposalSchema, raw);
  const problems = appetiteDraftProblems(input);
  if (problems.length > 0) throw validation(problems[0]!, [{ path: "toleranceMaxScore", message: problems[0]! }]);
  const db = getDb();
  const categoryId = await resolveScope(db, ctx.organizationId, input.scope);

  const pending = await db.appetiteStatement.findFirst({
    where: { organizationId: ctx.organizationId, categoryId, status: "PENDING_APPROVAL" },
    select: { id: true },
  });
  if (pending) throw workflow("A change to the appetite for this scope is already awaiting approval. Approve or reject it first.");

  const current = await db.appetiteStatement.findFirst({
    where: { organizationId: ctx.organizationId, categoryId, isActive: true },
    select: { name: true, statement: true, appetiteMaxScore: true, toleranceMaxScore: true },
  });
  if (!appetiteChanged(current, input)) throw validation("The proposal does not change the appetite statement for this scope.", []);

  const label = `${await scopeLabel(db, categoryId)}: ${input.name}`;
  return db.$transaction(async (tx) => {
    const existing = await tx.appetiteStatement.findMany({
      where: { organizationId: ctx.organizationId, categoryId },
      select: { version: true },
    });
    const version = nextVersion(existing.map((s) => s.version));
    const row = await tx.appetiteStatement.create({
      data: {
        organizationId: ctx.organizationId,
        categoryId,
        name: input.name,
        statement: input.statement,
        appetiteMaxScore: input.appetiteMaxScore,
        toleranceMaxScore: input.toleranceMaxScore,
        version,
        isActive: false,
        status: "PENDING_APPROVAL",
        changeSummary: input.changeSummary,
        effectiveFrom: new Date(),
        createdById: ctx.userId,
      },
    });
    await recordAudit(tx, ctx, {
      action: "appetite.statement_proposed",
      recordType: "AppetiteStatement",
      recordId: row.id,
      recordLabel: label,
      previousValues: current ? { appetiteMaxScore: current.appetiteMaxScore, toleranceMaxScore: current.toleranceMaxScore } : undefined,
      newValues: {
        version,
        status: "PENDING_APPROVAL",
        appetiteMaxScore: input.appetiteMaxScore,
        toleranceMaxScore: input.toleranceMaxScore,
      },
      rationale: input.rationale,
    });
    return { id: row.id, version };
  });
}

export async function decideAppetiteChange(ctx: RequestContext, statementId: string, raw: unknown) {
  requirePermission(ctx, "methodology.approve");
  const input = parse(decisionSchema, raw);
  const db = getDb();
  const row = await db.appetiteStatement.findFirst({
    where: { id: statementId, organizationId: ctx.organizationId },
    select: { id: true, name: true, version: true, status: true, createdById: true, categoryId: true },
  });
  if (!row) throw notFound("Appetite statement");
  assertDecidable(row, ctx.userId);
  const label = `${row.name} v${row.version}`;

  if (input.decision === "REJECT") {
    return db.$transaction(async (tx) => {
      const rejected = await tx.appetiteStatement.updateMany({
        where: { id: row.id, status: "PENDING_APPROVAL" },
        data: { status: "REJECTED", rejectedById: ctx.userId, rejectedAt: new Date(), decisionRationale: input.rationale },
      });
      if (rejected.count !== 1) throw conflict("This change has already been decided. Reload the page.");
      await recordAudit(tx, ctx, {
        action: "appetite.statement_rejected",
        recordType: "AppetiteStatement",
        recordId: row.id,
        recordLabel: label,
        previousValues: { status: "PENDING_APPROVAL" },
        newValues: { status: "REJECTED" },
        rationale: input.rationale,
      });
      return { id: row.id, version: row.version, decision: "REJECTED" as const };
    });
  }

  return db.$transaction(async (tx) => {
    const previous = await tx.appetiteStatement.findFirst({
      where: { organizationId: ctx.organizationId, categoryId: row.categoryId, isActive: true },
      select: { id: true, version: true },
    });
    const now = new Date();
    await tx.appetiteStatement.updateMany({
      where: { organizationId: ctx.organizationId, categoryId: row.categoryId, isActive: true },
      data: { isActive: false, status: "SUPERSEDED" },
    });
    const activated = await tx.appetiteStatement.updateMany({
      where: { id: row.id, status: "PENDING_APPROVAL" },
      data: {
        status: "ACTIVE",
        isActive: true,
        effectiveFrom: now,
        approvedById: ctx.userId,
        approvedAt: now,
        decisionRationale: input.rationale,
      },
    });
    if (activated.count !== 1) throw conflict("This change has already been decided. Reload the page.");
    await recordAudit(tx, ctx, {
      action: "appetite.statement_approved",
      recordType: "AppetiteStatement",
      recordId: row.id,
      recordLabel: label,
      previousValues: { status: "PENDING_APPROVAL", supersededVersion: previous?.version ?? null },
      newValues: { status: "ACTIVE", isActive: true },
      rationale: input.rationale,
    });
    return { id: row.id, version: row.version, decision: "APPROVED" as const };
  });
}

/**
 * Simulated: shows which scored, open risks the caller can see would fall under a different
 * appetite status if this statement were in force now. Writes nothing. Risks the caller cannot
 * see are not counted, and the result says so.
 */
export async function previewAppetiteChange(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "methodology.edit");
  const draft: AppetiteDraft = parse(appetiteDraftSchema, raw);
  const problems = appetiteDraftProblems(draft);
  if (problems.length > 0) throw validation(problems[0]!, [{ path: "toleranceMaxScore", message: problems[0]! }]);
  const db = getDb();
  const categoryId = await resolveScope(db, ctx.organizationId, draft.scope);

  const inForce: AppetiteStatementDef[] = await db.appetiteStatement.findMany({
    where: { organizationId: ctx.organizationId, isActive: true },
    select: { id: true, name: true, categoryId: true, appetiteMaxScore: true, toleranceMaxScore: true, version: true },
  });
  const proposed: AppetiteStatementDef = {
    id: "proposed",
    name: draft.name,
    categoryId,
    appetiteMaxScore: draft.appetiteMaxScore,
    toleranceMaxScore: draft.toleranceMaxScore,
    version: 0,
  };
  const risks = await db.risk.findMany({
    where: {
      AND: [
        riskVisibilityWhere(ctx),
        { organizationId: ctx.organizationId, isArchived: false, lifecycleStatus: { not: "CLOSED" }, residualScore: { not: null } },
      ],
    },
    select: { id: true, riskNumber: true, title: true, categoryId: true, residualScore: true },
    orderBy: { riskNumber: "asc" },
  });

  const impact = simulateAppetiteImpact({ risks, inForce, proposed });
  return {
    simulated: true as const,
    scope: await scopeLabel(db, categoryId),
    appetiteMaxScore: draft.appetiteMaxScore,
    toleranceMaxScore: draft.toleranceMaxScore,
    ...impact,
  };
}

// ───────────────────────────── Shared ─────────────────────────────

function assertDecidable(change: { status: ChangeStatus; createdById: string | null }, userId: string) {
  const problem = decisionProblem(change, userId);
  if (problem === "NOT_PENDING") throw workflow("This change is no longer awaiting a decision.");
  if (problem === "SELF") {
    throw forbidden("Segregation of duties: the person who proposed a change cannot approve or reject it.");
  }
}
