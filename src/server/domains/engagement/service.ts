import type { Prisma } from "@/generated/prisma/client";
import type { RoleKey } from "@/generated/prisma/enums";
import { roleLabel } from "@/lib/roles";
import { recordAudit } from "@/server/audit/audit";
import {
  can,
  canOnEngagement,
  canViewEngagement,
  engagementVisibilityWhere,
  ENGAGEMENT_ACCESS_SELECT,
  requireOnEngagement,
  requirePermission,
  type RequestContext,
} from "@/server/authz/authorize";
import { scopeWriteBlocker } from "@/server/authz/scope";
import { getDb, type Db, type Tx } from "@/server/db";
import { conflict, forbidden, notFound, validation, workflow } from "@/server/errors";
import { stepDecisionSchema } from "@/server/domains/policy/schemas";
import { allocateIdentifier } from "@/server/domains/ids";
import { getActiveScoringDefinition } from "@/server/domains/scoring/repository";
import { parseTemplateContent } from "@/server/domains/template/rules";
import { excludedParties, route, stepAuthority } from "@/server/platform/workflow/definition";
import { authoritiesUsed, delegationsInForce } from "@/server/platform/workflow/delegation";
import { activeDefinition, decideStep, endOpenRun, startRun } from "@/server/platform/workflow/engine";
import { listRecordTimeline } from "@/server/platform/comments/service";
import { parse, todayUtc, toDate } from "@/server/validation";
import {
  assigneeCanEditQuestion,
  buildSubmissionContent,
  engagementCsv,
  engagementSubmissionIssues,
  reviewerBlocker,
  submissionContentSha256,
  transitionAllowed,
  type EngagementSubmissionSource,
} from "./rules";
import {
  assessmentNumberSchema,
  engagementAssignSchema,
  engagementCreateSchema,
  engagementExportSchema,
  engagementFilterSchema,
  engagementListQuerySchema,
  engagementResponseSchema,
  engagementSubmitSchema,
  engagementUpdateSchema,
  engagementWithdrawSchema,
  type EngagementFilters,
} from "./schemas";
import { syncEngagementGeneratedFindings } from "./generated-findings";
import { reassessmentOnAfterApproval } from "@/server/domains/campaign/rules";
import { ENGAGEMENT_WORKFLOW } from "./workflow";

export const AUDIT_TYPE = "EngagementAssessment";
const PERSON = { select: { id: true, name: true } } as const;
const stale = () => conflict("This assessment was changed by someone else while you were working on it. Reload the page and try again.");
const FROZEN_STATUSES = new Set(["UNDER_REVIEW", "APPROVED", "CLOSED"]);

const CORE = {
  id: true,
  assessmentNumber: true,
  title: true,
  description: true,
  assessmentType: true,
  status: true,
  templateId: true,
  templatePublicationId: true,
  templatePublicationVersion: true,
  scoringModelVersionId: true,
  scopeStatement: true,
  executiveSummary: true,
  dueOn: true,
  rowVersion: true,
  createdAt: true,
  updatedAt: true,
  submittedRecordVersionId: true,
  approvedRecordVersionId: true,
  ...ENGAGEMENT_ACCESS_SELECT,
} as const satisfies Prisma.EngagementAssessmentSelect;

type EngagementCore = Prisma.EngagementAssessmentGetPayload<{ select: typeof CORE }>;
const labelOf = (e: Pick<EngagementCore, "assessmentNumber" | "title">) => `${e.assessmentNumber}: ${e.title}`;

async function lockEngagement(tx: Tx, ctx: RequestContext, by: { id: string } | { assessmentNumber: string }): Promise<EngagementCore> {
  requirePermission(ctx, "engagement.view");
  const where =
    "id" in by
      ? { id: by.id, organizationId: ctx.organizationId }
      : { assessmentNumber: by.assessmentNumber, organizationId: ctx.organizationId };
  const found = await tx.engagementAssessment.findFirst({ where, select: { id: true } });
  if (!found) throw notFound("Assessment");
  await tx.$queryRaw`SELECT 1 FROM "EngagementAssessment" WHERE "id" = ${found.id} FOR UPDATE`;
  const row = await tx.engagementAssessment.findFirstOrThrow({ where: { id: found.id }, select: CORE });
  requireOnEngagement(ctx, "engagement.view", row);
  return row;
}

function requireEditable(e: EngagementCore) {
  if (FROZEN_STATUSES.has(e.status)) throw workflow("This assessment is under review or closed and cannot be changed.");
}

async function loadPublication(tx: Db | Tx, templatePublicationId: string) {
  return tx.templatePublication.findFirstOrThrow({
    where: { id: templatePublicationId },
    select: {
      id: true,
      version: true,
      contentSha256: true,
      recordVersion: { select: { content: true } },
      template: { select: { templateNumber: true, name: true, assessmentType: true } },
    },
  });
}

