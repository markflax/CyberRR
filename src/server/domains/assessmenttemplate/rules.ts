import type { AssessmentType, FindingSeverity, TemplateStatus, TemplateVersionStatus } from "@/generated/prisma/enums";
import type { FieldIssue } from "@/server/errors";
import { missingRequiredFields, type WorkflowDefinition } from "@/server/platform/workflow/definition";
import {
  TEMPLATE_SCORING_RULE,
  conditionProblems,
  conditionReferences,
  dependencyCycles,
  scoringProblems,
  type ChoiceOption,
  type Condition,
  type LogicQuestion,
  type QuestionTypeValue,
  type ScoringConfig,
} from "@/lib/template-logic";

/**
 * Pure rules of assessment templates (G14, ADR-035): what a version may have changed and when, what
 * it needs before it is submitted for publication, the content a published version is, keys and
 * ordering. No database access. The builder shows the publication issues and the service refuses on
 * the same list.
 */

export const TEMPLATE_CONTENT_FORMAT = "cyberrr-assessment-template";
export const TEMPLATE_CONTENT_FORMAT_VERSION = 1;
export const MAX_SECTIONS = 30;
export const MAX_QUESTIONS = 300;
export const MAX_FINDING_RULES_PER_QUESTION = 10;
export const MAX_CONTROLS_PER_QUESTION = 20;

// ───────────────────────────── Lifecycle ─────────────────────────────

/** The version status changes the service makes, and the database trigger allows. */
export const VERSION_TRANSITIONS: Record<TemplateVersionStatus, readonly TemplateVersionStatus[]> = {
  DRAFT: ["IN_REVIEW"],
  IN_REVIEW: ["DRAFT", "PUBLISHED"],
  PUBLISHED: ["SUPERSEDED"],
  SUPERSEDED: [],
};

export function canTransition(from: TemplateVersionStatus, to: TemplateVersionStatus): boolean {
  return VERSION_TRANSITIONS[from].includes(to);
}

/** Why a version's content may not be changed, or null when it may. Only a draft of an active template is edited. */
export function editRefusal(template: { status: TemplateStatus }, version: { status: TemplateVersionStatus; version: number }): string | null {
  if (template.status === "ARCHIVED") return "This template is archived; clone it to build on it.";
  switch (version.status) {
    case "DRAFT":
      return null;
    case "IN_REVIEW":
      return `Version ${version.version} is in review. Withdraw it to make changes.`;
    case "PUBLISHED":
      return `Version ${version.version} is published and cannot be changed. Start a new version to make changes.`;
    case "SUPERSEDED":
      return `Version ${version.version} has been superseded and cannot be changed.`;
  }
}

/** Why a new draft version cannot be started, or null when it can. */
export function newVersionRefusal(template: { status: TemplateStatus }, versions: readonly { status: TemplateVersionStatus; version: number }[]): string | null {
  if (template.status === "ARCHIVED") return "This template is archived; clone it to build on it.";
  const open = versions.find((v) => v.status === "DRAFT" || v.status === "IN_REVIEW");
  if (open) return `Version ${open.version} is still ${open.status === "DRAFT" ? "a draft" : "in review"}; finish it first.`;
  if (!versions.some((v) => v.status === "PUBLISHED")) return "Publish the first version before starting another.";
  return null;
}

/** Why a template cannot be archived, or null when it can. */
export function archiveRefusal(template: { status: TemplateStatus }, versions: readonly { status: TemplateVersionStatus; version: number }[]): string | null {
  if (template.status === "ARCHIVED") return "This template is already archived.";
  const inReview = versions.find((v) => v.status === "IN_REVIEW");
  if (inReview) return `Version ${inReview.version} is in review. Withdraw it, or let the approval finish, before archiving.`;
  return null;
}

/** Whether the starter label still applies: added from a shipped starter and never published. */
export function showsStarterLabel(template: { starterKey: string | null }, versions: readonly { status: TemplateVersionStatus }[]): boolean {
  return template.starterKey !== null && !versions.some((v) => v.status === "PUBLISHED" || v.status === "SUPERSEDED");
}

// ───────────────────────────── Keys and ordering ─────────────────────────────

