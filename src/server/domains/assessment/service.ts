import type { Prisma } from "@/generated/prisma/client";
import { diff, recordAudit } from "@/server/audit/audit";
import {
  approvalBlocker,
  requireOnRisk,
  requirePermission,
  riskVisibilityWhere,
  type RequestContext,
} from "@/server/authz/authorize";
import { getDb, type Db, type Tx } from "@/server/db";
import { conflict, forbidden, notFound, validation, workflow } from "@/server/errors";
import { evaluateAppetite, selectStatement, type AppetiteEvaluation } from "@/server/domains/appetite/evaluate";
import { latestReviewedResults } from "@/server/domains/controltest/service";
import { resolveReassessmentFlags } from "@/server/domains/exception/reassessment";
import { allocateIdentifier } from "@/server/domains/ids";
import { ScoringError, aggregateImpact, scoreIfComplete, type ScoringDefinition } from "@/server/domains/scoring/engine";
import { getActivePrioritizationWeights } from "@/server/domains/assessment-config/service";
import {
  computePriorityFromAssessment,
  factorMapFromRows,
  riskHasCrownJewelExposure,
} from "@/server/domains/prioritization/apply";
import { computeRiskTrend } from "@/server/domains/prioritization/trend";
import { getActiveScoringDefinition, loadScoringDefinition } from "@/server/domains/scoring/repository";
import { ASSESSABLE_STATES, WORKFLOW_VERSION, canTransition, label } from "@/server/domains/workflow/lifecycle";
import { parse, toDateOrNull, todayUtc } from "@/server/validation";
import { submissionIssues, type AssessmentFacts } from "./rules";
import { relyOnLibraryEvidence } from "@/server/domains/evidence/service";
import { approvalDecisionSchema, assessmentDraftSchema, type AssessmentDraftInput } from "./schemas";

const ASSESSMENT_INCLUDE = {
  risk: true,
  impactRatings: true,
  controls: { include: { control: true, evidence: { select: { evidenceNumber: true } } } },
  factorRatings: true,
  scoringModelVersion: { include: { scoringModel: true } },
} satisfies Prisma.RiskAssessmentInclude;

export type AssessmentWithRelations = Prisma.RiskAssessmentGetPayload<{ include: typeof ASSESSMENT_INCLUDE }>;

async function loadAssessment(db: Db | Tx, ctx: RequestContext, assessmentId: string): Promise<AssessmentWithRelations> {
  const assessment = await db.riskAssessment.findFirst({
    where: { id: assessmentId, organizationId: ctx.organizationId },
    include: ASSESSMENT_INCLUDE,
  });
  if (!assessment) throw notFound("Assessment");
  return assessment;
}

/** Content fields carried from the previous assessment into a new draft so reassessment starts from the last position. */
const CARRIED_FIELDS = [
  "scenario",
  "affectedContext",
  "threats",
  "vulnerabilities",
  "predisposingConditions",
  "inherentLikelihood",
  "inherentLikelihoodRationale",
  "inherentImpactRationale",
  "residualLikelihood",
  "residualImpact",
  "residualRationale",
  "overrideRationale",
  "treatmentStrategy",
  "treatmentRationale",
  "treatmentAction",
  "treatmentOwnerId",
  "treatmentTargetDate",
  "targetLikelihood",
  "targetImpact",
  "targetRationale",
  "confidence",
  "assumptions",
  "evidenceSummary",
] as const;

// ───────────────────────────── Appetite ─────────────────────────────

export async function evaluateAppetiteForRisk(
  db: Db | Tx,
  organizationId: string,
  categoryId: string,
  residualScore: number | null,
): Promise<AppetiteEvaluation> {
  const statements = await db.appetiteStatement.findMany({
    where: { organizationId, isActive: true, effectiveFrom: { lte: new Date() } },
  });
  return evaluateAppetite(residualScore, selectStatement(statements, categoryId));
}

// ───────────────────────────── Start ─────────────────────────────