async function templateRules(tx: Db | Tx, templateId: string, organizationId: string) {
  const [visibilityRules, followUpRules] = await Promise.all([
    tx.templateQuestionRule.findMany({
      where: { templateId, organizationId, kind: "VISIBLE" },
      select: { targetQuestion: { select: { questionKey: true } }, condition: true },
    }),
    tx.templateQuestionRule.findMany({
      where: { templateId, organizationId, kind: "FOLLOW_UP" },
      select: { followUpQuestion: { select: { questionKey: true } }, condition: true },
    }),
  ]);
  return {
    visibilityRules: visibilityRules.map((r) => ({ targetQuestionKey: r.targetQuestion.questionKey, condition: r.condition as EngagementSubmissionSource["visibilityRules"][number]["condition"] })),
    followUpRules: followUpRules.flatMap((r) =>
      r.followUpQuestion ? [{ followUpQuestionKey: r.followUpQuestion.questionKey, condition: r.condition as EngagementSubmissionSource["followUpRules"][number]["condition"] }] : [],
    ),
  };
}

async function responseMap(tx: Db | Tx, assessmentId: string) {
  const rows = await tx.engagementAssessmentResponse.findMany({ where: { assessmentId }, select: { questionKey: true, value: true } });
  return Object.fromEntries(rows.map((r) => [r.questionKey, r.value]));
}

async function submissionSource(tx: Db | Tx, e: EngagementCore): Promise<EngagementSubmissionSource> {
  if (!e.templatePublicationId) throw workflow("Publish the template before submitting this assessment.");
  const pub = await loadPublication(tx, e.templatePublicationId);
  const template = parseTemplateContent(pub.recordVersion.content);
  const rules = await templateRules(tx, e.templateId, e.organizationId);
  return {
    scopeStatement: e.scopeStatement,
    executiveSummary: e.executiveSummary,
    template,
    visibilityRules: rules.visibilityRules,
    followUpRules: rules.followUpRules,
    responses: await responseMap(tx, e.id),
  };
}

async function workingContent(tx: Db | Tx, e: EngagementCore) {
  const source = await submissionSource(tx, e);
  if (!e.templatePublicationVersion) throw workflow("This assessment has no frozen template version.");
  const pub = await loadPublication(tx, e.templatePublicationId!);
  const content = buildSubmissionContent({
    assessmentNumber: e.assessmentNumber,
    title: e.title,
    scopeStatement: e.scopeStatement,
    executiveSummary: e.executiveSummary,
    templateNumber: pub.template.templateNumber,
    templatePublicationVersion: e.templatePublicationVersion,
    templateContentSha256: pub.contentSha256,
    responses: source.responses,
  });
  return { content, source };
}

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

function engagementFilterWhere(ctx: RequestContext, f: EngagementFilters): Prisma.EngagementAssessmentWhereInput {
  const and: Prisma.EngagementAssessmentWhereInput[] = [];
  if (f.q) {
    and.push({
      OR: [
        { assessmentNumber: { contains: f.q, mode: "insensitive" } },
        { title: { contains: f.q, mode: "insensitive" } },
        { description: { contains: f.q, mode: "insensitive" } },
        { scopeStatement: { contains: f.q, mode: "insensitive" } },
      ],
    });
  }
  if (f.status) and.push({ status: f.status });
  if (f.statusIn) {
    const statuses = f.statusIn.split(",").map((s) => s.trim()).filter(Boolean);
    if (statuses.length) and.push({ status: { in: statuses as EngagementCore["status"][] } });
  }
  if (f.history) and.push({ status: { in: ["APPROVED", "CLOSED"] } });
  if (f.assessmentType) and.push({ assessmentType: f.assessmentType });
  if (f.templateId) and.push({ templateId: f.templateId });
  if (f.ownerId) and.push({ ownerId: f.ownerId });
  if (f.assessorId) and.push({ assessorId: f.assessorId });
  if (f.mine) and.push({ OR: [{ ownerId: ctx.userId }, { assessorId: ctx.userId }, { createdById: ctx.userId }] });
  if (f.assignee) and.push({ assignments: { some: { assigneeId: ctx.userId } } });
  if (f.businessUnitId) and.push({ businessUnitId: f.businessUnitId });
  if (f.regionId) and.push({ regionId: f.regionId });
  if (f.legalEntityId) and.push({ legalEntityId: f.legalEntityId });
  if (f.inProgress) and.push({ status: { in: ["DRAFT", "ASSIGNED", "IN_PROGRESS", "SUBMITTED", "UNDER_REVIEW", "REMEDIATION_REQUIRED", "REASSESSMENT_DUE"] } });
  if (f.completed) and.push({ status: { in: ["APPROVED", "CLOSED"] } });
  if (f.awaitingApproval) and.push({ status: "UNDER_REVIEW" });
  if (f.overdue) {
    const today = todayUtc();
    and.push({
      dueOn: { lt: today },
      status: { in: ["ASSIGNED", "IN_PROGRESS", "SUBMITTED", "UNDER_REVIEW", "REMEDIATION_REQUIRED", "REASSESSMENT_DUE"] },
    });
  }
  if (f.upcomingReassessment) {
    const today = todayUtc();
    const soon = new Date(today);
    soon.setUTCDate(soon.getUTCDate() + 30);
    and.push({
      OR: [
        { status: "REASSESSMENT_DUE" },
        { status: { in: ["APPROVED", "CLOSED"] }, nextReassessmentOn: { lte: soon } },
      ],
    });
  }
  if (f.vendorId) and.push({ vendorId: f.vendorId });
  if (f.vendorAssessments) and.push({ vendorId: { not: null }, assessmentType: { not: "VENDOR_INTAKE" } });
  return { AND: and };
}

