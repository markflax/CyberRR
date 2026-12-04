import type { ChangeStatus, FindingSeverity } from "@/generated/prisma/enums";
import { recordAudit } from "@/server/audit/audit";
import { requirePermission, type RequestContext } from "@/server/authz/authorize";
import { getDb, type Db, type Tx } from "@/server/db";
import { conflict, forbidden, notFound, validation, workflow } from "@/server/errors";
import { decisionProblem } from "@/server/domains/methodology/rules";
import { DEFAULT_PRIORITIZATION_WEIGHTS, parsePrioritizationWeights } from "@/server/domains/prioritization/engine";
import { levelsForMatrixSize, MATRIX_CATALOG } from "@/server/domains/scoring/matrices";
import { parse } from "@/server/validation";
import {
  decisionSchema,
  findingDefaultProposalSchema,
  nextVersion,
  normalizedPrioritizationWeights,
  prioritizationChanged,
  prioritizationProposalSchema,
  scoringModelSelectionSchema,
} from "./rules";

function assertDecidable(change: { status: ChangeStatus; createdById: string | null }, userId: string) {
  const problem = decisionProblem(change, userId);
  if (problem === "NOT_PENDING") throw workflow("This change is no longer awaiting a decision.");
  if (problem === "SELF") throw forbidden("Segregation of duties: the person who proposed a change cannot approve or reject it.");
}

/** Ensures 3×3, 4×4 and 5×5 models exist for the organization, each with an active v1 methodology. */
export async function ensureScoringModelCatalog(db: Db | Tx, organizationId: string, effectiveFrom: Date) {
  for (const entry of MATRIX_CATALOG) {
    const existing = await db.scoringModel.findFirst({
      where: { organizationId, name: entry.name },
      select: { id: true },
    });
    if (existing) continue;
    const { likelihood, impact, bands } = levelsForMatrixSize(entry.size);
    const model = await db.scoringModel.create({
      data: { organizationId, name: entry.name, description: entry.description, matrixSize: entry.size },
    });
    await db.scoringModelVersion.create({
      data: {
        organizationId,
        scoringModelId: model.id,
        version: 1,
        isActive: true,
        status: "ACTIVE",
        effectiveFrom,
        changeSummary: `Initial ${entry.name} methodology.`,
        levels: {
          create: [
            ...likelihood.map((l) => ({ kind: "LIKELIHOOD" as const, ...l })),
            ...impact.map((l) => ({ kind: "IMPACT" as const, ...l })),
          ],
        },
        bands: { create: bands },
      },
    });
  }
}

export async function getActivePrioritizationWeights(db: Db | Tx, organizationId: string) {
  const row = await db.prioritizationRuleVersion.findFirst({
    where: { organizationId, isActive: true },
    select: { id: true, version: true, weights: true },
  });
  if (!row) throw workflow("No active prioritization rule set is configured.");
  return row;
}

export async function getConfigurationOverview(ctx: RequestContext) {
  requirePermission(ctx, "risk.view");
  const db = getDb();
  await ensureScoringModelCatalog(db, ctx.organizationId, new Date());
  const org = await db.organization.findFirstOrThrow({
    where: { id: ctx.organizationId },
    select: {
      activeRiskScoringModelId: true,
      activeRiskScoringModel: { select: { id: true, name: true, matrixSize: true } },
    },
  });
  const [models, prioritization, findingDefaults, pendingModel, pendingPrior, pendingFinding] = await Promise.all([
    db.scoringModel.findMany({
      where: { organizationId: ctx.organizationId },
      orderBy: { name: "asc" },
      include: {
        versions: {
          where: { isActive: true },
          select: { id: true, version: true, bands: { select: { rating: true, minScore: true, maxScore: true }, orderBy: { minScore: "asc" } } },
        },
      },
    }),
    db.prioritizationRuleVersion.findMany({
      where: { organizationId: ctx.organizationId },
      orderBy: { version: "desc" },
      select: {
        id: true,
        version: true,
        status: true,
        isActive: true,
        weights: true,
        changeSummary: true,
        createdAt: true,
        createdById: true,
        createdBy: { select: { name: true } },
      },
    }),
    db.findingRuleDefaultVersion.findMany({
      where: { organizationId: ctx.organizationId },
      orderBy: { version: "desc" },
      select: {
        id: true,
        version: true,
        status: true,
        isActive: true,
        defaultSeverity: true,
        changeSummary: true,
        createdAt: true,
        createdById: true,
        createdBy: { select: { name: true } },
      },
    }),
    db.riskScoringModelSelection.findFirst({ where: { organizationId: ctx.organizationId, status: "PENDING_APPROVAL" }, include: { scoringModel: { select: { name: true } }, createdBy: { select: { name: true } } } }),
    db.prioritizationRuleVersion.findFirst({ where: { organizationId: ctx.organizationId, status: "PENDING_APPROVAL" }, include: { createdBy: { select: { name: true } } } }),
    db.findingRuleDefaultVersion.findFirst({ where: { organizationId: ctx.organizationId, status: "PENDING_APPROVAL" }, include: { createdBy: { select: { name: true } } } }),
  ]);
  const activePrior = prioritization.find((p) => p.isActive);
  return {
    activeScoringModel: org.activeRiskScoringModel,
    models,
    prioritization,
    activePrioritizationWeights: activePrior ? parsePrioritizationWeights(activePrior.weights) : DEFAULT_PRIORITIZATION_WEIGHTS,
    findingDefaults,
    pending: { model: pendingModel, prioritization: pendingPrior, findingDefault: pendingFinding },
  };
}

