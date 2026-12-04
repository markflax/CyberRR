import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import type { RoleKey, TemplateQuestionRuleKind } from "@/generated/prisma/enums";
import { roleLabel } from "@/lib/roles";
import { recordAudit } from "@/server/audit/audit";
import { can, requirePermission, type RequestContext } from "@/server/authz/authorize";
import { getDb, type Db, type Tx } from "@/server/db";
import { conflict, notFound, validation, workflow } from "@/server/errors";
import { stepDecisionSchema } from "@/server/domains/policy/schemas";
import { allocateIdentifier } from "@/server/domains/ids";
import { excludedParties, route, stepAuthority } from "@/server/platform/workflow/definition";
import { authoritiesUsed, delegationsInForce } from "@/server/platform/workflow/delegation";
import { activeDefinition, decideStep, endOpenRun, startRun } from "@/server/platform/workflow/engine";
import { parse } from "@/server/validation";
import {
  buildTemplateContent,
  contentMatchesPublication,
  evaluateCondition,
  findVisibilityCycle,
  parseTemplateContent,
  templateContentSha256,
  templateCsv,
  templateSubmissionIssues,
  visibleQuestionKeys,
  type TemplateCondition,
  type TemplateContent,
  type VisibilityRule,
} from "./rules";
import {
  controlMappingSchema,
  findingRuleSchema,
  idSchema,
  libraryItemSchema,
  questionRuleSchema,
  questionSchema,
  scoringRuleSchema,
  sectionSchema,
  templateCloneSchema,
  templateCreateSchema,
  templateExportSchema,
  templateMetaSchema,
  templatePreviewSchema,
  templateSubmitSchema,
  templateWithdrawSchema,
} from "./schemas";
import { TEMPLATE_WORKFLOW } from "./workflow";

export const AUDIT_TYPE = "AssessmentTemplate";
const PERSON = { select: { id: true, name: true } } as const;

const EDIT_ACTIONS = [
  "template.created",
  "template.updated",
  "template.cloned",
  "template.section_created",
  "template.section_updated",
  "template.section_deleted",
  "template.question_created",
  "template.question_updated",
  "template.question_deleted",
  "template.rule_created",
  "template.rule_deleted",
  "template.scoring_created",
  "template.scoring_deleted",
  "template.finding_created",
  "template.finding_deleted",
  "template.mapping_created",
  "template.mapping_deleted",
  "template.library_created",
  "template.library_updated",
];

const stale = () => conflict("This template was changed by someone else while you were working on it. Reload the page and try again.");

function validId(raw: string, what: string): string {
  const r = idSchema.safeParse(raw);
  if (!r.success) throw notFound(what);
  return r.data;
}

const CORE = {
  id: true,
  organizationId: true,
  templateNumber: true,
  name: true,
  description: true,
  assessmentType: true,
  status: true,
  isStarter: true,
  requiresLicenceAttestation: true,
  clonedFromTemplateId: true,
  clonedFromPublicationVersion: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
  rowVersion: true,
} as const satisfies Prisma.AssessmentTemplateSelect;

type TemplateCore = Prisma.AssessmentTemplateGetPayload<{ select: typeof CORE }>;
const labelOf = (t: Pick<TemplateCore, "name" | "templateNumber">) => `${t.templateNumber}: ${t.name}`;

async function lockTemplate(tx: Tx, ctx: RequestContext, templateId: string): Promise<TemplateCore> {
  requirePermission(ctx, "template.view");
  const id = validId(templateId, "Assessment template");
  const found = await tx.assessmentTemplate.findFirst({ where: { id, organizationId: ctx.organizationId }, select: { id: true } });
  if (!found) throw notFound("Assessment template");
  await tx.$queryRaw`SELECT 1 FROM "AssessmentTemplate" WHERE "id" = ${found.id} FOR UPDATE`;
  return tx.assessmentTemplate.findFirstOrThrow({ where: { id: found.id }, select: CORE });
}

function requireDraft(t: TemplateCore) {
  if (t.status === "IN_REVIEW") throw workflow("This template is in review. Withdraw it before changing it.");
  if (t.status === "ARCHIVED") throw workflow("Archived templates cannot be changed.");
}

async function latestPublication(tx: Db | Tx, templateId: string) {
  return tx.templatePublication.findFirst({ where: { templateId }, orderBy: { version: "desc" }, select: { version: true, contentSha256: true, publishedAt: true } });
}

async function templateAuthors(tx: Tx, ctx: RequestContext, templateId: string, since: Date | null): Promise<string[]> {
  const rows = await tx.auditEvent.findMany({
    where: {
      organizationId: ctx.organizationId,
      recordType: AUDIT_TYPE,
      recordId: templateId,
      action: { in: EDIT_ACTIONS },
      ...(since ? { occurredAt: { gt: since } } : {}),
    },
    select: { actorId: true },
    distinct: ["actorId"],
  });
  return rows.map((r) => r.actorId).filter((id): id is string => Boolean(id));
}

async function loadBundle(tx: Db | Tx, templateId: string, organizationId: string) {
  const [sections, questions, visibilityRules, followUps, scoringRules, findingRules, mappings] = await Promise.all([
    tx.templateSection.findMany({ where: { templateId, organizationId }, orderBy: { sortOrder: "asc" } }),
    tx.templateQuestion.findMany({ where: { templateId, organizationId }, orderBy: [{ sectionId: "asc" }, { sortOrder: "asc" }] }),
    tx.templateQuestionRule.findMany({ where: { templateId, organizationId, kind: "VISIBLE" }, select: { targetQuestion: { select: { questionKey: true } }, condition: true } }),
    tx.templateQuestionRule.findMany({ where: { templateId, organizationId, kind: "FOLLOW_UP" }, select: { followUpQuestion: { select: { questionKey: true } }, condition: true } }),
    tx.templateScoringRule.findMany({ where: { templateId, organizationId }, orderBy: { createdAt: "asc" } }),
    tx.templateFindingRule.findMany({ where: { templateId, organizationId }, orderBy: { createdAt: "asc" } }),
    tx.templateQuestionControlMapping.findMany({
      where: { templateId, organizationId },
      include: { question: { select: { questionKey: true } }, control: { select: { controlCode: true } } },
    }),
  ]);
  return { sections, questions, visibilityRules, followUps, scoringRules, findingRules, mappings };
}

