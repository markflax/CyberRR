import { Prisma } from "@/generated/prisma/client";
import { RoleKey, type AssessmentRecordStatus } from "@/generated/prisma/enums";
import {
  ANSWERABLE_STATUSES,
  APPROVED_STATUSES,
  ASSESSMENT_EVIDENCE_ROLES,
  EDITABLE_STATUSES,
  IN_REVIEW_STATUSES,
  answererOf,
  displayStatus,
  evaluateAnswers,
  nextStatus,
  submissionIssues,
  type AssessmentMove,
  type SubmissionIssue,
} from "@/lib/assessment-records";
import { roleLabel } from "@/lib/roles";
import { answerProblem, isAnswered, type AnswerValue } from "@/lib/template-logic";
import { recordAudit } from "@/server/audit/audit";
import {
  assessmentVisibilityWhere,
  can,
  canOnAssessment,
  canViewAssessment,
  requireOnAssessment,
  requirePermission,
  type RequestContext,
} from "@/server/authz/authorize";
import { grantScope } from "@/server/authz/permissions";
import { contentSha256 } from "@/server/canonical";
import { getDb, type Db, type Tx } from "@/server/db";
import { currentPublishedVersionOf, listPublishedTemplateVersions, publishedTemplateVersion, type PublishedTemplateVersion } from "@/server/domains/assessmenttemplate/service";
import { listApplicableFrameworks } from "@/server/domains/framework/service";
import { findingProposals, type EvaluationTrigger } from "@/server/domains/finding/evaluate";
import { applyAssessmentFindingRules } from "@/server/domains/finding/generated";
import { allocateIdentifier } from "@/server/domains/ids";
import { stepDecisionSchema } from "@/server/domains/policy/schemas";
import { getActiveScoringDefinition } from "@/server/domains/scoring/repository";
import { conflict, forbidden, notFound, validation, workflow, type FieldIssue } from "@/server/errors";
import { excludedParties, route, stepAuthority } from "@/server/platform/workflow/definition";
import { authoritiesUsed, delegationsInForce } from "@/server/platform/workflow/delegation";
import { activeDefinition, decideStep, endOpenRun, startRun } from "@/server/platform/workflow/engine";
import { isoDay, parse, toDate, todayUtc } from "@/server/validation";
import { answersOf, assessmentContent, questionByKey, questionsOf, readContent, type AssessmentContent, type ContentSource } from "./rules";
import {
  assessmentCreateSchema,
  assessmentFilterSchema,
  assessmentListQuerySchema,
  assessmentNumberSchema,
  assessmentUpdateSchema,
  assignSchema,
  cancelRequestSchema,
  cancelSchema,
  closeSchema,
  delegateSchema,
  endAssignmentSchema,
  evidenceRequestSchema,
  idSchema,
  moreEvidenceSchema,
  provideEvidenceSchema,
  remediationSchema,
  responseSchema,
  rowVersionSchema,
  sectionKeySchema,
  questionKeySchema,
  submitSchema,
  withdrawSchema,
  type AssessmentCreateInput,
  type AssessmentFilters,
  type AssessmentUpdateInput,
} from "./schemas";
import { ASSESSMENT_APPROVER_ROLES, ASSESSMENT_WORKFLOW } from "./workflow";

/**
 * Assessment records, responses and workflow (G15, ADR-036).
 *
 * - Read with `assessment.view` under the risk visibility rule: named parties (owner, lead
 *   assessor, creator, reviewers, everyone assigned) always, others by clearance and scope.
 * - Set up, assigned and launched with `assessment.manage`; the lead assessor may also assign. Each
 *   question is answered only by the person it is assigned to, else the person its section is
 *   assigned to, else the lead assessor (`answererOf`), who needs `assessment.respond` on it.
 * - Every answer names its row version; a stale save is refused. Answers, assignments and
 *   evidence requests are never deleted (the runtime role has no DELETE on them).
 * - The lead assessor submits. Submission runs the shared submission rules
 *   (`submissionIssues`, the same function the questionnaire shows) and starts a run through the
 *   workflow engine (record type ASSESSMENT) on a snapshot of the content. Reviewers decide steps
 *   with `assessment.approve` and never include the submitter, anyone who answered, the lead
 *   assessor or the owner. "Request more evidence" returns the run and opens evidence requests.
 * - Approval binds the assessment to the approved record version and stores its score; the
 *   History tab reconstructs every submission from its record version.
 * - Every mutation is audited in its transaction under record type Assessment.
 */

const AUDIT_TYPE = "Assessment";
const PERSON = { select: { id: true, name: true } } as const;
export const MAX_EVIDENCE_PER_ASSESSMENT = 100;
const MAX_OPEN_REQUESTS = 50;

const stale = () => conflict("This assessment was changed by someone else while you were working on it. Reload the page and try again.");
const staleAnswer = () => conflict("Someone else saved this answer after you opened it. Reload the page to see the current answer, then try again.");

function validId(raw: string, what = "Assessment"): string {
  const r = idSchema.safeParse(raw);
  if (!r.success) throw notFound(what);
  return r.data;
}

const CORE_INCLUDE = {
  reviewers: { select: { userId: true } },
  assignments: { select: { id: true, sectionKey: true, questionKey: true, assigneeId: true, status: true } },
} as const satisfies Prisma.AssessmentInclude;

type Core = Prisma.AssessmentGetPayload<{ include: typeof CORE_INCLUDE }>;

/** Locks an assessment the caller may see. Not found otherwise. */
async function lockAssessment(tx: Tx, ctx: RequestContext, assessmentId: string): Promise<Core> {
  requirePermission(ctx, "assessment.view");
  const found = await tx.assessment.findFirst({ where: { id: validId(assessmentId), organizationId: ctx.organizationId }, select: { id: true } });
  if (!found) throw notFound("Assessment");
  await tx.$queryRaw`SELECT 1 FROM "Assessment" WHERE "id" = ${found.id} FOR UPDATE`;
  const a = await tx.assessment.findFirstOrThrow({ where: { id: found.id }, include: CORE_INCLUDE });
  if (!canViewAssessment(ctx, a)) throw notFound("Assessment");
  return a;
}

const activeOf = (a: Pick<Core, "assignments">) => a.assignments.filter((x) => x.status === "ACTIVE");
const isManager = (ctx: RequestContext, a: Core) => canOnAssessment(ctx, "assessment.manage", a);
const isLead = (ctx: RequestContext, a: Core) => a.assessorId === ctx.userId && canOnAssessment(ctx, "assessment.respond", a);

/** The caller manages the assessment or leads it; otherwise forbidden (it is visible, so not "not found"). */
function requireLeadOrManager(ctx: RequestContext, a: Core, what: string) {
  if (isManager(ctx, a) || isLead(ctx, a)) return;
  throw forbidden(`Only the lead assessor or an assessment manager can ${what}.`);
}

function requireStatus(a: Pick<Core, "status">, allowed: readonly AssessmentRecordStatus[], message: string) {
  if (!allowed.includes(a.status)) throw workflow(message);
}

function moveTo(a: Pick<Core, "status">, move: AssessmentMove, message: string): AssessmentRecordStatus {
  const to = nextStatus(a.status, move);
  if (!to) throw workflow(message);
  return to;
}

async function audit(
  tx: Tx,
  ctx: RequestContext,
  a: Pick<Core, "id" | "assessmentNumber">,
  action: string,
  values: { previousValues?: Record<string, unknown>; newValues?: Record<string, unknown>; rationale?: string | null } = {},
) {
  await recordAudit(tx, ctx, { action, recordType: AUDIT_TYPE, recordId: a.id, recordLabel: a.assessmentNumber, previousValues: values.previousValues, newValues: values.newValues, rationale: values.rationale });
}

async function touch(tx: Tx, a: Pick<Core, "id">, data: Prisma.AssessmentUncheckedUpdateInput = {}) {
  await tx.assessment.update({ where: { id: a.id }, data: { ...data, rowVersion: { increment: 1 } } });
}

async function templateOf(db: Db | Tx, a: Pick<Core, "organizationId" | "templateVersionId">): Promise<PublishedTemplateVersion> {
  const t = await publishedTemplateVersion(db, a.organizationId, a.templateVersionId);
  if (!t) throw workflow("This assessment's template version cannot be read.");
  return t;
}

// ───────────────────────────── People and options ─────────────────────────────

const ROLES = Object.values(RoleKey);
/** Roles that may answer assessments: the assessor and every assignee holds one. */
export const RESPONDER_ROLES: readonly RoleKey[] = ROLES.filter((r) => grantScope([r], "assessment.respond") !== null);

async function peopleWithRoles(db: Db | Tx, organizationId: string, roles: readonly RoleKey[]) {
  return db.user.findMany({
    where: { organizationId, isActive: true, roles: { some: { organizationId, role: { in: [...roles] } } } },
    orderBy: { name: "asc" },
    select: { id: true, name: true, title: true },
  });
}

/** Everything the set-up form offers: published templates, people, organization structure, inventory and applicable frameworks. */
export async function getAssessmentFormOptions(ctx: RequestContext) {
  requirePermission(ctx, "assessment.view");
  const db = getDb();
  const org = { organizationId: ctx.organizationId };
  const named = { orderBy: { name: "asc" as const }, select: { id: true, name: true } };
  const [templates, people, assessors, reviewers, businessUnits, legalEntities, regions, assets, processes, frameworks] = await Promise.all([
    listPublishedTemplateVersions(db, ctx.organizationId),
    db.user.findMany({ where: { ...org, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, title: true } }),
    peopleWithRoles(db, ctx.organizationId, RESPONDER_ROLES),
    peopleWithRoles(db, ctx.organizationId, ASSESSMENT_APPROVER_ROLES),
    db.businessUnit.findMany({ where: org, ...named }),
    db.legalEntity.findMany({ where: org, ...named }),
    db.region.findMany({ where: org, ...named }),
    db.asset.findMany({ where: { ...org, status: { not: "RETIRED" } }, orderBy: { assetNumber: "asc" }, select: { id: true, assetNumber: true, name: true } }),
    db.businessProcess.findMany({ where: { ...org, status: { not: "RETIRED" } }, orderBy: { processNumber: "asc" }, select: { id: true, processNumber: true, name: true } }),
    listApplicableFrameworks(db, ctx.organizationId),
  ]);
  return {
    templates: templates.map((t) => ({
      id: t.id,
      label: `${t.template.templateNumber} ${t.template.name}, version ${t.version}`,
      assessmentType: t.template.assessmentType,
      sections: t.content.sections.map((s) => ({ key: s.key, title: s.title })),
    })),
    people,
    assessors,
    reviewers,
    businessUnits,
    legalEntities,
    regions,
    assets,
    processes,
    frameworks,
  };
}

export type AssessmentFormOptions = Awaited<ReturnType<typeof getAssessmentFormOptions>>;

type Details = Omit<AssessmentCreateInput, "templateVersionId">;