export async function startAssessment(ctx: RequestContext, riskId: string) {
  const db = getDb();
  const risk = await db.risk.findFirst({
    where: { id: riskId, organizationId: ctx.organizationId },
    include: { controls: true },
  });
  requireOnRisk(ctx, "risk.assess", risk);
  const r = risk!;
  if (r.isArchived) throw workflow("Archived risks cannot be assessed.");

  const open = await db.riskAssessment.findFirst({ where: { riskId: r.id, status: { in: ["DRAFT", "SUBMITTED"] } } });
  if (open?.status === "DRAFT") return open;
  if (open?.status === "SUBMITTED") throw workflow("An assessment for this risk is already awaiting approval.");

  if (!r.ownerId) throw workflow("Assign an accountable business risk owner before assessing this risk.");
  if (!ASSESSABLE_STATES.includes(r.lifecycleStatus)) {
    throw workflow(
      r.lifecycleStatus === "DRAFT"
        ? "Move this risk from Draft to Identified before starting an assessment."
        : `An assessment cannot be started while the risk is in ${label(r.lifecycleStatus)}.`,
    );
  }

  const definition = await getActiveScoringDefinition(db, ctx.organizationId);
  const previous = await db.riskAssessment.findFirst({
    where: { riskId: r.id },
    orderBy: { version: "desc" },
    include: { impactRatings: true, controls: true, factorRatings: true },
  });

  const carried: Record<string, unknown> = {};
  if (previous) for (const f of CARRIED_FIELDS) carried[f] = previous[f];
  const priorRatings = previous?.impactRatings.filter((x) => x.stage === "INHERENT") ?? [];
  const inherentImpact = priorRatings.length > 0 ? aggregateSafely(definition, priorRatings) : null;
  const inherent = scoreSafely(definition, previous?.inherentLikelihood, inherentImpact);
  const residual = scoreSafely(definition, previous?.residualLikelihood, previous?.residualImpact);
  const target = scoreSafely(definition, previous?.targetLikelihood, previous?.targetImpact);

  return db.$transaction(async (tx) => {
    const assessment = await tx.riskAssessment.create({
      data: {
        ...(carried as Prisma.RiskAssessmentUncheckedCreateInput),
        organizationId: ctx.organizationId,
        riskId: r.id,
        version: (previous?.version ?? 0) + 1,
        status: "DRAFT",
        scoringModelVersionId: definition.versionId,
        assessorId: ctx.userId,
        controlTestCheck: true,
        scenario: previous?.scenario ?? r.riskStatement,
        inherentImpact,
        inherentScore: inherent?.score ?? null,
        inherentRating: inherent?.rating ?? null,
        residualScore: residual?.score ?? null,
        residualRating: residual?.rating ?? null,
        targetScore: target?.score ?? null,
        targetRating: target?.rating ?? null,
        impactRatings: { create: priorRatings.map((x) => ({ stage: x.stage, dimension: x.dimension, level: x.level })) },
        controls: {
          create: previous
            ? previous.controls.map((c) => ({
                controlId: c.controlId,
                designEffectiveness: c.designEffectiveness,
                operatingEffectiveness: c.operatingEffectiveness,
                evidenceReference: c.evidenceReference,
              }))
            : r.controls.map((c) => ({ controlId: c.controlId })),
        },
        factorRatings: previous
          ? {
              create: previous.factorRatings.map((f) => ({
                organizationId: ctx.organizationId,
                kind: f.kind,
                level: f.level,
              })),
            }
          : undefined,
      },
    });
    await tx.risk.update({
      where: { id: r.id },
      data: {
        lifecycleStatus: "ASSESSMENT",
        assessmentState: "IN_PROGRESS",
        approvalStatus: "NONE",
        assessorId: ctx.userId,
        rowVersion: { increment: 1 },
      },
    });
    await recordAudit(tx, ctx, {
      action: "assessment.started",
      recordType: "RiskAssessment",
      recordId: assessment.id,
      recordLabel: `${r.riskNumber} assessment v${assessment.version}`,
      newValues: {
        riskId: r.id,
        version: assessment.version,
        scoringModelVersionId: definition.versionId,
        scoringModel: `${definition.modelName} v${definition.version}`,
        carriedFromVersion: previous?.version ?? null,
      },
    });
    if (r.lifecycleStatus !== "ASSESSMENT") {
      await recordAudit(tx, ctx, {
        action: "risk.lifecycle_changed",
        recordType: "Risk",
        recordId: r.id,
        recordLabel: r.riskNumber,
        previousValues: { lifecycleStatus: r.lifecycleStatus },
        newValues: { lifecycleStatus: "ASSESSMENT", workflowVersion: WORKFLOW_VERSION },
      });
    }
    return assessment;
  });
}

function scoreSafely(def: ScoringDefinition, likelihood: number | null | undefined, impact: number | null | undefined) {
  try {
    return scoreIfComplete(def, likelihood, impact);
  } catch {
    // Values carried from an assessment scored under a different scale are left unscored for the assessor to redo.
    return null;
  }
}

function aggregateSafely(def: ScoringDefinition, ratings: { dimension: AssessmentWithRelations["impactRatings"][number]["dimension"]; level: number }[]) {
  try {
    return aggregateImpact(def, ratings).impact;
  } catch {
    return null;
  }
}

// ───────────────────────────── Save draft ─────────────────────────────

const SCALAR_PATCH_FIELDS = [
  "scenario",
  "affectedContext",
  "threats",
  "vulnerabilities",
  "predisposingConditions",
  "inherentLikelihood",
  "inherentLikelihoodRationale",
  "inherentImpactRationale",
  "residualLikelihood",
  "residualImpact",
  "residualRationale",
  "overrideRationale",
  "treatmentStrategy",
  "treatmentRationale",
  "treatmentAction",
  "treatmentOwnerId",
  "targetLikelihood",
  "targetImpact",
  "targetRationale",
  "confidence",
  "assumptions",
  "evidenceSummary",
  "rationale",
] as const;

type ControlInput = NonNullable<AssessmentDraftInput["controls"]>[number];