async function workingContent(tx: Db | Tx, t: TemplateCore) {
  const bundle = await loadBundle(tx, t.id, t.organizationId);
  const questionsBySection = new Map<string, typeof bundle.questions>();
  for (const q of bundle.questions) {
    if (!questionsBySection.has(q.sectionId)) questionsBySection.set(q.sectionId, []);
    questionsBySection.get(q.sectionId)!.push(q);
  }
  const content = buildTemplateContent({
    templateNumber: t.templateNumber,
    name: t.name,
    description: t.description,
    assessmentType: t.assessmentType,
    isStarter: t.isStarter,
    sections: bundle.sections.map((s) => ({
      title: s.title,
      description: s.description,
      sortOrder: s.sortOrder,
      questions: (questionsBySection.get(s.id) ?? []).map((q) => ({
        questionKey: q.questionKey,
        prompt: q.prompt,
        questionType: q.questionType,
        isMandatory: q.isMandatory,
        weight: q.weight,
        config: q.config,
      })),
    })),
    scoringRules: bundle.scoringRules.map((r) => ({ name: r.name, condition: r.condition as TemplateCondition, scoreDelta: r.scoreDelta })),
    findingRules: bundle.findingRules.map((r) => ({ name: r.name, condition: r.condition as TemplateCondition, findingTitle: r.findingTitle, findingText: r.findingText })),
    controlMappings: bundle.mappings.map((m) => ({ questionKey: m.question.questionKey, controlCode: m.control.controlCode, rationale: m.rationale })),
  });
  return { content, bundle };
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

function submissionSource(t: TemplateCore, bundle: Awaited<ReturnType<typeof loadBundle>>, unchangedSinceVersion: number | null) {
  return {
    description: t.description,
    sections: bundle.sections.map((s) => ({
      title: s.title,
      questions: bundle.questions.filter((q) => q.sectionId === s.id).map((q) => ({ questionKey: q.questionKey, prompt: q.prompt, isMandatory: q.isMandatory })),
    })),
    unchangedSinceVersion,
  };
}

/** Publishes the vendor-intake starter template through the assessment-template workflow (G22). */
export async function publishVendorIntakeStarterTemplate(tx: Tx, submitter: RequestContext, templateId: string, now: Date = new Date()) {
  const approverRow = await tx.user.findFirst({
    where: {
      organizationId: submitter.organizationId,
      roles: { some: { organizationId: submitter.organizationId, role: { in: ["CISO", "COMPLIANCE_MANAGER"] } } },
      id: { not: submitter.userId },
    },
    select: { id: true, name: true, email: true, roles: { where: { organizationId: submitter.organizationId }, select: { role: true } } },
  });
  if (!approverRow) {
    throw workflow("Vendor intake needs a CISO or compliance manager in the organization who did not start this intake, to publish the intake questionnaire.");
  }
  const approver: RequestContext = {
    userId: approverRow.id,
    organizationId: submitter.organizationId,
    roles: approverRow.roles.map((r) => r.role),
    scope: null,
    name: approverRow.name,
    email: approverRow.email,
    correlationId: randomUUID(),
  };

  const t = await tx.assessmentTemplate.findFirst({
    where: { id: templateId, organizationId: submitter.organizationId, assessmentType: "VENDOR_INTAKE", isStarter: true },
    select: CORE,
  });
  if (!t) throw notFound("Vendor intake template");
  await tx.$queryRaw`SELECT 1 FROM "AssessmentTemplate" WHERE "id" = ${t.id} FOR UPDATE`;
  if (await latestPublication(tx, t.id)) {
    throw conflict("The vendor intake template is already published.");
  }
  requireDraft(t);

  const definition = await activeDefinition(tx, submitter.organizationId, "ASSESSMENT_TEMPLATE");
  const { content, bundle } = await workingContent(tx, t);
  const issues = templateSubmissionIssues(definition.definition, submissionSource(t, bundle, null));
  if (issues.length) throw workflow("The vendor intake template is not ready to publish.");

  const facts = { isStarter: t.isStarter };
  const authors = await templateAuthors(tx, submitter, t.id, null);
  const parties = { SUBMITTER: submitter.userId, AUTHOR: [...new Set([...authors, t.createdById])] };
  const routed = route(definition.definition, TEMPLATE_WORKFLOW, facts);
  if (!routed.ok) throw workflow(routed.problems.join(" "));
  const excluded = excludedParties(definition.definition, parties);
  for (const step of routed.stages.flatMap((st) => st.steps)) {
    if ((await eligibleApproverCount(tx, submitter, step.eligibleRoles, excluded)) === 0) {
      throw workflow(`No one can approve the vendor intake template: ${step.label} needs an eligible approver who did not submit it.`);
    }
  }

  const run = await startRun(tx, submitter, {
    subject: { type: "ASSESSMENT_TEMPLATE", assessmentTemplateId: t.id },
    content: { ...content },
    facts,
    parties,
    definition,
    now,
  });
  await tx.assessmentTemplate.update({ where: { id: t.id }, data: { status: "IN_REVIEW", rowVersion: { increment: 1 } } });

  const pending = await tx.approvalStep.findFirstOrThrow({
    where: { instanceId: run.instanceId, status: "PENDING" },
    select: { id: true, recordVersionId: true, contentSha256: true },
  });
  const rationale = "Auto-approved vendor intake starter template for onboarding.";
  const decided = await decideStep(tx, approver, {
    stepId: pending.id,
    recordVersionId: pending.recordVersionId,
    contentSha256: pending.contentSha256,
    decision: "APPROVE",
    rationale,
    now,
  });
  if (decided.outcome !== "APPROVED") throw workflow("The vendor intake template could not be approved.");
  const common = { recordType: AUDIT_TYPE, recordId: t.id, recordLabel: labelOf(t), rationale };
  await recordAudit(tx, approver, {
    ...common,
    action: "template.step_approved",
    newValues: { step: decided.step.key, outcome: decided.outcome, recordVersion: decided.recordVersion.version, contentSha256: decided.recordVersion.contentSha256 },
  });
  const published = 1;
  const pub = await tx.templatePublication.create({
    data: {
      organizationId: submitter.organizationId,
      templateId: t.id,
      version: published,
      recordVersionId: decided.recordVersion.id,
      contentSha256: decided.recordVersion.contentSha256,
      publishedById: approver.userId,
      publishedAt: now,
    },
    select: { id: true },
  });
  await tx.assessmentTemplate.update({ where: { id: t.id }, data: { status: "DRAFT", rowVersion: { increment: 1 } } });
  await recordAudit(tx, approver, {
    action: "template.published",
    ...common,
    newValues: { status: "DRAFT", version: published, contentSha256: decided.recordVersion.contentSha256 },
  });
  return { publicationId: pub.id };
}

// ───────────────────────────── Mutations: template shell ─────────────────────────────

export async function createTemplate(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "template.manage");
  const input = parse(templateCreateSchema, raw);
  return getDb().$transaction(async (tx) => {
    const templateNumber = await allocateIdentifier(tx, ctx.organizationId, "ASSESSMENT_TEMPLATE");
    const created = await tx.assessmentTemplate.create({
      data: {
        organizationId: ctx.organizationId,
        templateNumber,
        name: input.name,
        description: input.description ?? "",
        assessmentType: input.assessmentType,
        createdById: ctx.userId,
      },
      select: CORE,
    });
    await recordAudit(tx, ctx, { action: "template.created", recordType: AUDIT_TYPE, recordId: created.id, recordLabel: labelOf(created), newValues: { templateNumber, name: created.name, assessmentType: created.assessmentType } });
    return { id: created.id, templateNumber };
  });
}