export function engagementScopeWhere(ctx: RequestContext, filters: EngagementFilters): Prisma.EngagementAssessmentWhereInput {
  return { AND: [engagementVisibilityWhere(ctx), engagementFilterWhere(ctx, filters)] };
}

const LIST_SELECT = {
  ...CORE,
  template: { select: { templateNumber: true, name: true } },
  owner: PERSON,
  assessor: PERSON,
} as const satisfies Prisma.EngagementAssessmentSelect;

export type EngagementListRow = Prisma.EngagementAssessmentGetPayload<{ select: typeof LIST_SELECT }>;

function orderBy(sort: string, dir: "asc" | "desc"): Prisma.EngagementAssessmentOrderByWithRelationInput[] {
  const primary =
    sort === "dueOn"
      ? { dueOn: { sort: dir, nulls: "last" as const } }
      : ({ [sort]: dir } as Prisma.EngagementAssessmentOrderByWithRelationInput);
  return sort === "assessmentNumber" ? [primary] : [primary, { assessmentNumber: "desc" }];
}

export async function listEngagementAssessments(ctx: RequestContext, rawQuery: unknown = {}) {
  requirePermission(ctx, "engagement.view");
  const q = parse(engagementListQuerySchema, rawQuery);
  const filters = parse(engagementFilterSchema, q);
  const where = engagementScopeWhere(ctx, filters);
  const db = getDb();
  const [total, rows] = await Promise.all([
    db.engagementAssessment.count({ where }),
    db.engagementAssessment.findMany({
      where,
      orderBy: orderBy(q.sort, q.dir),
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
      select: LIST_SELECT,
    }),
  ]);
  return {
    rows,
    total,
    page: q.page,
    pageSize: q.pageSize,
    can: { manage: can(ctx, "engagement.manage"), export: can(ctx, "engagement.export") },
  };
}

export async function listHistory(ctx: RequestContext, rawQuery: unknown = {}) {
  const input = typeof rawQuery === "object" && rawQuery !== null ? { ...rawQuery, history: true } : { history: true };
  return listEngagementAssessments(ctx, input);
}

export async function createEngagementAssessment(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "engagement.manage");
  const input = parse(engagementCreateSchema, raw);
  const db = getDb();
  const template = await db.assessmentTemplate.findFirst({
    where: { id: input.templateId, organizationId: ctx.organizationId },
    select: { id: true, assessmentType: true, publications: { orderBy: { version: "desc" }, take: 1, select: { id: true, version: true } } },
  });
  if (!template) throw validation("Some fields need attention.", [{ path: "templateId", message: "Choose a template of this organization." }]);
  const pub = template.publications[0];
  if (!pub) throw workflow("Publish the template before starting an assessment.");
  return db.$transaction(async (tx) => {
    const scoring = await getActiveScoringDefinition(tx, ctx.organizationId);
    const assessmentNumber = await allocateIdentifier(tx, ctx.organizationId, "ENGAGEMENT_ASSESSMENT");
    const publication = await tx.templatePublication.findFirstOrThrow({
      where: { id: pub.id },
      select: { id: true, version: true },
    });
    const created = await tx.engagementAssessment.create({
      data: {
        organizationId: ctx.organizationId,
        assessmentNumber,
        title: input.title,
        description: input.description ?? "",
        assessmentType: input.assessmentType ?? template.assessmentType,
        templateId: template.id,
        templatePublicationId: publication.id,
        templatePublicationVersion: publication.version,
        scoringModelVersionId: scoring.versionId,
        scopeStatement: "Scope to be refined before submission.",
        executiveSummary: "Executive summary to be refined before submission.",
        createdById: ctx.userId,
        assessorId: ctx.userId,
        status: "DRAFT",
        vendorId: input.vendorId ?? null,
      },
      select: { id: true, assessmentNumber: true, rowVersion: true },
    });
    await recordAudit(tx, ctx, {
      action: "engagement.created",
      recordType: AUDIT_TYPE,
      recordId: created.id,
      recordLabel: `${assessmentNumber}: ${input.title}`,
      newValues: { templateId: template.id, templatePublicationVersion: publication.version, scoringModelVersionId: scoring.versionId },
    });
    return created;
  });
}

