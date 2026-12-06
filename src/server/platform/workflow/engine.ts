import type { Prisma } from "@/generated/prisma/client";
import type { ApprovalDecisionKind, WorkflowRecordType } from "@/generated/prisma/enums";
import { assertPerson } from "@/server/audit/audit";
import type { RequestContext } from "@/server/authz/authorize";
import { contentSha256 } from "@/server/canonical";
import type { Db, Tx } from "@/server/db";
import { conflict, forbidden, workflow } from "@/server/errors";
import {
  excludedParties,
  route,
  slaDueAt,
  stepAuthority,
  workflowDefinitionSchema,
  type Facts,
  type WorkflowDefinition,
  type WorkflowParty,
} from "./definition";
import { authoritiesUsed, delegationsInForce } from "./delegation";
import { WORKFLOW_RECORD_TYPES } from "./registry";

/**
 * The workflow engine at run time (ADR-026). Every function runs inside the caller's transaction;
 * the module that owns the record checks authorization on the record, writes its audit events and
 * moves its own lifecycle. The engine routes, binds decisions to a record version and its hash, and
 * enforces segregation of duties; the database enforces the same rules again.
 */

/** The record a run is about. One column per record type, matching the database arc. */
export type WorkflowSubject =
  | { type: "POLICY_VERSION"; policyVersionId: string }
  | { type: "CONTROL_MAPPING"; mappingId: string }
  | { type: "STATEMENT_OF_APPLICABILITY"; soaId: string }
  | { type: "ASSESSMENT_TEMPLATE"; assessmentTemplateId: string }
  | { type: "ENGAGEMENT_ASSESSMENT"; engagementAssessmentId: string }
  | { type: "BOARD_RECORD"; boardRecordId: string };

function subjectWhere(subject: WorkflowSubject) {
  switch (subject.type) {
    case "POLICY_VERSION":
      return { subjectType: subject.type, policyVersionId: subject.policyVersionId } as const;
    case "CONTROL_MAPPING":
      return { subjectType: subject.type, mappingId: subject.mappingId } as const;
    case "STATEMENT_OF_APPLICABILITY":
      return { subjectType: subject.type, soaId: subject.soaId } as const;
    case "ASSESSMENT_TEMPLATE":
      return { subjectType: subject.type, assessmentTemplateId: subject.assessmentTemplateId } as const;
    case "ENGAGEMENT_ASSESSMENT":
      return { subjectType: subject.type, engagementAssessmentId: subject.engagementAssessmentId } as const;
    case "BOARD_RECORD":
      return { subjectType: subject.type, boardRecordId: subject.boardRecordId } as const;
  }
}

function runSubject(run: {
  subjectType: WorkflowRecordType;
  policyVersionId: string | null;
  mappingId: string | null;
  soaId: string | null;
  assessmentTemplateId: string | null;
  engagementAssessmentId: string | null;
  boardRecordId: string | null;
}): WorkflowSubject {
  if (run.subjectType === "POLICY_VERSION" && run.policyVersionId) return { type: "POLICY_VERSION", policyVersionId: run.policyVersionId };
  if (run.subjectType === "CONTROL_MAPPING" && run.mappingId) return { type: "CONTROL_MAPPING", mappingId: run.mappingId };
  if (run.subjectType === "STATEMENT_OF_APPLICABILITY" && run.soaId) return { type: "STATEMENT_OF_APPLICABILITY", soaId: run.soaId };
  if (run.subjectType === "ASSESSMENT_TEMPLATE" && run.assessmentTemplateId) return { type: "ASSESSMENT_TEMPLATE", assessmentTemplateId: run.assessmentTemplateId };
  if (run.subjectType === "ENGAGEMENT_ASSESSMENT" && run.engagementAssessmentId) return { type: "ENGAGEMENT_ASSESSMENT", engagementAssessmentId: run.engagementAssessmentId };
  if (run.subjectType === "BOARD_RECORD" && run.boardRecordId) return { type: "BOARD_RECORD", boardRecordId: run.boardRecordId };
  throw new Error("Workflow run without a subject.");
}

export interface ActiveDefinition {
  id: string;
  version: number;
  definition: WorkflowDefinition;
}

export async function activeDefinition(db: Db | Tx, organizationId: string, recordType: WorkflowRecordType): Promise<ActiveDefinition> {
  const row = await db.workflowDefinitionVersion.findFirst({
    where: { organizationId, recordType, isActive: true },
    select: { id: true, version: true, definition: true },
  });
  if (!row) throw workflow("No approval workflow is active for this kind of record. Ask an administrator to set one up.");
  const parsed = workflowDefinitionSchema.safeParse(row.definition);
  if (!parsed.success) throw workflow("The active approval workflow is not valid. Ask an administrator to replace it.");
  return { id: row.id, version: row.version, definition: parsed.data };
}

export interface StartRunInput {
  subject: WorkflowSubject;
  /** The material content approval binds to. Hashed as canonical JSON. */
  content: Record<string, unknown>;
  facts: Facts;
  parties: Partial<Record<WorkflowParty, string | readonly string[] | null>>;
  definition: ActiveDefinition;
  now: Date;
}