/** Checks every reference in the set-up fields against the organization, and the rules on people. */
async function assertDetails(db: Db | Tx, organizationId: string, input: Details): Promise<void> {
  const issues: FieldIssue[] = [];
  const org = { organizationId };
  const active = (id: string) => db.user.count({ where: { ...org, id, isActive: true } });
  if ((await active(input.ownerId)) !== 1) issues.push({ path: "ownerId", message: "Choose an active person in this organization." });
  if (input.assessorId) {
    const ok = await db.user.count({ where: { ...org, id: input.assessorId, isActive: true, roles: { some: { organizationId, role: { in: [...RESPONDER_ROLES] } } } } });
    if (ok !== 1) issues.push({ path: "assessorId", message: "Choose an active person whose role can answer assessments." });
  }
  const reviewerIds = [...new Set(input.reviewerIds)];
  if (input.assessorId && reviewerIds.includes(input.assessorId)) issues.push({ path: "reviewerIds", message: "The lead assessor cannot also review the assessment." });
  if (reviewerIds.length) {
    const ok = await db.user.count({ where: { ...org, id: { in: reviewerIds }, isActive: true, roles: { some: { organizationId, role: { in: [...ASSESSMENT_APPROVER_ROLES] } } } } });
    if (ok !== reviewerIds.length) issues.push({ path: "reviewerIds", message: `Reviewers must be active people with a role that reviews assessments (${ASSESSMENT_APPROVER_ROLES.map(roleLabel).join(", ")}).` });
  }
  const one = async (count: Promise<number>, path: string, message: string) => {
    if ((await count) !== 1) issues.push({ path, message });
  };
  if (input.businessUnitId) await one(db.businessUnit.count({ where: { ...org, id: input.businessUnitId } }), "businessUnitId", "Choose a business unit of this organization.");
  if (input.legalEntityId) await one(db.legalEntity.count({ where: { ...org, id: input.legalEntityId } }), "legalEntityId", "Choose a legal entity of this organization.");
  if (input.regionId) await one(db.region.count({ where: { ...org, id: input.regionId } }), "regionId", "Choose a region of this organization.");
  const assetIds = [...new Set(input.assetIds)];
  if (assetIds.length && (await db.asset.count({ where: { ...org, id: { in: assetIds } } })) !== assetIds.length) issues.push({ path: "assetIds", message: "Choose assets of this organization." });
  const processIds = [...new Set(input.processIds)];
  if (processIds.length && (await db.businessProcess.count({ where: { ...org, id: { in: processIds } } })) !== processIds.length) issues.push({ path: "processIds", message: "Choose business processes of this organization." });
  const frameworkIds = [...new Set(input.frameworkIds)];
  if (frameworkIds.length) {
    const applicable = new Set((await listApplicableFrameworks(db, organizationId)).map((f) => f.id));
    if (frameworkIds.some((id) => !applicable.has(id))) issues.push({ path: "frameworkIds", message: "Choose frameworks this organization recorded as applicable." });
  }
  if (input.startDate && input.dueDate && input.dueDate < input.startDate) issues.push({ path: "dueDate", message: "The due date cannot be before the start date." });
  if (issues.length) throw validation("Some fields need attention.", issues);
}

const dateOrNull = (s: string | undefined) => (s ? toDate(s) : null);

function scalarFields(input: Details) {
  return {
    title: input.title,
    scope: input.scope,
    assumptions: input.assumptions ?? null,
    businessUnitId: input.businessUnitId ?? null,
    legalEntityId: input.legalEntityId ?? null,
    regionId: input.regionId ?? null,
    ownerId: input.ownerId,
    assessorId: input.assessorId ?? null,
    classification: input.classification,
    crownJewel: input.crownJewel,
    startDate: dateOrNull(input.startDate),
    dueDate: dateOrNull(input.dueDate),
    reassessmentDueOn: dateOrNull(input.reassessmentDueOn),
  };
}

async function writeLinks(tx: Tx, organizationId: string, assessmentId: string, input: Details) {
  const base = { organizationId, assessmentId };
  const reviewers = [...new Set(input.reviewerIds)];
  const assets = [...new Set(input.assetIds)];
  const processes = [...new Set(input.processIds)];
  const frameworks = [...new Set(input.frameworkIds)];
  if (reviewers.length) await tx.assessmentReviewer.createMany({ data: reviewers.map((userId) => ({ ...base, userId })) });
  if (assets.length) await tx.assessmentAsset.createMany({ data: assets.map((assetId) => ({ ...base, assetId })) });
  if (processes.length) await tx.assessmentProcess.createMany({ data: processes.map((businessProcessId) => ({ ...base, businessProcessId })) });
  if (frameworks.length) await tx.assessmentFramework.createMany({ data: frameworks.map((frameworkId) => ({ ...base, frameworkId })) });
  return { reviewers, assets, processes, frameworks };
}

async function linkIds(tx: Tx, assessmentId: string) {
  const [reviewers, assets, processes, frameworks] = await Promise.all([
    tx.assessmentReviewer.findMany({ where: { assessmentId }, select: { userId: true } }),
    tx.assessmentAsset.findMany({ where: { assessmentId }, select: { assetId: true } }),
    tx.assessmentProcess.findMany({ where: { assessmentId }, select: { businessProcessId: true } }),
    tx.assessmentFramework.findMany({ where: { assessmentId }, select: { frameworkId: true } }),
  ]);
  return {
    reviewers: reviewers.map((r) => r.userId).sort(),
    assets: assets.map((r) => r.assetId).sort(),
    processes: processes.map((r) => r.businessProcessId).sort(),
    frameworks: frameworks.map((r) => r.frameworkId).sort(),
  };
}

/**
 * Sets up a draft assessment on the published version of a template, under the organization's
 * active scoring model version, with the next ASM number. Needs `assessment.manage`; someone whose
 * grant is limited to their own assessments must name themselves as owner or lead assessor.
 */
export async function createAssessment(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  requirePermission(ctx, "assessment.view");
  requirePermission(ctx, "assessment.manage");
  const input = parse(assessmentCreateSchema, raw);
  if (grantScope(ctx.roles, "assessment.manage") === "party" && input.ownerId !== ctx.userId && input.assessorId !== ctx.userId) {
    throw forbidden("Your role sets up only the assessments you own or lead. Name yourself as the owner or the lead assessor.");
  }
  const db = getDb();
  const template = await publishedTemplateVersion(db, ctx.organizationId, input.templateVersionId);
  if (!template || template.template.status !== "ACTIVE") {
    throw validation("Choose a published template.", [{ path: "templateVersionId", message: "Choose the published version of an active template." }]);
  }
  await assertDetails(db, ctx.organizationId, input);
  const scoring = await getActiveScoringDefinition(db, ctx.organizationId);
  return db.$transaction(async (tx) => {
    const current = await publishedTemplateVersion(tx, ctx.organizationId, template.id);
    if (!current || current.id !== template.id) throw conflict("A newer version of this template was published. Reload the page and choose it.");
    const assessmentNumber = await allocateIdentifier(tx, ctx.organizationId, "ASSESSMENT", now);
    const created = await tx.assessment.create({
      data: {
        organizationId: ctx.organizationId,
        assessmentNumber,
        assessmentType: template.template.assessmentType,
        templateVersionId: template.id,
        scoringModelVersionId: scoring.versionId,
        createdById: ctx.userId,
        createdAt: now,
        ...scalarFields(input),
      },
      select: { id: true, assessmentNumber: true },
    });
    const links = await writeLinks(tx, ctx.organizationId, created.id, input);
    await audit(tx, ctx, created, "assessment.created", {
      newValues: {
        title: input.title,
        template: `${template.template.templateNumber} v${template.version}`,
        templateVersionId: template.id,
        scoringModelVersion: scoring.version,
        ownerId: input.ownerId,
        assessorId: input.assessorId ?? null,
        classification: input.classification,
        crownJewel: input.crownJewel,
        ...links,
      },
    });
    return created;
  });
}

/**
 * Edits the set-up of an assessment that is not yet submitted: scope, people, inventory,
 * frameworks, dates and the executive summary. A manager may change everything; the lead
 * assessor may change the executive summary and assumptions only.
 */
export async function updateAssessment(ctx: RequestContext, assessmentId: string, raw: unknown) {
  const input = parse(assessmentUpdateSchema, raw);
  const db = getDb();
  await assertDetails(db, ctx.organizationId, input);
  return db.$transaction(async (tx) => {
    const a = await lockAssessment(tx, ctx, assessmentId);
    requireOnAssessment(ctx, "assessment.manage", a);
    requireStatus(a, EDITABLE_STATUSES, "A submitted, approved, closed or cancelled assessment cannot be edited.");
    if (a.rowVersion !== input.rowVersion) throw stale();
    if (a.status !== "DRAFT" && !input.assessorId) throw validation("A launched assessment keeps a lead assessor.", [{ path: "assessorId", message: "Choose the lead assessor." }]);
    const assignees = new Set(activeOf(a).map((x) => x.assigneeId));
    if (input.reviewerIds.some((id) => assignees.has(id))) {
      throw validation("Someone assigned questions cannot also review the assessment.", [{ path: "reviewerIds", message: "Revoke their assignment first, or choose another reviewer." }]);
    }
    const before = { ...(await linkIds(tx, a.id)), fields: pick(a) };
    await tx.assessmentReviewer.deleteMany({ where: { assessmentId: a.id } });
    await tx.assessmentAsset.deleteMany({ where: { assessmentId: a.id } });
    await tx.assessmentProcess.deleteMany({ where: { assessmentId: a.id } });
    await tx.assessmentFramework.deleteMany({ where: { assessmentId: a.id } });
    await touch(tx, a, { ...scalarFields(input), executiveSummary: input.executiveSummary ?? null });
    const links = await writeLinks(tx, ctx.organizationId, a.id, input);
    const after = { ...links, fields: pick({ ...a, ...scalarFields(input), executiveSummary: input.executiveSummary ?? null }) };
    const changed = changedKeys(before, after);
    await audit(tx, ctx, a, "assessment.updated", { previousValues: subset(before, changed), newValues: subset(after, changed) });
    return { id: a.id };
  });
}

/** The executive summary and assumptions, which the lead assessor writes before submitting. */
export async function updateAssessmentSummary(ctx: RequestContext, assessmentId: string, raw: unknown) {
  const input = parse(rowVersionSchema.extend({ executiveSummary: assessmentUpdateSchema.shape.executiveSummary, assumptions: assessmentUpdateSchema.shape.assumptions }), raw);
  return getDb().$transaction(async (tx) => {
    const a = await lockAssessment(tx, ctx, assessmentId);
    requireLeadOrManager(ctx, a, "write the executive summary");
    requireStatus(a, EDITABLE_STATUSES, "The summary is written before the assessment is submitted.");
    if (a.rowVersion !== input.rowVersion) throw stale();
    const next = { executiveSummary: input.executiveSummary ?? null, assumptions: input.assumptions ?? null };
    await touch(tx, a, next);
    await audit(tx, ctx, a, "assessment.summary_updated", {
      previousValues: { executiveSummary: a.executiveSummary, assumptions: a.assumptions },
      newValues: next,
    });
    return { id: a.id };
  });
}

function pick(a: Pick<Core, "title" | "scope" | "assumptions" | "executiveSummary" | "businessUnitId" | "legalEntityId" | "regionId" | "ownerId" | "assessorId" | "classification" | "crownJewel" | "startDate" | "dueDate" | "reassessmentDueOn">) {
  return {
    title: a.title,
    scope: a.scope,
    assumptions: a.assumptions,
    executiveSummary: a.executiveSummary,
    businessUnitId: a.businessUnitId,
    legalEntityId: a.legalEntityId,
    regionId: a.regionId,
    ownerId: a.ownerId,
    assessorId: a.assessorId,
    classification: a.classification,
    crownJewel: a.crownJewel,
    startDate: a.startDate ? isoDay(a.startDate) : null,
    dueDate: a.dueDate ? isoDay(a.dueDate) : null,
    reassessmentDueOn: a.reassessmentDueOn ? isoDay(a.reassessmentDueOn) : null,
  };
}

type Snapshot = { fields: Record<string, unknown> } & Record<string, unknown>;

