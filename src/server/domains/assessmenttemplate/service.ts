import { Prisma } from "@/generated/prisma/client";
import type { AssessmentType, RoleKey, TemplateStatus, TemplateVersionStatus } from "@/generated/prisma/enums";
import { roleLabel } from "@/lib/roles";
import { conditionProblems, conditionReferences, dependencyCycles, evaluateTemplate, scoringProblems, type Condition } from "@/lib/template-logic";
import { recordAudit } from "@/server/audit/audit";
import { can, requirePermission, type RequestContext } from "@/server/authz/authorize";
import { contentSha256 } from "@/server/canonical";
import { getDb, type Db, type Tx } from "@/server/db";
import { allocateIdentifier } from "@/server/domains/ids";
import { stepDecisionSchema } from "@/server/domains/policy/schemas";
import { conflict, notFound, validation, workflow } from "@/server/errors";
import { excludedParties, route, stepAuthority } from "@/server/platform/workflow/definition";
import { authoritiesUsed, delegationsInForce } from "@/server/platform/workflow/delegation";
import { activeDefinition, decideStep, endOpenRun, startRun } from "@/server/platform/workflow/engine";
import { parse } from "@/server/validation";
import {
  MAX_QUESTIONS,
  MAX_SECTIONS,
  archiveRefusal,
  editRefusal,
  followUpCondition,
  logicQuestions,
  moved,
  newVersionRefusal,
  nextKey,
  orderedDraft,
  publicationIssues,
  showsStarterLabel,
  TEMPLATE_CONTENT_FORMAT,
  templateContent,
  type DraftQuestion,
  type DraftVersion,
  type TemplateContent,
} from "./rules";
import {
  archiveSchema,
  cloneSchema,
  conditionSchema,
  conditionSetSchema,
  controlMapSchema,
  controlUnmapSchema,
  findingRuleAddSchema,
  findingRuleRemoveSchema,
  fromLibrarySchema,
  idSchema,
  libraryItemSchema,
  libraryRetireSchema,
  libraryUpdateSchema,
  moveSchema,
  newVersionSchema,
  optionsSchema,
  questionAddSchema,
  questionRemoveSchema,
  questionUpdateSchema,
  saveToLibrarySchema,
  scoringSchema,
  scoringSetSchema,
  sectionAddSchema,
  sectionRemoveSchema,
  sectionUpdateSchema,
  starterSchema,
  submitSchema,
  templateCreateSchema,
  templateUpdateSchema,
  versionUpdateSchema,
  withdrawSchema,
} from "./schemas";
import { STARTER_TEMPLATES, starterByKey, starterDraft } from "./starters";
import { TEMPLATE_WORKFLOW } from "./workflow";

/**
 * Assessment templates and the builder (G14, ADR-035).
 *
 * - Read with `template.view`; built with `template.manage`; publication decided with
 *   `template.approve` by someone who neither submitted the version nor edited it.
 * - A template has numbered versions. Only a draft is edited; submission puts it in review through
 *   the workflow engine (record type TEMPLATE_VERSION), and approval publishes it. A published
 *   version never changes (service and database triggers); the next draft starts as a copy of it.
 * - Every builder edit names the version's row version and is refused when it is stale.
 * - Every mutation is audited in its transaction under record type AssessmentTemplate with the
 *   template's id, so a template's history is in one place; question library changes under
 *   QuestionLibraryItem.
 */

export const AUDIT_TYPE = "AssessmentTemplate";
export const LIBRARY_AUDIT_TYPE = "QuestionLibraryItem";
const PERSON = { select: { id: true, name: true } } as const;

/** Audited actions that change a version's content. Their actors are the version's authors. */
const EDIT_ACTIONS = [
  "template.created",
  "template.starter_added",
  "template.cloned",
  "template.version_started",
  "template.version_updated",
  "template.section_added",
  "template.section_updated",
  "template.section_moved",
  "template.section_removed",
  "template.question_added",
  "template.question_updated",
  "template.question_moved",
  "template.question_removed",
  "template.condition_set",
  "template.scoring_set",
  "template.finding_rule_added",
  "template.finding_rule_removed",
  "template.control_mapped",
  "template.control_unmapped",
];

const staleVersion = () => conflict("This template version was changed by someone else while you were working on it. Reload the page and try again.");
const staleTemplate = () => conflict("This template was changed by someone else while you were working on it. Reload the page and try again.");

function validId(raw: string, what: string): string {
  const r = idSchema.safeParse(raw);
  if (!r.success) throw notFound(what);
  return r.data;
}

const TEMPLATE_CORE = {
  id: true,
  organizationId: true,
  templateNumber: true,
  name: true,
  description: true,
  assessmentType: true,
  starterKey: true,
  status: true,
  archivedAt: true,
  archiveReason: true,
  clonedFromVersionId: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
  rowVersion: true,
} as const satisfies Prisma.AssessmentTemplateSelect;

const VERSION_CORE = {
  id: true,
  templateId: true,
  version: true,
  status: true,
  introduction: true,
  changeSummary: true,
  basedOnVersionId: true,
  publishedRecordVersionId: true,
  contentSha256: true,
  publishedAt: true,
  publishedById: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
  rowVersion: true,
  template: { select: TEMPLATE_CORE },
} as const satisfies Prisma.TemplateVersionSelect;

type VersionCore = Prisma.TemplateVersionGetPayload<{ select: typeof VERSION_CORE }>;
type TemplateCore = Prisma.AssessmentTemplateGetPayload<{ select: typeof TEMPLATE_CORE }>;

const versionLabel = (v: { version: number; template: { templateNumber: string; name: string } }) => `${v.template.templateNumber} ${v.template.name} v${v.version}`;

async function lockTemplate(tx: Tx, ctx: RequestContext, templateId: string): Promise<TemplateCore> {
  requirePermission(ctx, "template.view");
  const id = validId(templateId, "Template");
  const found = await tx.assessmentTemplate.findFirst({ where: { id, organizationId: ctx.organizationId }, select: { id: true } });
  if (!found) throw notFound("Template");
  await tx.$queryRaw`SELECT 1 FROM "AssessmentTemplate" WHERE "id" = ${found.id} FOR UPDATE`;
  return tx.assessmentTemplate.findFirstOrThrow({ where: { id: found.id }, select: TEMPLATE_CORE });
}

/** Locks a version and its template, in that order of template then version, so concurrent edits and decisions serialize. */
async function lockVersion(tx: Tx, ctx: RequestContext, versionId: string): Promise<VersionCore> {
  requirePermission(ctx, "template.view");
  const id = validId(versionId, "Template version");
  const found = await tx.templateVersion.findFirst({ where: { id, organizationId: ctx.organizationId }, select: { id: true, templateId: true } });
  if (!found) throw notFound("Template version");
  await tx.$queryRaw`SELECT 1 FROM "AssessmentTemplate" WHERE "id" = ${found.templateId} FOR UPDATE`;
  await tx.$queryRaw`SELECT 1 FROM "TemplateVersion" WHERE "id" = ${found.id} FOR UPDATE`;
  return tx.templateVersion.findFirstOrThrow({ where: { id: found.id }, select: VERSION_CORE });
}

/** Locks a draft for an edit by someone who may build templates, checking its row version. */
async function lockDraft(tx: Tx, ctx: RequestContext, versionId: string, rowVersion: number): Promise<VersionCore> {
  const v = await lockVersion(tx, ctx, versionId);
  requirePermission(ctx, "template.manage");
  const refusal = editRefusal(v.template, v);
  if (refusal) throw workflow(refusal);
  if (v.rowVersion !== rowVersion) throw staleVersion();
  return v;
}

async function touch(tx: Tx, v: VersionCore) {
  await tx.templateVersion.update({ where: { id: v.id }, data: { rowVersion: { increment: 1 } } });
}

async function audit(tx: Tx, ctx: RequestContext, v: VersionCore, action: string, values: { previousValues?: Record<string, unknown>; newValues?: Record<string, unknown>; rationale?: string }) {
  await recordAudit(tx, ctx, {
    action,
    recordType: AUDIT_TYPE,
    recordId: v.templateId,
    recordLabel: versionLabel(v),
    previousValues: values.previousValues,
    newValues: { versionId: v.id, version: v.version, ...values.newValues },
    rationale: values.rationale,
  });
}

// ───────────────────────────── Loading a version ─────────────────────────────

const QUESTION_SELECT = {
  id: true,
  key: true,
  sectionId: true,
  position: true,
  type: true,
  prompt: true,
  helpText: true,
  mandatory: true,
  weight: true,
  options: true,
  minValue: true,
  maxValue: true,
  evidenceDescription: true,
  followUpOfId: true,
  libraryItemId: true,
  rules: { select: { id: true, kind: true, condition: true } },
  scoringRule: { select: { id: true, config: true } },
  findingRules: { orderBy: { key: "asc" }, select: { id: true, key: true, condition: true, severity: true, title: true, recommendation: true } },
  controlMappings: { select: { id: true, controlId: true, control: { select: { id: true, controlCode: true, name: true } } } },
} as const satisfies Prisma.QuestionSelect;

type QuestionRow = Prisma.QuestionGetPayload<{ select: typeof QUESTION_SELECT }>;

async function versionRows(db: Db | Tx, versionId: string) {
  const [sections, questions] = await Promise.all([
    db.templateSection.findMany({ where: { versionId }, orderBy: [{ position: "asc" }, { key: "asc" }], select: { id: true, key: true, title: true, description: true, position: true } }),
    db.question.findMany({ where: { versionId }, orderBy: [{ position: "asc" }, { key: "asc" }], select: QUESTION_SELECT }),
  ]);
  return { sections, questions };
}

type Rows = Awaited<ReturnType<typeof versionRows>>;

const num = (d: Prisma.Decimal | null) => (d === null ? null : Number(d));
const asCondition = (j: Prisma.JsonValue): Condition => conditionSchema.parse(j);