export async function cloneTemplate(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "template.manage");
  const input = parse(templateCloneSchema, raw);
  return getDb().$transaction(async (tx) => {
    const source = await lockTemplate(tx, ctx, input.templateId);
    requireDraft(source);
    const templateNumber = await allocateIdentifier(tx, ctx.organizationId, "ASSESSMENT_TEMPLATE");
    const copy = await tx.assessmentTemplate.create({
      data: {
        organizationId: ctx.organizationId,
        templateNumber,
        name: input.name ?? `${source.name} (copy)`,
        description: source.description,
        assessmentType: source.assessmentType,
        isStarter: false,
        clonedFromTemplateId: source.id,
        clonedFromPublicationVersion: input.fromPublicationVersion ?? null,
        createdById: ctx.userId,
      },
      select: CORE,
    });
    const bundle = await loadBundle(tx, source.id, ctx.organizationId);
    const sectionMap = new Map<string, string>();
    for (const s of bundle.sections) {
      const ns = await tx.templateSection.create({
        data: { organizationId: ctx.organizationId, templateId: copy.id, title: s.title, description: s.description, sortOrder: s.sortOrder, createdById: ctx.userId },
      });
      sectionMap.set(s.id, ns.id);
    }
    const questionMap = new Map<string, string>();
    for (const q of bundle.questions) {
      const sectionId = sectionMap.get(q.sectionId);
      if (!sectionId) continue;
      const nq = await tx.templateQuestion.create({
        data: {
          organizationId: ctx.organizationId,
          templateId: copy.id,
          sectionId,
          libraryItemId: q.libraryItemId,
          questionKey: q.questionKey,
          prompt: q.prompt,
          helpText: q.helpText,
          questionType: q.questionType,
          sortOrder: q.sortOrder,
          isMandatory: q.isMandatory,
          weight: q.weight,
          config: q.config as Prisma.InputJsonValue,
          createdById: ctx.userId,
        },
      });
      questionMap.set(q.id, nq.id);
    }
    const allRules = await tx.templateQuestionRule.findMany({ where: { templateId: source.id } });
    for (const r of allRules) {
      const targetId = questionMap.get(r.targetQuestionId);
      if (!targetId) continue;
      await tx.templateQuestionRule.create({
        data: {
          organizationId: ctx.organizationId,
          templateId: copy.id,
          kind: r.kind,
          targetQuestionId: targetId,
          followUpQuestionId: r.followUpQuestionId ? questionMap.get(r.followUpQuestionId) ?? null : null,
          condition: r.condition as Prisma.InputJsonValue,
          createdById: ctx.userId,
        },
      });
    }
    for (const r of bundle.scoringRules) {
      await tx.templateScoringRule.create({
        data: { organizationId: ctx.organizationId, templateId: copy.id, name: r.name, condition: r.condition as Prisma.InputJsonValue, scoreDelta: r.scoreDelta, createdById: ctx.userId },
      });
    }
    for (const r of bundle.findingRules) {
      await tx.templateFindingRule.create({
        data: { organizationId: ctx.organizationId, templateId: copy.id, name: r.name, condition: r.condition as Prisma.InputJsonValue, findingTitle: r.findingTitle, findingText: r.findingText, createdById: ctx.userId },
      });
    }
    for (const m of bundle.mappings) {
      const questionId = questionMap.get(m.questionId);
      if (!questionId) continue;
      await tx.templateQuestionControlMapping.create({
        data: { organizationId: ctx.organizationId, templateId: copy.id, questionId, controlId: m.controlId, rationale: m.rationale, createdById: ctx.userId },
      });
    }
    await recordAudit(tx, ctx, {
      action: "template.cloned",
      recordType: AUDIT_TYPE,
      recordId: copy.id,
      recordLabel: labelOf(copy),
      newValues: { fromTemplateId: source.id, fromVersion: input.fromPublicationVersion ?? null, templateNumber },
    });
    return { id: copy.id, templateNumber };
  });
}

export async function updateTemplateMeta(ctx: RequestContext, templateId: string, raw: unknown) {
  const input = parse(templateMetaSchema, raw);
  return getDb().$transaction(async (tx) => {
    const t = await lockTemplate(tx, ctx, templateId);
    requirePermission(ctx, "template.manage");
    requireDraft(t);
    if (t.rowVersion !== input.rowVersion) throw stale();
    const data: Prisma.AssessmentTemplateUpdateInput = { rowVersion: { increment: 1 } };
    if (input.name) data.name = input.name;
    if (input.description !== undefined) data.description = input.description;
    if (input.assessmentType) data.assessmentType = input.assessmentType;
    const updated = await tx.assessmentTemplate.update({ where: { id: t.id }, data, select: CORE });
    await recordAudit(tx, ctx, { action: "template.updated", recordType: AUDIT_TYPE, recordId: t.id, recordLabel: labelOf(updated), newValues: { name: updated.name, description: updated.description, assessmentType: updated.assessmentType } });
    return { id: t.id, rowVersion: updated.rowVersion };
  });
}