function changedKeys(before: Snapshot, after: Snapshot): string[] {
  const keys: string[] = [];
  for (const k of Object.keys(after.fields)) if (JSON.stringify(before.fields[k]) !== JSON.stringify(after.fields[k])) keys.push(k);
  for (const k of ["reviewers", "assets", "processes", "frameworks"]) {
    const b = [...((before[k] as string[]) ?? [])].sort();
    const n = [...((after[k] as string[]) ?? [])].sort();
    if (JSON.stringify(b) !== JSON.stringify(n)) keys.push(k);
  }
  return keys;
}

function subset(s: Snapshot, keys: readonly string[]): Record<string, unknown> {
  return Object.fromEntries(keys.map((k) => [k, k in s.fields ? s.fields[k] : s[k]]));
}

export type { AssessmentUpdateInput };

// ───────────────────────────── Launch and assignments ─────────────────────────────

async function assertResponder(db: Db | Tx, organizationId: string, userId: string, path: string) {
  const ok = await db.user.count({ where: { organizationId, id: userId, isActive: true, roles: { some: { organizationId, role: { in: [...RESPONDER_ROLES] } } } } });
  if (ok !== 1) throw validation("Choose someone who can answer assessments.", [{ path, message: "Choose an active person whose role can answer assessments." }]);
}

/** Hands a draft to its lead assessor and assignees: Draft to Assigned. */
export async function launchAssessment(ctx: RequestContext, assessmentId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(rowVersionSchema, raw);
  return getDb().$transaction(async (tx) => {
    const a = await lockAssessment(tx, ctx, assessmentId);
    requireOnAssessment(ctx, "assessment.manage", a);
    if (a.rowVersion !== input.rowVersion) throw stale();
    const to = moveTo(a, "launch", "Only a draft assessment can be launched.");
    if (!a.assessorId) throw validation("Name the lead assessor before launching.", [{ path: "assessorId", message: "Choose the lead assessor." }]);
    await assertResponder(tx, ctx.organizationId, a.assessorId, "assessorId");
    await touch(tx, a, { status: to, launchedAt: now, launchedById: ctx.userId });
    await audit(tx, ctx, a, "assessment.launched", { previousValues: { status: a.status }, newValues: { status: to, assessorId: a.assessorId, assignments: activeOf(a).length } });
    return { id: a.id };
  });
}

/**
 * Assigns a section or a question to someone who can answer assessments. An existing assignment
 * of the same section or question is ended (revoked) and replaced. The manager or the lead
 * assessor assigns, before submission.
 */
export async function assignAssessmentWork(ctx: RequestContext, assessmentId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(assignSchema, raw);
  const db = getDb();
  await assertResponder(db, ctx.organizationId, input.assigneeId, "assigneeId");
  return db.$transaction(async (tx) => {
    const a = await lockAssessment(tx, ctx, assessmentId);
    requireLeadOrManager(ctx, a, "assign questions");
    requireStatus(a, EDITABLE_STATUSES, "Questions are assigned before the assessment is submitted.");
    if (a.rowVersion !== input.rowVersion) throw stale();
    const template = await templateOf(tx, a);
    const target =
      input.target === "section"
        ? sectionKeySchema.safeParse(input.key).success && template.content.sections.some((s) => s.key === input.key)
          ? { sectionKey: input.key, questionKey: null }
          : null
        : questionKeySchema.safeParse(input.key).success && questionByKey(template.content, input.key)
          ? { sectionKey: null, questionKey: input.key }
          : null;
    if (!target) throw validation("Choose a section or question of this assessment.", [{ path: "key", message: "Choose a section or question of this assessment's template version." }]);
    if (await isReviewer(tx, a.id, input.assigneeId)) throw validation("A reviewer cannot also answer the assessment.", [{ path: "assigneeId", message: "Choose someone who is not a reviewer of this assessment." }]);
    const existing = activeOf(a).find((x) => (target.sectionKey ? x.sectionKey === target.sectionKey : x.questionKey === target.questionKey));
    if (existing?.assigneeId === input.assigneeId) throw workflow("It is already assigned to that person.");
    if (existing) await tx.assessmentAssignment.update({ where: { id: existing.id }, data: { status: "REVOKED", endedAt: now, endedById: ctx.userId } });
    const created = await tx.assessmentAssignment.create({
      data: { organizationId: ctx.organizationId, assessmentId: a.id, ...target, assigneeId: input.assigneeId, assignedById: ctx.userId, assignedAt: now, reason: input.reason ?? null },
      select: { id: true },
    });
    await touch(tx, a);
    await audit(tx, ctx, a, "assessment.assigned", {
      previousValues: existing ? { assignmentId: existing.id, assigneeId: existing.assigneeId } : undefined,
      newValues: { assignmentId: created.id, ...target, assigneeId: input.assigneeId },
      rationale: input.reason ?? null,
    });
    return created;
  });
}

const isReviewer = async (tx: Tx, assessmentId: string, userId: string) => (await tx.assessmentReviewer.count({ where: { assessmentId, userId } })) > 0;

async function lockAssignment(tx: Tx, ctx: RequestContext, assignmentId: string) {
  const row = await tx.assessmentAssignment.findFirst({ where: { id: validId(assignmentId, "Assignment"), organizationId: ctx.organizationId }, select: { id: true, assessmentId: true } });
  if (!row) throw notFound("Assignment");
  const a = await lockAssessment(tx, ctx, row.assessmentId);
  const assignment = await tx.assessmentAssignment.findFirstOrThrow({ where: { id: row.id } });
  return { a, assignment };
}

/** Ends an assignment, with a reason. The question falls back to the section's assignee or the lead assessor. */
export async function revokeAssessmentAssignment(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  const input = parse(endAssignmentSchema, raw);
  return getDb().$transaction(async (tx) => {
    const { a, assignment } = await lockAssignment(tx, ctx, input.assignmentId);
    requireLeadOrManager(ctx, a, "revoke assignments");
    requireStatus(a, EDITABLE_STATUSES, "Assignments change before the assessment is submitted.");
    if (assignment.status !== "ACTIVE") throw conflict("This assignment has already ended. Reload the page.");
    await tx.assessmentAssignment.update({ where: { id: assignment.id }, data: { status: "REVOKED", endedAt: now, endedById: ctx.userId } });
    await touch(tx, a);
    await audit(tx, ctx, a, "assessment.assignment_revoked", {
      previousValues: { assignmentId: assignment.id, sectionKey: assignment.sectionKey, questionKey: assignment.questionKey, assigneeId: assignment.assigneeId },
      rationale: input.reason,
    });
    return { id: a.id };
  });
}

/**
 * Passes an assignment to someone else who can answer assessments: the assignee may delegate
 * their own work, and the lead assessor or a manager may delegate any. The old assignment is kept
 * as delegated and the new one records where it came from.
 */
export async function delegateAssessmentAssignment(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  const input = parse(delegateSchema, raw);
  const db = getDb();
  await assertResponder(db, ctx.organizationId, input.assigneeId, "assigneeId");
  return db.$transaction(async (tx) => {
    const { a, assignment } = await lockAssignment(tx, ctx, input.assignmentId);
    const own = assignment.assigneeId === ctx.userId && canOnAssessment(ctx, "assessment.respond", a);
    if (!own) requireLeadOrManager(ctx, a, "delegate someone else's assignment");
    requireStatus(a, EDITABLE_STATUSES, "Assignments change before the assessment is submitted.");
    if (assignment.status !== "ACTIVE") throw conflict("This assignment has already ended. Reload the page.");
    if (input.assigneeId === assignment.assigneeId) throw validation("Choose someone else.", [{ path: "assigneeId", message: "Choose someone other than the current assignee." }]);
    if (await isReviewer(tx, a.id, input.assigneeId)) throw validation("A reviewer cannot also answer the assessment.", [{ path: "assigneeId", message: "Choose someone who is not a reviewer of this assessment." }]);
    await tx.assessmentAssignment.update({ where: { id: assignment.id }, data: { status: "DELEGATED", endedAt: now, endedById: ctx.userId } });
    const created = await tx.assessmentAssignment.create({
      data: {
        organizationId: ctx.organizationId,
        assessmentId: a.id,
        sectionKey: assignment.sectionKey,
        questionKey: assignment.questionKey,
        assigneeId: input.assigneeId,
        assignedById: ctx.userId,
        assignedAt: now,
        delegatedFromId: assignment.id,
        reason: input.reason,
      },
      select: { id: true },
    });
    await touch(tx, a);
    await audit(tx, ctx, a, "assessment.delegated", {
      previousValues: { assignmentId: assignment.id, assigneeId: assignment.assigneeId },
      newValues: { assignmentId: created.id, sectionKey: assignment.sectionKey, questionKey: assignment.questionKey, assigneeId: input.assigneeId },
      rationale: input.reason,
    });
    return created;
  });
}

// ───────────────────────────── Answers ─────────────────────────────

const ATTACHMENT_TYPES = new Set(["FILE_ATTACHMENT", "EVIDENCE_REQUIREMENT"]);

/** What the audit trail keeps of an answer: the value for short answers, the length of free text. */
function auditValue(v: AnswerValue | null): unknown {
  if (typeof v === "string" && v.length > 120) return { characters: v.length };
  return v;
}

/**
 * Saves one answer (the questionnaire autosaves). Only the person who answers the question may
 * save it; the save names the answer's row version and a stale one is refused. The first answer
 * moves an assigned assessment to in progress. Clearing an answer stores null; answers are never
 * deleted.
 */
export async function saveAssessmentResponse(ctx: RequestContext, assessmentId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(responseSchema, raw);
  return getDb().$transaction(async (tx) => {
    const a = await lockAssessment(tx, ctx, assessmentId);
    requireOnAssessment(ctx, "assessment.respond", a);
    requireStatus(a, ANSWERABLE_STATUSES, "Answers are saved while the assessment is assigned or in progress.");
    const template = await templateOf(tx, a);
    const q = questionByKey(template.content, input.questionKey);
    if (!q) throw validation("Choose a question of this assessment.", [{ path: "questionKey", message: "This question is not in the assessment's template version." }]);
    const answerer = answererOf({ key: q.key, sectionKey: q.sectionKey }, activeOf(a), a.assessorId);
    if (answerer.userId !== ctx.userId) throw forbidden("This question is assigned to someone else.");
    const logic = questionsOf({ sections: template.content.sections }).find((x) => x.key === q.key);
    const value = isAnswered(input.value) ? input.value : null;
    const problem = logic ? answerProblem(logic, value) : null;
    if (problem) throw validation(problem, [{ path: `questions.${q.key}`, message: problem }]);
    if (value !== null && ATTACHMENT_TYPES.has(q.type)) {
      const ids = Array.isArray(value) ? [...new Set(value)] : [];
      const linked = ids.length ? await tx.evidenceLink.count({ where: { assessmentId: a.id, evidenceId: { in: ids } } }) : 0;
      if (linked !== ids.length) throw validation("Attach documents linked to this assessment.", [{ path: `questions.${q.key}`, message: "Choose documents from this assessment's evidence." }]);
    }
    const existing = await tx.assessmentResponse.findFirst({ where: { assessmentId: a.id, questionKey: q.key }, select: { id: true, rowVersion: true, value: true } });
    const json = value === null ? Prisma.JsonNull : (value as Prisma.InputJsonValue);
    let rowVersion: number;
    if (!existing) {
      if (input.rowVersion !== 0) throw staleAnswer();
      await tx.assessmentResponse.create({
        data: { organizationId: ctx.organizationId, assessmentId: a.id, questionKey: q.key, value: json, note: input.note ?? null, answeredById: ctx.userId, answeredAt: now, createdAt: now },
      });
      rowVersion = 1;
    } else {
      if (existing.rowVersion !== input.rowVersion) throw staleAnswer();
      const updated = await tx.assessmentResponse.updateMany({
        where: { id: existing.id, rowVersion: input.rowVersion },
        data: { value: json, note: input.note ?? null, answeredById: ctx.userId, answeredAt: now, rowVersion: { increment: 1 } },
      });
      if (updated.count !== 1) throw staleAnswer();
      rowVersion = existing.rowVersion + 1;
    }
    const started = a.status === "ASSIGNED" ? moveTo(a, "startAnswering", "This assessment is not open for answers.") : null;
    if (started) await touch(tx, a, { status: started });
    await audit(tx, ctx, a, "assessment.answer_saved", {
      previousValues: existing ? { value: auditValue((existing.value ?? null) as AnswerValue | null) } : undefined,
      newValues: { questionKey: q.key, value: auditValue(value), note: input.note ? { characters: input.note.length } : null, rowVersion, ...(started ? { status: started } : {}) },
    });
    return { questionKey: q.key, rowVersion, answeredAt: now, status: started ?? a.status };
  });
}