function draftOf(introduction: string | null, rows: Rows): DraftVersion {
  const sectionKey = new Map(rows.sections.map((s) => [s.id, s.key]));
  const questionKey = new Map(rows.questions.map((q) => [q.id, q.key]));
  return {
    introduction,
    sections: rows.sections.map((s) => ({ key: s.key, title: s.title, description: s.description, position: s.position })),
    questions: rows.questions.map((q): DraftQuestion => {
      const show = q.rules.find((r) => r.kind === "SHOW_WHEN");
      const require = q.rules.find((r) => r.kind === "REQUIRE_WHEN");
      return {
        key: q.key,
        sectionKey: sectionKey.get(q.sectionId) ?? "",
        position: q.position,
        type: q.type,
        prompt: q.prompt,
        helpText: q.helpText,
        mandatory: q.mandatory,
        weight: q.weight,
        options: q.options === null ? [] : optionsSchema.parse(q.options),
        minValue: num(q.minValue),
        maxValue: num(q.maxValue),
        evidenceDescription: q.evidenceDescription,
        followUpOf: q.followUpOfId ? (questionKey.get(q.followUpOfId) ?? null) : null,
        showWhen: show ? asCondition(show.condition) : null,
        requireWhen: require ? asCondition(require.condition) : null,
        scoring: q.scoringRule ? scoringSchema.parse(q.scoringRule.config) : null,
        controls: q.controlMappings.map((m) => ({ code: m.control.controlCode, name: m.control.name })),
        findingRules: q.findingRules.map((f) => ({ key: f.key, condition: asCondition(f.condition), severity: f.severity, title: f.title, recommendation: f.recommendation })),
      };
    }),
  };
}

/** The hash of what a version asks, without its number or the template's name, to tell whether a draft changed anything. */
const bodySha = (d: DraftVersion) => contentSha256({ introduction: d.introduction, sections: orderedDraft(d) });

async function loadDraft(db: Db | Tx, v: Pick<VersionCore, "id" | "introduction">) {
  const rows = await versionRows(db, v.id);
  return { rows, draft: draftOf(v.introduction, rows) };
}

async function latestPublished(db: Db | Tx, templateId: string) {
  return db.templateVersion.findFirst({ where: { templateId, status: "PUBLISHED" }, select: { id: true, version: true, introduction: true, contentSha256: true, publishedAt: true } });
}

/** The published version whose questions are the same as the draft's, if any. */
async function unchangedSince(db: Db | Tx, templateId: string, draft: DraftVersion): Promise<number | null> {
  const last = await latestPublished(db, templateId);
  if (!last) return null;
  const { draft: published } = await loadDraft(db, last);
  return bodySha(published) === bodySha(draft) ? last.version : null;
}

// ───────────────────────────── Writing a version's content ─────────────────────────────

interface CopyQuestion extends DraftQuestion {
  controlIds: string[];
  libraryItemId: string | null;
}

/** Writes sections, questions and rules into an empty draft. Section and question keys are kept. */
async function insertContent(tx: Tx, ctx: RequestContext, versionId: string, draft: Omit<DraftVersion, "questions"> & { questions: CopyQuestion[] }) {
  const org = ctx.organizationId;
  const sectionIds = new Map<string, string>();
  for (const s of draft.sections) {
    const row = await tx.templateSection.create({ data: { organizationId: org, versionId, key: s.key, title: s.title, description: s.description, position: s.position }, select: { id: true } });
    sectionIds.set(s.key, row.id);
  }
  const questionIds = new Map<string, string>();
  for (const q of draft.questions) {
    const sectionId = sectionIds.get(q.sectionKey);
    if (!sectionId) throw new Error(`Question ${q.key} has no section.`);
    const row = await tx.question.create({
      data: {
        organizationId: org,
        versionId,
        sectionId,
        key: q.key,
        position: q.position,
        type: q.type,
        prompt: q.prompt,
        helpText: q.helpText,
        mandatory: q.mandatory,
        weight: q.weight,
        options: q.options.length ? (q.options as unknown as Prisma.InputJsonValue) : undefined,
        minValue: q.minValue,
        maxValue: q.maxValue,
        evidenceDescription: q.evidenceDescription,
        libraryItemId: q.libraryItemId,
      },
      select: { id: true },
    });
    questionIds.set(q.key, row.id);
  }
  for (const q of draft.questions) {
    const questionId = questionIds.get(q.key)!;
    if (q.followUpOf && questionIds.has(q.followUpOf)) await tx.question.update({ where: { id: questionId }, data: { followUpOfId: questionIds.get(q.followUpOf) } });
    const base = { organizationId: org, versionId, questionId };
    if (q.showWhen) await tx.questionRule.create({ data: { ...base, kind: "SHOW_WHEN", condition: q.showWhen as unknown as Prisma.InputJsonValue } });
    if (q.requireWhen) await tx.questionRule.create({ data: { ...base, kind: "REQUIRE_WHEN", condition: q.requireWhen as unknown as Prisma.InputJsonValue } });
    if (q.scoring) await tx.scoringRule.create({ data: { ...base, config: q.scoring as unknown as Prisma.InputJsonValue } });
    for (const f of q.findingRules) {
      await tx.findingRule.create({ data: { ...base, key: f.key, condition: f.condition as unknown as Prisma.InputJsonValue, severity: f.severity, title: f.title, recommendation: f.recommendation } });
    }
    if (q.controlIds.length) await tx.questionControlMapping.createMany({ data: q.controlIds.map((controlId) => ({ ...base, controlId })) });
  }
}

/** A version's rows as content to copy into a new draft, keeping control mappings and library links. */
function copyOf(introduction: string | null, rows: Rows): Omit<DraftVersion, "questions"> & { questions: CopyQuestion[] } {
  const draft = draftOf(introduction, rows);
  const byKey = new Map(rows.questions.map((q) => [q.key, q]));
  return {
    ...draft,
    questions: draft.questions.map((q) => {
      const row = byKey.get(q.key)!;
      return { ...q, controlIds: row.controlMappings.map((m) => m.controlId), libraryItemId: row.libraryItemId };
    }),
  };
}

async function createVersionRow(tx: Tx, ctx: RequestContext, templateId: string, version: number, basedOnVersionId: string | null, introduction: string | null) {
  return tx.templateVersion.create({
    data: { organizationId: ctx.organizationId, templateId, version, basedOnVersionId, introduction, createdById: ctx.userId },
    select: { id: true },
  });
}

// ───────────────────────────── Templates ─────────────────────────────

/** Creates a template with an empty version 1 draft. */
export async function createTemplate(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  requirePermission(ctx, "template.view");
  requirePermission(ctx, "template.manage");
  const input = parse(templateCreateSchema, raw);
  return getDb().$transaction(async (tx) => {
    const templateNumber = await allocateIdentifier(tx, ctx.organizationId, "TEMPLATE", now);
    const t = await tx.assessmentTemplate.create({
      data: { organizationId: ctx.organizationId, templateNumber, name: input.name, description: input.description, assessmentType: input.assessmentType, createdById: ctx.userId },
      select: { id: true },
    });
    const v = await createVersionRow(tx, ctx, t.id, 1, null, null);
    await recordAudit(tx, ctx, {
      action: "template.created",
      recordType: AUDIT_TYPE,
      recordId: t.id,
      recordLabel: `${templateNumber} ${input.name}`,
      newValues: { templateNumber, name: input.name, description: input.description, assessmentType: input.assessmentType, versionId: v.id, version: 1, status: "DRAFT" },
    });
    return { id: t.id, templateNumber, versionId: v.id };
  });
}

/** Adds a shipped starter template as a new template whose version 1 draft is a copy of it. */
export async function addStarterTemplate(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  requirePermission(ctx, "template.view");
  requirePermission(ctx, "template.manage");
  const input = parse(starterSchema, raw);
  const starter = starterByKey(input.key);
  if (!starter) throw validation("Some fields need attention.", [{ path: "key", message: "Choose a starter template." }]);
  return getDb().$transaction(
    async (tx) => {
      const templateNumber = await allocateIdentifier(tx, ctx.organizationId, "TEMPLATE", now);
      const t = await tx.assessmentTemplate.create({
        data: { organizationId: ctx.organizationId, templateNumber, name: starter.name, description: starter.description, assessmentType: starter.assessmentType, starterKey: starter.key, createdById: ctx.userId },
        select: { id: true },
      });
      const v = await createVersionRow(tx, ctx, t.id, 1, null, starter.introduction);
      const draft = starterDraft(starter);
      await insertContent(tx, ctx, v.id, { ...draft, questions: draft.questions.map((q) => ({ ...q, controlIds: [], libraryItemId: null })) });
      await recordAudit(tx, ctx, {
        action: "template.starter_added",
        recordType: AUDIT_TYPE,
        recordId: t.id,
        recordLabel: `${templateNumber} ${starter.name}`,
        newValues: { templateNumber, starter: starter.key, name: starter.name, assessmentType: starter.assessmentType, versionId: v.id, version: 1, sections: draft.sections.length, questions: draft.questions.length, status: "DRAFT" },
      });
      return { id: t.id, templateNumber, versionId: v.id };
    },
    { timeout: 30_000 },
  );
}