/**
 * Saves the assessed controls in place: existing rows are updated, new ones created, and removed
 * ones deleted, unless evidence is linked to them, which is refused because evidence links are never
 * removed. A library evidence item selected for a control is checked (visible, current, classified
 * at or above the risk) and linked to the assessed control as its effectiveness evidence, in the
 * same transaction. Undefined keeps a row's current item; null clears the selection, while the link
 * stays on record.
 */
async function saveAssessedControls(tx: Tx, ctx: RequestContext, assessmentId: string, controls: readonly ControlInput[]) {
  const existing = await tx.assessmentControl.findMany({
    where: { assessmentId },
    select: { id: true, controlId: true, evidenceId: true, control: { select: { controlCode: true } }, _count: { select: { evidenceLinks: true } } },
  });
  const byControl = new Map(existing.map((e) => [e.controlId, e]));
  const kept = new Set(controls.map((c) => c.controlId));
  const removed = existing.filter((e) => !kept.has(e.controlId));
  const blocked = removed.filter((e) => e._count.evidenceLinks > 0);
  if (blocked.length > 0) {
    throw workflow(`Evidence is linked to ${blocked.map((b) => b.control.controlCode).join(", ")} in this assessment, so it cannot be removed. Keep it and rate it as not tested if it no longer applies.`, [
      { path: "step6", message: "A control with linked evidence cannot be removed from the assessment." },
    ]);
  }
  if (removed.length > 0) await tx.assessmentControl.deleteMany({ where: { id: { in: removed.map((r) => r.id) } } });
  for (const c of controls) {
    const prev = byControl.get(c.controlId);
    const evidenceId = c.evidenceId === undefined ? (prev?.evidenceId ?? null) : c.evidenceId;
    const data = {
      designEffectiveness: c.designEffectiveness,
      operatingEffectiveness: c.operatingEffectiveness,
      evidenceReference: c.evidenceReference ?? null,
      evidenceId,
      testOverrideRationale: c.testOverrideRationale ?? null,
    };
    const row = prev
      ? await tx.assessmentControl.update({ where: { id: prev.id }, data, select: { id: true } })
      : await tx.assessmentControl.create({ data: { assessmentId, controlId: c.controlId, ...data }, select: { id: true } });
    if (evidenceId && evidenceId !== prev?.evidenceId) {
      await relyOnLibraryEvidence(tx, ctx, evidenceId, { type: "ASSESSMENT_CONTROL", id: row.id });
    }
  }
}