export async function proposeScoringModelChange(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "methodology.edit");
  const input = parse(scoringModelSelectionSchema, raw);
  const db = getDb();
  const pending = await db.riskScoringModelSelection.findFirst({ where: { organizationId: ctx.organizationId, status: "PENDING_APPROVAL" } });
  if (pending) throw workflow("A scoring model change is already awaiting approval.");
  const model = await db.scoringModel.findFirst({ where: { id: input.scoringModelId, organizationId: ctx.organizationId } });
  if (!model) throw validation("Choose a scoring model defined in this organization.", [{ path: "scoringModelId", message: "Unknown scoring model." }]);
  const org = await db.organization.findFirst({ where: { id: ctx.organizationId }, select: { activeRiskScoringModelId: true } });
  if (org?.activeRiskScoringModelId === model.id) throw validation("That model is already active for new risk assessments.", []);
  const activeVersion = await db.scoringModelVersion.findFirst({
    where: { scoringModelId: model.id, isActive: true },
    select: { id: true },
  });
  if (!activeVersion) throw workflow("That scoring model has no approved methodology version.");

  return db.$transaction(async (tx) => {
    const row = await tx.riskScoringModelSelection.create({
      data: {
        organizationId: ctx.organizationId,
        scoringModelId: model.id,
        status: "PENDING_APPROVAL",
        changeSummary: input.changeSummary,
        createdById: ctx.userId,
      },
    });
    await recordAudit(tx, ctx, {
      action: "assessment_config.scoring_model_proposed",
      recordType: "RiskScoringModelSelection",
      recordId: row.id,
      recordLabel: model.name,
      newValues: { scoringModelId: model.id, status: "PENDING_APPROVAL" },
      rationale: input.rationale,
    });
    return { id: row.id };
  });
}

export async function decideScoringModelChange(ctx: RequestContext, selectionId: string, raw: unknown) {
  requirePermission(ctx, "methodology.approve");
  const input = parse(decisionSchema, raw);
  const db = getDb();
  const row = await db.riskScoringModelSelection.findFirst({
    where: { id: selectionId, organizationId: ctx.organizationId },
    include: { scoringModel: { select: { name: true } } },
  });
  if (!row) throw notFound("Scoring model proposal");
  assertDecidable(row, ctx.userId);

  if (input.decision === "REJECT") {
    return db.$transaction(async (tx) => {
      const rejected = await tx.riskScoringModelSelection.updateMany({
        where: { id: row.id, status: "PENDING_APPROVAL" },
        data: { status: "REJECTED", rejectedById: ctx.userId, rejectedAt: new Date(), decisionRationale: input.rationale },
      });
      if (rejected.count !== 1) throw conflict("This change has already been decided. Reload the page.");
      await recordAudit(tx, ctx, {
        action: "assessment_config.scoring_model_rejected",
        recordType: "RiskScoringModelSelection",
        recordId: row.id,
        recordLabel: row.scoringModel.name,
        previousValues: { status: "PENDING_APPROVAL" },
        newValues: { status: "REJECTED" },
        rationale: input.rationale,
      });
      return { decision: "REJECTED" as const };
    });
  }

  return db.$transaction(async (tx) => {
    const now = new Date();
    const activated = await tx.riskScoringModelSelection.updateMany({
      where: { id: row.id, status: "PENDING_APPROVAL" },
      data: { approvedById: ctx.userId, approvedAt: now, decisionRationale: input.rationale, status: "SUPERSEDED" },
    });
    if (activated.count !== 1) throw conflict("This change has already been decided. Reload the page.");
    await tx.organization.update({
      where: { id: ctx.organizationId },
      data: { activeRiskScoringModelId: row.scoringModelId },
    });
    await recordAudit(tx, ctx, {
      action: "assessment_config.scoring_model_approved",
      recordType: "RiskScoringModelSelection",
      recordId: row.id,
      recordLabel: row.scoringModel.name,
      newValues: { activeRiskScoringModelId: row.scoringModelId },
      rationale: input.rationale,
    });
    return { decision: "APPROVED" as const };
  });
}