export async function archiveTemplate(ctx: RequestContext, templateId: string, rowVersion: number) {
  return getDb().$transaction(async (tx) => {
    const t = await lockTemplate(tx, ctx, templateId);
    requirePermission(ctx, "template.manage");
    if (t.rowVersion !== rowVersion) throw stale();
    if (t.status === "IN_REVIEW") throw workflow("Withdraw the template from review before archiving it.");
    const updated = await tx.assessmentTemplate.update({ where: { id: t.id }, data: { status: "ARCHIVED", rowVersion: { increment: 1 } }, select: CORE });
    await recordAudit(tx, ctx, { action: "template.archived", recordType: AUDIT_TYPE, recordId: t.id, recordLabel: labelOf(updated), newValues: { status: "ARCHIVED" } });
    return { id: t.id };
  });
}

// ───────────────────────────── Sections and questions ─────────────────────────────

export async function createTemplateSection(ctx: RequestContext, templateId: string, raw: unknown) {
  const input = parse(sectionSchema, raw);
  return getDb().$transaction(async (tx) => {
    const t = await lockTemplate(tx, ctx, templateId);
    requirePermission(ctx, "template.manage");
    requireDraft(t);
    const created = await tx.templateSection.create({
      data: { organizationId: ctx.organizationId, templateId: t.id, title: input.title, description: input.description, sortOrder: input.sortOrder, createdById: ctx.userId },
    });
    await recordAudit(tx, ctx, { action: "template.section_created", recordType: AUDIT_TYPE, recordId: t.id, recordLabel: labelOf(t), newValues: { sectionId: created.id, title: created.title } });
    return { id: created.id, rowVersion: created.rowVersion };
  });
}

export async function updateTemplateSection(ctx: RequestContext, sectionId: string, raw: unknown) {
  const input = parse(sectionSchema, raw);
  return getDb().$transaction(async (tx) => {
    const section = await tx.templateSection.findFirst({ where: { id: sectionId, organizationId: ctx.organizationId }, select: { id: true, templateId: true, rowVersion: true } });
    if (!section) throw notFound("Section");
    const t = await lockTemplate(tx, ctx, section.templateId);
    requirePermission(ctx, "template.manage");
    requireDraft(t);
    if (section.rowVersion !== input.rowVersion) throw stale();
    const updated = await tx.templateSection.update({
      where: { id: section.id },
      data: { title: input.title, description: input.description, sortOrder: input.sortOrder, rowVersion: { increment: 1 } },
    });
    await recordAudit(tx, ctx, { action: "template.section_updated", recordType: AUDIT_TYPE, recordId: t.id, recordLabel: labelOf(t), newValues: { sectionId: section.id, title: updated.title } });
    return { id: section.id, rowVersion: updated.rowVersion };
  });
}

export async function deleteTemplateSection(ctx: RequestContext, sectionId: string, rowVersion: number) {
  return getDb().$transaction(async (tx) => {
    const section = await tx.templateSection.findFirst({ where: { id: sectionId, organizationId: ctx.organizationId }, include: { questions: { select: { id: true } } } });
    if (!section) throw notFound("Section");
    const t = await lockTemplate(tx, ctx, section.templateId);
    requirePermission(ctx, "template.manage");
    requireDraft(t);
    if (section.rowVersion !== rowVersion) throw stale();
    if (section.questions.length) throw validation("Remove the section's questions before deleting it.");
    await tx.templateSection.delete({ where: { id: section.id } });
    await recordAudit(tx, ctx, { action: "template.section_deleted", recordType: AUDIT_TYPE, recordId: t.id, recordLabel: labelOf(t), newValues: { sectionId: section.id } });
    return { id: section.id };
  });
}

export async function createTemplateQuestion(ctx: RequestContext, templateId: string, sectionId: string, raw: unknown) {
  const input = parse(questionSchema, raw);
  return getDb().$transaction(async (tx) => {
    const t = await lockTemplate(tx, ctx, templateId);
    requirePermission(ctx, "template.manage");
    requireDraft(t);
    const section = await tx.templateSection.findFirst({ where: { id: sectionId, templateId: t.id, organizationId: ctx.organizationId } });
    if (!section) throw notFound("Section");
    const created = await tx.templateQuestion.create({
      data: {
        organizationId: ctx.organizationId,
        templateId: t.id,
        sectionId: section.id,
        libraryItemId: input.libraryItemId ?? null,
        questionKey: input.questionKey,
        prompt: input.prompt,
        helpText: input.helpText,
        questionType: input.questionType,
        sortOrder: input.sortOrder,
        isMandatory: input.isMandatory,
        weight: input.weight ?? null,
        config: input.config as Prisma.InputJsonValue,
        createdById: ctx.userId,
      },
    });
    await recordAudit(tx, ctx, { action: "template.question_created", recordType: AUDIT_TYPE, recordId: t.id, recordLabel: labelOf(t), newValues: { questionId: created.id, questionKey: created.questionKey } });
    return { id: created.id, rowVersion: created.rowVersion };
  });
}

export async function updateTemplateQuestion(ctx: RequestContext, questionId: string, raw: unknown) {
  const input = parse(questionSchema, raw);
  return getDb().$transaction(async (tx) => {
    const question = await tx.templateQuestion.findFirst({ where: { id: questionId, organizationId: ctx.organizationId }, select: { id: true, templateId: true, rowVersion: true } });
    if (!question) throw notFound("Question");
    const t = await lockTemplate(tx, ctx, question.templateId);
    requirePermission(ctx, "template.manage");
    requireDraft(t);
    if (question.rowVersion !== input.rowVersion) throw stale();
    const updated = await tx.templateQuestion.update({
      where: { id: question.id },
      data: {
        prompt: input.prompt,
        helpText: input.helpText,
        questionType: input.questionType,
        sortOrder: input.sortOrder,
        isMandatory: input.isMandatory,
        weight: input.weight ?? null,
        config: input.config as Prisma.InputJsonValue,
        libraryItemId: input.libraryItemId ?? null,
        rowVersion: { increment: 1 },
      },
    });
    await recordAudit(tx, ctx, { action: "template.question_updated", recordType: AUDIT_TYPE, recordId: t.id, recordLabel: labelOf(t), newValues: { questionId: question.id, questionKey: updated.questionKey } });
    return { id: question.id, rowVersion: updated.rowVersion };
  });
}