export async function saveAssessmentDraft(ctx: RequestContext, assessmentId: string, raw: unknown) {
  const input = parse(assessmentDraftSchema, raw);
  const db = getDb();
  const current = await loadAssessment(db, ctx, assessmentId);
  requireOnRisk(ctx, "risk.assess", current.risk);
  if (current.status !== "DRAFT") throw workflow("Only a draft assessment can be edited.");

  const definition = await loadScoringDefinition(db, ctx.organizationId, current.scoringModelVersionId);

  const patch: Record<string, unknown> = {};
  for (const f of SCALAR_PATCH_FIELDS) if (input[f] !== undefined) patch[f] = input[f];
  if (input.treatmentTargetDate !== undefined) patch.treatmentTargetDate = toDateOrNull(input.treatmentTargetDate);
  if (input.nextAssessmentDate !== undefined) patch.nextAssessmentDate = toDateOrNull(input.nextAssessmentDate);
  if (input.wizardStep !== undefined) patch.wizardStep = Math.max(current.wizardStep, input.wizardStep);

  const merged = { ...current, ...patch } as typeof current;

  try {
    if (input.inherentImpactRatings !== undefined) {
      const dimensions = new Set(input.inherentImpactRatings.map((x) => x.dimension));
      if (dimensions.size !== input.inherentImpactRatings.length) throw validation("Each impact dimension can be rated only once.");
      patch.inherentImpact =
        input.inherentImpactRatings.length > 0 ? aggregateImpact(definition, input.inherentImpactRatings).impact : null;
      merged.inherentImpact = patch.inherentImpact as number | null;
    }
    const inherent = scoreIfComplete(definition, merged.inherentLikelihood, merged.inherentImpact);
    const residual = scoreIfComplete(definition, merged.residualLikelihood, merged.residualImpact);
    const target = scoreIfComplete(definition, merged.targetLikelihood, merged.targetImpact);
    Object.assign(patch, {
      inherentScore: inherent?.score ?? null,
      inherentRating: inherent?.rating ?? null,
      residualScore: residual?.score ?? null,
      residualRating: residual?.rating ?? null,
      targetScore: target?.score ?? null,
      targetRating: target?.rating ?? null,
    });
  } catch (e) {
    if (e instanceof ScoringError) throw validation(e.message);
    throw e;
  }

  if (input.treatmentOwnerId) {
    const owner = await db.user.count({ where: { id: input.treatmentOwnerId, organizationId: ctx.organizationId, isActive: true } });
    if (owner !== 1) throw validation("Select an active user as treatment owner.");
  }
  if (input.controls) {
    const ids = [...new Set(input.controls.map((c) => c.controlId))];
    if (ids.length !== input.controls.length) throw validation("A control can be listed only once per assessment.");
    const found = await db.control.count({ where: { id: { in: ids }, organizationId: ctx.organizationId } });
    if (found !== ids.length) throw validation("One of the selected controls does not exist in this organization.");
  }

  const change = diff(current as unknown as Record<string, unknown>, patch);

  return db.$transaction(async (tx) => {
    const updated = await tx.riskAssessment.updateMany({
      where: { id: current.id, status: "DRAFT", rowVersion: input.rowVersion },
      data: { ...(patch as Prisma.RiskAssessmentUncheckedUpdateManyInput), rowVersion: { increment: 1 } },
    });
    if (updated.count !== 1) {
      throw conflict("This assessment was changed elsewhere while you were editing. Reload to continue from the latest saved draft.");
    }
    if (input.inherentImpactRatings !== undefined) {
      await tx.assessmentImpactRating.deleteMany({ where: { assessmentId: current.id, stage: "INHERENT" } });
      await tx.assessmentImpactRating.createMany({
        data: input.inherentImpactRatings.map((x) => ({ assessmentId: current.id, stage: "INHERENT" as const, dimension: x.dimension, level: x.level })),
      });
    }
    if (input.controls !== undefined) {
      await saveAssessedControls(tx, ctx, current.id, input.controls);
      // Controls identified during assessment become linked to the risk; links are never removed implicitly.
      await tx.riskControl.createMany({
        data: input.controls.map((c) => ({ organizationId: ctx.organizationId, riskId: current.riskId, controlId: c.controlId })),
        skipDuplicates: true,
      });
    }
    if (input.factorRatings !== undefined) {
      const kinds = new Set(input.factorRatings.map((f) => f.kind));
      if (kinds.size !== input.factorRatings.length) throw validation("Each factor can be rated only once.");
      await tx.assessmentFactorRating.deleteMany({ where: { riskAssessmentId: current.id } });
      if (input.factorRatings.length > 0) {
        await tx.assessmentFactorRating.createMany({
          data: input.factorRatings.map((f) => ({
            organizationId: ctx.organizationId,
            riskAssessmentId: current.id,
            kind: f.kind,
            level: f.level,
          })),
        });
      }
    }
    const relationChanges: Record<string, unknown> = {};
    if (input.inherentImpactRatings !== undefined) relationChanges.inherentImpactRatings = input.inherentImpactRatings;
    if (input.controls !== undefined) relationChanges.controls = input.controls;
    if (input.factorRatings !== undefined) relationChanges.factorRatings = input.factorRatings;
    if (change.changed || Object.keys(relationChanges).length > 0) {
      await recordAudit(tx, ctx, {
        action: "assessment.draft_saved",
        recordType: "RiskAssessment",
        recordId: current.id,
        recordLabel: `${current.risk.riskNumber} assessment v${current.version}`,
        previousValues: change.previous,
        newValues: { ...change.next, ...relationChanges },
      });
    }
    return loadAssessment(tx, ctx, current.id);
  });
}

// ───────────────────────────── Submit ─────────────────────────────

type LatestTests = ReadonlyMap<string, { testNumber: string; design: AssessmentFacts["controls"][number]["designEffectiveness"]; operating: AssessmentFacts["controls"][number]["operatingEffectiveness"] }>;

/** The newest reviewed test of each control in the assessment, for the submission rule of plan section 4.3. */
export async function latestTestsFor(db: Db | Tx, a: Pick<AssessmentWithRelations, "organizationId" | "controls">): Promise<LatestTests> {
  return latestReviewedResults(db, a.organizationId, a.controls.map((c) => c.controlId));
}

export function factsOf(a: AssessmentWithRelations, latestTests: LatestTests = new Map()): AssessmentFacts {
  return {
    controlTestCheck: a.controlTestCheck,
    scenario: a.scenario,
    inherentLikelihood: a.inherentLikelihood,
    inherentLikelihoodRationale: a.inherentLikelihoodRationale,
    inherentImpactRatingCount: a.impactRatings.filter((x) => x.stage === "INHERENT").length,
    inherentImpactRationale: a.inherentImpactRationale,
    inherentScore: a.inherentScore,
    controls: a.controls.map((c) => ({
      controlCode: c.control.controlCode,
      designEffectiveness: c.designEffectiveness,
      operatingEffectiveness: c.operatingEffectiveness,
      evidenceReference: c.evidenceReference,
      evidenceId: c.evidenceId,
      latestTest: latestTests.get(c.controlId) ?? null,
      testOverrideRationale: c.testOverrideRationale,
    })),
    residualLikelihood: a.residualLikelihood,
    residualImpact: a.residualImpact,
    residualScore: a.residualScore,
    residualRationale: a.residualRationale,
    overrideRationale: a.overrideRationale,
    treatmentStrategy: a.treatmentStrategy,
    treatmentRationale: a.treatmentRationale,
    treatmentAction: a.treatmentAction,
    treatmentOwnerId: a.treatmentOwnerId,
    treatmentTargetDate: a.treatmentTargetDate,
    targetLikelihood: a.targetLikelihood,
    targetImpact: a.targetImpact,
    targetScore: a.targetScore,
    targetRationale: a.targetRationale,
    confidence: a.confidence,
    rationale: a.rationale,
    nextAssessmentDate: a.nextAssessmentDate,
  };
}

