import { contentSha256 } from "@/server/canonical";
import { toCsv } from "@/server/csv";
import type { FieldIssue } from "@/server/errors";
import { missingRequiredFields, type WorkflowDefinition } from "@/server/platform/workflow/definition";

/**
 * Pure rules for assessment templates (G14, ADR-035): condition evaluation with cycle detection, scoring,
 * canonical published content, submission issues and CSV export. No database access. The builder preview
 * and the server call the same functions.
 */

export const TEMPLATE_CONTENT_FORMAT = "cyberrr-assessment-template";
export const TEMPLATE_CONTENT_FORMAT_VERSION = 1;
export const MIN_DESCRIPTION = 10;

export type TemplateCondition =
  | { op: "and"; conditions: readonly TemplateCondition[] }
  | { op: "or"; conditions: readonly TemplateCondition[] }
  | { op: "not"; condition: TemplateCondition }
  | { op: "answered"; questionKey: string }
  | { op: "eq"; questionKey: string; value: string | boolean | number }
  | { op: "neq"; questionKey: string; value: string | boolean | number }
  | { op: "contains"; questionKey: string; value: string }
  | { op: "gte"; questionKey: string; value: number }
  | { op: "lte"; questionKey: string; value: number };

export interface TemplateConditionQuestion {
  questionKey: string;
}

export interface TemplateQuestionRef {
  questionKey: string;
  prompt: string;
  questionType: string;
  isMandatory: boolean;
  weight: number | null;
  config: unknown;
}

export interface TemplateSectionContent {
  title: string;
  description: string;
  sortOrder: number;
  questions: readonly TemplateQuestionRef[];
}

export interface TemplateContent {
  format: typeof TEMPLATE_CONTENT_FORMAT;
  formatVersion: typeof TEMPLATE_CONTENT_FORMAT_VERSION;
  templateNumber: string;
  name: string;
  description: string;
  assessmentType: string;
  isStarter: boolean;
  sections: readonly TemplateSectionContent[];
  scoringRules: readonly { name: string; condition: TemplateCondition; scoreDelta: number }[];
  findingRules: readonly { name: string; condition: TemplateCondition; findingTitle: string; findingText: string }[];
  controlMappings: readonly { questionKey: string; controlCode: string; rationale: string }[];
}

export interface TemplateSubmissionSource {
  description: string;
  sections: readonly { title: string; questions: readonly { questionKey: string; prompt: string; isMandatory: boolean }[] }[];
  /** The published version whose content matches the working copy, if any. */
  unchangedSinceVersion: number | null;
}

const filled = (v: string | null | undefined, min = 1) => (v ?? "").trim().length >= min;

/** Collect every question key referenced by a condition. */
export function conditionQuestionKeys(c: TemplateCondition): string[] {
  switch (c.op) {
    case "and":
    case "or":
      return c.conditions.flatMap(conditionQuestionKeys);
    case "not":
      return conditionQuestionKeys(c.condition);
    default:
      return [c.questionKey];
  }
}

/** Evaluate a condition against preview or runtime answers (questionKey → value). */
export function evaluateCondition(condition: TemplateCondition, answers: Readonly<Record<string, unknown>>): boolean {
  switch (condition.op) {
    case "and":
      return condition.conditions.every((c) => evaluateCondition(c, answers));
    case "or":
      return condition.conditions.some((c) => evaluateCondition(c, answers));
    case "not":
      return !evaluateCondition(condition.condition, answers);
    case "answered": {
      const v = answers[condition.questionKey];
      return v !== undefined && v !== null && v !== "";
    }
    case "eq":
      return answers[condition.questionKey] === condition.value;
    case "neq":
      return answers[condition.questionKey] !== condition.value;
    case "contains": {
      const v = answers[condition.questionKey];
      if (typeof v !== "string") return false;
      return v.toLowerCase().includes(String(condition.value).toLowerCase());
    }
    case "gte": {
      const v = answers[condition.questionKey];
      return typeof v === "number" && v >= condition.value;
    }
    case "lte": {
      const v = answers[condition.questionKey];
      return typeof v === "number" && v <= condition.value;
    }
    default:
      return false;
  }
}