/** The next key in a sequence such as Q1, Q2…: one more than the highest number already used. */
export function nextKey(prefix: "S" | "Q" | "F", used: Iterable<string>): string {
  let max = 0;
  const re = new RegExp(`^${prefix}(\\d+)$`);
  for (const k of used) {
    const m = re.exec(k);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefix}${max + 1}`;
}

/**
 * The new order of a list after moving one item up or down by one place, as ids in order, or null
 * when it cannot move that way (already first or last, or not in the list).
 */
export function moved<T extends { id: string; position: number }>(items: readonly T[], targetId: string, direction: "up" | "down"): string[] | null {
  const ordered = [...items].sort((a, b) => a.position - b.position);
  const i = ordered.findIndex((x) => x.id === targetId);
  const j = direction === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= ordered.length) return null;
  const ids = ordered.map((x) => x.id);
  [ids[i], ids[j]] = [ids[j]!, ids[i]!];
  return ids;
}

/** The condition a new follow-up starts with: asked when its question is answered "No", or answered at all. */
export function followUpCondition(parent: { key: string; type: QuestionTypeValue }): Condition {
  return parent.type === "YES_NO" ? { question: parent.key, op: "is", value: false } : { question: parent.key, op: "answered" };
}

// ───────────────────────────── Draft shape and content ─────────────────────────────

export interface DraftFindingRule {
  key: string;
  condition: Condition;
  severity: FindingSeverity;
  title: string;
  recommendation: string | null;
}

export interface DraftQuestion {
  key: string;
  sectionKey: string;
  position: number;
  type: QuestionTypeValue;
  prompt: string;
  helpText: string | null;
  mandatory: boolean;
  weight: number;
  options: ChoiceOption[];
  minValue: number | null;
  maxValue: number | null;
  evidenceDescription: string | null;
  followUpOf: string | null;
  showWhen: Condition | null;
  requireWhen: Condition | null;
  scoring: ScoringConfig | null;
  controls: { code: string; name: string }[];
  findingRules: DraftFindingRule[];
}

export interface DraftSection {
  key: string;
  title: string;
  description: string | null;
  position: number;
}

export interface DraftVersion {
  introduction: string | null;
  sections: DraftSection[];
  questions: DraftQuestion[];
}

export type TemplateContentQuestion = Omit<DraftQuestion, "sectionKey" | "position">;
export interface TemplateContent {
  format: typeof TEMPLATE_CONTENT_FORMAT;
  formatVersion: typeof TEMPLATE_CONTENT_FORMAT_VERSION;
  scoringRule: typeof TEMPLATE_SCORING_RULE;
  template: { templateNumber: string; name: string; assessmentType: AssessmentType };
  version: number;
  introduction: string | null;
  sections: { key: string; title: string; description: string | null; questions: TemplateContentQuestion[] }[];
}

const byPosition = <T extends { position: number; key: string }>(a: T, b: T) => a.position - b.position || a.key.localeCompare(b.key, "en", { numeric: true });

/** Sections and questions in display order: sections by position, questions by position within their section. */
export function orderedDraft(draft: DraftVersion): { section: DraftSection; questions: DraftQuestion[] }[] {
  return [...draft.sections].sort(byPosition).map((section) => ({
    section,
    questions: draft.questions.filter((q) => q.sectionKey === section.key).sort(byPosition),
  }));
}

/**
 * The content of a version as approval binds to it and publication keeps it. Ordered as it is
 * shown; controls by code and finding rules by key, so equal content has an equal hash.
 */
export function templateContent(template: TemplateContent["template"], version: number, draft: DraftVersion): TemplateContent {
  return {
    format: TEMPLATE_CONTENT_FORMAT,
    formatVersion: TEMPLATE_CONTENT_FORMAT_VERSION,
    scoringRule: TEMPLATE_SCORING_RULE,
    template: { templateNumber: template.templateNumber, name: template.name, assessmentType: template.assessmentType },
    version,
    introduction: draft.introduction,
    sections: orderedDraft(draft).map(({ section, questions }) => ({
      key: section.key,
      title: section.title,
      description: section.description,
      questions: questions.map(({ sectionKey: _s, position: _p, ...q }) => ({
        ...q,
        controls: [...q.controls].sort((a, b) => a.code.localeCompare(b.code, "en", { numeric: true })),
        findingRules: [...q.findingRules].sort((a, b) => a.key.localeCompare(b.key, "en", { numeric: true })),
      })),
    })),
  };
}

/** The questions in display order as the evaluator takes them. */
export function logicQuestions(draft: Pick<DraftVersion, "sections" | "questions">): LogicQuestion[] {
  return orderedDraft({ introduction: null, ...draft }).flatMap(({ questions }) =>
    questions.map((q) => ({
      key: q.key,
      type: q.type,
      prompt: q.prompt,
      mandatory: q.mandatory,
      weight: q.weight,
      options: q.options,
      min: q.minValue,
      max: q.maxValue,
      showWhen: q.showWhen,
      requireWhen: q.requireWhen,
      scoring: q.scoring,
      followUpOf: q.followUpOf,
    })),
  );
}

/** The evaluator's questions from published content. */
export function contentLogicQuestions(content: Pick<TemplateContent, "sections">): LogicQuestion[] {
  return content.sections.flatMap((s) =>
    s.questions.map((q) => ({
      key: q.key,
      type: q.type,
      prompt: q.prompt,
      mandatory: q.mandatory,
      weight: q.weight,
      options: q.options,
      min: q.minValue,
      max: q.maxValue,
      showWhen: q.showWhen,
      requireWhen: q.requireWhen,
      scoring: q.scoring,
      followUpOf: q.followUpOf,
    })),
  );
}

// ───────────────────────────── Publication ─────────────────────────────

const CHOICE_TYPES: readonly QuestionTypeValue[] = ["SINGLE_CHOICE", "MULTIPLE_CHOICE"];
const RANGE_TYPES: readonly QuestionTypeValue[] = ["NUMERIC", "PERCENTAGE"];

/** Problems with one question, as sentences naming its key. */
export function questionIssues(q: DraftQuestion, byKey: ReadonlyMap<string, DraftQuestion>): string[] {
  const out: string[] = [];
  const shapes = new Map([...byKey].map(([k, v]) => [k, { key: v.key, type: v.type, options: v.options }]));
  if (CHOICE_TYPES.includes(q.type)) {
    if (q.options.length < 2) out.push(`${q.key}: give at least two options.`);
    if (new Set(q.options.map((o) => o.value)).size !== q.options.length) out.push(`${q.key}: each option needs a different value.`);
  } else if (q.options.length > 0) out.push(`${q.key}: only choice questions have options.`);
  if (RANGE_TYPES.includes(q.type)) {
    if (q.minValue !== null && q.maxValue !== null && q.minValue > q.maxValue) out.push(`${q.key}: the minimum is above the maximum.`);
    if (q.type === "PERCENTAGE" && ((q.minValue !== null && q.minValue < 0) || (q.maxValue !== null && q.maxValue > 100))) out.push(`${q.key}: a percentage is from 0 to 100.`);
  } else if (q.minValue !== null || q.maxValue !== null) out.push(`${q.key}: only number and percentage questions have a range.`);
  if (q.type === "EVIDENCE_REQUIREMENT" && !(q.evidenceDescription ?? "").trim()) out.push(`${q.key}: describe the evidence expected.`);
  if (q.followUpOf !== null) {
    const parent = byKey.get(q.followUpOf);
    if (!parent) out.push(`${q.key}: follows up a question that is not in this version.`);
    else {
      if (parent.sectionKey !== q.sectionKey || parent.position >= q.position) out.push(`${q.key}: a follow-up comes after ${parent.key} in the same section.`);
      if (!q.showWhen || !conditionReferences(q.showWhen).has(parent.key)) out.push(`${q.key}: a follow-up is asked on a condition on ${parent.key}.`);
    }
  }
  for (const [label, cond] of [["asked when", q.showWhen], ["required when", q.requireWhen]] as const) {
    if (!cond) continue;
    if (conditionReferences(cond).has(q.key)) out.push(`${q.key}: its "${label}" condition refers to itself.`);
    for (const p of conditionProblems(cond, shapes)) out.push(`${q.key}: its "${label}" condition ${p}.`);
  }
  if (q.scoring) out.push(...scoringProblems(q, q.scoring).map((p) => `${p}.`));
  if (q.findingRules.length > MAX_FINDING_RULES_PER_QUESTION) out.push(`${q.key}: use at most ${MAX_FINDING_RULES_PER_QUESTION} finding rules.`);
  for (const f of q.findingRules) for (const p of conditionProblems(f.condition, shapes)) out.push(`${q.key}: finding rule ${f.key} ${p}.`);
  if (q.controls.length > MAX_CONTROLS_PER_QUESTION) out.push(`${q.key}: map at most ${MAX_CONTROLS_PER_QUESTION} controls.`);
  return out;
}

export interface PublicationSource {
  draft: DraftVersion;
  changeSummary: string | null;
  /** The published version whose content equals this draft's, if any. */
  unchangedSinceVersion: number | null;
}

/**
 * What a draft needs before it is submitted for publication: the fields the workflow definition
 * requires, at least one section and question, no empty section, valid options, ranges, conditions,
 * follow-ups, scoring and finding rules, no cycle among conditions, and a change since the last
 * published version.
 */
export function publicationIssues(definition: WorkflowDefinition, s: PublicationSource): FieldIssue[] {
  const issues: FieldIssue[] = missingRequiredFields(definition, "SUBMIT", {
    changeSummary: (s.changeSummary ?? "").trim().length >= 10,
    introduction: (s.draft.introduction ?? "").trim().length >= 10,
  }).map((f) => ({
    path: f,
    message: f === "changeSummary" ? "Summarise what this version changes (at least 10 characters) before submitting." : "Write the introduction (at least 10 characters) before submitting.",
  }));
  const { draft } = s;
  if (draft.sections.length === 0) issues.push({ path: "sections", message: "Add at least one section." });
  if (draft.sections.length > MAX_SECTIONS) issues.push({ path: "sections", message: `Use at most ${MAX_SECTIONS} sections.` });
  if (draft.questions.length > MAX_QUESTIONS) issues.push({ path: "questions", message: `Use at most ${MAX_QUESTIONS} questions.` });
  for (const { section, questions } of orderedDraft(draft)) {
    if (questions.length === 0) issues.push({ path: `sections.${section.key}`, message: `Section "${section.title}" has no questions.` });
  }
  const byKey = new Map(draft.questions.map((q) => [q.key, q]));
  for (const q of draft.questions) for (const message of questionIssues(q, byKey)) issues.push({ path: `questions.${q.key}`, message });
  for (const cycle of dependencyCycles(logicQuestions(draft))) {
    issues.push({ path: "questions", message: `Conditions depend on each other in a cycle: ${cycle.join(" → ")}.` });
  }
  if (s.unchangedSinceVersion !== null) issues.push({ path: "content", message: `Nothing has changed since version ${s.unchangedSinceVersion} was published.` });
  return issues;
}