export async function submitAssessment(ctx: RequestContext, assessmentId: string) {
  const db = getDb();
  const a = await loadAssessment(db, ctx, assessmentId);
  requireOnRisk(ctx, "risk.assess", a.risk);
  if (a.status !== "DRAFT") throw workflow("Only a draft assessment can be submitted.");
  if (!a.risk.ownerId) throw workflow("Assign an accountable business risk owner before submitting.");
  if (!canTransition(a.risk.lifecycleStatus, "APPROVAL")) {
    throw workflow(`A risk in ${label(a.risk.lifecycleStatus)} cannot be submitted for approval.`);
  }

  const issues = submissionIssues(factsOf(a, await latestTestsFor(db, a)), todayUtc());
  if (issues.length > 0) throw workflow("The assessment is not ready to submit.", issues);

  const appetite = await evaluateAppetiteForRisk(db, ctx.organizationId, a.risk.categoryId, a.residualScore);
  // With an Accept strategy no treatment is planned, so the target equals the current residual position.
  const acceptTarget =
    a.treatmentStrategy === "ACCEPT"
      ? {
          targetLikelihood: a.residualLikelihood,
          targetImpact: a.residualImpact,
          targetScore: a.residualScore,
          targetRating: a.residualRating,
          targetRationale: a.targetRationale ?? "No treatment planned; target equals current residual risk.",
          treatmentAction: null,
          treatmentOwnerId: null,
          treatmentTargetDate: null,
        }
      : {};

  return db.$transaction(async (tx) => {
    const now = new Date();
    const updated = await tx.riskAssessment.updateMany({
      where: { id: a.id, status: "DRAFT", rowVersion: a.rowVersion },
      data: {
        ...acceptTarget,
        status: "SUBMITTED",
        submittedAt: now,
        submittedById: ctx.userId,
        wizardStep: 13,
        appetiteStatus: appetite.status,
        appetiteStatementId: appetite.statement?.id ?? null,
        appetiteMaxScore: appetite.statement?.appetiteMaxScore ?? null,
        toleranceMaxScore: appetite.statement?.toleranceMaxScore ?? null,
        rowVersion: { increment: 1 },
      },
    });
    if (updated.count !== 1) throw conflict("This assessment changed while it was being submitted. Reload and try again.");

    const approval = await tx.approvalRequest.create({
      data: {
        organizationId: ctx.organizationId,
        type: "ASSESSMENT",
        riskId: a.riskId,
        assessmentId: a.id,
        requestedById: ctx.userId,
        requestedAt: now,
      },
    });
    await tx.risk.update({
      where: { id: a.riskId },
      data: { lifecycleStatus: "APPROVAL", assessmentState: "PENDING_APPROVAL", approvalStatus: "PENDING", rowVersion: { increment: 1 } },
    });

    const recordLabel = `${a.risk.riskNumber} assessment v${a.version}`;
    await recordAudit(tx, ctx, {
      action: "assessment.submitted",
      recordType: "RiskAssessment",
      recordId: a.id,
      recordLabel,
      previousValues: { status: "DRAFT" },
      newValues: {
        status: "SUBMITTED",
        inherentScore: a.inherentScore,
        inherentRating: a.inherentRating,
        residualScore: a.residualScore,
        residualRating: a.residualRating,
        targetScore: a.treatmentStrategy === "ACCEPT" ? a.residualScore : a.targetScore,
        treatmentStrategy: a.treatmentStrategy,
        appetiteStatus: appetite.status,
        appetiteBasis: appetite.explanation,
      },
      rationale: a.rationale,
    });
    await recordAudit(tx, ctx, {
      action: "approval.requested",
      recordType: "ApprovalRequest",
      recordId: approval.id,
      recordLabel,
      newValues: { type: "ASSESSMENT", assessmentId: a.id, riskId: a.riskId },
    });
    await recordAudit(tx, ctx, {
      action: "risk.lifecycle_changed",
      recordType: "Risk",
      recordId: a.riskId,
      recordLabel: a.risk.riskNumber,
      previousValues: { lifecycleStatus: a.risk.lifecycleStatus },
      newValues: { lifecycleStatus: "APPROVAL", workflowVersion: WORKFLOW_VERSION },
      approvalReference: approval.id,
    });
    return { assessmentId: a.id, approvalId: approval.id, appetite };
  });
}

// ───────────────────────────── Decide ─────────────────────────────