export async function updateEngagementMetadata(ctx: RequestContext, assessmentNumber: string, raw: unknown) {
  const input = parse(engagementUpdateSchema, raw);
  return getDb().$transaction(async (tx) => {
    const e = await lockEngagement(tx, ctx, { assessmentNumber });
    requireOnEngagement(ctx, "engagement.manage", e);
    requireEditable(e);
    if (e.rowVersion !== input.rowVersion) throw stale();
    const blocker = scopeWriteBlocker(ctx.scope, e);
    if (blocker) throw forbidden(blocker);
    const data: Prisma.EngagementAssessmentUpdateInput = { rowVersion: { increment: 1 } };
    if (input.title !== undefined) data.title = input.title;
    if (input.description !== undefined) data.description = input.description ?? "";
    if (input.scopeStatement !== undefined) data.scopeStatement = input.scopeStatement ?? "";
    if (input.businessObjective !== undefined) data.businessObjective = input.businessObjective;
    if (input.businessUnitId !== undefined) data.businessUnit = input.businessUnitId ? { connect: { id: input.businessUnitId } } : { disconnect: true };
    if (input.legalEntityId !== undefined) data.legalEntity = input.legalEntityId ? { connect: { id: input.legalEntityId } } : { disconnect: true };
    if (input.regionId !== undefined) data.region = input.regionId ? { connect: { id: input.regionId } } : { disconnect: true };
    if (input.ownerId !== undefined) data.owner = input.ownerId ? { connect: { id: input.ownerId } } : { disconnect: true };
    if (input.businessOwnerId !== undefined) data.businessOwner = input.businessOwnerId ? { connect: { id: input.businessOwnerId } } : { disconnect: true };
    if (input.technicalOwnerId !== undefined) data.technicalOwner = input.technicalOwnerId ? { connect: { id: input.technicalOwnerId } } : { disconnect: true };
    if (input.assessorId !== undefined) data.assessor = input.assessorId ? { connect: { id: input.assessorId } } : { disconnect: true };
    if (input.assumptions !== undefined) data.assumptions = input.assumptions;
    if (input.limitations !== undefined) data.limitations = input.limitations;
    if (input.executiveSummary !== undefined) data.executiveSummary = input.executiveSummary;
    if (input.startedOn !== undefined) data.startedOn = input.startedOn ? toDate(input.startedOn) : null;
    if (input.dueOn !== undefined) data.dueOn = input.dueOn ? toDate(input.dueOn) : null;
    if (input.dataClassification !== undefined) data.dataClassification = input.dataClassification ?? null;
    if (input.crownJewel !== undefined) data.crownJewel = input.crownJewel;
    const nextStatus = e.status === "DRAFT" && (input.assessorId || input.ownerId) ? "ASSIGNED" : e.status;
    if (nextStatus !== e.status && transitionAllowed(e.status, nextStatus)) data.status = nextStatus;
    const updated = await tx.engagementAssessment.update({ where: { id: e.id }, data, select: { rowVersion: true } });
    await recordAudit(tx, ctx, { action: "engagement.updated", recordType: AUDIT_TYPE, recordId: e.id, recordLabel: labelOf(e), newValues: { rowVersion: updated.rowVersion } });
    return { id: e.id, rowVersion: updated.rowVersion };
  });
}

export async function assignEngagement(ctx: RequestContext, assessmentNumber: string, raw: unknown) {
  const input = parse(engagementAssignSchema, raw);
  return getDb().$transaction(async (tx) => {
    const e = await lockEngagement(tx, ctx, { assessmentNumber });
    requireOnEngagement(ctx, "engagement.manage", e);
    requireEditable(e);
    if (e.rowVersion !== input.rowVersion) throw stale();
    await tx.engagementAssessmentAssignment.create({
      data: {
        organizationId: ctx.organizationId,
        assessmentId: e.id,
        assigneeId: input.assigneeId,
        assignedById: ctx.userId,
        sectionKey: input.sectionKey ?? null,
        questionKey: input.questionKey ?? null,
        delegatedFromId: input.delegatedFromId ?? null,
        assignedAt: new Date(),
      },
    });
    const status = e.status === "DRAFT" ? "ASSIGNED" : e.status === "ASSIGNED" ? "IN_PROGRESS" : e.status;
    if (status !== e.status && transitionAllowed(e.status, status)) {
      await tx.engagementAssessment.update({ where: { id: e.id }, data: { status, rowVersion: { increment: 1 } } });
    } else {
      await tx.engagementAssessment.update({ where: { id: e.id }, data: { rowVersion: { increment: 1 } } });
    }
    await recordAudit(tx, ctx, {
      action: "engagement.assigned",
      recordType: AUDIT_TYPE,
      recordId: e.id,
      recordLabel: labelOf(e),
      newValues: { assigneeId: input.assigneeId, sectionKey: input.sectionKey ?? null, questionKey: input.questionKey ?? null },
    });
    return { id: e.id };
  });
}