export async function deleteTemplateQuestion(ctx: RequestContext, questionId: string, rowVersion: number) {
  return getDb().$transaction(async (tx) => {
    const question = await tx.templateQuestion.findFirst({ where: { id: questionId, organizationId: ctx.organizationId } });
    if (!question) throw notFound("Question");
    const t = await lockTemplate(tx, ctx, question.templateId);
    requirePermission(ctx, "template.manage");
    requireDraft(t);
    if (question.rowVersion !== rowVersion) throw stale();
    await tx.templateQuestionRule.deleteMany({ where: { OR: [{ targetQuestionId: question.id }, { followUpQuestionId: question.id }] } });
    await tx.templateQuestionControlMapping.deleteMany({ where: { questionId: question.id } });
    await tx.templateQuestion.delete({ where: { id: question.id } });
    await recordAudit(tx, ctx, { action: "template.question_deleted", recordType: AUDIT_TYPE, recordId: t.id, recordLabel: labelOf(t), newValues: { questionId: question.id, questionKey: question.questionKey } });
    return { id: question.id };
  });
}

// ───────────────────────────── Rules ─────────────────────────────

export async function createQuestionRule(ctx: RequestContext, templateId: string, raw: unknown) {
  const input = parse(questionRuleSchema, raw);
  return getDb().$transaction(async (tx) => {
    const t = await lockTemplate(tx, ctx, templateId);
    requirePermission(ctx, "template.manage");
    requireDraft(t);
  const keys = await tx.templateQuestion.findMany({ where: { templateId: t.id }, select: { id: true, questionKey: true } });
  const keySet = new Set(keys.map((k) => k.questionKey));
  const visibilityRules: VisibilityRule[] = (
    await tx.templateQuestionRule.findMany({ where: { templateId: t.id, kind: "VISIBLE" }, select: { targetQuestion: { select: { questionKey: true } }, condition: true } })
  ).map((r) => ({ targetQuestionKey: r.targetQuestion.questionKey, condition: r.condition as TemplateCondition }));
  const target = keys.find((k) => k.id === input.targetQuestionId);
  if (!target) throw notFound("Question");
  if (input.kind === "FOLLOW_UP" && !input.followUpQuestionId) throw validation("A follow-up rule needs the follow-up question.");
  const candidate: VisibilityRule = { targetQuestionKey: target.questionKey, condition: input.condition as TemplateCondition };
  if (input.kind === "VISIBLE") {
    const cycle = findVisibilityCycle([...visibilityRules, candidate], [...keySet]);
    if (cycle) throw validation(`That visibility rule would create a dependency cycle (${cycle.join(" → ")}).`);
  }
    const created = await tx.templateQuestionRule.create({
      data: {
        organizationId: ctx.organizationId,
        templateId: t.id,
        kind: input.kind as TemplateQuestionRuleKind,
        targetQuestionId: input.targetQuestionId,
        followUpQuestionId: input.followUpQuestionId ?? null,
        condition: input.condition as Prisma.InputJsonValue,
        createdById: ctx.userId,
      },
    });
    await recordAudit(tx, ctx, { action: "template.rule_created", recordType: AUDIT_TYPE, recordId: t.id, recordLabel: labelOf(t), newValues: { ruleId: created.id, kind: created.kind } });
    return { id: created.id };
  });
}

export async function deleteQuestionRule(ctx: RequestContext, ruleId: string) {
  return getDb().$transaction(async (tx) => {
    const rule = await tx.templateQuestionRule.findFirst({ where: { id: ruleId, organizationId: ctx.organizationId } });
    if (!rule) throw notFound("Rule");
    const t = await lockTemplate(tx, ctx, rule.templateId);
    requirePermission(ctx, "template.manage");
    requireDraft(t);
    await tx.templateQuestionRule.delete({ where: { id: rule.id } });
    await recordAudit(tx, ctx, { action: "template.rule_deleted", recordType: AUDIT_TYPE, recordId: t.id, recordLabel: labelOf(t), newValues: { ruleId: rule.id } });
    return { id: rule.id };
  });
}

export async function createScoringRule(ctx: RequestContext, templateId: string, raw: unknown) {
  const input = parse(scoringRuleSchema, raw);
  return getDb().$transaction(async (tx) => {
    const t = await lockTemplate(tx, ctx, templateId);
    requirePermission(ctx, "template.manage");
    requireDraft(t);
    const created = await tx.templateScoringRule.create({
      data: { organizationId: ctx.organizationId, templateId: t.id, name: input.name, condition: input.condition as Prisma.InputJsonValue, scoreDelta: input.scoreDelta, createdById: ctx.userId },
    });
    await recordAudit(tx, ctx, { action: "template.scoring_created", recordType: AUDIT_TYPE, recordId: t.id, recordLabel: labelOf(t), newValues: { scoringRuleId: created.id, name: created.name } });
    return { id: created.id };
  });
}

export async function deleteScoringRule(ctx: RequestContext, ruleId: string) {
  return getDb().$transaction(async (tx) => {
    const rule = await tx.templateScoringRule.findFirst({ where: { id: ruleId, organizationId: ctx.organizationId } });
    if (!rule) throw notFound("Scoring rule");
    const t = await lockTemplate(tx, ctx, rule.templateId);
    requirePermission(ctx, "template.manage");
    requireDraft(t);
    await tx.templateScoringRule.delete({ where: { id: rule.id } });
    await recordAudit(tx, ctx, { action: "template.scoring_deleted", recordType: AUDIT_TYPE, recordId: t.id, recordLabel: labelOf(t), newValues: { scoringRuleId: rule.id } });
    return { id: rule.id };
  });
}

export async function createFindingRule(ctx: RequestContext, templateId: string, raw: unknown) {
  const input = parse(findingRuleSchema, raw);
  return getDb().$transaction(async (tx) => {
    const t = await lockTemplate(tx, ctx, templateId);
    requirePermission(ctx, "template.manage");
    requireDraft(t);
    const created = await tx.templateFindingRule.create({
      data: { organizationId: ctx.organizationId, templateId: t.id, name: input.name, condition: input.condition as Prisma.InputJsonValue, findingTitle: input.findingTitle, findingText: input.findingText, createdById: ctx.userId },
    });
    await recordAudit(tx, ctx, { action: "template.finding_created", recordType: AUDIT_TYPE, recordId: t.id, recordLabel: labelOf(t), newValues: { findingRuleId: created.id, name: created.name } });
    return { id: created.id };
  });
}

export async function deleteFindingRule(ctx: RequestContext, ruleId: string) {
  return getDb().$transaction(async (tx) => {
    const rule = await tx.templateFindingRule.findFirst({ where: { id: ruleId, organizationId: ctx.organizationId } });
    if (!rule) throw notFound("Finding rule");
    const t = await lockTemplate(tx, ctx, rule.templateId);
    requirePermission(ctx, "template.manage");
    requireDraft(t);
    await tx.templateFindingRule.delete({ where: { id: rule.id } });
    await recordAudit(tx, ctx, { action: "template.finding_deleted", recordType: AUDIT_TYPE, recordId: t.id, recordLabel: labelOf(t), newValues: { findingRuleId: rule.id } });
    return { id: rule.id };
  });
}