export async function decideApproval(ctx: RequestContext, approvalId: string, raw: unknown) {
  const input = parse(approvalDecisionSchema, raw);
  const db = getDb();
  const approval = await db.approvalRequest.findFirst({
    where: { id: approvalId, organizationId: ctx.organizationId },
    include: { risk: true, assessment: true },
  });
  if (!approval) throw notFound("Approval request");
  requireOnRisk(ctx, "risk.view", approval.risk);
  const { risk, assessment } = approval;

  const blocker = approvalBlocker(ctx, {
    assessorId: assessment.assessorId,
    submittedById: assessment.submittedById,
    riskOwnerId: risk.ownerId,
    residualRating: assessment.residualRating,
    appetiteStatus: assessment.appetiteStatus,
  });
  if (blocker) throw forbidden(blocker);
  if (approval.status !== "PENDING" || assessment.status !== "SUBMITTED") {
    throw workflow("This approval request has already been decided.");
  }

  const approve = input.decision === "APPROVE";
  const recordLabel = `${risk.riskNumber} assessment v${assessment.version}`;

  return db.$transaction(async (tx) => {
    const now = new Date();
    // Claiming the pending row first makes concurrent decisions mutually exclusive.
    const claimed = await tx.approvalRequest.updateMany({
      where: { id: approval.id, status: "PENDING" },
      data: {
        status: approve ? "APPROVED" : "REJECTED",
        decidedById: ctx.userId,
        decidedAt: now,
        decisionRationale: input.rationale ?? null,
      },
    });
    if (claimed.count !== 1) throw conflict("This approval request has just been decided by someone else.");

    await recordAudit(tx, ctx, {
      action: approve ? "approval.approved" : "approval.rejected",
      recordType: "ApprovalRequest",
      recordId: approval.id,
      recordLabel,
      previousValues: { status: "PENDING" },
      newValues: { status: approve ? "APPROVED" : "REJECTED" },
      rationale: input.rationale,
      approvalReference: approval.id,
    });

    if (!approve) {
      await tx.riskAssessment.update({ where: { id: assessment.id }, data: { status: "REJECTED", rowVersion: { increment: 1 } } });
      await tx.risk.update({
        where: { id: risk.id },
        data: { lifecycleStatus: "ASSESSMENT", assessmentState: "RETURNED", approvalStatus: "REJECTED", rowVersion: { increment: 1 } },
      });
      await recordAudit(tx, ctx, {
        action: "risk.lifecycle_changed",
        recordType: "Risk",
        recordId: risk.id,
        recordLabel: risk.riskNumber,
        previousValues: { lifecycleStatus: risk.lifecycleStatus, assessmentState: risk.assessmentState },
        newValues: { lifecycleStatus: "ASSESSMENT", assessmentState: "RETURNED", workflowVersion: WORKFLOW_VERSION },
        rationale: input.rationale,
        approvalReference: approval.id,
      });
      return { status: "REJECTED" as const, riskNumber: risk.riskNumber };
    }

    // Earlier approved assessments are kept unchanged as history; only their status moves to Superseded.
    await tx.riskAssessment.updateMany({ where: { riskId: risk.id, status: "APPROVED" }, data: { status: "SUPERSEDED" } });
    await tx.riskAssessment.update({
      where: { id: assessment.id },
      data: { status: "APPROVED", approvedAt: now, approvedById: ctx.userId, rowVersion: { increment: 1 } },
    });

    const strategy = assessment.treatmentStrategy!;
    const nextLifecycle = strategy === "ACCEPT" ? "MONITORING" : "TREATMENT_IN_PROGRESS";

    const [factorRows, scoringDef, priRules, crownJewel, priorApproved] = await Promise.all([
      tx.assessmentFactorRating.findMany({ where: { riskAssessmentId: assessment.id } }),
      loadScoringDefinition(tx, ctx.organizationId, assessment.scoringModelVersionId),
      getActivePrioritizationWeights(tx, ctx.organizationId),
      riskHasCrownJewelExposure(tx, ctx.organizationId, risk.id),
      tx.riskAssessment.findMany({
        where: { riskId: risk.id, status: { in: ["APPROVED", "SUPERSEDED"] } },
        orderBy: { version: "asc" },
        select: { residualScore: true },
      }),
    ]);
    const priority = computePriorityFromAssessment(scoringDef, priRules.weights, {
      residualScore: assessment.residualScore,
      residualRating: assessment.residualRating,
      appetiteStatus: assessment.appetiteStatus,
      crownJewelExposure: crownJewel,
      factorRatings: factorMapFromRows(factorRows),
      confidence: assessment.confidence,
    });
    const trendScores = [
      ...priorApproved.map((p) => p.residualScore).filter((s): s is number => s != null),
      ...(assessment.residualScore != null ? [assessment.residualScore] : []),
    ];
    const riskTrend = computeRiskTrend(trendScores);

    const snapshot = {
      inherentLikelihood: assessment.inherentLikelihood,
      inherentImpact: assessment.inherentImpact,
      inherentScore: assessment.inherentScore,
      inherentRating: assessment.inherentRating,
      residualLikelihood: assessment.residualLikelihood,
      residualImpact: assessment.residualImpact,
      residualScore: assessment.residualScore,
      residualRating: assessment.residualRating,
      targetLikelihood: assessment.targetLikelihood,
      targetImpact: assessment.targetImpact,
      targetScore: assessment.targetScore,
      targetRating: assessment.targetRating,
      // Selecting Accept does not clear an appetite breach; the status reflects the residual score only.
      appetiteStatus: assessment.appetiteStatus,
      treatmentStrategy: strategy,
      acceptanceStatus: strategy === "ACCEPT" ? ("FORMAL_ACCEPTANCE_REQUIRED" as const) : ("NOT_REQUESTED" as const),
      nextReviewDate: assessment.nextAssessmentDate,
      treatmentPriority: priority.level,
      treatmentPriorityScore: priority.score,
      treatmentPriorityExplanation: priority.explanation,
      prioritizationRuleVersionId: priRules.id,
      riskTrend,
    };
    const change = diff(risk as unknown as Record<string, unknown>, snapshot);

    await tx.risk.update({
      where: { id: risk.id },
      data: {
        ...snapshot,
        currentAssessmentId: assessment.id,
        lastAssessedAt: now,
        lifecycleStatus: nextLifecycle,
        assessmentState: "APPROVED",
        approvalStatus: "APPROVED",
        monitoringStatus: nextLifecycle === "MONITORING" ? "ACTIVE" : risk.monitoringStatus,
        rowVersion: { increment: 1 },
      },
    });

    await recordAudit(tx, ctx, {
      action: "assessment.approved",
      recordType: "RiskAssessment",
      recordId: assessment.id,
      recordLabel,
      previousValues: { status: "SUBMITTED" },
      newValues: { status: "APPROVED", approvedById: ctx.userId },
      rationale: input.rationale,
      approvalReference: approval.id,
    });
    await recordAudit(tx, ctx, {
      action: "risk.assessment_applied",
      recordType: "Risk",
      recordId: risk.id,
      recordLabel: risk.riskNumber,
      previousValues: { ...change.previous, lifecycleStatus: risk.lifecycleStatus, currentAssessmentId: risk.currentAssessmentId },
      newValues: { ...change.next, lifecycleStatus: nextLifecycle, currentAssessmentId: assessment.id, workflowVersion: WORKFLOW_VERSION },
      approvalReference: approval.id,
    });
    await resolveReassessmentFlags(tx, ctx, risk, assessment.id);

    if (strategy !== "ACCEPT") {
      const treatmentNumber = await allocateIdentifier(tx, ctx.organizationId, "TREATMENT");
      const treatment = await tx.riskTreatment.create({
        data: {
          organizationId: ctx.organizationId,
          treatmentNumber,
          riskId: risk.id,
          sourceAssessmentId: assessment.id,
          strategy,
          action: assessment.treatmentAction!,
          rationale: assessment.treatmentRationale,
          ownerId: assessment.treatmentOwnerId!,
          originalDueDate: assessment.treatmentTargetDate!,
          currentDueDate: assessment.treatmentTargetDate!,
        },
      });
      await recordAudit(tx, ctx, {
        action: "treatment.created",
        recordType: "RiskTreatment",
        recordId: treatment.id,
        recordLabel: treatmentNumber,
        newValues: {
          riskId: risk.id,
          strategy,
          action: treatment.action,
          ownerId: treatment.ownerId,
          originalDueDate: treatment.originalDueDate,
        },
        approvalReference: approval.id,
      });
    }
    return { status: "APPROVED" as const, riskNumber: risk.riskNumber };
  });
}