export interface VisibilityRule {
  targetQuestionKey: string;
  condition: TemplateCondition;
}

/** Build directed edges: dependency question → dependent question (visibility). */
export function visibilityDependencyEdges(rules: readonly VisibilityRule[]): [string, string][] {
  const edges: [string, string][] = [];
  for (const r of rules) {
    for (const key of conditionQuestionKeys(r.condition)) {
      if (key !== r.targetQuestionKey) edges.push([key, r.targetQuestionKey]);
    }
  }
  return edges;
}

/** True when adding the edges would close a cycle (DFS from each new edge's head). */
export function wouldCreateConditionCycle(existing: readonly [string, string][], from: string, to: string, knownKeys: ReadonlySet<string>): boolean {
  if (!knownKeys.has(from) || !knownKeys.has(to)) return false;
  const graph = new Map<string, Set<string>>();
  for (const [a, b] of [...existing, [from, to] as [string, string]]) {
    if (!graph.has(a)) graph.set(a, new Set());
    graph.get(a)!.add(b);
  }
  const visit = (start: string, target: string, seen: Set<string>): boolean => {
    if (start === target) return true;
    seen.add(start);
    for (const next of graph.get(start) ?? []) {
      if (!seen.has(next) && visit(next, target, seen)) return true;
    }
    return false;
  };
  return visit(to, from, new Set());
}

/** Detect any cycle in visibility dependencies. Returns a path when one exists. */
export function findVisibilityCycle(rules: readonly VisibilityRule[], questionKeys: readonly string[]): string[] | null {
  const edges = visibilityDependencyEdges(rules);
  const known = new Set(questionKeys);
  for (let i = 0; i < edges.length; i++) {
    const [from, to] = edges[i]!;
    const rest = edges.filter((_, j) => j !== i);
    if (wouldCreateConditionCycle(rest, from, to, known)) return [from, to];
  }
  const graph = new Map<string, string[]>();
  for (const [a, b] of edges) {
    if (!graph.has(a)) graph.set(a, []);
    graph.get(a)!.push(b);
  }
  const state = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  const cycleFrom = new Map<string, string>();
  const dfs = (node: string): string[] | null => {
    state.set(node, 1);
    stack.push(node);
    for (const next of graph.get(node) ?? []) {
      if (state.get(next) === 1) {
        const idx = stack.indexOf(next);
        return idx >= 0 ? [...stack.slice(idx), next] : [next, node];
      }
      if (state.get(next) !== 2) {
        cycleFrom.set(next, node);
        const found = dfs(next);
        if (found) return found;
      }
    }
    stack.pop();
    state.set(node, 2);
    return null;
  };
  for (const key of questionKeys) {
    if (state.get(key) !== 2) {
      const c = dfs(key);
      if (c) return c;
    }
  }
  return null;
}

/**
 * Questions visible in preview or at runtime: every section question whose visibility rules all pass
 * (no rule targeting it, or at least one VISIBLE rule matches). Follow-up questions are included when
 * their rule matches.
 */
export function visibleQuestionKeys(input: {
  questionKeys: readonly string[];
  visibilityRules: readonly VisibilityRule[];
  followUpRules: readonly { followUpQuestionKey: string; condition: TemplateCondition }[];
  answers: Readonly<Record<string, unknown>>;
}): Set<string> {
  const visible = new Set(input.questionKeys);
  const targeted = new Set(input.visibilityRules.map((r) => r.targetQuestionKey));
  for (const key of input.questionKeys) {
    if (!targeted.has(key)) continue;
    const rules = input.visibilityRules.filter((r) => r.targetQuestionKey === key);
    if (!rules.some((r) => evaluateCondition(r.condition, input.answers))) visible.delete(key);
  }
  for (const r of input.followUpRules) {
    if (evaluateCondition(r.condition, input.answers)) visible.add(r.followUpQuestionKey);
  }
  return visible;
}

export function evaluateScoringRules(
  rules: readonly { condition: TemplateCondition; scoreDelta: number }[],
  answers: Readonly<Record<string, unknown>>,
): number {
  return rules.reduce((sum, r) => (evaluateCondition(r.condition, answers) ? sum + r.scoreDelta : sum), 0);
}