export async function saveEngagementResponse(ctx: RequestContext, assessmentNumber: string, raw: unknown) {
  const input = parse(engagementResponseSchema, raw);
  return getDb().$transaction(async (tx) => {
    const e = await lockEngagement(tx, ctx, { assessmentNumber });
    requireOnEngagement(ctx, "engagement.view", e);
    requireEditable(e);
    const isAssessor = e.assessorId === ctx.userId;
    const isManager = canOnEngagement(ctx, "engagement.manage", e);
    const assignments = await tx.engagementAssessmentAssignment.findMany({
      where: { assessmentId: e.id },
      select: { assigneeId: true, sectionKey: true, questionKey: true },
    });
    const pub = e.templatePublicationId ? await loadPublication(tx, e.templatePublicationId) : null;
    const template = pub ? parseTemplateContent(pub.recordVersion.content) : null;
    const sectionQuestionKeys = new Map<string, string[]>();
    if (template) {
      for (const s of template.sections) sectionQuestionKeys.set(s.title, s.questions.map((q) => q.questionKey));
    }
    const mayRespond =
      isAssessor ||
      isManager ||
      (can(ctx, "engagement.respond") && assigneeCanEditQuestion(ctx.userId, input.questionKey, sectionQuestionKeys, assignments));
    if (!mayRespond) throw forbidden("You are not assigned to answer this question.");
    const existing = await tx.engagementAssessmentResponse.findFirst({
      where: { assessmentId: e.id, questionKey: input.questionKey },
      select: { id: true, rowVersion: true },
    });
    if (existing && input.rowVersion !== undefined && existing.rowVersion !== input.rowVersion) throw stale();
  const status = ["DRAFT", "ASSIGNED"].includes(e.status) ? "IN_PROGRESS" : e.status;
    if (status !== e.status && transitionAllowed(e.status, status)) {
      await tx.engagementAssessment.update({ where: { id: e.id }, data: { status } });
    }
    if (existing) {
      await tx.engagementAssessmentResponse.update({
        where: { id: existing.id },
        data: {
          value: input.value as Prisma.InputJsonValue,
          updatedById: ctx.userId,
          responseSource: "INTERNAL",
          rowVersion: { increment: 1 },
        },
      });
    } else {
      await tx.engagementAssessmentResponse.create({
        data: {
          organizationId: ctx.organizationId,
          assessmentId: e.id,
          questionKey: input.questionKey,
          value: input.value as Prisma.InputJsonValue,
          updatedById: ctx.userId,
          responseSource: "INTERNAL",
        },
      });
    }
    await recordAudit(tx, ctx, { action: "engagement.response_saved", recordType: AUDIT_TYPE, recordId: e.id, recordLabel: labelOf(e), newValues: { questionKey: input.questionKey } });
    return { questionKey: input.questionKey };
  });
}

export async function submitEngagement(ctx: RequestContext, assessmentNumber: string, raw: unknown, now: Date = new Date()) {
  const input = parse(engagementSubmitSchema, raw);
  return getDb().$transaction(
    async (tx) => {
      const e = await lockEngagement(tx, ctx, { assessmentNumber });
      requireOnEngagement(ctx, "engagement.manage", e);
      requireEditable(e);
      if (e.rowVersion !== input.rowVersion) throw stale();
      if (!e.assessorId) throw workflow("Name an assessor before submitting.");
      const reviewers = await tx.engagementAssessmentReviewer.findMany({ where: { assessmentId: e.id }, select: { userId: true } });
      const reviewerIssue = reviewerBlocker(e.assessorId, reviewers.map((r) => r.userId));
      if (reviewerIssue) throw workflow(reviewerIssue);
      const definition = await activeDefinition(tx, ctx.organizationId, "ENGAGEMENT_ASSESSMENT");
      const { content, source } = await workingContent(tx, e);
      const sha = submissionContentSha256(content);
      if (sha !== input.contentSha256) throw stale();
      const issues = engagementSubmissionIssues(definition.definition, source);
      if (issues.length) throw validation("This assessment is not ready to submit.", issues);
      const parties = { SUBMITTER: ctx.userId, ASSESSOR: e.assessorId };
      const routed = route(definition.definition, ENGAGEMENT_WORKFLOW, {});
      if (!routed.ok) throw workflow(routed.problems.join(" "));
      const excluded = excludedParties(definition.definition, parties);
      for (const step of routed.stages.flatMap((st) => st.steps)) {
        if ((await eligibleApproverCount(tx, ctx, step.eligibleRoles, excluded)) === 0) {
          throw workflow(`No one can decide "${step.label}": it needs an active ${step.eligibleRoles.map(roleLabel).join(" or ")} who did not submit or assess this record.`);
        }
      }
      if (!transitionAllowed(e.status, "SUBMITTED")) throw workflow(`Cannot submit from ${e.status}.`);
      await tx.engagementAssessment.update({
        where: { id: e.id },
        data: { status: "SUBMITTED", rowVersion: { increment: 1 } },
      });
      const run = await startRun(tx, ctx, {
        subject: { type: "ENGAGEMENT_ASSESSMENT", engagementAssessmentId: e.id },
        content: { ...content },
        facts: {},
        parties,
        definition,
        now,
      });
      await tx.engagementAssessment.update({
        where: { id: e.id },
        data: {
          status: "UNDER_REVIEW",
          submittedRecordVersionId: run.recordVersion.id,
          rowVersion: { increment: 1 },
        },
      });
      await syncEngagementGeneratedFindings(
        tx,
        ctx,
        {
          assessment: {
            id: e.id,
            assessmentNumber: e.assessmentNumber,
            title: e.title,
            businessUnitId: e.businessUnitId,
            legalEntityId: e.legalEntityId,
            regionId: e.regionId,
            classification: e.dataClassification,
          },
          template: source.template,
          visibilityRules: source.visibilityRules,
          followUpRules: source.followUpRules,
          responses: source.responses,
          recordVersionId: run.recordVersion.id,
          evaluationLabel: "submission",
        },
        now,
      );
      await recordAudit(tx, ctx, {
        action: "engagement.submitted",
        recordType: AUDIT_TYPE,
        recordId: e.id,
        recordLabel: labelOf(e),
        previousValues: { status: e.status },
        newValues: { status: "UNDER_REVIEW", recordVersion: run.recordVersion.version, contentSha256: run.recordVersion.contentSha256 },
      });
      return { id: e.id, instanceId: run.instanceId };
    },
    { timeout: 30_000 },
  );
}