export async function createControlMapping(ctx: RequestContext, templateId: string, raw: unknown) {
  const input = parse(controlMappingSchema, raw);
  return getDb().$transaction(async (tx) => {
    const t = await lockTemplate(tx, ctx, templateId);
    requirePermission(ctx, "template.manage");
    requireDraft(t);
    const question = await tx.templateQuestion.findFirst({ where: { id: input.questionId, templateId: t.id, organizationId: ctx.organizationId } });
    if (!question) throw notFound("Question");
    const control = await tx.control.findFirst({ where: { id: input.controlId, organizationId: ctx.organizationId } });
    if (!control) throw notFound("Control");
    const created = await tx.templateQuestionControlMapping.create({
      data: { organizationId: ctx.organizationId, templateId: t.id, questionId: question.id, controlId: control.id, rationale: input.rationale, createdById: ctx.userId },
    });
    await recordAudit(tx, ctx, { action: "template.mapping_created", recordType: AUDIT_TYPE, recordId: t.id, recordLabel: labelOf(t), newValues: { mappingId: created.id, controlCode: control.controlCode, questionKey: question.questionKey } });
    return { id: created.id };
  });
}

export async function deleteControlMapping(ctx: RequestContext, mappingId: string) {
  return getDb().$transaction(async (tx) => {
    const mapping = await tx.templateQuestionControlMapping.findFirst({ where: { id: mappingId, organizationId: ctx.organizationId } });
    if (!mapping) throw notFound("Mapping");
    const t = await lockTemplate(tx, ctx, mapping.templateId);
    requirePermission(ctx, "template.manage");
    requireDraft(t);
    await tx.templateQuestionControlMapping.delete({ where: { id: mapping.id } });
    await recordAudit(tx, ctx, { action: "template.mapping_deleted", recordType: AUDIT_TYPE, recordId: t.id, recordLabel: labelOf(t), newValues: { mappingId: mapping.id } });
    return { id: mapping.id };
  });
}

// ───────────────────────────── Library ─────────────────────────────

export async function createLibraryItem(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "template.manage");
  const input = parse(libraryItemSchema, raw);
  return getDb().$transaction(async (tx) => {
    const created = await tx.questionLibraryItem.create({
      data: {
        organizationId: ctx.organizationId,
        title: input.title,
        prompt: input.prompt,
        helpText: input.helpText,
        questionType: input.questionType,
        config: input.config as Prisma.InputJsonValue,
        createdById: ctx.userId,
      },
    });
    await recordAudit(tx, ctx, { action: "template.library_created", recordType: "QuestionLibraryItem", recordId: created.id, recordLabel: created.title, newValues: { title: created.title } });
    return { id: created.id, rowVersion: created.rowVersion };
  });
}

export async function listLibraryItems(ctx: RequestContext) {
  requirePermission(ctx, "template.view");
  return getDb().questionLibraryItem.findMany({
    where: { organizationId: ctx.organizationId },
    orderBy: { title: "asc" },
    select: { id: true, title: true, prompt: true, questionType: true, rowVersion: true, updatedAt: true },
  });
}

// ───────────────────────────── Workflow ─────────────────────────────

export async function submitTemplate(ctx: RequestContext, templateId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(templateSubmitSchema, raw);
  return getDb().$transaction(
    async (tx) => {
      const t = await lockTemplate(tx, ctx, templateId);
      requirePermission(ctx, "template.manage");
      if (t.rowVersion !== input.rowVersion) throw stale();
      requireDraft(t);
      const definition = await activeDefinition(tx, ctx.organizationId, "ASSESSMENT_TEMPLATE");
      const { content, bundle } = await workingContent(tx, t);
      const sha = templateContentSha256(content);
      if (sha !== input.contentSha256) throw stale();
      const last = await latestPublication(tx, t.id);
      const issues = templateSubmissionIssues(definition.definition, submissionSource(t, bundle, last && contentMatchesPublication(sha, last.contentSha256) ? last.version : null));
      if (issues.length) throw validation("This template is not ready to submit.", issues);
      if (t.requiresLicenceAttestation) {
        const attestation = input.licenceAttestation?.trim() ?? "";
        if (attestation.length < 20) {
          throw validation("Licensed questionnaire content needs your attestation.", [
            { path: "licenceAttestation", message: "State that the organization holds a licence for this content and how (at least 20 characters)." },
          ]);
        }
        await recordAudit(tx, ctx, {
          action: "template.licence_attestation",
          recordType: AUDIT_TYPE,
          recordId: t.id,
          recordLabel: labelOf(t),
          rationale: attestation,
        });
      }
      const facts = { isStarter: t.isStarter };
      const authors = await templateAuthors(tx, ctx, t.id, last?.publishedAt ?? null);
      const parties = { SUBMITTER: ctx.userId, AUTHOR: last ? authors : [...authors, t.createdById] };
      const routed = route(definition.definition, TEMPLATE_WORKFLOW, facts);
      if (!routed.ok) throw workflow(routed.problems.join(" "));
      const excluded = excludedParties(definition.definition, parties);
      for (const step of routed.stages.flatMap((st) => st.steps)) {
        if ((await eligibleApproverCount(tx, ctx, step.eligibleRoles, excluded)) === 0) {
          throw workflow(`No one can decide "${step.label}": it needs an active ${step.eligibleRoles.map(roleLabel).join(" or ")} who did not submit this template or change it since it was last published.`);
        }
      }
      const run = await startRun(tx, ctx, { subject: { type: "ASSESSMENT_TEMPLATE", assessmentTemplateId: t.id }, content: { ...content }, facts, parties, definition, now });
      await tx.assessmentTemplate.update({ where: { id: t.id }, data: { status: "IN_REVIEW", rowVersion: { increment: 1 } } });
      await recordAudit(tx, ctx, {
        action: "template.submitted",
        recordType: AUDIT_TYPE,
        recordId: t.id,
        recordLabel: labelOf(t),
        previousValues: { status: "DRAFT" },
        newValues: { status: "IN_REVIEW", recordVersion: run.recordVersion.version, contentSha256: run.recordVersion.contentSha256 },
      });
      return { id: t.id, instanceId: run.instanceId };
    },
    { timeout: 30_000 },
  );
}