export interface StartedRun {
  instanceId: string;
  definitionVersion: number;
  recordVersion: { id: string; version: number; contentSha256: string; reused: boolean };
  steps: { key: string; label: string; stage: number; eligibleRoles: string[] }[];
  excludedPartyIds: string[];
}

/**
 * Starts a run: snapshots the content into a record version (reusing the latest one when the hash
 * is unchanged, so an unchanged resubmission is not a new version), routes it with the active
 * definition and creates its steps, the first stage pending.
 */
export async function startRun(tx: Tx, ctx: RequestContext, input: StartRunInput): Promise<StartedRun> {
  const { descriptor } = WORKFLOW_RECORD_TYPES[input.subject.type];
  const routed = route(input.definition.definition, descriptor, input.facts);
  if (!routed.ok) throw workflow(routed.problems.join(" "));

  const sha = contentSha256(input.content);
  const latest = await tx.recordVersion.findFirst({
    where: { organizationId: ctx.organizationId, ...subjectWhere(input.subject) },
    orderBy: { version: "desc" },
    select: { id: true, version: true, contentSha256: true },
  });
  const recordVersion =
    latest && latest.contentSha256 === sha
      ? { ...latest, reused: true }
      : {
          ...(await tx.recordVersion.create({
            data: {
              organizationId: ctx.organizationId,
              ...subjectWhere(input.subject),
              version: (latest?.version ?? 0) + 1,
              reason: latest ? "RESUBMISSION" : "SUBMISSION",
              content: input.content as Prisma.InputJsonValue,
              contentSha256: sha,
              createdById: ctx.userId,
            },
            select: { id: true, version: true, contentSha256: true },
          })),
          reused: false,
        };

  const excluded = excludedParties(input.definition.definition, { ...input.parties, SUBMITTER: ctx.userId });
  const instance = await tx.workflowInstance.create({
    data: {
      organizationId: ctx.organizationId,
      ...subjectWhere(input.subject),
      definitionVersionId: input.definition.id,
      recordVersionId: recordVersion.id,
      facts: input.facts as Prisma.InputJsonValue,
      excludedPartyIds: excluded,
      submittedById: ctx.userId,
      submittedAt: input.now,
    },
    select: { id: true },
  });

  const steps: StartedRun["steps"] = [];
  for (const stage of routed.stages) {
    for (const step of stage.steps) {
      const active = stage.index === 0;
      await tx.approvalStep.create({
        data: {
          organizationId: ctx.organizationId,
          instanceId: instance.id,
          recordVersionId: recordVersion.id,
          contentSha256: recordVersion.contentSha256,
          stage: stage.index,
          stageLabel: stage.label,
          key: step.key,
          label: step.label,
          eligibleRoles: step.eligibleRoles,
          escalationRoles: stage.escalateTo,
          slaDays: stage.slaDays,
          status: active ? "PENDING" : "WAITING",
          activatedAt: active ? input.now : null,
          slaDueAt: active ? slaDueAt(input.now, stage.slaDays) : null,
        },
      });
      steps.push({ key: step.key, label: step.label, stage: stage.index, eligibleRoles: step.eligibleRoles });
    }
  }
  return { instanceId: instance.id, definitionVersion: input.definition.version, recordVersion, steps, excludedPartyIds: excluded };
}

export interface DecideStepInput {
  stepId: string;
  recordVersionId: string;
  contentSha256: string;
  decision: ApprovalDecisionKind;
  rationale: string;
  now: Date;
}

export type DecisionOutcome = "PENDING" | "ADVANCED" | "APPROVED" | "RETURNED";

export interface DecidedStep {
  outcome: DecisionOutcome;
  instanceId: string;
  step: { id: string; key: string; label: string; stage: number };
  recordVersion: { id: string; version: number; contentSha256: string };
  subject: WorkflowSubject;
  /** Set when the decision was taken under a delegation. */
  onBehalfOf: { delegationId: string; delegatorId: string; delegatorName: string } | null;
}

/**
 * Records one decision on one step. The caller must already have checked that the person may see
 * the record. The decision names the record version and hash the person was shown; anything else
 * is refused as stale. There is no bulk decision.
 */