/** Copies a published (or superseded) version into a new template, which records where it came from. */
export async function cloneTemplate(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  requirePermission(ctx, "template.view");
  requirePermission(ctx, "template.manage");
  const input = parse(cloneSchema, raw);
  return getDb().$transaction(
    async (tx) => {
      const source = await tx.templateVersion.findFirst({ where: { id: input.versionId, organizationId: ctx.organizationId }, select: VERSION_CORE });
      if (!source) throw notFound("Template version");
      if (source.status !== "PUBLISHED" && source.status !== "SUPERSEDED") throw workflow("Only a published version can be cloned.");
      const rows = await versionRows(tx, source.id);
      const templateNumber = await allocateIdentifier(tx, ctx.organizationId, "TEMPLATE", now);
      const t = await tx.assessmentTemplate.create({
        data: {
          organizationId: ctx.organizationId,
          templateNumber,
          name: input.name,
          description: source.template.description,
          assessmentType: source.template.assessmentType,
          clonedFromVersionId: source.id,
          createdById: ctx.userId,
        },
        select: { id: true },
      });
      const v = await createVersionRow(tx, ctx, t.id, 1, source.id, source.introduction);
      await insertContent(tx, ctx, v.id, copyOf(source.introduction, rows));
      await recordAudit(tx, ctx, {
        action: "template.cloned",
        recordType: AUDIT_TYPE,
        recordId: t.id,
        recordLabel: `${templateNumber} ${input.name}`,
        newValues: {
          templateNumber,
          name: input.name,
          versionId: v.id,
          version: 1,
          clonedFrom: { templateId: source.templateId, templateNumber: source.template.templateNumber, versionId: source.id, version: source.version },
          status: "DRAFT",
        },
      });
      return { id: t.id, templateNumber, versionId: v.id };
    },
    { timeout: 30_000 },
  );
}