export async function decideTemplateStep(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  requirePermission(ctx, "template.view");
  const input = parse(stepDecisionSchema, raw);
  const step = await getDb().approvalStep.findFirst({ where: { id: input.stepId, organizationId: ctx.organizationId }, select: { instance: { select: { assessmentTemplateId: true } } } });
  const templateId = step?.instance.assessmentTemplateId;
  if (!templateId) throw notFound("Approval step");
  requirePermission(ctx, "template.approve");
  return getDb().$transaction(async (tx) => {
    const t = await lockTemplate(tx, ctx, templateId);
    const decided = await decideStep(tx, ctx, { ...input, now });
    if (decided.subject.type !== "ASSESSMENT_TEMPLATE" || decided.subject.assessmentTemplateId !== t.id) throw notFound("Approval step");
    if (t.status !== "IN_REVIEW") throw conflict("This template is no longer in review. Reload the page.");
    const common = { recordType: AUDIT_TYPE, recordId: t.id, recordLabel: labelOf(t), rationale: input.rationale };
    await recordAudit(tx, ctx, {
      ...common,
      action: input.decision === "APPROVE" ? "template.step_approved" : "template.step_returned",
      newValues: { step: decided.step.key, outcome: decided.outcome, recordVersion: decided.recordVersion.version, contentSha256: decided.recordVersion.contentSha256 },
    });
    let published: number | null = null;
    if (decided.outcome === "APPROVED") {
      const last = await latestPublication(tx, t.id);
      published = (last?.version ?? 0) + 1;
      await tx.templatePublication.create({
        data: {
          organizationId: ctx.organizationId,
          templateId: t.id,
          version: published,
          recordVersionId: decided.recordVersion.id,
          contentSha256: decided.recordVersion.contentSha256,
          publishedById: ctx.userId,
          publishedAt: now,
        },
      });
      await tx.assessmentTemplate.update({ where: { id: t.id }, data: { status: "DRAFT", rowVersion: { increment: 1 } } });
      await recordAudit(tx, ctx, { action: "template.published", ...common, newValues: { status: "DRAFT", version: published, contentSha256: decided.recordVersion.contentSha256 } });
    } else if (decided.outcome === "RETURNED") {
      await tx.assessmentTemplate.update({ where: { id: t.id }, data: { status: "DRAFT", rowVersion: { increment: 1 } } });
    }
    return { id: t.id, outcome: decided.outcome, version: published };
  });
}