export async function decideStep(tx: Tx, ctx: RequestContext, input: DecideStepInput): Promise<DecidedStep> {
  assertPerson(ctx);
  const step = await tx.approvalStep.findFirst({
    where: { id: input.stepId, organizationId: ctx.organizationId },
    select: { id: true, instanceId: true },
  });
  if (!step) throw conflict("This approval step no longer exists. Reload the page.");
  // Serialize decisions on one run: parallel steps of a stage complete it exactly once.
  await tx.$queryRaw`SELECT 1 FROM "WorkflowInstance" WHERE "id" = ${step.instanceId} FOR UPDATE`;

  const current = await tx.approvalStep.findFirstOrThrow({
    where: { id: step.id },
    select: {
      id: true,
      key: true,
      label: true,
      stage: true,
      status: true,
      eligibleRoles: true,
      recordVersionId: true,
      contentSha256: true,
      recordVersion: { select: { id: true, version: true, contentSha256: true } },
      instance: {
        select: {
          id: true,
          status: true,
          subjectType: true,
          policyVersionId: true,
          mappingId: true,
          soaId: true,
          assessmentTemplateId: true,
          engagementAssessmentId: true,
          vendorId: true,
          boardRecordId: true,
          submittedById: true,
          excludedPartyIds: true,
          decisions: { select: { decidedById: true, onBehalfOfId: true } },
        },
      },
    },
  });
  const run = current.instance;
  if (current.recordVersionId !== input.recordVersionId || current.contentSha256 !== input.contentSha256) {
    throw conflict("The record has changed since you opened it. Reload the page and review the current version.");
  }
  const { blocker, onBehalfOf } = stepAuthority(
    ctx,
    current,
    { status: run.status, excludedPartyIds: run.excludedPartyIds, deciderIds: authoritiesUsed(run.decisions) },
    await delegationsInForce(tx, ctx, run.subjectType, input.now),
  );
  if (blocker) {
    if (run.status !== "IN_PROGRESS" || current.status !== "PENDING") throw conflict(`${blocker} Reload the page.`);
    throw forbidden(blocker);
  }

  await tx.approvalDecision.create({
    data: {
      organizationId: ctx.organizationId,
      stepId: current.id,
      instanceId: run.id,
      recordVersionId: current.recordVersionId,
      contentSha256: current.contentSha256,
      decision: input.decision,
      rationale: input.rationale,
      decidedById: ctx.userId,
      submittedById: run.submittedById,
      excludedPartyIds: run.excludedPartyIds,
      decidedAt: input.now,
      onBehalfOfId: onBehalfOf?.delegatorId ?? null,
      delegationId: onBehalfOf?.delegationId ?? null,
    },
  });
  await tx.approvalStep.update({
    where: { id: current.id },
    data: { status: input.decision === "APPROVE" ? "APPROVED" : "RETURNED", decidedAt: input.now },
  });

  let outcome: DecisionOutcome;
  if (input.decision === "RETURN") {
    await tx.approvalStep.updateMany({
      where: { instanceId: run.id, status: { in: ["WAITING", "PENDING"] } },
      data: { status: "INVALIDATED" },
    });
    await tx.workflowInstance.update({
      where: { id: run.id },
      data: { status: "RETURNED", completedAt: input.now, rowVersion: { increment: 1 } },
    });
    outcome = "RETURNED";
  } else {
    const open = await tx.approvalStep.count({ where: { instanceId: run.id, stage: current.stage, status: "PENDING" } });
    if (open > 0) {
      outcome = "PENDING";
      await tx.workflowInstance.update({ where: { id: run.id }, data: { rowVersion: { increment: 1 } } });
    } else {
      const next = await tx.approvalStep.findMany({
        where: { instanceId: run.id, status: "WAITING" },
        orderBy: { stage: "asc" },
        select: { id: true, stage: true, slaDays: true },
      });
      const nextStage = next[0]?.stage;
      if (nextStage === undefined) {
        await tx.workflowInstance.update({
          where: { id: run.id },
          data: { status: "APPROVED", completedAt: input.now, rowVersion: { increment: 1 } },
        });
        outcome = "APPROVED";
      } else {
        for (const s of next.filter((n) => n.stage === nextStage)) {
          await tx.approvalStep.update({
            where: { id: s.id },
            data: { status: "PENDING", activatedAt: input.now, slaDueAt: slaDueAt(input.now, s.slaDays) },
          });
        }
        await tx.workflowInstance.update({
          where: { id: run.id },
          data: { currentStage: nextStage, rowVersion: { increment: 1 } },
        });
        outcome = "ADVANCED";
      }
    }
  }
  return {
    outcome,
    instanceId: run.id,
    step: { id: current.id, key: current.key, label: current.label, stage: current.stage },
    recordVersion: current.recordVersion,
    subject: runSubject(run),
    onBehalfOf: onBehalfOf ? { delegationId: onBehalfOf.delegationId, delegatorId: onBehalfOf.delegatorId, delegatorName: onBehalfOf.delegatorName } : null,
  };
}

/**
 * Ends the run in progress for a record without a decision: withdrawn by the submitter or owner, or
 * superseded by a material change. Open steps are invalidated; decisions already taken stay in the
 * history. Returns the number of steps invalidated, or null when no run was in progress.
 */
export async function endOpenRun(tx: Tx, organizationId: string, subject: WorkflowSubject, now: Date): Promise<{ instanceId: string; invalidated: number } | null> {
  const run = await tx.workflowInstance.findFirst({
    where: { organizationId, ...subjectWhere(subject), status: "IN_PROGRESS" },
    select: { id: true },
  });
  if (!run) return null;
  const invalidated = await tx.approvalStep.updateMany({
    where: { instanceId: run.id, status: { in: ["WAITING", "PENDING"] } },
    data: { status: "INVALIDATED" },
  });
  await tx.workflowInstance.update({
    where: { id: run.id },
    data: { status: "WITHDRAWN", completedAt: now, rowVersion: { increment: 1 } },
  });
  return { instanceId: run.id, invalidated: invalidated.count };
}