export async function proposePrioritizationChange(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "methodology.edit");
  const input = parse(prioritizationProposalSchema, raw);
  const db = getDb();
  const pending = await db.prioritizationRuleVersion.findFirst({ where: { organizationId: ctx.organizationId, status: "PENDING_APPROVAL" } });
  if (pending) throw workflow("A prioritization change is already awaiting approval.");
  const active = await getActivePrioritizationWeights(db, ctx.organizationId);
  const { merged, problems } = normalizedPrioritizationWeights(input.weights);
  if (problems.length > 0) throw validation("The proposed weights are not valid.", problems.map((message) => ({ path: "weights", message })));
  if (!prioritizationChanged(parsePrioritizationWeights(active.weights) as unknown as Record<string, number>, merged as unknown as Record<string, number>)) {
    throw validation("The proposal does not change the prioritization weights.", []);
  }

  return db.$transaction(async (tx) => {
    const latest = await tx.prioritizationRuleVersion.findMany({ where: { organizationId: ctx.organizationId }, select: { version: true } });
    const version = nextVersion(latest.map((v) => v.version));
    const row = await tx.prioritizationRuleVersion.create({
      data: {
        organizationId: ctx.organizationId,
        version,
        isActive: false,
        status: "PENDING_APPROVAL",
        effectiveFrom: new Date(),
        weights: { ...merged },
        changeSummary: input.changeSummary,
        createdById: ctx.userId,
      },
    });
    await recordAudit(tx, ctx, {
      action: "assessment_config.prioritization_proposed",
      recordType: "PrioritizationRuleVersion",
      recordId: row.id,
      recordLabel: `Prioritization v${version}`,
      newValues: { version, status: "PENDING_APPROVAL", weights: merged },
      rationale: input.rationale,
    });
    return { id: row.id, version };
  });
}

export async function decidePrioritizationChange(ctx: RequestContext, versionId: string, raw: unknown) {
  requirePermission(ctx, "methodology.approve");
  const input = parse(decisionSchema, raw);
  const db = getDb();
  const row = await db.prioritizationRuleVersion.findFirst({ where: { id: versionId, organizationId: ctx.organizationId } });
  if (!row) throw notFound("Prioritization version");
  assertDecidable(row, ctx.userId);

  if (input.decision === "REJECT") {
    return db.$transaction(async (tx) => {
      const rejected = await tx.prioritizationRuleVersion.updateMany({
        where: { id: row.id, status: "PENDING_APPROVAL" },
        data: { status: "REJECTED", rejectedById: ctx.userId, rejectedAt: new Date(), decisionRationale: input.rationale },
      });
      if (rejected.count !== 1) throw conflict("This change has already been decided. Reload the page.");
      await recordAudit(tx, ctx, {
        action: "assessment_config.prioritization_rejected",
        recordType: "PrioritizationRuleVersion",
        recordId: row.id,
        recordLabel: `Prioritization v${row.version}`,
        newValues: { status: "REJECTED" },
        rationale: input.rationale,
      });
      return { decision: "REJECTED" as const };
    });
  }

  return db.$transaction(async (tx) => {
    const now = new Date();
    await tx.prioritizationRuleVersion.updateMany({
      where: { organizationId: ctx.organizationId, isActive: true },
      data: { isActive: false, status: "SUPERSEDED" },
    });
    const activated = await tx.prioritizationRuleVersion.updateMany({
      where: { id: row.id, status: "PENDING_APPROVAL" },
      data: { status: "ACTIVE", isActive: true, effectiveFrom: now, approvedById: ctx.userId, approvedAt: now, decisionRationale: input.rationale },
    });
    if (activated.count !== 1) throw conflict("This change has already been decided. Reload the page.");
    await recordAudit(tx, ctx, {
      action: "assessment_config.prioritization_approved",
      recordType: "PrioritizationRuleVersion",
      recordId: row.id,
      recordLabel: `Prioritization v${row.version}`,
      newValues: { status: "ACTIVE", isActive: true },
      rationale: input.rationale,
    });
    return { decision: "APPROVED" as const };
  });
}