export interface MatchedFindingRule {
  name: string;
  findingTitle: string;
  findingText: string;
  questionKey: string | null;
  citedAnswer: unknown;
}

/** Finding rules that match runtime answers. Skips rules whose conditions reference hidden questions. */
export function evaluateFindingRules(
  rules: readonly { name: string; condition: TemplateCondition; findingTitle: string; findingText: string }[],
  input: {
    answers: Readonly<Record<string, unknown>>;
    visibleQuestionKeys: ReadonlySet<string>;
  },
): MatchedFindingRule[] {
  const matched: MatchedFindingRule[] = [];
  for (const rule of rules) {
    const keys = conditionQuestionKeys(rule.condition);
    if (keys.some((k) => !input.visibleQuestionKeys.has(k))) continue;
    if (!evaluateCondition(rule.condition, input.answers)) continue;
    const questionKey = keys.find((k) => input.visibleQuestionKeys.has(k)) ?? keys[0] ?? null;
    const citedAnswer = questionKey != null ? input.answers[questionKey] : undefined;
    matched.push({
      name: rule.name,
      findingTitle: rule.findingTitle,
      findingText: rule.findingText,
      questionKey,
      citedAnswer,
    });
  }
  return matched;
}

export function templateSubmissionIssues(definition: WorkflowDefinition, s: TemplateSubmissionSource): FieldIssue[] {
  const issues: FieldIssue[] = missingRequiredFields(definition, "SUBMIT", {
    description: filled(s.description, MIN_DESCRIPTION),
  }).map((f) => ({ path: f, message: "Describe the template before submitting (at least 10 characters)." }));
  if (s.sections.length === 0) issues.push({ path: "sections", message: "The template has no sections." });
  let questions = 0;
  for (const sec of s.sections) {
    if (!filled(sec.title, 2)) issues.push({ path: "sections", message: "Every section needs a title." });
    for (const q of sec.questions) {
      questions += 1;
      if (!filled(q.prompt, 3)) issues.push({ path: `questions.${q.questionKey}`, message: `${q.questionKey}: enter the question text.` });
    }
  }
  if (questions === 0) issues.push({ path: "questions", message: "The template has no questions." });
  if (s.unchangedSinceVersion !== null) issues.push({ path: "content", message: `Nothing has changed since version ${s.unchangedSinceVersion} was published.` });
  return issues;
}

export function buildTemplateContent(input: Omit<TemplateContent, "format" | "formatVersion">): TemplateContent {
  return { format: TEMPLATE_CONTENT_FORMAT, formatVersion: TEMPLATE_CONTENT_FORMAT_VERSION, ...input };
}

export function parseTemplateContent(raw: unknown): TemplateContent {
  const c = raw as TemplateContent;
  if (c?.format !== TEMPLATE_CONTENT_FORMAT || c.formatVersion !== TEMPLATE_CONTENT_FORMAT_VERSION) {
    throw new Error("Unrecognized assessment template content.");
  }
  return c;
}

export function templateContentSha256(content: TemplateContent): string {
  return contentSha256(content);
}

/** Published content cannot be changed; compare hashes only. */
export function contentMatchesPublication(workingSha: string, publicationSha: string): boolean {
  return workingSha === publicationSha;
}

export const TEMPLATE_CSV_HEADER = [
  "templateNumber",
  "name",
  "assessmentType",
  "version",
  "section",
  "questionKey",
  "prompt",
  "questionType",
  "mandatory",
  "weight",
] as const;

export function templateCsv(content: TemplateContent, version: number): string {
  const rows: string[][] = [];
  for (const sec of content.sections) {
    for (const q of sec.questions) {
      rows.push([
        content.templateNumber,
        content.name,
        content.assessmentType,
        String(version),
        sec.title,
        q.questionKey,
        q.prompt,
        q.questionType,
        q.isMandatory ? "yes" : "no",
        q.weight == null ? "" : String(q.weight),
      ]);
    }
  }
  return toCsv(TEMPLATE_CSV_HEADER as unknown as string[], rows);
}