export async function decideEngagementStep(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  requirePermission(ctx, "engagement.view");
  const input = parse(stepDecisionSchema, raw);
  const step = await getDb().approvalStep.findFirst({
    where: { id: input.stepId, organizationId: ctx.organizationId },
    select: { instance: { select: { engagementAssessmentId: true } } },
  });
  const assessmentId = step?.instance.engagementAssessmentId;
  if (!assessmentId) throw notFound("Approval step");
  requirePermission(ctx, "engagement.approve");
  return getDb().$transaction(async (tx) => {
    const e = await lockEngagement(tx, ctx, { id: assessmentId });
    const decided = await decideStep(tx, ctx, { ...input, now });
    if (decided.subject.type !== "ENGAGEMENT_ASSESSMENT" || decided.subject.engagementAssessmentId !== e.id) throw notFound("Approval step");
    const common = { recordType: AUDIT_TYPE, recordId: e.id, recordLabel: labelOf(e), rationale: input.rationale };
    await recordAudit(tx, ctx, {
      ...common,
      action: input.decision === "APPROVE" ? "engagement.step_approved" : "engagement.step_returned",
      newValues: { step: decided.step.key, outcome: decided.outcome, recordVersion: decided.recordVersion.version, contentSha256: decided.recordVersion.contentSha256 },
    });
    if (decided.outcome === "APPROVED") {
      const completedOn = todayUtc();
      const full = await tx.engagementAssessment.findFirstOrThrow({
        where: { id: e.id },
        select: { reassessmentMonths: true },
      });
      let nextReassessmentOn: Date | null = null;
      if (full.reassessmentMonths && full.reassessmentMonths > 0) {
        nextReassessmentOn = reassessmentOnAfterApproval(completedOn, full.reassessmentMonths);
      }
      await tx.engagementAssessment.update({
        where: { id: e.id },
        data: {
          status: "APPROVED",
          approvedRecordVersionId: decided.recordVersion.id,
          completedOn,
          nextReassessmentOn,
          returnReason: null,
          evidenceRequestNote: null,
          rowVersion: { increment: 1 },
        },
      });
      const { source } = await workingContent(tx, e);
      await syncEngagementGeneratedFindings(
        tx,
        ctx,
        {
          assessment: {
            id: e.id,
            assessmentNumber: e.assessmentNumber,
            title: e.title,
            businessUnitId: e.businessUnitId,
            legalEntityId: e.legalEntityId,
            regionId: e.regionId,
            classification: e.dataClassification,
          },
          template: source.template,
          visibilityRules: source.visibilityRules,
          followUpRules: source.followUpRules,
          responses: source.responses,
          recordVersionId: decided.recordVersion.id,
          evaluationLabel: "approval",
        },
        now,
      );
      await recordAudit(tx, ctx, { action: "engagement.approved", ...common, newValues: { status: "APPROVED", recordVersion: decided.recordVersion.version } });
    } else if (decided.outcome === "RETURNED") {
      await tx.engagementAssessment.update({
        where: { id: e.id },
        data: {
          status: "IN_PROGRESS",
          returnReason: input.rationale,
          submittedRecordVersionId: null,
          rowVersion: { increment: 1 },
        },
      });
    }
    return { id: e.id, outcome: decided.outcome };
  });
}

export async function withdrawEngagement(ctx: RequestContext, assessmentNumber: string, raw: unknown, now: Date = new Date()) {
  const input = parse(engagementWithdrawSchema, raw);
  return getDb().$transaction(async (tx) => {
    const e = await lockEngagement(tx, ctx, { assessmentNumber });
    requireOnEngagement(ctx, "engagement.manage", e);
    if (e.rowVersion !== input.rowVersion) throw stale();
    if (e.status !== "UNDER_REVIEW") throw workflow("Only an assessment in review can be withdrawn.");
    const ended = await endOpenRun(tx, ctx.organizationId, { type: "ENGAGEMENT_ASSESSMENT", engagementAssessmentId: e.id }, now);
    await tx.engagementAssessment.update({
      where: { id: e.id },
      data: { status: "IN_PROGRESS", submittedRecordVersionId: null, rowVersion: { increment: 1 } },
    });
    await recordAudit(tx, ctx, {
      action: "engagement.withdrawn",
      recordType: AUDIT_TYPE,
      recordId: e.id,
      recordLabel: labelOf(e),
      newValues: { invalidatedSteps: ended?.invalidated ?? 0 },
      rationale: input.reason,
    });
    return { id: e.id };
  });
}