// ───────────────────────────── Evidence requests ─────────────────────────────

async function openRequestCount(tx: Tx, assessmentId: string) {
  return tx.assessmentEvidenceRequest.count({ where: { assessmentId, status: "OPEN" } });
}

async function createRequests(
  tx: Tx,
  ctx: RequestContext,
  a: Core,
  template: PublishedTemplateVersion,
  requests: readonly { questionKey?: string; description: string; dueOn?: string }[],
  recordVersion: number | null,
  now: Date,
) {
  if ((await openRequestCount(tx, a.id)) + requests.length > MAX_OPEN_REQUESTS) throw workflow(`An assessment can have at most ${MAX_OPEN_REQUESTS} open evidence requests.`);
  const today = todayUtc(now);
  const issues: FieldIssue[] = [];
  requests.forEach((r, i) => {
    if (r.questionKey && !questionByKey(template.content, r.questionKey)) issues.push({ path: `requests.${i}.questionKey`, message: "Choose a question of this assessment." });
    if (r.dueOn && toDate(r.dueOn) < today) issues.push({ path: `requests.${i}.dueOn`, message: "Choose today or a later date." });
  });
  if (issues.length) throw validation("Some requests need attention.", issues);
  const ids: string[] = [];
  for (const r of requests) {
    const row = await tx.assessmentEvidenceRequest.create({
      data: {
        organizationId: ctx.organizationId,
        assessmentId: a.id,
        questionKey: r.questionKey ?? null,
        description: r.description,
        dueOn: r.dueOn ? toDate(r.dueOn) : null,
        requestedById: ctx.userId,
        requestedAt: now,
        recordVersion,
      },
      select: { id: true },
    });
    ids.push(row.id);
  }
  return ids;
}

/** Asks for evidence while the assessment is open: the lead assessor or a manager asks the people answering. */
export async function requestAssessmentEvidence(ctx: RequestContext, assessmentId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(evidenceRequestSchema, raw);
  return getDb().$transaction(async (tx) => {
    const a = await lockAssessment(tx, ctx, assessmentId);
    requireLeadOrManager(ctx, a, "request evidence");
    requireStatus(a, ANSWERABLE_STATUSES, "Evidence is requested here while the assessment is open. Reviewers request it with their decision.");
    const template = await templateOf(tx, a);
    const [id] = await createRequests(tx, ctx, a, template, [input], null, now);
    await touch(tx, a);
    await audit(tx, ctx, a, "assessment.evidence_requested", { newValues: { requestId: id, questionKey: input.questionKey ?? null, description: input.description, dueOn: input.dueOn ?? null } });
    return { id };
  });
}

async function lockRequest(tx: Tx, ctx: RequestContext, requestId: string) {
  const row = await tx.assessmentEvidenceRequest.findFirst({ where: { id: validId(requestId, "Evidence request"), organizationId: ctx.organizationId }, select: { id: true, assessmentId: true } });
  if (!row) throw notFound("Evidence request");
  const a = await lockAssessment(tx, ctx, row.assessmentId);
  const request = await tx.assessmentEvidenceRequest.findFirstOrThrow({ where: { id: row.id } });
  return { a, request };
}

/**
 * Answers an evidence request with a note and, optionally, a document already linked to the
 * assessment. The person who answers the request's question (or the lead assessor, for a request
 * on the whole assessment) answers it, while the assessment is open.
 */
export async function provideAssessmentEvidence(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  const input = parse(provideEvidenceSchema, raw);
  return getDb().$transaction(async (tx) => {
    const { a, request } = await lockRequest(tx, ctx, input.requestId);
    requireOnAssessment(ctx, "assessment.respond", a);
    requireStatus(a, ANSWERABLE_STATUSES, "Requested evidence is provided while the assessment is open. It reopens when a reviewer asks for more evidence.");
    if (request.status !== "OPEN") throw conflict("This request has already been answered or cancelled. Reload the page.");
    const template = await templateOf(tx, a);
    const q = request.questionKey ? questionByKey(template.content, request.questionKey) : null;
    const answerer = q ? answererOf({ key: q.key, sectionKey: q.sectionKey }, activeOf(a), a.assessorId).userId : a.assessorId;
    if (answerer !== ctx.userId && !isLead(ctx, a)) throw forbidden("This request is for the person who answers its question, or the lead assessor.");
    if (input.evidenceId && (await tx.evidenceLink.count({ where: { assessmentId: a.id, evidenceId: input.evidenceId } })) !== 1) {
      throw validation("Choose a document linked to this assessment.", [{ path: "evidenceId", message: "Add the document on the Evidence tab first, then choose it here." }]);
    }
    await tx.assessmentEvidenceRequest.update({
      where: { id: request.id },
      data: { status: "PROVIDED", responseNote: input.responseNote, evidenceId: input.evidenceId ?? null, providedAt: now, providedById: ctx.userId },
    });
    await touch(tx, a);
    await audit(tx, ctx, a, "assessment.evidence_provided", { newValues: { requestId: request.id, questionKey: request.questionKey, evidenceId: input.evidenceId ?? null, responseNote: input.responseNote } });
    return { id: request.id };
  });
}

/** Withdraws an open request, with a reason: the person who asked, the lead assessor or a manager. */
export async function cancelAssessmentEvidenceRequest(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  const input = parse(cancelRequestSchema, raw);
  return getDb().$transaction(async (tx) => {
    const { a, request } = await lockRequest(tx, ctx, input.requestId);
    if (request.requestedById !== ctx.userId) requireLeadOrManager(ctx, a, "cancel someone else's request");
    requireStatus(a, [...ANSWERABLE_STATUSES, ...IN_REVIEW_STATUSES], "Requests on a closed or cancelled assessment cannot change.");
    if (request.status !== "OPEN") throw conflict("This request has already been answered or cancelled. Reload the page.");
    await tx.assessmentEvidenceRequest.update({ where: { id: request.id }, data: { status: "CANCELLED", cancelReason: input.reason, cancelledAt: now, cancelledById: ctx.userId } });
    await touch(tx, a);
    await audit(tx, ctx, a, "assessment.evidence_request_cancelled", { newValues: { requestId: request.id }, rationale: input.reason });
    return { id: request.id };
  });
}

// ───────────────────────────── Content ─────────────────────────────

const day = (d: Date | null) => (d ? isoDay(d) : null);

/** Everything the content snapshot is built from, read as of now. */
async function contentSourceOf(db: Db | Tx, a: Core, template: PublishedTemplateVersion): Promise<ContentSource> {
  const [extra, responses, links, requests, scoring] = await Promise.all([
    db.assessment.findFirstOrThrow({
      where: { id: a.id },
      select: {
        owner: PERSON,
        assessor: PERSON,
        businessUnit: { select: { name: true } },
        legalEntity: { select: { name: true } },
        region: { select: { name: true } },
        reviewers: { orderBy: { user: { name: "asc" } }, select: { user: PERSON } },
        assets: { orderBy: { asset: { assetNumber: "asc" } }, select: { asset: { select: { assetNumber: true, name: true } } } },
        processes: { orderBy: { businessProcess: { processNumber: "asc" } }, select: { businessProcess: { select: { processNumber: true, name: true } } } },
        frameworks: { orderBy: { framework: { name: "asc" } }, select: { framework: { select: { key: true, name: true } } } },
      },
    }),
    db.assessmentResponse.findMany({ where: { assessmentId: a.id }, orderBy: { questionKey: "asc" }, select: { questionKey: true, value: true, note: true, answeredBy: PERSON } }),
    db.evidenceLink.findMany({ where: { assessmentId: a.id }, select: { role: true, evidence: { select: { id: true, evidenceNumber: true, title: true } } } }),
    db.assessmentEvidenceRequest.findMany({
      where: { assessmentId: a.id, status: { not: "CANCELLED" } },
      orderBy: [{ requestedAt: "asc" }, { id: "asc" }],
      select: { questionKey: true, description: true, status: true, responseNote: true, evidence: { select: { evidenceNumber: true } } },
    }),
    db.scoringModelVersion.findFirstOrThrow({ where: { id: a.scoringModelVersionId }, select: { version: true } }),
  ]);
  return {
    assessment: {
      assessmentNumber: a.assessmentNumber,
      title: a.title,
      assessmentType: a.assessmentType,
      scope: a.scope,
      assumptions: a.assumptions,
      executiveSummary: a.executiveSummary,
      classification: a.classification,
      crownJewel: a.crownJewel,
      businessUnit: extra.businessUnit?.name ?? null,
      legalEntity: extra.legalEntity?.name ?? null,
      region: extra.region?.name ?? null,
      owner: extra.owner,
      assessor: extra.assessor,
      reviewers: extra.reviewers.map((r) => r.user),
      assets: extra.assets.map((x) => ({ number: x.asset.assetNumber, name: x.asset.name })),
      processes: extra.processes.map((x) => ({ number: x.businessProcess.processNumber, name: x.businessProcess.name })),
      frameworks: extra.frameworks.map((x) => x.framework),
      startDate: day(a.startDate),
      dueDate: day(a.dueDate),
      reassessmentDueOn: day(a.reassessmentDueOn),
    },
    template: { templateNumber: template.template.templateNumber, name: template.template.name, version: template.version, contentSha256: template.contentSha256, content: template.content },
    scoringModelVersion: scoring.version,
    responses: responses.map((r) => ({ questionKey: r.questionKey, value: (r.value ?? null) as AnswerValue | null, note: r.note, answeredBy: r.answeredBy })),
    evidence: links.map((l) => ({ id: l.evidence.id, evidenceNumber: l.evidence.evidenceNumber, title: l.evidence.title, role: l.role })),
    evidenceRequests: requests.map((r) => ({ questionKey: r.questionKey, description: r.description, status: r.status, responseNote: r.responseNote, evidenceNumber: r.evidence?.evidenceNumber ?? null })),
  };
}