/** Changes a template's name, description and type. Published versions keep the name they were published with. */
export async function updateTemplate(ctx: RequestContext, templateId: string, raw: unknown) {
  const input = parse(templateUpdateSchema, raw);
  return getDb().$transaction(async (tx) => {
    const t = await lockTemplate(tx, ctx, templateId);
    requirePermission(ctx, "template.manage");
    if (t.status === "ARCHIVED") throw workflow("This template is archived and cannot be changed.");
    if (t.rowVersion !== input.rowVersion) throw staleTemplate();
    const previous = { name: t.name, description: t.description, assessmentType: t.assessmentType };
    const next = { name: input.name, description: input.description, assessmentType: input.assessmentType };
    if (previous.name === next.name && previous.description === next.description && previous.assessmentType === next.assessmentType) return { id: t.id };
    await tx.assessmentTemplate.update({ where: { id: t.id }, data: { ...next, rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, { action: "template.updated", recordType: AUDIT_TYPE, recordId: t.id, recordLabel: `${t.templateNumber} ${input.name}`, previousValues: previous, newValues: next });
    return { id: t.id };
  });
}

/** Archives a template, with a reason. Permanent: an archived template keeps its versions and can be cloned, but gets no new version. */
export async function archiveTemplate(ctx: RequestContext, templateId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(archiveSchema, raw);
  return getDb().$transaction(async (tx) => {
    const t = await lockTemplate(tx, ctx, templateId);
    requirePermission(ctx, "template.manage");
    if (t.rowVersion !== input.rowVersion) throw staleTemplate();
    const versions = await tx.templateVersion.findMany({ where: { templateId: t.id }, select: { status: true, version: true } });
    const refusal = archiveRefusal(t, versions);
    if (refusal) throw workflow(refusal);
    await tx.assessmentTemplate.update({ where: { id: t.id }, data: { status: "ARCHIVED", archivedAt: now, archivedById: ctx.userId, archiveReason: input.reason, rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, {
      action: "template.archived",
      recordType: AUDIT_TYPE,
      recordId: t.id,
      recordLabel: `${t.templateNumber} ${t.name}`,
      previousValues: { status: "ACTIVE" },
      newValues: { status: "ARCHIVED" },
      rationale: input.reason,
    });
    return { id: t.id };
  });
}

/** Starts the next version as a draft copy of the published one. */
export async function startNewVersion(ctx: RequestContext, templateId: string, raw: unknown) {
  const input = parse(newVersionSchema, raw);
  return getDb().$transaction(
    async (tx) => {
      const t = await lockTemplate(tx, ctx, templateId);
      requirePermission(ctx, "template.manage");
      if (t.rowVersion !== input.rowVersion) throw staleTemplate();
      const versions = await tx.templateVersion.findMany({ where: { templateId: t.id }, select: { id: true, status: true, version: true, introduction: true } });
      const refusal = newVersionRefusal(t, versions);
      if (refusal) throw workflow(refusal);
      const published = versions.find((v) => v.status === "PUBLISHED")!;
      const number = Math.max(...versions.map((v) => v.version)) + 1;
      const v = await createVersionRow(tx, ctx, t.id, number, published.id, published.introduction);
      await insertContent(tx, ctx, v.id, copyOf(published.introduction, await versionRows(tx, published.id)));
      await tx.assessmentTemplate.update({ where: { id: t.id }, data: { rowVersion: { increment: 1 } } });
      await recordAudit(tx, ctx, {
        action: "template.version_started",
        recordType: AUDIT_TYPE,
        recordId: t.id,
        recordLabel: `${t.templateNumber} ${t.name} v${number}`,
        newValues: { versionId: v.id, version: number, basedOn: published.version, status: "DRAFT" },
      });
      return { id: t.id, versionId: v.id, version: number };
    },
    { timeout: 30_000 },
  );
}

// ───────────────────────────── Builder: version, sections ─────────────────────────────

export async function updateVersion(ctx: RequestContext, versionId: string, raw: unknown) {
  const input = parse(versionUpdateSchema, raw);
  return getDb().$transaction(async (tx) => {
    const v = await lockDraft(tx, ctx, versionId, input.rowVersion);
    if (v.introduction === input.introduction && v.changeSummary === input.changeSummary) return { id: v.id };
    await tx.templateVersion.update({ where: { id: v.id }, data: { introduction: input.introduction, changeSummary: input.changeSummary, rowVersion: { increment: 1 } } });
    await audit(tx, ctx, v, "template.version_updated", {
      previousValues: { introduction: v.introduction, changeSummary: v.changeSummary },
      newValues: { introduction: input.introduction, changeSummary: input.changeSummary },
    });
    return { id: v.id };
  });
}

export async function addSection(ctx: RequestContext, versionId: string, raw: unknown) {
  const input = parse(sectionAddSchema, raw);
  return getDb().$transaction(async (tx) => {
    const v = await lockDraft(tx, ctx, versionId, input.rowVersion);
    const sections = await tx.templateSection.findMany({ where: { versionId: v.id }, select: { key: true, position: true } });
    if (sections.length >= MAX_SECTIONS) throw workflow(`A version has at most ${MAX_SECTIONS} sections.`);
    const key = nextKey("S", sections.map((s) => s.key));
    const position = Math.max(0, ...sections.map((s) => s.position)) + 1;
    const s = await tx.templateSection.create({ data: { organizationId: ctx.organizationId, versionId: v.id, key, title: input.title, description: input.description, position }, select: { id: true } });
    await touch(tx, v);
    await audit(tx, ctx, v, "template.section_added", { newValues: { section: key, title: input.title, description: input.description } });
    return { id: s.id, key };
  });
}

async function draftSection(tx: Tx, v: VersionCore, sectionId: string) {
  const s = await tx.templateSection.findFirst({ where: { id: validId(sectionId, "Section"), versionId: v.id }, select: { id: true, key: true, title: true, description: true, position: true } });
  if (!s) throw notFound("Section");
  return s;
}

export async function updateSection(ctx: RequestContext, versionId: string, raw: unknown) {
  const input = parse(sectionUpdateSchema, raw);
  return getDb().$transaction(async (tx) => {
    const v = await lockDraft(tx, ctx, versionId, input.rowVersion);
    const s = await draftSection(tx, v, input.sectionId);
    if (s.title === input.title && s.description === input.description) return { id: s.id };
    await tx.templateSection.update({ where: { id: s.id }, data: { title: input.title, description: input.description } });
    await touch(tx, v);
    await audit(tx, ctx, v, "template.section_updated", { previousValues: { section: s.key, title: s.title, description: s.description }, newValues: { section: s.key, title: input.title, description: input.description } });
    return { id: s.id };
  });
}

/** Renumbers positions 1..n in the given order. Positions are not unique in the database, so no temporary values are needed. */
async function renumber(tx: Tx, model: "templateSection" | "question", ids: readonly string[]) {
  for (const [i, id] of ids.entries()) {
    if (model === "templateSection") await tx.templateSection.update({ where: { id }, data: { position: i + 1 } });
    else await tx.question.update({ where: { id }, data: { position: i + 1 } });
  }
}

export async function moveSection(ctx: RequestContext, versionId: string, raw: unknown) {
  const input = parse(moveSchema, raw);
  return getDb().$transaction(async (tx) => {
    const v = await lockDraft(tx, ctx, versionId, input.rowVersion);
    const s = await draftSection(tx, v, input.targetId);
    const sections = await tx.templateSection.findMany({ where: { versionId: v.id }, select: { id: true, key: true, position: true } });
    const order = moved(sections.map((x) => ({ ...x })), s.id, input.direction);
    if (!order) throw workflow(`This section is already ${input.direction === "up" ? "first" : "last"}.`);
    await renumber(tx, "templateSection", order);
    await touch(tx, v);
    await audit(tx, ctx, v, "template.section_moved", { newValues: { section: s.key, direction: input.direction, position: order.indexOf(s.id) + 1 } });
    return { id: s.id };
  });
}

export async function removeSection(ctx: RequestContext, versionId: string, raw: unknown) {
  const input = parse(sectionRemoveSchema, raw);
  return getDb().$transaction(async (tx) => {
    const v = await lockDraft(tx, ctx, versionId, input.rowVersion);
    const s = await draftSection(tx, v, input.sectionId);
    const count = await tx.question.count({ where: { sectionId: s.id } });
    if (count > 0) throw workflow(`Section "${s.title}" still has ${count} question${count === 1 ? "" : "s"}. Move or remove them first.`);
    await tx.templateSection.delete({ where: { id: s.id } });
    const rest = await tx.templateSection.findMany({ where: { versionId: v.id }, orderBy: [{ position: "asc" }, { key: "asc" }], select: { id: true } });
    await renumber(tx, "templateSection", rest.map((r) => r.id));
    await touch(tx, v);
    await audit(tx, ctx, v, "template.section_removed", { previousValues: { section: s.key, title: s.title } });
    return { id: s.id };
  });
}

// ───────────────────────────── Builder: questions ─────────────────────────────

async function draftQuestion(tx: Tx, v: VersionCore, questionId: string) {
  const q = await tx.question.findFirst({ where: { id: validId(questionId, "Question"), versionId: v.id }, select: QUESTION_SELECT });
  if (!q) throw notFound("Question");
  return q;
}

const questionValues = (q: QuestionRow) => ({
  question: q.key,
  type: q.type,
  prompt: q.prompt,
  helpText: q.helpText,
  mandatory: q.mandatory,
  weight: q.weight,
  options: q.options,
  minValue: num(q.minValue),
  maxValue: num(q.maxValue),
  evidenceDescription: q.evidenceDescription,
});

/** Adds a question at the end of a section, or (as a follow-up) straight after the question it follows up, with a condition on it. */
export async function addQuestion(ctx: RequestContext, versionId: string, raw: unknown) {
  const input = parse(questionAddSchema, raw);
  return getDb().$transaction(async (tx) => {
    const v = await lockDraft(tx, ctx, versionId, input.rowVersion);
    const s = await draftSection(tx, v, input.sectionId);
    const all = await tx.question.findMany({ where: { versionId: v.id }, select: { id: true, key: true, sectionId: true, position: true, type: true } });
    if (all.length >= MAX_QUESTIONS) throw workflow(`A version has at most ${MAX_QUESTIONS} questions.`);
    const parent = input.followUpOfId ? all.find((q) => q.id === input.followUpOfId) : undefined;
    if (input.followUpOfId && (!parent || parent.sectionId !== s.id)) throw validation("Some fields need attention.", [{ path: "followUpOfId", message: "A follow-up is added to a question of the same section." }]);
    const inSection = all.filter((q) => q.sectionId === s.id).sort((a, b) => a.position - b.position);
    const key = nextKey("Q", all.map((q) => q.key));
    const created = await tx.question.create({
      data: { organizationId: ctx.organizationId, versionId: v.id, sectionId: s.id, key, position: Math.max(0, ...inSection.map((q) => q.position)) + 1, type: input.type, prompt: input.prompt, mandatory: input.mandatory, followUpOfId: parent?.id ?? null },
      select: { id: true },
    });
    if (parent) {
      const at = inSection.findIndex((q) => q.id === parent.id) + 1;
      const order = [...inSection.map((q) => q.id)];
      order.splice(at, 0, created.id);
      await renumber(tx, "question", order);
      await tx.questionRule.create({ data: { organizationId: ctx.organizationId, versionId: v.id, questionId: created.id, kind: "SHOW_WHEN", condition: followUpCondition(parent) as unknown as Prisma.InputJsonValue } });
    }
    await touch(tx, v);
    await audit(tx, ctx, v, "template.question_added", { newValues: { question: key, section: s.key, type: input.type, prompt: input.prompt, mandatory: input.mandatory, followUpOf: parent?.key ?? null } });
    return { id: created.id, key };
  });
}

export async function updateQuestion(ctx: RequestContext, versionId: string, raw: unknown) {
  const input = parse(questionUpdateSchema, raw);
  return getDb().$transaction(async (tx) => {
    const v = await lockDraft(tx, ctx, versionId, input.rowVersion);
    const q = await draftQuestion(tx, v, input.questionId);
    const target = await draftSection(tx, v, input.sectionId);
    const keepOptions = input.type === "SINGLE_CHOICE" || input.type === "MULTIPLE_CHOICE";
    const keepRange = input.type === "NUMERIC" || input.type === "PERCENTAGE";
    const options = keepOptions ? input.options : [];
    const data = {
      type: input.type,
      prompt: input.prompt,
      helpText: input.helpText,
      mandatory: input.mandatory,
      weight: input.weight,
      minValue: keepRange ? input.minValue : null,
      maxValue: keepRange ? input.maxValue : null,
      evidenceDescription: input.type === "EVIDENCE_REQUIREMENT" ? input.evidenceDescription : null,
    };
    const position =
      target.id === q.sectionId ? q.position : Math.max(0, ...(await tx.question.findMany({ where: { sectionId: target.id }, select: { position: true } })).map((x) => x.position)) + 1;
    await tx.question.update({
      where: { id: q.id },
      data: { ...data, options: options.length ? (options as unknown as Prisma.InputJsonValue) : Prisma.DbNull, sectionId: target.id, position },
    });
    const typeChanged = q.type !== input.type;
    if (typeChanged && q.scoringRule) await tx.scoringRule.delete({ where: { id: q.scoringRule.id } });
    await touch(tx, v);
    await audit(tx, ctx, v, "template.question_updated", {
      previousValues: questionValues(q),
      newValues: { question: q.key, ...data, options, section: target.key, scoringCleared: typeChanged && q.scoringRule !== null },
    });
    return { id: q.id };
  });
}

export async function moveQuestion(ctx: RequestContext, versionId: string, raw: unknown) {
  const input = parse(moveSchema, raw);
  return getDb().$transaction(async (tx) => {
    const v = await lockDraft(tx, ctx, versionId, input.rowVersion);
    const q = await draftQuestion(tx, v, input.targetId);
    const siblings = await tx.question.findMany({ where: { sectionId: q.sectionId }, select: { id: true, key: true, position: true } });
    const order = moved(siblings, q.id, input.direction);
    if (!order) throw workflow(`This question is already ${input.direction === "up" ? "first" : "last"} in its section.`);
    await renumber(tx, "question", order);
    await touch(tx, v);
    await audit(tx, ctx, v, "template.question_moved", { newValues: { question: q.key, direction: input.direction, position: order.indexOf(q.id) + 1 } });
    return { id: q.id };
  });
}

/** Removes a question with its rules. Refused while another question's condition or follow-up refers to it. */
export async function removeQuestion(ctx: RequestContext, versionId: string, raw: unknown) {
  const input = parse(questionRemoveSchema, raw);
  return getDb().$transaction(async (tx) => {
    const v = await lockDraft(tx, ctx, versionId, input.rowVersion);
    const q = await draftQuestion(tx, v, input.questionId);
    const { draft } = await loadDraft(tx, v);
    const dependents = draft.questions.filter(
      (o) =>
        o.key !== q.key &&
        (o.followUpOf === q.key ||
          [o.showWhen, o.requireWhen, ...o.findingRules.map((f) => f.condition)].some((c) => c !== null && JSON.stringify(c).includes(`"question":"${q.key}"`))),
    );
    if (dependents.length) throw workflow(`${dependents.map((d) => d.key).join(", ")} refer${dependents.length === 1 ? "s" : ""} to ${q.key}. Change ${dependents.length === 1 ? "it" : "them"} first.`);
    const ownFindings = draft.questions.find((o) => o.key === q.key)?.findingRules.length ?? 0;
    await tx.questionRule.deleteMany({ where: { questionId: q.id } });
    await tx.scoringRule.deleteMany({ where: { questionId: q.id } });
    await tx.findingRule.deleteMany({ where: { questionId: q.id } });
    await tx.questionControlMapping.deleteMany({ where: { questionId: q.id } });
    await tx.question.delete({ where: { id: q.id } });
    const rest = await tx.question.findMany({ where: { sectionId: q.sectionId }, orderBy: [{ position: "asc" }, { key: "asc" }], select: { id: true } });
    await renumber(tx, "question", rest.map((r) => r.id));
    await touch(tx, v);
    await audit(tx, ctx, v, "template.question_removed", { previousValues: { ...questionValues(q), findingRules: ownFindings, controls: q.controlMappings.length } });
    return { id: q.id };
  });
}

/** Copies a library question to the end of a section. The copy keeps a link to the item but does not change with it. */
export async function addFromLibrary(ctx: RequestContext, versionId: string, raw: unknown) {
  const input = parse(fromLibrarySchema, raw);
  return getDb().$transaction(async (tx) => {
    const v = await lockDraft(tx, ctx, versionId, input.rowVersion);
    const s = await draftSection(tx, v, input.sectionId);
    const item = await tx.questionLibraryItem.findFirst({ where: { id: validId(input.libraryItemId, "Library question"), organizationId: ctx.organizationId }, select: LIBRARY_SELECT });
    if (!item) throw notFound("Library question");
    if (item.retiredAt) throw workflow("This library question is retired and cannot be added.");
    const all = await tx.question.findMany({ where: { versionId: v.id }, select: { key: true, sectionId: true, position: true } });
    if (all.length >= MAX_QUESTIONS) throw workflow(`A version has at most ${MAX_QUESTIONS} questions.`);
    const key = nextKey("Q", all.map((q) => q.key));
    const created = await tx.question.create({
      data: {
        organizationId: ctx.organizationId,
        versionId: v.id,
        sectionId: s.id,
        key,
        position: Math.max(0, ...all.filter((q) => q.sectionId === s.id).map((q) => q.position)) + 1,
        type: item.type,
        prompt: item.prompt,
        helpText: item.helpText,
        options: item.options ?? undefined,
        minValue: item.minValue,
        maxValue: item.maxValue,
        evidenceDescription: item.evidenceDescription,
        libraryItemId: item.id,
      },
      select: { id: true },
    });
    if (item.scoring !== null) await tx.scoringRule.create({ data: { organizationId: ctx.organizationId, versionId: v.id, questionId: created.id, config: item.scoring } });
    await touch(tx, v);
    await audit(tx, ctx, v, "template.question_added", { newValues: { question: key, section: s.key, type: item.type, prompt: item.prompt, libraryItemId: item.id } });
    return { id: created.id, key };
  });
}

// ───────────────────────────── Builder: rules ─────────────────────────────

/** Sets or clears when a question is asked (SHOW_WHEN) or required (REQUIRE_WHEN). A condition that would close a cycle is refused. */
export async function setCondition(ctx: RequestContext, versionId: string, raw: unknown) {
  const input = parse(conditionSetSchema, raw);
  return getDb().$transaction(async (tx) => {
    const v = await lockDraft(tx, ctx, versionId, input.rowVersion);
    const q = await draftQuestion(tx, v, input.questionId);
    const { draft } = await loadDraft(tx, v);
    const field = input.kind === "SHOW_WHEN" ? "showWhen" : "requireWhen";
    const current = draft.questions.find((o) => o.key === q.key)!;
    if (input.condition) {
      const problems = conditionProblems(input.condition, new Map(draft.questions.map((o) => [o.key, o]))).map((p) => `The condition ${p}.`);
      if (conditionReferences(input.condition).has(q.key)) problems.push(`A condition on ${q.key} cannot refer to ${q.key} itself.`);
      const trial = draft.questions.map((o) => (o.key === q.key ? { ...o, [field]: input.condition } : o));
      for (const cycle of dependencyCycles(trial)) problems.push(`This would make conditions depend on each other in a cycle: ${cycle.join(" → ")}.`);
      if (problems.length) throw validation("This condition cannot be used.", problems.map((message) => ({ path: "condition", message })));
    }
    if (current.followUpOf && input.kind === "SHOW_WHEN" && !input.condition) throw workflow(`${q.key} follows up ${current.followUpOf}; it needs a condition on it.`);
    const existing = q.rules.find((r) => r.kind === input.kind);
    if (existing && input.condition) await tx.questionRule.update({ where: { id: existing.id }, data: { condition: input.condition as unknown as Prisma.InputJsonValue } });
    else if (existing) await tx.questionRule.delete({ where: { id: existing.id } });
    else if (input.condition) await tx.questionRule.create({ data: { organizationId: ctx.organizationId, versionId: v.id, questionId: q.id, kind: input.kind, condition: input.condition as unknown as Prisma.InputJsonValue } });
    else return { id: q.id };
    await touch(tx, v);
    await audit(tx, ctx, v, "template.condition_set", { previousValues: { question: q.key, kind: input.kind, condition: current[field] }, newValues: { question: q.key, kind: input.kind, condition: input.condition } });
    return { id: q.id };
  });
}

export async function setScoring(ctx: RequestContext, versionId: string, raw: unknown) {
  const input = parse(scoringSetSchema, raw);
  return getDb().$transaction(async (tx) => {
    const v = await lockDraft(tx, ctx, versionId, input.rowVersion);
    const q = await draftQuestion(tx, v, input.questionId);
    if (input.scoring) {
      const { draft } = await loadDraft(tx, v);
      const dq = draft.questions.find((o) => o.key === q.key)!;
      const problems = scoringProblems(dq, input.scoring);
      if (problems.length) throw validation("This scoring rule cannot be used.", problems.map((message) => ({ path: "scoring", message: `${message}.` })));
    }
    const previous = q.scoringRule ? q.scoringRule.config : null;
    if (q.scoringRule && input.scoring) await tx.scoringRule.update({ where: { id: q.scoringRule.id }, data: { config: input.scoring as unknown as Prisma.InputJsonValue } });
    else if (q.scoringRule) await tx.scoringRule.delete({ where: { id: q.scoringRule.id } });
    else if (input.scoring) await tx.scoringRule.create({ data: { organizationId: ctx.organizationId, versionId: v.id, questionId: q.id, config: input.scoring as unknown as Prisma.InputJsonValue } });
    else return { id: q.id };
    await touch(tx, v);
    await audit(tx, ctx, v, "template.scoring_set", { previousValues: { question: q.key, scoring: previous }, newValues: { question: q.key, scoring: input.scoring } });
    return { id: q.id };
  });
}

export async function addFindingRule(ctx: RequestContext, versionId: string, raw: unknown) {
  const input = parse(findingRuleAddSchema, raw);
  return getDb().$transaction(async (tx) => {
    const v = await lockDraft(tx, ctx, versionId, input.rowVersion);
    const q = await draftQuestion(tx, v, input.questionId);
    const { draft } = await loadDraft(tx, v);
    const problems = conditionProblems(input.condition, new Map(draft.questions.map((o) => [o.key, o])));
    if (problems.length) throw validation("This finding rule cannot be used.", problems.map((p) => ({ path: "condition", message: `The condition ${p}.` })));
    const used = await tx.findingRule.findMany({ where: { versionId: v.id }, select: { key: true } });
    const key = nextKey("F", used.map((f) => f.key));
    const f = await tx.findingRule.create({
      data: { organizationId: ctx.organizationId, versionId: v.id, questionId: q.id, key, condition: input.condition as unknown as Prisma.InputJsonValue, severity: input.severity, title: input.title, recommendation: input.recommendation },
      select: { id: true },
    });
    await touch(tx, v);
    await audit(tx, ctx, v, "template.finding_rule_added", { newValues: { question: q.key, findingRule: key, condition: input.condition, severity: input.severity, title: input.title, recommendation: input.recommendation } });
    return { id: f.id, key };
  });
}

export async function removeFindingRule(ctx: RequestContext, versionId: string, raw: unknown) {
  const input = parse(findingRuleRemoveSchema, raw);
  return getDb().$transaction(async (tx) => {
    const v = await lockDraft(tx, ctx, versionId, input.rowVersion);
    const f = await tx.findingRule.findFirst({ where: { id: validId(input.findingRuleId, "Finding rule"), versionId: v.id }, select: { id: true, key: true, title: true, severity: true, question: { select: { key: true } } } });
    if (!f) throw notFound("Finding rule");
    await tx.findingRule.delete({ where: { id: f.id } });
    await touch(tx, v);
    await audit(tx, ctx, v, "template.finding_rule_removed", { previousValues: { question: f.question.key, findingRule: f.key, title: f.title, severity: f.severity } });
    return { id: f.id };
  });
}

/** Records that a question asks about a control. Needs `control.view` as well: the builder names the control. */
export async function mapControl(ctx: RequestContext, versionId: string, raw: unknown) {
  const input = parse(controlMapSchema, raw);
  requirePermission(ctx, "control.view");
  return getDb().$transaction(async (tx) => {
    const v = await lockDraft(tx, ctx, versionId, input.rowVersion);
    const q = await draftQuestion(tx, v, input.questionId);
    const control = await tx.control.findFirst({ where: { id: validId(input.controlId, "Control"), organizationId: ctx.organizationId }, select: { id: true, controlCode: true, name: true } });
    if (!control) throw notFound("Control");
    if (q.controlMappings.some((m) => m.controlId === control.id)) throw conflict(`${q.key} is already mapped to ${control.controlCode}.`);
    const m = await tx.questionControlMapping.create({ data: { organizationId: ctx.organizationId, versionId: v.id, questionId: q.id, controlId: control.id }, select: { id: true } });
    await touch(tx, v);
    await audit(tx, ctx, v, "template.control_mapped", { newValues: { question: q.key, controlId: control.id, control: control.controlCode } });
    return { id: m.id };
  });
}

export async function unmapControl(ctx: RequestContext, versionId: string, raw: unknown) {
  const input = parse(controlUnmapSchema, raw);
  return getDb().$transaction(async (tx) => {
    const v = await lockDraft(tx, ctx, versionId, input.rowVersion);
    const m = await tx.questionControlMapping.findFirst({ where: { id: validId(input.mappingId, "Control mapping"), versionId: v.id }, select: { id: true, controlId: true, control: { select: { controlCode: true } }, question: { select: { key: true } } } });
    if (!m) throw notFound("Control mapping");
    await tx.questionControlMapping.delete({ where: { id: m.id } });
    await touch(tx, v);
    await audit(tx, ctx, v, "template.control_unmapped", { previousValues: { question: m.question.key, controlId: m.controlId, control: m.control.controlCode } });
    return { id: m.id };
  });
}

// ───────────────────────────── Publication ─────────────────────────────

async function versionAuthors(db: Db | Tx, ctx: RequestContext, v: Pick<VersionCore, "id" | "templateId" | "createdById">): Promise<string[]> {
  const rows = await db.auditEvent.findMany({
    where: { organizationId: ctx.organizationId, recordType: AUDIT_TYPE, recordId: v.templateId, action: { in: EDIT_ACTIONS }, actorId: { not: null }, newValues: { path: ["versionId"], equals: v.id } },
    distinct: ["actorId"],
    select: { actorId: true },
  });
  return [...new Set([v.createdById, ...rows.flatMap((r) => (r.actorId ? [r.actorId] : []))])];
}

async function eligibleApproverCount(tx: Tx, ctx: RequestContext, roles: readonly RoleKey[], excluded: readonly string[]) {
  return tx.user.count({
    where: { organizationId: ctx.organizationId, isActive: true, id: { notIn: [...excluded] }, roles: { some: { organizationId: ctx.organizationId, role: { in: [...roles] } } } },
  });
}

function contentFor(v: VersionCore, draft: DraftVersion) {
  return templateContent({ templateNumber: v.template.templateNumber, name: v.template.name, assessmentType: v.template.assessmentType }, v.version, draft);
}

/** Issues beyond the shape rules: with no answers at all, at least one question must be asked. */
function evaluationIssues(draft: DraftVersion) {
  const questions = logicQuestions(draft);
  if (questions.length === 0) return [];
  try {
    const ev = evaluateTemplate(questions, {});
    return ev.questions.some((q) => q.visible) ? [] : [{ path: "questions", message: "With no answers yet, no question is asked. Make at least one question unconditional." }];
  } catch {
    return [];
  }
}

function allIssues(definition: Parameters<typeof publicationIssues>[0], draft: DraftVersion, changeSummary: string | null, unchangedSinceVersion: number | null) {
  return [...publicationIssues(definition, { draft, changeSummary, unchangedSinceVersion }), ...evaluationIssues(draft)];
}

/**
 * Submits a draft for publication through the active workflow. The caller names the content hash
 * the builder showed; if the draft changed since, the submission is refused as stale.
 */
export async function submitVersion(ctx: RequestContext, versionId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(submitSchema, raw);
  return getDb().$transaction(
    async (tx) => {
      const v = await lockDraft(tx, ctx, versionId, input.rowVersion);
      const definition = await activeDefinition(tx, ctx.organizationId, "TEMPLATE_VERSION");
      const { draft } = await loadDraft(tx, v);
      const content = contentFor(v, draft);
      const sha = contentSha256(content);
      if (sha !== input.contentSha256) throw staleVersion();
      const issues = allIssues(definition.definition, draft, v.changeSummary, await unchangedSince(tx, v.templateId, draft));
      if (issues.length) throw validation("This version is not ready to submit.", issues);
      const facts = { scored: draft.questions.some((q) => q.scoring !== null && q.weight > 0), findingRules: draft.questions.some((q) => q.findingRules.length > 0) };
      const parties = { SUBMITTER: ctx.userId, AUTHOR: await versionAuthors(tx, ctx, v) };
      const routed = route(definition.definition, TEMPLATE_WORKFLOW, facts);
      if (!routed.ok) throw workflow(routed.problems.join(" "));
      const excluded = excludedParties(definition.definition, parties);
      for (const step of routed.stages.flatMap((st) => st.steps)) {
        if ((await eligibleApproverCount(tx, ctx, step.eligibleRoles, excluded)) === 0) {
          throw workflow(`No one can decide "${step.label}": it needs an active ${step.eligibleRoles.map(roleLabel).join(" or ")} who did not submit or edit this version.`);
        }
      }
      const run = await startRun(tx, ctx, { subject: { type: "TEMPLATE_VERSION", templateVersionId: v.id }, content: { ...content }, facts, parties, definition, now });
      await tx.templateVersion.update({ where: { id: v.id }, data: { status: "IN_REVIEW", rowVersion: { increment: 1 } } });
      await audit(tx, ctx, v, "template.submitted", {
        previousValues: { status: "DRAFT" },
        newValues: {
          status: "IN_REVIEW",
          sections: draft.sections.length,
          questions: draft.questions.length,
          changeSummary: v.changeSummary,
          recordVersion: run.recordVersion.version,
          contentSha256: run.recordVersion.contentSha256,
          workflowDefinitionVersion: run.definitionVersion,
          steps: run.steps.map((st) => st.key),
        },
      });
      return { id: v.id, instanceId: run.instanceId };
    },
    { timeout: 30_000 },
  );
}

/** One decision on a publication step. Approval of the last step publishes the version and supersedes the one before. */
export async function decideTemplateStep(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  requirePermission(ctx, "template.view");
  const input = parse(stepDecisionSchema, raw);
  const db = getDb();
  const step = await db.approvalStep.findFirst({ where: { id: input.stepId, organizationId: ctx.organizationId }, select: { instance: { select: { templateVersionId: true } } } });
  const versionId = step?.instance.templateVersionId;
  if (!versionId) throw notFound("Approval step");
  requirePermission(ctx, "template.approve");
  return db.$transaction(async (tx) => {
    const v = await lockVersion(tx, ctx, versionId);
    const decided = await decideStep(tx, ctx, { ...input, now });
    if (decided.subject.type !== "TEMPLATE_VERSION" || decided.subject.templateVersionId !== v.id) throw notFound("Approval step");
    if (v.status !== "IN_REVIEW") throw conflict("This version is no longer in review. Reload the page.");
    await audit(tx, ctx, v, input.decision === "APPROVE" ? "template.step_approved" : "template.step_returned", {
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
      const previous = await latestPublished(tx, v.templateId);
      if (previous) await tx.templateVersion.update({ where: { id: previous.id }, data: { status: "SUPERSEDED", rowVersion: { increment: 1 } } });
      await tx.templateVersion.update({
        where: { id: v.id },
        data: { status: "PUBLISHED", publishedRecordVersionId: decided.recordVersion.id, contentSha256: decided.recordVersion.contentSha256, publishedAt: now, publishedById: ctx.userId, rowVersion: { increment: 1 } },
      });
      await audit(tx, ctx, v, "template.published", {
        previousValues: { status: "IN_REVIEW" },
        newValues: { status: "PUBLISHED", recordVersion: decided.recordVersion.version, contentSha256: decided.recordVersion.contentSha256, superseded: previous?.version ?? null },
      });
    } else if (decided.outcome === "RETURNED") {
      await tx.templateVersion.update({ where: { id: v.id }, data: { status: "DRAFT", rowVersion: { increment: 1 } } });
    }
    return { id: v.id, outcome: decided.outcome };
  });
}

/** Takes a version in review back to draft, with a reason. The run ends and its open steps are invalidated. */
export async function withdrawVersion(ctx: RequestContext, versionId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(withdrawSchema, raw);
  return getDb().$transaction(async (tx) => {
    const v = await lockVersion(tx, ctx, versionId);
    requirePermission(ctx, "template.manage");
    if (v.rowVersion !== input.rowVersion) throw staleVersion();
    if (v.status !== "IN_REVIEW") throw workflow("Only a version in review can be withdrawn.");
    const ended = await endOpenRun(tx, ctx.organizationId, { type: "TEMPLATE_VERSION", templateVersionId: v.id }, now);
    await tx.templateVersion.update({ where: { id: v.id }, data: { status: "DRAFT", rowVersion: { increment: 1 } } });
    await audit(tx, ctx, v, "template.withdrawn", { previousValues: { status: "IN_REVIEW" }, newValues: { status: "DRAFT", invalidatedSteps: ended?.invalidated ?? 0 }, rationale: input.reason });
    return { id: v.id };
  });
}

// ───────────────────────────── Question library ─────────────────────────────

const LIBRARY_SELECT = {
  id: true,
  category: true,
  type: true,
  prompt: true,
  helpText: true,
  options: true,
  minValue: true,
  maxValue: true,
  evidenceDescription: true,
  scoring: true,
  retiredAt: true,
  retireReason: true,
  createdAt: true,
  updatedAt: true,
  rowVersion: true,
  createdBy: PERSON,
} as const satisfies Prisma.QuestionLibraryItemSelect;

type LibraryInput = ReturnType<typeof libraryItemSchema.parse>;

function libraryProblems(input: LibraryInput) {
  const draftQ: DraftQuestion = {
    key: "Q1",
    sectionKey: "S1",
    position: 1,
    type: input.type,
    prompt: input.prompt,
    helpText: input.helpText,
    mandatory: false,
    weight: 1,
    options: input.options,
    minValue: input.minValue,
    maxValue: input.maxValue,
    evidenceDescription: input.evidenceDescription,
    followUpOf: null,
    showWhen: null,
    requireWhen: null,
    scoring: input.scoring,
    controls: [],
    findingRules: [],
  };
  return publicationIssues({ stages: [], requiredFields: {}, segregation: { exclude: [] } }, { draft: { introduction: null, sections: [{ key: "S1", title: "x", description: null, position: 1 }], questions: [draftQ] }, changeSummary: null, unchangedSinceVersion: null }).map((i) => ({
    path: "question",
    message: i.message.replace(/^Q1: /, ""),
  }));
}

const libraryData = (input: LibraryInput) => ({
  category: input.category,
  type: input.type,
  prompt: input.prompt,
  helpText: input.helpText,
  options: input.options.length ? (input.options as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
  minValue: input.minValue,
  maxValue: input.maxValue,
  evidenceDescription: input.evidenceDescription,
  scoring: input.scoring ? (input.scoring as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
});

export async function createLibraryItem(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "template.view");
  requirePermission(ctx, "template.manage");
  const input = parse(libraryItemSchema, raw);
  const problems = libraryProblems(input);
  if (problems.length) throw validation("Some fields need attention.", problems);
  return getDb().$transaction(async (tx) => {
    const item = await tx.questionLibraryItem.create({ data: { organizationId: ctx.organizationId, ...libraryData(input), createdById: ctx.userId }, select: { id: true } });
    await recordAudit(tx, ctx, { action: "template.library_item_created", recordType: LIBRARY_AUDIT_TYPE, recordId: item.id, recordLabel: input.prompt.slice(0, 120), newValues: { ...input } });
    return { id: item.id };
  });
}

/** Saves a draft question to the library as a new item, with its scoring rule. */
export async function saveQuestionToLibrary(ctx: RequestContext, versionId: string, raw: unknown) {
  requirePermission(ctx, "template.view");
  requirePermission(ctx, "template.manage");
  const input = parse(saveToLibrarySchema, raw);
  const db = getDb();
  const v = await db.templateVersion.findFirst({ where: { id: validId(versionId, "Template version"), organizationId: ctx.organizationId }, select: { id: true } });
  if (!v) throw notFound("Template version");
  const q = await db.question.findFirst({ where: { id: validId(input.questionId, "Question"), versionId: v.id }, select: QUESTION_SELECT });
  if (!q) throw notFound("Question");
  return createLibraryItem(ctx, {
    category: input.category,
    type: q.type,
    prompt: q.prompt,
    helpText: q.helpText,
    options: q.options ?? [],
    minValue: num(q.minValue),
    maxValue: num(q.maxValue),
    evidenceDescription: q.evidenceDescription,
    scoring: q.scoringRule?.config ?? null,
  });
}

async function lockLibraryItem(tx: Tx, ctx: RequestContext, itemId: string) {
  requirePermission(ctx, "template.view");
  const id = validId(itemId, "Library question");
  const found = await tx.questionLibraryItem.findFirst({ where: { id, organizationId: ctx.organizationId }, select: { id: true } });
  if (!found) throw notFound("Library question");
  await tx.$queryRaw`SELECT 1 FROM "QuestionLibraryItem" WHERE "id" = ${found.id} FOR UPDATE`;
  return tx.questionLibraryItem.findFirstOrThrow({ where: { id: found.id }, select: LIBRARY_SELECT });
}

export async function updateLibraryItem(ctx: RequestContext, itemId: string, raw: unknown) {
  const input = parse(libraryUpdateSchema, raw);
  const problems = libraryProblems(input);
  if (problems.length) throw validation("Some fields need attention.", problems);
  return getDb().$transaction(async (tx) => {
    const item = await lockLibraryItem(tx, ctx, itemId);
    requirePermission(ctx, "template.manage");
    if (item.retiredAt) throw workflow("This library question is retired and cannot be changed.");
    if (item.rowVersion !== input.rowVersion) throw conflict("This library question was changed by someone else. Reload the page and try again.");
    const data = libraryData(input);
    await tx.questionLibraryItem.update({ where: { id: item.id }, data: { ...data, rowVersion: { increment: 1 } } });
    const { rowVersion: _r, ...next } = input;
    await recordAudit(tx, ctx, {
      action: "template.library_item_updated",
      recordType: LIBRARY_AUDIT_TYPE,
      recordId: item.id,
      recordLabel: input.prompt.slice(0, 120),
      previousValues: { category: item.category, type: item.type, prompt: item.prompt, helpText: item.helpText, options: item.options, minValue: num(item.minValue), maxValue: num(item.maxValue), evidenceDescription: item.evidenceDescription, scoring: item.scoring },
      newValues: next,
    });
    return { id: item.id };
  });
}

/** Retires a library question, with a reason. Questions already copied into templates are unaffected. */
export async function retireLibraryItem(ctx: RequestContext, itemId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(libraryRetireSchema, raw);
  return getDb().$transaction(async (tx) => {
    const item = await lockLibraryItem(tx, ctx, itemId);
    requirePermission(ctx, "template.manage");
    if (item.retiredAt) throw workflow("This library question is already retired.");
    if (item.rowVersion !== input.rowVersion) throw conflict("This library question was changed by someone else. Reload the page and try again.");
    await tx.questionLibraryItem.update({ where: { id: item.id }, data: { retiredAt: now, retiredById: ctx.userId, retireReason: input.reason, rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, { action: "template.library_item_retired", recordType: LIBRARY_AUDIT_TYPE, recordId: item.id, recordLabel: item.prompt.slice(0, 120), previousValues: { retired: false }, newValues: { retired: true }, rationale: input.reason });
    return { id: item.id };
  });
}

export async function listLibrary(ctx: RequestContext) {
  requirePermission(ctx, "template.view");
  const db = getDb();
  const items = await db.questionLibraryItem.findMany({ where: { organizationId: ctx.organizationId }, orderBy: [{ retiredAt: { sort: "desc", nulls: "first" } }, { category: "asc" }, { createdAt: "asc" }], select: { ...LIBRARY_SELECT, _count: { select: { questions: true } } } });
  return {
    items: items.map(({ _count, ...i }) => ({ ...i, minValue: num(i.minValue), maxValue: num(i.maxValue), options: i.options === null ? [] : optionsSchema.parse(i.options), scoring: i.scoring === null ? null : scoringSchema.parse(i.scoring), uses: _count.questions })),
    can: { manage: can(ctx, "template.manage") },
  };
}

// ───────────────────────────── Reading ─────────────────────────────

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
      decision: {
        select: { decision: true, rationale: true, decidedAt: true, decidedById: true, onBehalfOfId: true, decidedBy: { select: { name: true } }, onBehalfOf: { select: { name: true } } },
      },
    },
  },
} as const satisfies Prisma.WorkflowInstanceSelect;

const VERSION_LIST = {
  id: true,
  version: true,
  status: true,
  changeSummary: true,
  basedOnVersionId: true,
  basedOnVersion: { select: { version: true, template: { select: { templateNumber: true, name: true } } } },
  contentSha256: true,
  publishedAt: true,
  publishedBy: PERSON,
  createdBy: PERSON,
  createdAt: true,
  updatedAt: true,
  rowVersion: true,
  _count: { select: { sections: true, questions: true } },
} as const satisfies Prisma.TemplateVersionSelect;

/** Template numbers are what pages address; a malformed one is simply not found. */
function validNumber(raw: string) {
  if (!/^TPL-\d{4}-\d{4,}$/.test(raw)) throw notFound("Template");
  return raw;
}

async function findTemplate(db: Db, ctx: RequestContext, templateNumber: string) {
  requirePermission(ctx, "template.view");
  const t = await db.assessmentTemplate.findFirst({ where: { organizationId: ctx.organizationId, templateNumber: validNumber(templateNumber) }, select: TEMPLATE_CORE });
  if (!t) throw notFound("Template");
  return t;
}

/** The register: every template with its current and open versions, the starter catalogue, and what the caller may do. */
export async function listTemplates(ctx: RequestContext) {
  requirePermission(ctx, "template.view");
  const db = getDb();
  const templates = await db.assessmentTemplate.findMany({
    where: { organizationId: ctx.organizationId },
    orderBy: [{ status: "asc" }, { templateNumber: "asc" }],
    select: { ...TEMPLATE_CORE, versions: { orderBy: { version: "desc" }, select: { id: true, version: true, status: true, publishedAt: true, _count: { select: { questions: true } } } } },
  });
  const added = new Map<string, number>();
  for (const t of templates) if (t.starterKey) added.set(t.starterKey, (added.get(t.starterKey) ?? 0) + 1);
  return {
    templates: templates.map(({ versions, ...t }) => ({
      ...t,
      published: versions.find((v) => v.status === "PUBLISHED") ?? null,
      open: versions.find((v) => v.status === "DRAFT" || v.status === "IN_REVIEW") ?? null,
      versions: versions.length,
      starterLabel: showsStarterLabel(t, versions),
    })),
    starters: STARTER_TEMPLATES.map((s) => ({
      key: s.key,
      name: s.name,
      assessmentType: s.assessmentType,
      description: s.description,
      sections: s.sections.length,
      questions: s.sections.reduce((n, sec) => n + sec.questions.length, 0),
      added: added.get(s.key) ?? 0,
    })),
    can: { manage: can(ctx, "template.manage") },
  };
}

/** One template as its page shows it: versions, approval runs with what the caller may decide, clones, and what the caller may do. */
export async function getTemplateDetail(ctx: RequestContext, templateNumber: string, now: Date = new Date()) {
  const db = getDb();
  const t = await findTemplate(db, ctx, templateNumber);
  const [versions, runs, creator, archivedBy, clonedFrom, clones] = await Promise.all([
    db.templateVersion.findMany({ where: { templateId: t.id }, orderBy: { version: "desc" }, select: VERSION_LIST }),
    db.workflowInstance.findMany({ where: { organizationId: ctx.organizationId, templateVersion: { templateId: t.id } }, orderBy: { submittedAt: "desc" }, select: { ...RUN_SELECT, templateVersion: { select: { id: true, version: true } } } }),
    db.user.findFirst({ where: { id: t.createdById }, select: { id: true, name: true } }),
    db.assessmentTemplate.findFirst({ where: { id: t.id }, select: { archivedBy: PERSON } }),
    t.clonedFromVersionId
      ? db.templateVersion.findFirst({ where: { id: t.clonedFromVersionId, organizationId: ctx.organizationId }, select: { id: true, version: true, template: { select: { templateNumber: true, name: true } } } })
      : null,
    db.assessmentTemplate.findMany({
      where: { organizationId: ctx.organizationId, clonedFromVersion: { templateId: t.id } },
      orderBy: { createdAt: "asc" },
      select: { id: true, templateNumber: true, name: true, createdAt: true, createdBy: PERSON, clonedFromVersion: { select: { version: true } } },
    }),
  ]);
  const mayApprove = can(ctx, "template.approve");
  const delegations = mayApprove && runs.some((r) => r.status === "IN_PROGRESS") ? await delegationsInForce(db, ctx, "TEMPLATE_VERSION", now) : [];
  const decorated = runs.map((run) => {
    const deciderIds = authoritiesUsed(run.steps.flatMap((st) => (st.decision ? [st.decision] : [])));
    return {
      ...run,
      steps: run.steps.map((st) => {
        const authority = mayApprove
          ? stepAuthority(ctx, st, { status: run.status, excludedPartyIds: run.excludedPartyIds, deciderIds }, delegations)
          : { blocker: "Your role does not include approving templates.", onBehalfOf: null };
        return { ...st, overdue: st.status === "PENDING" && st.slaDueAt !== null && st.slaDueAt < now, blocker: authority.blocker, onBehalfOfName: authority.onBehalfOf?.delegatorName ?? null };
      }),
      excludedYou: run.excludedPartyIds.includes(ctx.userId),
    };
  });
  const manage = can(ctx, "template.manage");
  const active = t.status === "ACTIVE";
  const open = versions.find((v) => v.status === "DRAFT" || v.status === "IN_REVIEW") ?? null;
  return {
    template: { ...t, createdBy: creator, archivedBy: archivedBy?.archivedBy ?? null },
    versions: versions.map(({ _count, ...v }) => ({ ...v, sections: _count.sections, questions: _count.questions })),
    published: versions.find((v) => v.status === "PUBLISHED") ?? null,
    open,
    starterLabel: showsStarterLabel(t, versions),
    clonedFrom,
    clones,
    runs: decorated,
    can: {
      manage: manage && active,
      newVersion: manage && newVersionRefusal(t, versions) === null,
      newVersionRefusal: newVersionRefusal(t, versions),
      archive: manage && archiveRefusal(t, versions) === null,
      clone: manage,
      withdraw: manage && open?.status === "IN_REVIEW",
    },
  };
}

export type TemplateDetail = Awaited<ReturnType<typeof getTemplateDetail>>;

async function versionView(db: Db, ctx: RequestContext, v: VersionCore) {
  const { rows, draft } = await loadDraft(db, v);
  const content = contentFor(v, draft);
  const sha = contentSha256(content);
  const seeControls = can(ctx, "control.view");
  const questions = logicQuestions(draft);
  const questionId = new Map(rows.questions.map((q) => [q.key, q.id]));
  const sectionId = new Map(rows.sections.map((s) => [s.key, s.id]));
  const rowByKey = new Map(rows.questions.map((q) => [q.key, q]));
  return {
    draft,
    contentSha256: sha,
    /** For a published version: whether its rows still hash to what approval bound to. */
    integrity: v.contentSha256 ? (v.contentSha256 === sha ? ("intact" as const) : ("changed" as const)) : null,
    sections: orderedDraft(draft).map(({ section, questions: qs }) => ({
      ...section,
      id: sectionId.get(section.key)!,
      questions: qs.map((q) => {
        const row = rowByKey.get(q.key)!;
        return {
          ...q,
          id: questionId.get(q.key)!,
          libraryItemId: row.libraryItemId,
          ruleIds: Object.fromEntries(row.rules.map((r) => [r.kind, r.id])),
          findingRuleIds: Object.fromEntries(row.findingRules.map((f) => [f.key, f.id])),
          controls: seeControls ? row.controlMappings.map((m) => ({ mappingId: m.id, id: m.control.id, code: m.control.controlCode, name: m.control.name })) : [],
          hiddenControls: seeControls ? 0 : row.controlMappings.length,
        };
      }),
    })),
    logic: questions,
    initial: (() => {
      try {
        return evaluateTemplate(questions, {});
      } catch {
        return null;
      }
    })(),
  };
}

async function findVersion(db: Db, ctx: RequestContext, versionId: string) {
  requirePermission(ctx, "template.view");
  const v = await db.templateVersion.findFirst({ where: { id: validId(versionId, "Template version"), organizationId: ctx.organizationId }, select: VERSION_CORE });
  if (!v) throw notFound("Template version");
  return v;
}

/** A version for the builder: its content, the issues blocking submission, and the choices for editing. */
export async function getBuilderVersion(ctx: RequestContext, versionId: string) {
  requirePermission(ctx, "template.manage");
  const db = getDb();
  const v = await findVersion(db, ctx, versionId);
  const [view, definition, library, controls, published] = await Promise.all([
    versionView(db, ctx, v),
    activeDefinition(db, ctx.organizationId, "TEMPLATE_VERSION").catch(() => null),
    db.questionLibraryItem.findMany({ where: { organizationId: ctx.organizationId, retiredAt: null }, orderBy: [{ category: "asc" }, { createdAt: "asc" }], select: { id: true, category: true, type: true, prompt: true } }),
    can(ctx, "control.view") ? db.control.findMany({ where: { organizationId: ctx.organizationId }, orderBy: { controlCode: "asc" }, select: { id: true, controlCode: true, name: true } }) : [],
    latestPublished(db, v.templateId),
  ]);
  const draft = v.status === "DRAFT";
  const unchanged = draft ? await unchangedSince(db, v.templateId, view.draft) : null;
  const manage = can(ctx, "template.manage");
  const refusal = editRefusal(v.template, v);
  return {
    version: v,
    ...view,
    issues: draft && definition ? allIssues(definition.definition, view.draft, v.changeSummary, unchanged) : [],
    unchangedSinceVersion: unchanged,
    previousPublished: published && published.id !== v.id ? published.version : null,
    library,
    controls,
    editRefusal: refusal,
    starterLabel: v.template.starterKey !== null && !published,
    can: { edit: manage && refusal === null, submit: manage && refusal === null, saveToLibrary: manage, mapControls: manage && refusal === null && can(ctx, "control.view") },
  };
}

export type BuilderVersion = Awaited<ReturnType<typeof getBuilderVersion>>;

/** A version addressed by template number and version number, read-only, for its page and the preview. */
export async function getTemplateVersion(ctx: RequestContext, templateNumber: string, rawVersion: unknown) {
  const db = getDb();
  const t = await findTemplate(db, ctx, templateNumber);
  const n = Number(rawVersion);
  if (!Number.isInteger(n) || n < 1 || n > 100_000) throw notFound("Template version");
  const row = await db.templateVersion.findFirst({ where: { templateId: t.id, version: n }, select: { id: true } });
  if (!row) throw notFound("Template version");
  const v = await findVersion(db, ctx, row.id);
  const [view, publishedBy] = await Promise.all([versionView(db, ctx, v), v.publishedById ? db.user.findFirst({ where: { id: v.publishedById }, select: { name: true } }) : null]);
  const versions = await db.templateVersion.findMany({ where: { templateId: t.id }, select: { status: true } });
  return { version: v, ...view, publishedBy: publishedBy?.name ?? null, starterLabel: showsStarterLabel(t, versions), can: { edit: can(ctx, "template.manage") && editRefusal(t, v) === null, clone: can(ctx, "template.manage") && (v.status === "PUBLISHED" || v.status === "SUPERSEDED") } };
}

export type TemplateVersionView = Awaited<ReturnType<typeof getTemplateVersion>>;

/** Drafts and versions in review, for the Builder tab. */
export async function listBuilderVersions(ctx: RequestContext) {
  requirePermission(ctx, "template.view");
  requirePermission(ctx, "template.manage");
  const statuses: TemplateVersionStatus[] = ["DRAFT", "IN_REVIEW"];
  const rows = await getDb().templateVersion.findMany({
    where: { organizationId: ctx.organizationId, status: { in: statuses }, template: { status: "ACTIVE" } },
    orderBy: [{ updatedAt: "desc" }],
    select: { id: true, version: true, status: true, updatedAt: true, createdBy: PERSON, template: { select: { templateNumber: true, name: true, assessmentType: true, starterKey: true } }, _count: { select: { sections: true, questions: true } } },
  });
  return rows.map(({ _count, ...r }) => ({ ...r, sections: _count.sections, questions: _count.questions }));
}

export async function listTemplateActivity(ctx: RequestContext, templateNumber: string, take = 300) {
  const db = getDb();
  const t = await findTemplate(db, ctx, templateNumber);
  return db.auditEvent.findMany({ where: { organizationId: ctx.organizationId, recordType: AUDIT_TYPE, recordId: t.id }, orderBy: [{ occurredAt: "desc" }, { id: "desc" }], take });
}

// ───────────────────────────── Approvals inbox ─────────────────────────────

/** Publication steps waiting on the caller: routed to one of their roles, or overdue and escalated to it. */
export async function listMyTemplateApprovals(ctx: RequestContext, now: Date = new Date()) {
  if (!can(ctx, "template.view")) return [];
  const mayApprove = can(ctx, "template.approve");
  const delegations = mayApprove ? await delegationsInForce(getDb(), ctx, "TEMPLATE_VERSION", now) : [];
  const lentRoles = [...new Set(delegations.flatMap((d) => d.delegatorRoles))];
  const steps = await getDb().approvalStep.findMany({
    where: {
      organizationId: ctx.organizationId,
      status: "PENDING",
      instance: { status: "IN_PROGRESS", subjectType: "TEMPLATE_VERSION" },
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
          templateVersion: { select: { id: true, version: true, template: { select: { templateNumber: true, name: true } } } },
        },
      },
    },
    take: 200,
  });
  return steps.flatMap((st) => {
    const v = st.instance.templateVersion;
    if (!v) return [];
    const authority = mayApprove
      ? stepAuthority(ctx, st, { status: st.instance.status, excludedPartyIds: st.instance.excludedPartyIds, deciderIds: authoritiesUsed(st.instance.decisions) }, delegations)
      : { blocker: "Your role does not include approving templates.", onBehalfOf: null };
    const blocker = authority.blocker;
    const eligible = st.eligibleRoles.some((r) => ctx.roles.includes(r) || lentRoles.includes(r));
    if (eligible && blocker && !st.escalationRoles.some((r) => ctx.roles.includes(r))) return [];
    return [
      {
        stepId: st.id,
        versionId: v.id,
        templateNumber: v.template.templateNumber,
        title: `${v.template.name} v${v.version}`,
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

// ───────────────────────────── For assessments (G15) ─────────────────────────────

export interface PublishedTemplateVersion {
  id: string;
  version: number;
  contentSha256: string;
  template: { id: string; templateNumber: string; name: string; assessmentType: AssessmentType; status: TemplateStatus };
  content: TemplateContent;
}

const PUBLISHED_SELECT = {
  id: true,
  version: true,
  status: true,
  contentSha256: true,
  template: { select: { id: true, templateNumber: true, name: true, assessmentType: true, status: true } },
  publishedRecordVersion: { select: { content: true } },
} as const satisfies Prisma.TemplateVersionSelect;

function publishedView(v: Prisma.TemplateVersionGetPayload<{ select: typeof PUBLISHED_SELECT }>): PublishedTemplateVersion | null {
  const content = v.publishedRecordVersion?.content as unknown as TemplateContent | undefined;
  if (!content || content.format !== TEMPLATE_CONTENT_FORMAT || !v.contentSha256) return null;
  return { id: v.id, version: v.version, contentSha256: v.contentSha256, template: v.template, content };
}

/**
 * The content a published or superseded version was approved as, for the assessment domain. The
 * caller authorizes its own record; this reads only the organization's template content, which
 * every internal role may read.
 */
export async function publishedTemplateVersion(db: Db | Tx, organizationId: string, versionId: string): Promise<PublishedTemplateVersion | null> {
  if (!idSchema.safeParse(versionId).success) return null;
  const v = await db.templateVersion.findFirst({
    where: { id: versionId, organizationId, status: { in: ["PUBLISHED", "SUPERSEDED"] } },
    select: PUBLISHED_SELECT,
  });
  return v ? publishedView(v) : null;
}

/** The published version of every active template, for starting an assessment on one. */
export async function listPublishedTemplateVersions(db: Db | Tx, organizationId: string): Promise<PublishedTemplateVersion[]> {
  const rows = await db.templateVersion.findMany({
    where: { organizationId, status: "PUBLISHED", template: { status: "ACTIVE" } },
    orderBy: [{ template: { name: "asc" } }],
    select: PUBLISHED_SELECT,
  });
  return rows.flatMap((v) => publishedView(v) ?? []);
}

/** The published version of a template, by its number, for a reassessment on the latest version. */
export async function currentPublishedVersionOf(db: Db | Tx, organizationId: string, templateId: string): Promise<PublishedTemplateVersion | null> {
  const v = await db.templateVersion.findFirst({ where: { organizationId, templateId, status: "PUBLISHED", template: { status: "ACTIVE" } }, select: PUBLISHED_SELECT });
  return v ? publishedView(v) : null;
}