export async function exportEngagementCsv(ctx: RequestContext, raw: unknown = {}) {
  requirePermission(ctx, "engagement.export");
  const filters = parse(engagementExportSchema, raw);
  const rows = await getDb().engagementAssessment.findMany({
    where: engagementScopeWhere(ctx, filters),
    orderBy: { assessmentNumber: "desc" },
    take: 10_000,
    select: {
      assessmentNumber: true,
      title: true,
      status: true,
      assessmentType: true,
      templatePublicationVersion: true,
      template: { select: { templateNumber: true } },
      responses: { select: { questionKey: true, value: true } },
      templatePublicationId: true,
    },
  });
  const csvRows: Array<Parameters<typeof engagementCsv>[0][number]> = [];
  for (const r of rows) {
    if (!r.templatePublicationId) continue;
    const pub = await getDb().templatePublication.findFirst({
      where: { id: r.templatePublicationId },
      select: { recordVersion: { select: { content: true } } },
    });
    if (!pub) continue;
    const template = parseTemplateContent(pub.recordVersion.content);
    const answers = Object.fromEntries(r.responses.map((x) => [x.questionKey, x.value]));
    for (const sec of template.sections) {
      for (const q of sec.questions) {
        csvRows.push({
          assessmentNumber: r.assessmentNumber,
          title: r.title,
          status: r.status,
          assessmentType: r.assessmentType,
          templateNumber: r.template.templateNumber,
          templateVersion: r.templatePublicationVersion ?? 0,
          questionKey: q.questionKey,
          prompt: q.prompt,
          answer: JSON.stringify(answers[q.questionKey] ?? ""),
        });
      }
    }
  }
  const csv = engagementCsv(csvRows);
  await getDb().$transaction(async (tx) => {
    await recordAudit(tx, ctx, { action: "engagement.exported", recordType: AUDIT_TYPE, recordId: ctx.organizationId, recordLabel: "Engagement register export", newValues: { rows: csvRows.length } });
  });
  return { filename: "engagement-assessments.csv", csv };
}

export async function getEngagementDetail(ctx: RequestContext, assessmentNumber: string, _now: Date = new Date()) {
  requirePermission(ctx, "engagement.view");
  const num = assessmentNumberSchema.safeParse(assessmentNumber);
  if (!num.success) throw notFound("Assessment");
  const e = await getDb().engagementAssessment.findFirst({
    where: { assessmentNumber: num.data, organizationId: ctx.organizationId },
    select: {
      ...CORE,
      assumptions: true,
      limitations: true,
      businessObjective: true,
      businessUnit: { select: { id: true, name: true } },
      legalEntity: { select: { id: true, name: true } },
      region: { select: { id: true, name: true } },
      owner: PERSON,
      businessOwner: PERSON,
      technicalOwner: PERSON,
      assessor: PERSON,
      createdBy: PERSON,
      template: { select: { id: true, templateNumber: true, name: true } },
      assignments: { include: { assignee: PERSON, assignedBy: PERSON } },
      responses: { select: { questionKey: true, value: true, rowVersion: true, updatedAt: true, responseSource: true, updatedBy: PERSON } },
      reviewers: { include: { user: PERSON } },
      instances: {
        orderBy: { submittedAt: "desc" },
        take: 3,
        select: {
          id: true,
          status: true,
          submittedAt: true,
          steps: { orderBy: { stage: "asc" }, select: { id: true, key: true, label: true, status: true, eligibleRoles: true, recordVersionId: true, contentSha256: true } },
        },
      },
    },
  });
  if (!e || !canViewEngagement(ctx, e)) throw notFound("Assessment");
  const working = e.templatePublicationId ? await workingContent(getDb(), e) : null;
  const content = working?.content ?? null;
  const source = working?.source;
  const contentSha256 = content ? submissionContentSha256(content) : null;
  const definition = await activeDefinition(getDb(), ctx.organizationId, "ENGAGEMENT_ASSESSMENT").catch(() => null);
  const submissionIssues = content && source && definition ? engagementSubmissionIssues(definition.definition, source) : [];
  const timeline = await listRecordTimeline(ctx, { type: "ENGAGEMENT_ASSESSMENT", id: e.id });
  let templateContent = null;
  if (e.templatePublicationId) {
    const pub = await loadPublication(getDb(), e.templatePublicationId);
    templateContent = parseTemplateContent(pub.recordVersion.content);
  }
  return {
    assessment: e,
    templateContent,
    contentSha256,
    submissionIssues,
    timeline,
    can: {
      manage: canOnEngagement(ctx, "engagement.manage", e),
      respond: can(ctx, "engagement.respond"),
      approve: can(ctx, "engagement.approve"),
      submit: canOnEngagement(ctx, "engagement.manage", e) && !FROZEN_STATUSES.has(e.status),
    },
  };
}