/** The submission rules over the assessment as it is now: the same function the questionnaire shows. */
async function currentIssues(db: Db | Tx, a: Core, template: PublishedTemplateVersion, requiredFields: readonly string[]): Promise<SubmissionIssue[]> {
  const [responses, links, open] = await Promise.all([
    db.assessmentResponse.findMany({ where: { assessmentId: a.id }, select: { questionKey: true, value: true } }),
    db.evidenceLink.findMany({ where: { assessmentId: a.id }, select: { evidenceId: true } }),
    db.assessmentEvidenceRequest.count({ where: { assessmentId: a.id, status: "OPEN" } }),
  ]);
  return submissionIssues({
    questions: questionsOf(template.content),
    answers: answersOf(responses.map((r) => ({ questionKey: r.questionKey, value: (r.value ?? null) as AnswerValue | null }))),
    linkedEvidenceIds: new Set(links.map((l) => l.evidenceId)),
    openEvidenceRequests: open,
    fields: { executiveSummary: a.executiveSummary, assumptions: a.assumptions, startDate: day(a.startDate) },
    requiredFields,
  });
}

/** The lead assessor, everyone who saved an answer or provided requested evidence, and everyone with an active assignment. */
async function authorsOf(db: Db | Tx, ctx: RequestContext, a: Core): Promise<string[]> {
  const rows = await db.auditEvent.findMany({
    where: { organizationId: ctx.organizationId, recordType: AUDIT_TYPE, recordId: a.id, action: { in: ["assessment.answer_saved", "assessment.evidence_provided"] }, actorId: { not: null } },
    distinct: ["actorId"],
    select: { actorId: true },
  });
  return [...new Set([...(a.assessorId ? [a.assessorId] : []), ...activeOf(a).map((x) => x.assigneeId), ...rows.flatMap((r) => (r.actorId ? [r.actorId] : []))])];
}

async function eligibleApproverCount(tx: Tx, ctx: RequestContext, roles: readonly RoleKey[], excluded: readonly string[]) {
  return tx.user.count({
    where: { organizationId: ctx.organizationId, isActive: true, id: { notIn: [...excluded] }, roles: { some: { organizationId: ctx.organizationId, role: { in: [...roles] } } } },
  });
}

// ───────────────────────────── Workflow ─────────────────────────────

/**
 * Submits an assessment for review: the lead assessor (or a manager) when the submission rules
 * pass. The content is snapshotted into a record version and a run starts on the active
 * definition. Refused when any step would have no one left to decide it.
 */
export async function submitAssessment(ctx: RequestContext, assessmentId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(submitSchema, raw);
  return getDb().$transaction(
    async (tx) => {
      const a = await lockAssessment(tx, ctx, assessmentId);
      requireLeadOrManager(ctx, a, "submit the assessment");
      if (a.rowVersion !== input.rowVersion) throw stale();
      const to = moveTo(a, "submit", "Only an assessment in progress can be submitted. Answer at least one question first.");
      const definition = await activeDefinition(tx, ctx.organizationId, "ASSESSMENT");
      const template = await templateOf(tx, a);
      const issues = await currentIssues(tx, a, template, definition.definition.requiredFields.SUBMIT ?? []);
      if (issues.length) throw validation("This assessment is not ready to submit.", issues);
      const content = assessmentContent(await contentSourceOf(tx, a, template));
      const facts = { crownJewel: a.crownJewel, classification: a.classification, assessmentType: a.assessmentType };
      const parties = { SUBMITTER: ctx.userId, AUTHOR: await authorsOf(tx, ctx, a), OWNER: a.ownerId };
      const routed = route(definition.definition, ASSESSMENT_WORKFLOW, facts);
      if (!routed.ok) throw workflow(routed.problems.join(" "));
      const excluded = excludedParties(definition.definition, parties);
      for (const step of routed.stages.flatMap((st) => st.steps)) {
        if ((await eligibleApproverCount(tx, ctx, step.eligibleRoles, excluded)) === 0) {
          throw workflow(`No one can decide "${step.label}": it needs an active ${step.eligibleRoles.map(roleLabel).join(" or ")} who did not submit, answer or own this assessment.`);
        }
      }
      const run = await startRun(tx, ctx, { subject: { type: "ASSESSMENT", assessmentId: a.id }, content: { ...content }, facts, parties, definition, now });
      await touch(tx, a, { status: to, submittedAt: now });
      await evaluateFindingRules(tx, ctx, a, template, content, run.recordVersion, "SUBMISSION", [ctx.userId, ...parties.AUTHOR, a.ownerId], now);
      await audit(tx, ctx, a, "assessment.submitted", {
        previousValues: { status: a.status },
        newValues: {
          status: to,
          recordVersion: run.recordVersion.version,
          contentSha256: run.recordVersion.contentSha256,
          score: content.evaluation.score.value,
          workflowDefinitionVersion: run.definitionVersion,
          steps: run.steps.map((st) => st.key),
        },
      });
      return { id: a.id, instanceId: run.instanceId, recordVersion: run.recordVersion.version };
    },
    { timeout: 30_000 },
  );
}

/** The open run and the caller's authority on its pending steps. */
async function pendingStepsFor(tx: Tx, ctx: RequestContext, a: Core, now: Date) {
  const run = await tx.workflowInstance.findFirst({
    where: { organizationId: ctx.organizationId, assessmentId: a.id, status: "IN_PROGRESS" },
    select: { status: true, excludedPartyIds: true, decisions: { select: { decidedById: true, onBehalfOfId: true } }, steps: { where: { status: "PENDING" }, select: { id: true, key: true, eligibleRoles: true, escalationRoles: true, slaDueAt: true, status: true } } },
  });
  if (!run) return { run: null, decidable: false };
  const delegations = await delegationsInForce(tx, ctx, "ASSESSMENT", now);
  const deciderIds = authoritiesUsed(run.decisions);
  const decidable = run.steps.some((st) => stepAuthority(ctx, st, { status: run.status, excludedPartyIds: run.excludedPartyIds, deciderIds }, delegations).blocker === null);
  return { run, decidable };
}

/** A reviewer who may decide a pending step takes the assessment into review: Submitted to Under Review. */
export async function startAssessmentReview(ctx: RequestContext, assessmentId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(rowVersionSchema, raw);
  return getDb().$transaction(async (tx) => {
    const a = await lockAssessment(tx, ctx, assessmentId);
    requireOnAssessment(ctx, "assessment.approve", a);
    if (a.rowVersion !== input.rowVersion) throw stale();
    const to = moveTo(a, "startReview", "Only a submitted assessment can be taken into review.");
    const { decidable } = await pendingStepsFor(tx, ctx, a, now);
    if (!decidable) throw forbidden("You cannot decide the pending review step of this assessment.");
    await touch(tx, a, { status: to });
    await audit(tx, ctx, a, "assessment.review_started", { previousValues: { status: a.status }, newValues: { status: to } });
    return { id: a.id };
  });
}

async function approvedContent(tx: Tx, recordVersionId: string): Promise<AssessmentContent> {
  const rv = await tx.recordVersion.findFirstOrThrow({ where: { id: recordVersionId }, select: { content: true } });
  const content = readContent(rv.content);
  if (!content) throw workflow("The submitted content of this assessment cannot be read.");
  return content;
}

/**
 * Evaluates the template's finding rules against a submitted snapshot and writes the proposed
 * findings (G16). The snapshot, not the live answers, is evaluated, so the findings cite exactly
 * what was submitted or approved.
 */
async function evaluateFindingRules(
  tx: Tx,
  ctx: RequestContext,
  a: Core,
  template: PublishedTemplateVersion,
  content: AssessmentContent,
  recordVersion: { version: number; contentSha256: string },
  trigger: EvaluationTrigger,
  excludedIds: readonly (string | null)[],
  now: Date,
) {
  const proposals = findingProposals(template.content, content, { recordVersion: recordVersion.version, contentSha256: recordVersion.contentSha256, trigger });
  return applyAssessmentFindingRules(tx, ctx, { assessment: a, recordVersion: recordVersion.version, trigger, proposals, excludedIds: excludedIds.filter((id): id is string => !!id) }, now);
}

type StepInput = { stepId: string; recordVersionId: string; contentSha256: string; decision: "APPROVE" | "RETURN"; rationale: string };

async function decide(tx: Tx, ctx: RequestContext, input: StepInput, now: Date, after: (a: Core, decided: Awaited<ReturnType<typeof decideStep>>) => Promise<void>) {
  const step = await tx.approvalStep.findFirst({ where: { id: validId(input.stepId, "Approval step"), organizationId: ctx.organizationId }, select: { instance: { select: { assessmentId: true } } } });
  const assessmentId = step?.instance.assessmentId;
  if (!assessmentId) throw notFound("Approval step");
  const a = await lockAssessment(tx, ctx, assessmentId);
  requireOnAssessment(ctx, "assessment.approve", a);
  requireStatus(a, IN_REVIEW_STATUSES, "This assessment is no longer in review. Reload the page.");
  if (a.status === "SUBMITTED") {
    await touch(tx, a, { status: "UNDER_REVIEW" });
    await audit(tx, ctx, a, "assessment.review_started", { previousValues: { status: "SUBMITTED" }, newValues: { status: "UNDER_REVIEW" } });
  }
  const decided = await decideStep(tx, ctx, { ...input, now });
  if (decided.subject.type !== "ASSESSMENT" || decided.subject.assessmentId !== a.id) throw notFound("Approval step");
  await audit(tx, ctx, a, input.decision === "APPROVE" ? "assessment.step_approved" : "assessment.step_returned", {
    rationale: input.rationale,
    newValues: {
      step: decided.step.key,
      stage: decided.step.stage,
      recordVersion: decided.recordVersion.version,
      contentSha256: decided.recordVersion.contentSha256,
      outcome: decided.outcome,
      ...(decided.onBehalfOf ? { onBehalfOf: { userId: decided.onBehalfOf.delegatorId, name: decided.onBehalfOf.delegatorName }, delegationId: decided.onBehalfOf.delegationId } : {}),
    },
  });
  if (decided.outcome === "APPROVED") {
    const content = await approvedContent(tx, decided.recordVersion.id);
    const score = content.evaluation.score.value;
    const rule = content.methodology.scoringRule;
    await touch(tx, a, {
      status: "APPROVED",
      approvedRecordVersionId: decided.recordVersion.id,
      contentSha256: decided.recordVersion.contentSha256,
      approvedAt: now,
      approvedById: ctx.userId,
      score: score === null ? null : new Prisma.Decimal(score),
      scoreRule: rule,
    });
    await audit(tx, ctx, a, "assessment.approved", {
      previousValues: { status: "UNDER_REVIEW" },
      newValues: { status: "APPROVED", recordVersion: decided.recordVersion.version, contentSha256: decided.recordVersion.contentSha256, score, scoreRule: rule },
    });
    const run = await tx.workflowInstance.findFirstOrThrow({ where: { organizationId: ctx.organizationId, assessmentId: a.id, recordVersionId: decided.recordVersion.id }, select: { submittedById: true, excludedPartyIds: true } });
    const excluded = [run.submittedById, ...run.excludedPartyIds, ...(await authorsOf(tx, ctx, a)), a.ownerId];
    await evaluateFindingRules(tx, ctx, a, await templateOf(tx, a), content, decided.recordVersion, "APPROVAL", excluded, now);
  } else if (decided.outcome === "RETURNED") {
    await touch(tx, a, { status: "IN_PROGRESS" });
    await audit(tx, ctx, a, "assessment.returned", { previousValues: { status: "UNDER_REVIEW" }, newValues: { status: "IN_PROGRESS", recordVersion: decided.recordVersion.version }, rationale: input.rationale });
  }
  await after(a, decided);
  return { id: a.id, assessmentNumber: a.assessmentNumber, outcome: decided.outcome };
}

/** One decision on a review or approval step. The final approval binds the assessment to the approved record version and its score. */
export async function decideAssessmentStep(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  requirePermission(ctx, "assessment.view");
  requirePermission(ctx, "assessment.approve");
  const input = parse(stepDecisionSchema, raw);
  return getDb().$transaction((tx) => decide(tx, ctx, input, now, async () => {}), { timeout: 30_000 });
}