// ───────────────────────────── Queries ─────────────────────────────

/** Everything the assessment wizard needs for one risk, including the previous approved assessment for comparison. */
export async function getAssessmentWorkspace(ctx: RequestContext, riskNumber: string) {
  const db = getDb();
  const risk = await db.risk.findFirst({
    where: { organizationId: ctx.organizationId, riskNumber },
    include: { category: true, owner: { select: { name: true } } },
  });
  requireOnRisk(ctx, "risk.assess", risk);
  const draft = await db.riskAssessment.findFirst({
    where: { riskId: risk!.id, status: "DRAFT" },
    include: ASSESSMENT_INCLUDE,
  });
  if (!draft) return { risk: risk!, draft: null };

  const [definition, previousApproved, controls, people, appetite, priRules, crownJewel] = await Promise.all([
    loadScoringDefinition(db, ctx.organizationId, draft.scoringModelVersionId),
    db.riskAssessment.findFirst({
      where: { riskId: risk!.id, status: { in: ["APPROVED", "SUPERSEDED"] } },
      orderBy: { version: "desc" },
    }),
    db.control.findMany({
      where: { organizationId: ctx.organizationId, implementationStatus: { not: "RETIRED" } },
      orderBy: { controlCode: "asc" },
      select: { id: true, controlCode: true, name: true, nature: true, implementationStatus: true },
    }),
    db.user.findMany({
      where: { organizationId: ctx.organizationId, isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, title: true },
    }),
    evaluateAppetiteForRisk(db, ctx.organizationId, risk!.categoryId, draft.residualScore),
    getActivePrioritizationWeights(db, ctx.organizationId),
    riskHasCrownJewelExposure(db, ctx.organizationId, risk!.id),
  ]);
  const treatmentPriority = computePriorityFromAssessment(definition, priRules.weights, {
    residualScore: draft.residualScore,
    residualRating: draft.residualRating,
    appetiteStatus: appetite.status,
    crownJewelExposure: crownJewel,
    factorRatings: factorMapFromRows(draft.factorRatings),
    confidence: draft.confidence,
  });
  return { risk: risk!, draft, definition, previousApproved, controls, people, appetite, treatmentPriority };
}