export async function listMyEngagementAssessments(ctx: RequestContext, limit: number) {
  if (!can(ctx, "engagement.view")) return [];
  return getDb().engagementAssessment.findMany({
    where: {
      AND: [
        engagementVisibilityWhere(ctx),
        {
          OR: [
            { assessorId: ctx.userId },
            { ownerId: ctx.userId },
            { createdById: ctx.userId },
            { assignments: { some: { assigneeId: ctx.userId } } },
          ],
          status: { notIn: ["CLOSED", "APPROVED"] },
        },
      ],
    },
    orderBy: { dueOn: { sort: "asc", nulls: "last" } },
    take: limit,
    select: LIST_SELECT,
  });
}

export async function listMyEngagementDeadlines(ctx: RequestContext, now: Date = new Date()) {
  if (!can(ctx, "engagement.view")) return { overdue: [], reassessmentDue: [] };
  const today = todayUtc(now);
  const soon = new Date(today);
  soon.setUTCDate(soon.getUTCDate() + 30);
  const mine = {
    OR: [{ ownerId: ctx.userId }, { assessorId: ctx.userId }],
  };
  const [overdue, reassessmentDue] = await Promise.all([
    getDb().engagementAssessment.findMany({
      where: {
        AND: [
          engagementVisibilityWhere(ctx),
          mine,
          {
            dueOn: { lt: today },
            status: { in: ["ASSIGNED", "IN_PROGRESS", "SUBMITTED", "UNDER_REVIEW", "REMEDIATION_REQUIRED", "REASSESSMENT_DUE"] },
          },
        ],
      },
      select: { id: true, assessmentNumber: true, dueOn: true },
      take: 50,
    }),
    getDb().engagementAssessment.findMany({
      where: {
        AND: [
          engagementVisibilityWhere(ctx),
          mine,
          {
            OR: [
              { status: "REASSESSMENT_DUE" },
              { status: { in: ["APPROVED", "CLOSED"] }, nextReassessmentOn: { lte: soon } },
            ],
          },
        ],
      },
      select: { id: true, assessmentNumber: true, nextReassessmentOn: true },
      take: 50,
    }),
  ]);
  return { overdue, reassessmentDue };
}

export async function listMyEngagementApprovals(ctx: RequestContext, now: Date = new Date()) {
  if (!can(ctx, "engagement.view")) return [];
  const mayApprove = can(ctx, "engagement.approve");
  const delegations = mayApprove ? await delegationsInForce(getDb(), ctx, "ENGAGEMENT_ASSESSMENT", now) : [];
  const lentRoles = [...new Set(delegations.flatMap((d) => d.delegatorRoles))];
  const steps = await getDb().approvalStep.findMany({
    where: {
      organizationId: ctx.organizationId,
      status: "PENDING",
      instance: { status: "IN_PROGRESS", subjectType: "ENGAGEMENT_ASSESSMENT" },
      OR: [{ eligibleRoles: { hasSome: [...ctx.roles, ...lentRoles] } }, { escalationRoles: { hasSome: [...ctx.roles] }, slaDueAt: { lt: now } }],
    },
    orderBy: [{ slaDueAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
    select: {
      id: true,
      label: true,
      stageLabel: true,
      status: true,
      eligibleRoles: true,
      escalationRoles: true,
      slaDueAt: true,
      recordVersionId: true,
      contentSha256: true,
      instance: {
        select: {
          status: true,
          excludedPartyIds: true,
          submittedAt: true,
          submittedBy: PERSON,
          decisions: { select: { decidedById: true, onBehalfOfId: true } },
          engagementAssessment: { select: { id: true, assessmentNumber: true, title: true, assessmentType: true } },
        },
      },
    },
    take: 200,
  });
  return steps.flatMap((st) => {
    const assessment = st.instance.engagementAssessment;
    if (!assessment) return [];
    const authority = mayApprove
      ? stepAuthority(ctx, st, { status: st.instance.status, excludedPartyIds: st.instance.excludedPartyIds, deciderIds: authoritiesUsed(st.instance.decisions) }, delegations)
      : { blocker: "Your role does not include approving engagement assessments.", onBehalfOf: null };
    const eligible = st.eligibleRoles.some((r) => ctx.roles.includes(r) || lentRoles.includes(r));
    if (eligible && authority.blocker && !st.escalationRoles.some((r) => ctx.roles.includes(r))) return [];
    return [
      {
        stepId: st.id,
        assessmentNumber: assessment.assessmentNumber,
        title: `${assessment.assessmentNumber} · ${assessment.title}`,
        assessmentType: assessment.assessmentType,
        step: st.label,
        stage: st.stageLabel,
        submittedBy: st.instance.submittedBy.name,
        submittedAt: st.instance.submittedAt,
        slaDueAt: st.slaDueAt,
        overdue: st.slaDueAt !== null && st.slaDueAt < now,
        blocker: authority.blocker,
        escalated: st.escalationRoles.some((r) => ctx.roles.includes(r)) && st.slaDueAt !== null && st.slaDueAt < now,
        recordVersionId: st.recordVersionId,
        contentSha256: st.contentSha256,
      },
    ];
  });
}