export async function withdrawTemplate(ctx: RequestContext, templateId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(templateWithdrawSchema, raw);
  return getDb().$transaction(async (tx) => {
    const t = await lockTemplate(tx, ctx, templateId);
    requirePermission(ctx, "template.manage");
    if (t.rowVersion !== input.rowVersion) throw stale();
    if (t.status !== "IN_REVIEW") throw workflow("Only a template in review can be withdrawn.");
    const ended = await endOpenRun(tx, ctx.organizationId, { type: "ASSESSMENT_TEMPLATE", assessmentTemplateId: t.id }, now);
    await tx.assessmentTemplate.update({ where: { id: t.id }, data: { status: "DRAFT", rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, { action: "template.withdrawn", recordType: AUDIT_TYPE, recordId: t.id, recordLabel: labelOf(t), newValues: { invalidatedSteps: ended?.invalidated ?? 0 }, rationale: input.reason });
    return { id: t.id };
  });
}

// ───────────────────────────── Read, preview, export ─────────────────────────────

export async function listTemplates(ctx: RequestContext) {
  requirePermission(ctx, "template.view");
  const rows = await getDb().assessmentTemplate.findMany({
    where: { organizationId: ctx.organizationId },
    orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
    select: {
      ...CORE,
      _count: { select: { sections: true, questions: true, publications: true } },
      publications: { orderBy: { version: "desc" }, take: 1, select: { version: true, publishedAt: true } },
    },
  });
  return {
    templates: rows.map((t) => ({
      ...t,
      latest: t.publications[0] ?? null,
      counts: { sections: t._count.sections, questions: t._count.questions, publications: t._count.publications },
    })),
    can: { manage: can(ctx, "template.manage"), export: can(ctx, "template.export") },
  };
}

export interface TemplateDetail {
  template: TemplateCore & { createdBy: { id: string; name: string } };
  contentSha256: string;
  submissionIssues: ReturnType<typeof templateSubmissionIssues>;
  publications: { id: string; version: number; contentSha256: string; publishedAt: Date; publishedBy: { id: string; name: string } }[];
  sections: Awaited<ReturnType<typeof loadBundle>>["sections"];
  questions: Awaited<ReturnType<typeof loadBundle>>["questions"];
  questionRules: Awaited<ReturnType<typeof loadBundle>>["visibilityRules"];
  scoringRules: Awaited<ReturnType<typeof loadBundle>>["scoringRules"];
  findingRules: Awaited<ReturnType<typeof loadBundle>>["findingRules"];
  mappings: Awaited<ReturnType<typeof loadBundle>>["mappings"];
  runs: { id: string; status: string; submittedAt: Date; steps: { id: string; key: string; label: string; status: string; eligibleRoles: string[]; recordVersionId: string; contentSha256: string }[] }[];
  can: { manage: boolean; approve: boolean; export: boolean; submit: boolean; preview: boolean };
}

export async function getTemplateDetail(ctx: RequestContext, templateId: string, _now: Date = new Date()): Promise<TemplateDetail> {
  requirePermission(ctx, "template.view");
  const id = validId(templateId, "Assessment template");
  const t = await getDb().assessmentTemplate.findFirst({ where: { id, organizationId: ctx.organizationId }, select: CORE });
  if (!t) throw notFound("Assessment template");
  const [createdBy, bundle, pubs, runs, definition] = await Promise.all([
    getDb().user.findUniqueOrThrow({ where: { id: t.createdById }, select: PERSON.select }),
    loadBundle(getDb(), t.id, ctx.organizationId),
    getDb().templatePublication.findMany({ where: { templateId: t.id }, orderBy: { version: "desc" }, select: { id: true, version: true, contentSha256: true, publishedAt: true, publishedBy: PERSON } }),
    getDb().workflowInstance.findMany({
      where: { assessmentTemplateId: t.id },
      orderBy: { submittedAt: "desc" },
      take: 5,
      select: { id: true, status: true, submittedAt: true, steps: { orderBy: { stage: "asc" }, select: { id: true, key: true, label: true, status: true, eligibleRoles: true, recordVersionId: true, contentSha256: true } } },
    }),
    activeDefinition(getDb(), ctx.organizationId, "ASSESSMENT_TEMPLATE").catch(() => null),
  ]);
  const { content } = await workingContent(getDb(), t);
  const sha = templateContentSha256(content);
  const last = pubs[0] ?? null;
  const issues = definition ? templateSubmissionIssues(definition.definition, submissionSource(t, bundle, last && contentMatchesPublication(sha, last.contentSha256) ? last.version : null)) : [];
  const mayApprove = can(ctx, "template.approve");
  return {
    template: { ...t, createdBy },
    contentSha256: sha,
    submissionIssues: issues,
    publications: pubs,
    sections: bundle.sections,
    questions: bundle.questions,
    questionRules: bundle.visibilityRules,
    scoringRules: bundle.scoringRules,
    findingRules: bundle.findingRules,
    mappings: bundle.mappings,
    runs,
    can: {
      manage: can(ctx, "template.manage") && t.status === "DRAFT",
      approve: mayApprove,
      export: can(ctx, "template.export"),
      submit: can(ctx, "template.manage") && t.status === "DRAFT" && issues.length === 0,
      preview: can(ctx, "template.view"),
    },
  };
}

export async function previewTemplate(ctx: RequestContext, templateId: string, raw: unknown) {
  requirePermission(ctx, "template.view");
  const input = parse(templatePreviewSchema, raw);
  const t = await getDb().assessmentTemplate.findFirst({ where: { id: templateId, organizationId: ctx.organizationId }, select: CORE });
  if (!t) throw notFound("Assessment template");
  const bundle = await loadBundle(getDb(), t.id, ctx.organizationId);
  const keys = bundle.questions.map((q) => q.questionKey);
  const visibilityRules: VisibilityRule[] = bundle.visibilityRules.map((r) => ({ targetQuestionKey: r.targetQuestion.questionKey, condition: r.condition as TemplateCondition }));
  const followUpRules = bundle.followUps.map((r) => ({ followUpQuestionKey: r.followUpQuestion!.questionKey, condition: r.condition as TemplateCondition }));
  const visible = visibleQuestionKeys({ questionKeys: keys, visibilityRules, followUpRules, answers: input.answers });
  const score = bundle.scoringRules.reduce((sum, r) => (evaluateCondition(r.condition as TemplateCondition, input.answers) ? sum + r.scoreDelta : sum), 0);
  return { visibleQuestions: [...visible], score, answers: input.answers };
}

export async function exportTemplateCsv(ctx: RequestContext, templateId: string, raw: unknown) {
  requirePermission(ctx, "template.export");
  const input = parse(templateExportSchema, raw);
  const t = await getDb().assessmentTemplate.findFirst({ where: { id: templateId, organizationId: ctx.organizationId }, select: CORE });
  if (!t) throw notFound("Assessment template");
  let content: TemplateContent;
  let version: number;
  if (input.version) {
    const pub = await getDb().templatePublication.findFirst({ where: { templateId: t.id, version: input.version }, include: { recordVersion: { select: { content: true } } } });
    if (!pub) throw notFound("Published version");
    content = parseTemplateContent(pub.recordVersion.content);
    version = pub.version;
  } else {
    const working = await workingContent(getDb(), t);
    content = working.content;
    version = 0;
  }
  const csv = templateCsv(content, version);
  await getDb().$transaction(async (tx) => {
    await recordAudit(tx, ctx, { action: "template.exported", recordType: AUDIT_TYPE, recordId: t.id, recordLabel: labelOf(t), newValues: { version, rows: content.sections.reduce((n, s) => n + s.questions.length, 0) } });
  });
  return { filename: `${t.templateNumber}-v${version || "draft"}.csv`, csv };
}

export async function listMyTemplateApprovals(ctx: RequestContext, now: Date = new Date()) {
  if (!can(ctx, "template.view")) return [];
  const mayApprove = can(ctx, "template.approve");
  const delegations = mayApprove ? await delegationsInForce(getDb(), ctx, "ASSESSMENT_TEMPLATE", now) : [];
  const lentRoles = [...new Set(delegations.flatMap((d) => d.delegatorRoles))];
  const steps = await getDb().approvalStep.findMany({
    where: {
      organizationId: ctx.organizationId,
      status: "PENDING",
      instance: { status: "IN_PROGRESS", subjectType: "ASSESSMENT_TEMPLATE" },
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
      instance: {
        select: {
          status: true,
          excludedPartyIds: true,
          submittedAt: true,
          submittedBy: PERSON,
          decisions: { select: { decidedById: true, onBehalfOfId: true } },
          assessmentTemplate: { select: { id: true, templateNumber: true, name: true, assessmentType: true } },
        },
      },
    },
    take: 200,
  });
  return steps.flatMap((st) => {
    const template = st.instance.assessmentTemplate;
    if (!template) return [];
    const authority = mayApprove
      ? stepAuthority(ctx, st, { status: st.instance.status, excludedPartyIds: st.instance.excludedPartyIds, deciderIds: authoritiesUsed(st.instance.decisions) }, delegations)
      : { blocker: "Your role does not include approving assessment templates.", onBehalfOf: null };
    const eligible = st.eligibleRoles.some((r) => ctx.roles.includes(r) || lentRoles.includes(r));
    if (eligible && authority.blocker && !st.escalationRoles.some((r) => ctx.roles.includes(r))) return [];
    return [
      {
        stepId: st.id,
        templateId: template.id,
        title: `${template.templateNumber} · ${template.name}`,
        assessmentType: template.assessmentType,
        step: st.label,
        stage: st.stageLabel,
        submittedBy: st.instance.submittedBy.name,
        submittedAt: st.instance.submittedAt,
        slaDueAt: st.slaDueAt,
        overdue: st.slaDueAt !== null && st.slaDueAt < now,
        blocker: authority.blocker,
        escalated: st.escalationRoles.some((r) => ctx.roles.includes(r)) && st.slaDueAt !== null && st.slaDueAt < now,
      },
    ];
  });
}

/** Refuse changing a published record version (for integration tests via raw SQL). */
export async function getPublishedRecordVersion(templateId: string, version: number) {
  return getDb().templatePublication.findFirst({ where: { templateId, version }, select: { recordVersionId: true, contentSha256: true } });
}