/** Approvals the caller can see, each with the reason they cannot decide it, if any. */
export async function listApprovals(ctx: RequestContext, status: "PENDING" | "DECIDED" = "PENDING") {
  requirePermission(ctx, "risk.view");
  const rows = await getDb().approvalRequest.findMany({
    where: {
      organizationId: ctx.organizationId,
      status: status === "PENDING" ? "PENDING" : { in: ["APPROVED", "REJECTED"] },
      risk: riskVisibilityWhere(ctx),
    },
    orderBy: status === "PENDING" ? { requestedAt: "asc" } : { decidedAt: "desc" },
    take: 100,
    include: {
      risk: { select: { id: true, riskNumber: true, title: true, ownerId: true, owner: { select: { name: true } } } },
      assessment: true,
      requestedBy: { select: { name: true } },
      decidedBy: { select: { name: true } },
    },
  });
  return rows.map((row) => ({
    ...row,
    blocker: approvalBlocker(ctx, {
      assessorId: row.assessment.assessorId,
      submittedById: row.assessment.submittedById,
      riskOwnerId: row.risk.ownerId,
      residualRating: row.assessment.residualRating,
      appetiteStatus: row.assessment.appetiteStatus,
    }),
  }));
}

/** Assessments are listed from this many records at most; a returned assessment is current only if no later version exists. */
const MY_ASSESSMENT_SCAN = 200;

/**
 * Assessments the caller is working on or waiting for: drafts, assessments awaiting approval,
 * and the latest assessment of a risk that was returned. Approved and superseded assessments
 * are history and are not listed. Risks the caller cannot see, and archived risks, are left out.
 */
export async function listMyAssessments(ctx: RequestContext, limit: number) {
  requirePermission(ctx, "risk.view");
  const rows = await getDb().riskAssessment.findMany({
    where: {
      organizationId: ctx.organizationId,
      assessorId: ctx.userId,
      AND: [
        { risk: { AND: [riskVisibilityWhere(ctx), { isArchived: false }] } },
        { OR: [{ status: { in: ["DRAFT", "SUBMITTED"] } }, { status: "REJECTED", risk: { assessmentState: "RETURNED" } }] },
      ],
    },
    orderBy: { updatedAt: "desc" },
    take: MY_ASSESSMENT_SCAN,
    select: {
      id: true,
      status: true,
      version: true,
      wizardStep: true,
      updatedAt: true,
      submittedAt: true,
      risk: {
        select: {
          riskNumber: true,
          title: true,
          assessments: { select: { version: true }, orderBy: { version: "desc" }, take: 1 },
        },
      },
    },
  });
  const current = rows.filter((a) => a.status !== "REJECTED" || a.risk.assessments[0]?.version === a.version);
  return {
    total: current.length,
    rows: current.slice(0, limit).map(({ risk, ...a }) => ({ ...a, risk: { riskNumber: risk.riskNumber, title: risk.title } })),
  };
}

/** Approval requests waiting on a decision, checked against the same rule the approvals page and the decision itself use. */
const MY_APPROVAL_SCAN = 500;

/**
 * Pending approvals that the caller may decide now, and pending approvals that the caller
 * submitted. A request the caller is barred from deciding (segregation of duties, or an approver
 * of the wrong authority) is not listed as theirs to decide.
 */
export async function listMyApprovals(ctx: RequestContext, limit: number) {
  requirePermission(ctx, "risk.view");
  const pending = await getDb().approvalRequest.findMany({
    where: { organizationId: ctx.organizationId, status: "PENDING", risk: riskVisibilityWhere(ctx) },
    orderBy: { requestedAt: "asc" },
    take: MY_APPROVAL_SCAN + 1,
    select: {
      id: true,
      requestedAt: true,
      requestedById: true,
      requestedBy: { select: { name: true } },
      risk: { select: { riskNumber: true, title: true, ownerId: true } },
      assessment: {
        select: {
          version: true,
          assessorId: true,
          submittedById: true,
          residualRating: true,
          residualScore: true,
          appetiteStatus: true,
        },
      },
    },
  });
  const truncated = pending.length > MY_APPROVAL_SCAN;
  const scanned = pending.slice(0, MY_APPROVAL_SCAN);
  const toDecide = scanned.filter(
    (row) =>
      approvalBlocker(ctx, {
        assessorId: row.assessment.assessorId,
        submittedById: row.assessment.submittedById,
        riskOwnerId: row.risk.ownerId,
        residualRating: row.assessment.residualRating,
        appetiteStatus: row.assessment.appetiteStatus,
      }) === null,
  );
  const submitted = scanned.filter((row) => row.requestedById === ctx.userId);
  return {
    truncated,
    toDecide: { total: toDecide.length, rows: toDecide.slice(0, limit) },
    submitted: { total: submitted.length, rows: submitted.slice(0, limit) },
  };
}