/**
 * "Request more evidence": returns the run on a pending step with a rationale, and opens one
 * evidence request per item for the people answering. The assessment goes back to in progress;
 * it cannot be resubmitted until every request is answered or cancelled.
 */
export async function requestMoreAssessmentEvidence(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  requirePermission(ctx, "assessment.view");
  requirePermission(ctx, "assessment.approve");
  const input = parse(moreEvidenceSchema, raw);
  return getDb().$transaction(
    (tx) =>
      decide(tx, ctx, { ...input, decision: "RETURN" }, now, async (a, decided) => {
        const template = await templateOf(tx, a);
        const fresh = await tx.assessment.findFirstOrThrow({ where: { id: a.id }, include: CORE_INCLUDE });
        const ids = await createRequests(tx, ctx, fresh, template, input.requests, decided.recordVersion.version, now);
        await audit(tx, ctx, a, "assessment.more_evidence_requested", {
          newValues: { requestIds: ids, recordVersion: decided.recordVersion.version, requests: input.requests.map((r) => ({ questionKey: r.questionKey ?? null, description: r.description, dueOn: r.dueOn ?? null })) },
          rationale: input.rationale,
        });
      }),
    { timeout: 30_000 },
  );
}

/** Takes a submitted assessment back to in progress, with a reason: the lead assessor or a manager. The run ends. */
export async function withdrawAssessment(ctx: RequestContext, assessmentId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(withdrawSchema, raw);
  return getDb().$transaction(async (tx) => {
    const a = await lockAssessment(tx, ctx, assessmentId);
    requireLeadOrManager(ctx, a, "withdraw the assessment");
    if (a.rowVersion !== input.rowVersion) throw stale();
    const to = moveTo(a, "withdraw", "Only an assessment in review can be withdrawn.");
    const ended = await endOpenRun(tx, ctx.organizationId, { type: "ASSESSMENT", assessmentId: a.id }, now);
    await touch(tx, a, { status: to });
    await audit(tx, ctx, a, "assessment.withdrawn", { previousValues: { status: a.status }, newValues: { status: to, invalidatedSteps: ended?.invalidated ?? 0 }, rationale: input.reason });
    return { id: a.id };
  });
}

// ───────────────────────────── Outcome ─────────────────────────────

/** Records that the approved assessment needs remediation, with what is to be done. */
export async function recordAssessmentRemediation(ctx: RequestContext, assessmentId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(remediationSchema, raw);
  return getDb().$transaction(async (tx) => {
    const a = await lockAssessment(tx, ctx, assessmentId);
    requireOnAssessment(ctx, "assessment.manage", a);
    if (a.rowVersion !== input.rowVersion) throw stale();
    const to = moveTo(a, "requireRemediation", "Only an approved assessment can be marked as needing remediation.");
    await touch(tx, a, { status: to, remediationNote: input.note, remediationRecordedAt: now, remediationRecordedById: ctx.userId });
    await audit(tx, ctx, a, "assessment.remediation_required", { previousValues: { status: a.status }, newValues: { status: to, note: input.note } });
    return { id: a.id };
  });
}

/** Closes an approved assessment, optionally setting when it is to be reassessed. */
export async function closeAssessment(ctx: RequestContext, assessmentId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(closeSchema, raw);
  return getDb().$transaction(async (tx) => {
    const a = await lockAssessment(tx, ctx, assessmentId);
    requireOnAssessment(ctx, "assessment.manage", a);
    if (a.rowVersion !== input.rowVersion) throw stale();
    const to = moveTo(a, "close", "Only an approved assessment can be closed.");
    if (input.reassessmentDueOn && toDate(input.reassessmentDueOn) <= todayUtc(now)) {
      throw validation("The reassessment date must be in the future.", [{ path: "reassessmentDueOn", message: "Choose a date after today." }]);
    }
    const reassessmentDueOn = input.reassessmentDueOn ? toDate(input.reassessmentDueOn) : a.reassessmentDueOn;
    await touch(tx, a, { status: to, closureNote: input.note ?? null, closedAt: now, closedById: ctx.userId, reassessmentDueOn });
    await audit(tx, ctx, a, "assessment.closed", { previousValues: { status: a.status, reassessmentDueOn: day(a.reassessmentDueOn) }, newValues: { status: to, reassessmentDueOn: day(reassessmentDueOn), note: input.note ?? null } });
    return { id: a.id };
  });
}

/** Cancels an assessment that has not been submitted, with a reason. It stays on record. */
export async function cancelAssessment(ctx: RequestContext, assessmentId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(cancelSchema, raw);
  return getDb().$transaction(async (tx) => {
    const a = await lockAssessment(tx, ctx, assessmentId);
    requireOnAssessment(ctx, "assessment.manage", a);
    if (a.rowVersion !== input.rowVersion) throw stale();
    const to = moveTo(a, "cancel", "Only an assessment that has not been submitted can be cancelled. Withdraw it first.");
    const cancelled = await tx.assessmentEvidenceRequest.updateMany({ where: { assessmentId: a.id, status: "OPEN" }, data: { status: "CANCELLED", cancelReason: input.reason, cancelledAt: now, cancelledById: ctx.userId } });
    await touch(tx, a, { status: to, cancelReason: input.reason, cancelledAt: now, cancelledById: ctx.userId });
    await audit(tx, ctx, a, "assessment.cancelled", { previousValues: { status: a.status }, newValues: { status: to, cancelledRequests: cancelled.count }, rationale: input.reason });
    return { id: a.id };
  });
}

/**
 * Starts the reassessment of a closed assessment: a new draft on the current published version of
 * the same template and the active scoring model version, copying the scope, people, inventory
 * and frameworks. Answers are not copied; the reassessment is answered afresh.
 */
export async function startReassessment(ctx: RequestContext, assessmentId: string, raw: unknown, now: Date = new Date()) {
  parse(rowVersionSchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    const a = await lockAssessment(tx, ctx, assessmentId);
    requireOnAssessment(ctx, "assessment.manage", a);
    if (a.status !== "CLOSED") throw workflow("Only a closed assessment is reassessed.");
    if ((await tx.assessment.count({ where: { previousAssessmentId: a.id, status: { not: "CANCELLED" } } })) > 0) throw workflow("This assessment already has a reassessment.");
    const old = await templateOf(tx, a);
    const template = await currentPublishedVersionOf(tx, ctx.organizationId, old.template.id);
    if (!template) throw workflow("The template of this assessment has no published version now. Publish one, or start a new assessment on another template.");
    const scoring = await getActiveScoringDefinition(tx, ctx.organizationId);
    const links = await linkIds(tx, a.id);
    const applicable = new Set((await listApplicableFrameworks(tx, ctx.organizationId)).map((f) => f.id));
    const assessmentNumber = await allocateIdentifier(tx, ctx.organizationId, "ASSESSMENT", now);
    const created = await tx.assessment.create({
      data: {
        organizationId: ctx.organizationId,
        assessmentNumber,
        title: a.title,
        assessmentType: template.template.assessmentType,
        templateVersionId: template.id,
        scoringModelVersionId: scoring.versionId,
        scope: a.scope,
        assumptions: a.assumptions,
        businessUnitId: a.businessUnitId,
        legalEntityId: a.legalEntityId,
        regionId: a.regionId,
        ownerId: a.ownerId,
        assessorId: a.assessorId,
        classification: a.classification,
        crownJewel: a.crownJewel,
        previousAssessmentId: a.id,
        createdById: ctx.userId,
        createdAt: now,
      },
      select: { id: true, assessmentNumber: true },
    });
    const copied = await writeLinks(tx, ctx.organizationId, created.id, {
      ...pickDetails(a),
      reviewerIds: links.reviewers.filter((id) => id !== a.assessorId),
      assetIds: links.assets,
      processIds: links.processes,
      frameworkIds: links.frameworks.filter((id) => applicable.has(id)),
    });
    await audit(tx, ctx, created, "assessment.created", {
      newValues: { title: a.title, template: `${template.template.templateNumber} v${template.version}`, templateVersionId: template.id, scoringModelVersion: scoring.version, reassessmentOf: a.assessmentNumber, ...copied },
    });
    await audit(tx, ctx, a, "assessment.reassessment_started", { newValues: { reassessment: created.assessmentNumber } });
    return created;
  });
}

function pickDetails(a: Core): Details {
  return {
    title: a.title,
    scope: a.scope,
    assumptions: a.assumptions ?? undefined,
    businessUnitId: a.businessUnitId ?? undefined,
    legalEntityId: a.legalEntityId ?? undefined,
    regionId: a.regionId ?? undefined,
    ownerId: a.ownerId,
    assessorId: a.assessorId ?? undefined,
    reviewerIds: [],
    assetIds: [],
    processIds: [],
    frameworkIds: [],
    classification: a.classification,
    crownJewel: a.crownJewel,
    startDate: undefined,
    dueDate: undefined,
    reassessmentDueOn: undefined,
  };
}

// ───────────────────────────── Register ─────────────────────────────

const LIST_SELECT = {
  id: true,
  organizationId: true,
  assessmentNumber: true,
  title: true,
  assessmentType: true,
  status: true,
  classification: true,
  crownJewel: true,
  dueDate: true,
  reassessmentDueOn: true,
  approvedAt: true,
  score: true,
  scoreRule: true,
  createdAt: true,
  owner: PERSON,
  assessor: PERSON,
  businessUnit: { select: { name: true } },
  templateVersion: { select: { version: true, template: { select: { templateNumber: true, name: true } } } },
  scoringModelVersion: { select: { version: true } },
} as const satisfies Prisma.AssessmentSelect;

export type AssessmentListRow = Prisma.AssessmentGetPayload<{ select: typeof LIST_SELECT }>;

const OPEN_STATUSES: AssessmentRecordStatus[] = ["DRAFT", "ASSIGNED", "IN_PROGRESS", "SUBMITTED", "UNDER_REVIEW", "APPROVED", "REMEDIATION_REQUIRED"];

export function assessmentFilterWhere(ctx: RequestContext, f: AssessmentFilters, today: Date = todayUtc()): Prisma.AssessmentWhereInput {
  const and: Prisma.AssessmentWhereInput[] = [];
  if (f.q) and.push({ OR: [{ assessmentNumber: { contains: f.q, mode: "insensitive" } }, { title: { contains: f.q, mode: "insensitive" } }, { scope: { contains: f.q, mode: "insensitive" } }] });
  if (f.status) and.push({ status: f.status });
  if (f.open) and.push({ status: { in: OPEN_STATUSES } });
  if (f.reassessmentDue) and.push({ status: "CLOSED", reassessmentDueOn: { lte: today } });
  if (f.type) and.push({ assessmentType: f.type });
  if (f.ownerId) and.push({ ownerId: f.ownerId });
  if (f.mine) {
    and.push({
      OR: [{ ownerId: ctx.userId }, { assessorId: ctx.userId }, { reviewers: { some: { userId: ctx.userId } } }, { assignments: { some: { assigneeId: ctx.userId, status: "ACTIVE" } } }],
    });
  }
  if (f.overdue) and.push({ status: { in: ["DRAFT", "ASSIGNED", "IN_PROGRESS"] }, dueDate: { lt: today } });
  if (f.businessUnitId) and.push({ businessUnitId: f.businessUnitId });
  return { AND: and };
}