export async function proposeFindingDefaultChange(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "methodology.edit");
  const input = parse(findingDefaultProposalSchema, raw);
  const db = getDb();
  const pending = await db.findingRuleDefaultVersion.findFirst({ where: { organizationId: ctx.organizationId, status: "PENDING_APPROVAL" } });
  if (pending) throw workflow("A finding default change is already awaiting approval.");
  const active = await db.findingRuleDefaultVersion.findFirst({ where: { organizationId: ctx.organizationId, isActive: true } });
  if (active && active.defaultSeverity === input.defaultSeverity) throw validation("The proposal does not change the default severity.", []);

  return db.$transaction(async (tx) => {
    const latest = await tx.findingRuleDefaultVersion.findMany({ where: { organizationId: ctx.organizationId }, select: { version: true } });
    const version = nextVersion(latest.map((v) => v.version));
    const row = await tx.findingRuleDefaultVersion.create({
      data: {
        organizationId: ctx.organizationId,
        version,
        isActive: false,
        status: "PENDING_APPROVAL",
        effectiveFrom: new Date(),
        defaultSeverity: input.defaultSeverity as FindingSeverity,
        changeSummary: input.changeSummary,
        createdById: ctx.userId,
      },
    });
    await recordAudit(tx, ctx, {
      action: "assessment_config.finding_default_proposed",
      recordType: "FindingRuleDefaultVersion",
      recordId: row.id,
      recordLabel: `Finding defaults v${version}`,
      newValues: { version, defaultSeverity: input.defaultSeverity },
      rationale: input.rationale,
    });
    return { id: row.id, version };
  });
}

export async function decideFindingDefaultChange(ctx: RequestContext, versionId: string, raw: unknown) {
  requirePermission(ctx, "methodology.approve");
  const input = parse(decisionSchema, raw);
  const db = getDb();
  const row = await db.findingRuleDefaultVersion.findFirst({ where: { id: versionId, organizationId: ctx.organizationId } });
  if (!row) throw notFound("Finding default version");
  assertDecidable(row, ctx.userId);

  if (input.decision === "REJECT") {
    return db.$transaction(async (tx) => {
      const rejected = await tx.findingRuleDefaultVersion.updateMany({
        where: { id: row.id, status: "PENDING_APPROVAL" },
        data: { status: "REJECTED", rejectedById: ctx.userId, rejectedAt: new Date(), decisionRationale: input.rationale },
      });
      if (rejected.count !== 1) throw conflict("This change has already been decided. Reload the page.");
      await recordAudit(tx, ctx, {
        action: "assessment_config.finding_default_rejected",
        recordType: "FindingRuleDefaultVersion",
        recordId: row.id,
        recordLabel: `Finding defaults v${row.version}`,
        newValues: { status: "REJECTED" },
        rationale: input.rationale,
      });
      return { decision: "REJECTED" as const };
    });
  }

  return db.$transaction(async (tx) => {
    const now = new Date();
    await tx.findingRuleDefaultVersion.updateMany({
      where: { organizationId: ctx.organizationId, isActive: true },
      data: { isActive: false, status: "SUPERSEDED" },
    });
    const activated = await tx.findingRuleDefaultVersion.updateMany({
      where: { id: row.id, status: "PENDING_APPROVAL" },
      data: { status: "ACTIVE", isActive: true, effectiveFrom: now, approvedById: ctx.userId, approvedAt: now, decisionRationale: input.rationale },
    });
    if (activated.count !== 1) throw conflict("This change has already been decided. Reload the page.");
    await recordAudit(tx, ctx, {
      action: "assessment_config.finding_default_approved",
      recordType: "FindingRuleDefaultVersion",
      recordId: row.id,
      recordLabel: `Finding defaults v${row.version}`,
      newValues: { status: "ACTIVE", defaultSeverity: row.defaultSeverity },
      rationale: input.rationale,
    });
    return { decision: "APPROVED" as const };
  });
}