/** The caller's visibility combined with register filters. Lists, exports and counts all use this. */
export function assessmentScopeWhere(ctx: RequestContext, filters: AssessmentFilters): Prisma.AssessmentWhereInput {
  return { AND: [assessmentVisibilityWhere(ctx), assessmentFilterWhere(ctx, filters)] };
}

function orderBy(sort: string, dir: "asc" | "desc"): Prisma.AssessmentOrderByWithRelationInput[] {
  const nullable = new Set(["dueDate", "reassessmentDueOn", "approvedAt"]);
  const primary = nullable.has(sort) ? ({ [sort]: { sort: dir, nulls: "last" } } as Prisma.AssessmentOrderByWithRelationInput) : ({ [sort]: dir } as Prisma.AssessmentOrderByWithRelationInput);
  return sort === "assessmentNumber" ? [primary] : [primary, { assessmentNumber: "desc" }];
}

export async function listAssessments(ctx: RequestContext, rawQuery: unknown = {}) {
  requirePermission(ctx, "assessment.view");
  const query = parse(assessmentListQuerySchema, rawQuery);
  const where = assessmentScopeWhere(ctx, query);
  const db = getDb();
  const [total, rows] = await Promise.all([
    db.assessment.count({ where }),
    db.assessment.findMany({ where, select: LIST_SELECT, orderBy: orderBy(query.sort, query.dir), skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
  ]);
  return { rows, total, page: query.page, pageSize: query.pageSize, sort: query.sort, dir: query.dir, can: { create: can(ctx, "assessment.manage"), export: can(ctx, "assessment.export") } };
}

/** All matching rows for export, capped, through the same filter as the register. Audited. */
export async function exportAssessments(ctx: RequestContext, rawFilters: unknown, limit = 10_000) {
  requirePermission(ctx, "assessment.view");
  requirePermission(ctx, "assessment.export");
  const filters = parse(assessmentFilterSchema, rawFilters);
  const db = getDb();
  const rows = await db.assessment.findMany({ where: assessmentScopeWhere(ctx, filters), select: { ...LIST_SELECT, scope: true, startDate: true }, orderBy: { assessmentNumber: "asc" }, take: limit });
  await db.$transaction((tx) => recordAudit(tx, ctx, { action: "assessment.exported", recordType: "AssessmentRegister", recordId: ctx.organizationId, newValues: { format: "csv", rowCount: rows.length, filters } }));
  return rows;
}

// ───────────────────────────── One assessment ─────────────────────────────

function validNumber(raw: string) {
  const r = assessmentNumberSchema.safeParse(raw);
  if (!r.success) throw notFound("Assessment");
  return r.data;
}

async function findByNumber(db: Db | Tx, ctx: RequestContext, assessmentNumber: string): Promise<Core> {
  requirePermission(ctx, "assessment.view");
  const a = await db.assessment.findFirst({ where: { organizationId: ctx.organizationId, assessmentNumber: validNumber(assessmentNumber) }, include: CORE_INCLUDE });
  if (!a || !canViewAssessment(ctx, a)) throw notFound("Assessment");
  return a;
}

/** For the record registry: an assessment by id that the caller may see. */
export async function findAssessmentRecord(db: Db | Tx, ctx: RequestContext, assessmentId: string): Promise<Core> {
  requirePermission(ctx, "assessment.view");
  const a = await db.assessment.findFirst({ where: { id: validId(assessmentId), organizationId: ctx.organizationId }, include: CORE_INCLUDE });
  if (!a || !canViewAssessment(ctx, a)) throw notFound("Assessment");
  return a;
}

export type AssessmentRecord = Core;

/** For the evidence adapter: found by id or by ASM number. */
export async function findAssessmentForEvidence(db: Db | Tx, ctx: RequestContext, where: { id: string } | { label: string }): Promise<Core> {
  return "id" in where ? findAssessmentRecord(db, ctx, where.id) : findByNumber(db, ctx, where.label);
}

export async function lockAssessmentForEvidence(tx: Tx, ctx: RequestContext, assessmentId: string): Promise<Core> {
  return lockAssessment(tx, ctx, assessmentId);
}

/** Who may attach documents: a manager, the lead assessor, and anyone with an active assignment, while it is open. */
export function canAttachToAssessment(ctx: RequestContext, a: Core): boolean {
  return isManager(ctx, a) || isLead(ctx, a) || (canOnAssessment(ctx, "assessment.respond", a) && activeOf(a).some((x) => x.assigneeId === ctx.userId));
}

export const canManageAssessmentEvidence = (ctx: RequestContext, a: Core) => isManager(ctx, a);

export async function listAssessmentActivity(ctx: RequestContext, assessmentId: string, take = 300) {
  const db = getDb();
  const a = await findAssessmentRecord(db, ctx, assessmentId);
  return db.auditEvent.findMany({ where: { organizationId: ctx.organizationId, recordType: AUDIT_TYPE, recordId: a.id }, orderBy: [{ occurredAt: "desc" }, { id: "desc" }], take });
}

const RUN_SELECT = {
  id: true,
  status: true,
  currentStage: true,
  submittedAt: true,
  completedAt: true,
  excludedPartyIds: true,
  submittedBy: PERSON,
  definitionVersion: { select: { version: true } },
  recordVersion: { select: { id: true, version: true, contentSha256: true, createdAt: true } },
  steps: {
    orderBy: [{ stage: "asc" }, { createdAt: "asc" }],
    select: {
      id: true,
      stage: true,
      stageLabel: true,
      key: true,
      label: true,
      eligibleRoles: true,
      escalationRoles: true,
      slaDays: true,
      status: true,
      activatedAt: true,
      slaDueAt: true,
      decidedAt: true,
      recordVersionId: true,
      contentSha256: true,
      decision: { select: { decision: true, rationale: true, decidedAt: true, decidedById: true, onBehalfOfId: true, decidedBy: { select: { name: true } }, onBehalfOf: { select: { name: true } } } },
    },
  },
} as const satisfies Prisma.WorkflowInstanceSelect;

const DETAIL_SELECT = {
  owner: PERSON,
  assessor: PERSON,
  createdBy: PERSON,
  launchedBy: PERSON,
  approvedBy: PERSON,
  remediationRecordedBy: PERSON,
  closedBy: PERSON,
  cancelledBy: PERSON,
  businessUnit: { select: { id: true, name: true } },
  legalEntity: { select: { id: true, name: true } },
  region: { select: { id: true, name: true } },
  reviewers: { orderBy: { user: { name: "asc" } }, select: { user: PERSON } },
  assets: { orderBy: { asset: { assetNumber: "asc" } }, select: { asset: { select: { id: true, assetNumber: true, name: true } } } },
  processes: { orderBy: { businessProcess: { processNumber: "asc" } }, select: { businessProcess: { select: { id: true, processNumber: true, name: true } } } },
  frameworks: { orderBy: { framework: { name: "asc" } }, select: { framework: { select: { id: true, key: true, name: true } } } },
  scoringModelVersion: { select: { version: true, scoringModel: { select: { name: true } } } },
  previousAssessment: { select: { assessmentNumber: true, title: true } },
  reassessments: { orderBy: { createdAt: "asc" }, select: { assessmentNumber: true, status: true } },
  assignments: {
    orderBy: [{ assignedAt: "asc" }, { id: "asc" }],
    select: { id: true, sectionKey: true, questionKey: true, status: true, assignedAt: true, endedAt: true, reason: true, delegatedFromId: true, assignee: PERSON, assignedBy: PERSON, endedBy: PERSON },
  },
  responses: { select: { questionKey: true, value: true, note: true, rowVersion: true, answeredAt: true, answeredBy: PERSON } },
  evidenceRequests: {
    orderBy: [{ requestedAt: "desc" }, { id: "asc" }],
    select: {
      id: true,
      questionKey: true,
      description: true,
      dueOn: true,
      status: true,
      recordVersion: true,
      requestedAt: true,
      requestedById: true,
      requestedBy: PERSON,
      responseNote: true,
      providedAt: true,
      providedBy: PERSON,
      evidence: { select: { id: true, evidenceNumber: true, title: true } },
      cancelReason: true,
      cancelledAt: true,
      cancelledBy: PERSON,
    },
  },
} as const satisfies Prisma.AssessmentSelect;

/**
 * One assessment as its page shows it: set-up, the questionnaire with who answers each question
 * and what the caller may answer, the live evaluation with its inputs, rule and version, the
 * submission issues (the same rules the server enforces on submit), assignments, evidence
 * requests, approval runs with the caller's authority, and submissions.
 */
export async function getAssessmentDetail(ctx: RequestContext, assessmentNumber: string, now: Date = new Date()) {
  const db = getDb();
  const a = await findByNumber(db, ctx, assessmentNumber);
  const [detail, template, runs, versions, definition, links] = await Promise.all([
    db.assessment.findFirstOrThrow({ where: { id: a.id }, select: DETAIL_SELECT }),
    templateOf(db, a),
    db.workflowInstance.findMany({ where: { organizationId: ctx.organizationId, assessmentId: a.id }, orderBy: { submittedAt: "desc" }, select: RUN_SELECT }),
    db.recordVersion.findMany({ where: { organizationId: ctx.organizationId, assessmentId: a.id }, orderBy: { version: "desc" }, select: { id: true, version: true, reason: true, contentSha256: true, createdAt: true, createdBy: PERSON } }),
    activeDefinition(db, ctx.organizationId, "ASSESSMENT").catch(() => null),
    db.evidenceLink.findMany({ where: { assessmentId: a.id }, orderBy: { createdAt: "asc" }, select: { role: true, evidence: { select: { id: true, evidenceNumber: true, title: true } } } }),
  ]);
  const active = activeOf(a);
  const responses = new Map(detail.responses.map((r) => [r.questionKey, r]));
  const respond = canOnAssessment(ctx, "assessment.respond", a);
  const answerable = ANSWERABLE_STATUSES.includes(a.status);
  const names = new Map(detail.assignments.map((x) => [x.assignee.id, x.assignee.name]));
  if (detail.assessor) names.set(detail.assessor.id, detail.assessor.name);
  const questions = questionsOf(template.content);
  const answers = answersOf(detail.responses.map((r) => ({ questionKey: r.questionKey, value: (r.value ?? null) as AnswerValue | null })));
  const evaluation = (() => {
    try {
      return evaluateAnswers({ questions, answers });
    } catch {
      return null;
    }
  })();
  const requiredFields = definition?.definition.requiredFields.SUBMIT ?? [];
  const issues = EDITABLE_STATUSES.includes(a.status) ? await currentIssues(db, a, template, requiredFields) : [];

  const mayApprove = canOnAssessment(ctx, "assessment.approve", a);
  const delegations = mayApprove && runs.some((r) => r.status === "IN_PROGRESS") ? await delegationsInForce(db, ctx, "ASSESSMENT", now) : [];
  const decoratedRuns = runs.map((run) => {
    const deciderIds = authoritiesUsed(run.steps.flatMap((st) => (st.decision ? [st.decision] : [])));
    return {
      ...run,
      steps: run.steps.map((st) => {
        const authority = mayApprove
          ? stepAuthority(ctx, st, { status: run.status, excludedPartyIds: run.excludedPartyIds, deciderIds }, delegations)
          : { blocker: "Your role does not include reviewing assessments.", onBehalfOf: null };
        return { ...st, overdue: st.status === "PENDING" && st.slaDueAt !== null && st.slaDueAt < now, blocker: authority.blocker, onBehalfOfName: authority.onBehalfOf?.delegatorName ?? null };
      }),
      excludedYou: run.excludedPartyIds.includes(ctx.userId),
    };
  });
  const openRun = decoratedRuns.find((r) => r.status === "IN_PROGRESS") ?? null;
  const canDecide = !!openRun?.steps.some((st) => st.status === "PENDING" && st.blocker === null);
  const manager = isManager(ctx, a);
  const lead = isLead(ctx, a);
  const leadOrManager = manager || lead;
  const editable = EDITABLE_STATUSES.includes(a.status);

  const sections = template.content.sections.map((s) => ({
    key: s.key,
    title: s.title,
    description: s.description,
    assignee: active.find((x) => x.sectionKey === s.key)?.assigneeId ?? null,
    questions: s.questions.map((q) => {
      const answerer = answererOf({ key: q.key, sectionKey: s.key }, active, a.assessorId);
      const r = responses.get(q.key);
      return {
        key: q.key,
        prompt: q.prompt,
        type: q.type,
        helpText: q.helpText,
        evidenceDescription: q.evidenceDescription,
        answerer: { userId: answerer.userId, name: answerer.userId ? (names.get(answerer.userId) ?? null) : null, via: answerer.via },
        response: r ? { value: (r.value ?? null) as AnswerValue | null, note: r.note, rowVersion: r.rowVersion, answeredAt: r.answeredAt, answeredBy: r.answeredBy } : null,
        canAnswer: answerable && respond && answerer.userId === ctx.userId,
      };
    }),
  }));

  return {
    assessment: { ...a, ...detail },
    displayStatus: displayStatus(a, now),
    template: { id: template.id, templateNumber: template.template.templateNumber, name: template.template.name, version: template.version, contentSha256: template.contentSha256, introduction: template.content.introduction },
    logic: questions,
    findingRules: template.content.sections.flatMap((s) => s.questions.flatMap((q) => q.findingRules.map((f) => ({ ...f, question: q.key })))),
    sections,
    evaluation,
    issues,
    requiredFields,
    linkedEvidence: links.map((l) => ({ ...l.evidence, role: l.role })),
    runs: decoratedRuns,
    openRun,
    submissions: versions,
    can: {
      edit: manager && editable,
      summary: leadOrManager && editable,
      assign: leadOrManager && editable,
      delegateAny: leadOrManager && editable,
      launch: manager && a.status === "DRAFT",
      submit: leadOrManager && a.status === "IN_PROGRESS",
      requestEvidence: leadOrManager && answerable,
      cancelRequests: leadOrManager && (answerable || IN_REVIEW_STATUSES.includes(a.status)),
      startReview: a.status === "SUBMITTED" && canDecide,
      decide: canDecide,
      withdraw: leadOrManager && IN_REVIEW_STATUSES.includes(a.status),
      remediation: manager && a.status === "APPROVED",
      close: manager && (a.status === "APPROVED" || a.status === "REMEDIATION_REQUIRED"),
      cancel: manager && editable,
      reassess: manager && a.status === "CLOSED" && !detail.reassessments.some((r) => r.status !== "CANCELLED"),
      attach: canAttachToAssessment(ctx, a) && editable,
      answerAny: sections.some((s) => s.questions.some((q) => q.canAnswer)),
      respondParty: respond,
      userId: ctx.userId,
      lead,
    },
  };
}

export type AssessmentDetail = Awaited<ReturnType<typeof getAssessmentDetail>>;

/**
 * One submission reconstructed from its record version: the answers, evaluation, evidence and
 * methodology exactly as submitted, with the run that decided it. Approved submissions are the
 * ones the assessment is bound to.
 */
export async function getAssessmentSubmission(ctx: RequestContext, assessmentNumber: string, rawVersion: unknown) {
  const db = getDb();
  const a = await findByNumber(db, ctx, assessmentNumber);
  const n = Number(rawVersion);
  if (!Number.isInteger(n) || n < 1 || n > 100_000) throw notFound("Submission");
  const rv = await db.recordVersion.findFirst({
    where: { organizationId: ctx.organizationId, assessmentId: a.id, version: n },
    select: { id: true, version: true, reason: true, content: true, contentSha256: true, createdAt: true, createdBy: PERSON, instances: { orderBy: { submittedAt: "asc" }, select: RUN_SELECT } },
  });
  if (!rv) throw notFound("Submission");
  const content = readContent(rv.content);
  if (!content) throw workflow("This submission cannot be read.");
  return {
    assessment: { id: a.id, assessmentNumber: a.assessmentNumber, title: a.title, status: a.status, approvedRecordVersionId: a.approvedRecordVersionId },
    version: rv.version,
    reason: rv.reason,
    createdAt: rv.createdAt,
    createdBy: rv.createdBy,
    contentSha256: rv.contentSha256,
    integrity: contentSha256(content) === rv.contentSha256 ? ("intact" as const) : ("changed" as const),
    approved: a.approvedRecordVersionId === rv.id,
    content,
    runs: rv.instances,
  };
}

export type AssessmentSubmission = Awaited<ReturnType<typeof getAssessmentSubmission>>;

/** Every submission of every assessment the caller may see, newest first, with how its run ended. */
export async function listAssessmentHistory(ctx: RequestContext, take = 200) {
  requirePermission(ctx, "assessment.view");
  const rows = await getDb().recordVersion.findMany({
    where: { organizationId: ctx.organizationId, subjectType: "ASSESSMENT", assessment: assessmentVisibilityWhere(ctx) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take,
    select: {
      id: true,
      version: true,
      reason: true,
      contentSha256: true,
      createdAt: true,
      createdBy: PERSON,
      approvedAssessment: { select: { id: true } },
      assessment: { select: { assessmentNumber: true, title: true, status: true, assessmentType: true } },
      instances: { orderBy: { submittedAt: "desc" }, take: 1, select: { status: true, completedAt: true } },
    },
  });
  return rows.flatMap((r) =>
    r.assessment
      ? [{ id: r.id, version: r.version, reason: r.reason, contentSha256: r.contentSha256, createdAt: r.createdAt, createdBy: r.createdBy, assessment: r.assessment, approved: r.approvedAssessment !== null, run: r.instances[0] ?? null }]
      : [],
  );
}

// ───────────────────────────── My Work and approvals ─────────────────────────────

/**
 * What is waiting for the caller on assessments, under the same visibility as the register:
 * questions to answer (assigned or as lead assessor), assessments to submit, open evidence
 * requests to answer, and assessments in review where they are a named reviewer.
 */
export async function listMyAssessmentWork(ctx: RequestContext, now: Date = new Date(), limit = 25) {
  if (!can(ctx, "assessment.view")) return null;
  const db = getDb();
  const visible = assessmentVisibilityWhere(ctx);
  const [answering, reviewing] = await Promise.all([
    db.assessment.findMany({
      where: { AND: [visible, { status: { in: [...ANSWERABLE_STATUSES] } }, { OR: [{ assessorId: ctx.userId }, { assignments: { some: { assigneeId: ctx.userId, status: "ACTIVE" } } }] }] },
      orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { assessmentNumber: "asc" }],
      take: limit,
      include: { ...CORE_INCLUDE, responses: { select: { questionKey: true, value: true } }, evidenceRequests: { where: { status: "OPEN" }, select: { id: true, questionKey: true, description: true, dueOn: true } } },
    }),
    db.assessment.findMany({
      where: { AND: [visible, { status: { in: [...IN_REVIEW_STATUSES] } }, { reviewers: { some: { userId: ctx.userId } } }] },
      orderBy: { submittedAt: "asc" },
      take: limit,
      select: { id: true, assessmentNumber: true, title: true, status: true, submittedAt: true },
    }),
  ]);
  const toAnswer: { assessmentNumber: string; title: string; dueDate: Date | null; overdue: boolean; unanswered: number; lead: boolean; canSubmit: boolean }[] = [];
  const requests: { id: string; assessmentNumber: string; title: string; questionKey: string | null; description: string; dueOn: Date | null }[] = [];
  const today = todayUtc(now);
  for (const a of answering) {
    const template = await publishedTemplateVersion(db, a.organizationId, a.templateVersionId);
    if (!template) continue;
    const active = activeOf(a);
    const mine = questionsOf(template.content).filter((q) => answererOf(q, active, a.assessorId).userId === ctx.userId);
    const answered = new Set(a.responses.filter((r) => isAnswered((r.value ?? null) as AnswerValue | null)).map((r) => r.questionKey));
    const lead = a.assessorId === ctx.userId;
    toAnswer.push({
      assessmentNumber: a.assessmentNumber,
      title: a.title,
      dueDate: a.dueDate,
      overdue: a.dueDate !== null && a.dueDate < today,
      unanswered: mine.filter((q) => !answered.has(q.key)).length,
      lead,
      canSubmit: lead && a.status === "IN_PROGRESS",
    });
    const sectionOf = new Map(questionsOf(template.content).map((q) => [q.key, q.sectionKey]));
    for (const r of a.evidenceRequests) {
      const who = r.questionKey ? answererOf({ key: r.questionKey, sectionKey: sectionOf.get(r.questionKey) ?? "" }, active, a.assessorId).userId : a.assessorId;
      if (who === ctx.userId || lead) requests.push({ id: r.id, assessmentNumber: a.assessmentNumber, title: a.title, questionKey: r.questionKey, description: r.description, dueOn: r.dueOn });
    }
  }
  return { toAnswer, requests, reviewing };
}

/** Review and approval steps waiting on the caller: routed to one of their roles, or overdue and escalated to it. */
export async function listMyAssessmentApprovals(ctx: RequestContext, now: Date = new Date()) {
  if (!can(ctx, "assessment.view")) return [];
  const mayApprove = can(ctx, "assessment.approve");
  const db = getDb();
  const delegations = mayApprove ? await delegationsInForce(db, ctx, "ASSESSMENT", now) : [];
  const lentRoles = [...new Set(delegations.flatMap((d) => d.delegatorRoles))];
  const steps = await db.approvalStep.findMany({
    where: {
      organizationId: ctx.organizationId,
      status: "PENDING",
      instance: { status: "IN_PROGRESS", subjectType: "ASSESSMENT", assessment: assessmentVisibilityWhere(ctx) },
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
          submittedBy: { select: { name: true } },
          decisions: { select: { decidedById: true, onBehalfOfId: true } },
          assessment: { select: { id: true, assessmentNumber: true, title: true } },
        },
      },
    },
    take: 200,
  });
  return steps.flatMap((st) => {
    const a = st.instance.assessment;
    if (!a) return [];
    const authority = mayApprove
      ? stepAuthority(ctx, st, { status: st.instance.status, excludedPartyIds: st.instance.excludedPartyIds, deciderIds: authoritiesUsed(st.instance.decisions) }, delegations)
      : { blocker: "Your role does not include reviewing assessments.", onBehalfOf: null };
    const blocker = authority.blocker;
    const eligible = st.eligibleRoles.some((r) => ctx.roles.includes(r) || lentRoles.includes(r));
    if (eligible && blocker && !st.escalationRoles.some((r) => ctx.roles.includes(r))) return [];
    return [
      {
        stepId: st.id,
        assessmentId: a.id,
        assessmentNumber: a.assessmentNumber,
        title: a.title,
        step: st.label,
        stage: st.stageLabel,
        submittedBy: st.instance.submittedBy.name,
        submittedAt: st.instance.submittedAt,
        slaDueAt: st.slaDueAt,
        overdue: st.slaDueAt !== null && st.slaDueAt < now,
        escalated: !eligible || blocker !== null,
        blocker,
        onBehalfOfName: authority.onBehalfOf?.delegatorName ?? null,
      },
    ];
  });
}

export { APPROVED_STATUSES, ASSESSMENT_EVIDENCE_ROLES };
export type { AssessmentContent };
