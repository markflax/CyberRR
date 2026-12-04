/**
 * Assessment template logic (G14, ADR-035): question conditions, dependencies, required questions
 * and scoring. Pure and free of server imports, so the builder preview runs exactly the function
 * the server runs when it checks a template before publication (and, from G15, when it accepts
 * answers).
 *
 * Rules a reader would ask about:
 * - A hidden question's answer does not count: conditions that refer to it see no answer.
 * - A comparison (is, includes, greater than, before…) on an unanswered question is false; only
 *   "not answered" is true for it. A follow-up therefore stays hidden until its question is answered.
 * - The score is the weighted average of the scores of the visible, answered, scored questions. With
 *   no such question the score is null ("not scored"), never zero.
 */

export const QUESTION_TYPES = [
  "YES_NO",
  "SINGLE_CHOICE",
  "MULTIPLE_CHOICE",
  "FREE_TEXT",
  "NUMERIC",
  "PERCENTAGE",
  "DATE",
  "FILE_ATTACHMENT",
  "EVIDENCE_REQUIREMENT",
] as const;
export type QuestionTypeValue = (typeof QUESTION_TYPES)[number];

export const OPERATORS = ["answered", "notAnswered", "is", "isNot", "includes", "excludes", "gt", "gte", "lt", "lte", "before", "after"] as const;
export type Operator = (typeof OPERATORS)[number];

/** Which operators each question type supports, in the order the builder offers them. */
export const OPERATORS_BY_TYPE: Record<QuestionTypeValue, readonly Operator[]> = {
  YES_NO: ["is", "isNot", "answered", "notAnswered"],
  SINGLE_CHOICE: ["is", "isNot", "answered", "notAnswered"],
  MULTIPLE_CHOICE: ["includes", "excludes", "answered", "notAnswered"],
  FREE_TEXT: ["answered", "notAnswered"],
  NUMERIC: ["is", "isNot", "gt", "gte", "lt", "lte", "answered", "notAnswered"],
  PERCENTAGE: ["is", "isNot", "gt", "gte", "lt", "lte", "answered", "notAnswered"],
  DATE: ["before", "after", "answered", "notAnswered"],
  FILE_ATTACHMENT: ["answered", "notAnswered"],
  EVIDENCE_REQUIREMENT: ["answered", "notAnswered"],
};

export const OPERATOR_LABEL: Record<Operator, string> = {
  answered: "is answered",
  notAnswered: "is not answered",
  is: "is",
  isNot: "is not",
  includes: "includes",
  excludes: "does not include",
  gt: "is greater than",
  gte: "is at least",
  lt: "is less than",
  lte: "is at most",
  before: "is before",
  after: "is after",
};

export type ClauseValue = string | number | boolean;
export interface Clause {
  question: string;
  op: Operator;
  value?: ClauseValue;
}
export type Condition = { all: Condition[] } | { any: Condition[] } | { not: Condition } | Clause;

export const MAX_CONDITION_DEPTH = 4;
export const MAX_CONDITION_CLAUSES = 20;

/** An answer as it is held: yes/no a boolean, choices option values, numbers, dates as YYYY-MM-DD, attachments as references. */
export type AnswerValue = boolean | number | string | string[];
export type Answers = Readonly<Record<string, AnswerValue | null | undefined>>;

export interface ChoiceOption {
  value: string;
  label: string;
}

/** How an answer scores, from 0 to 100 before the question's weight is applied. */
export type ScoringConfig =
  | { kind: "yesNo"; yes: number; no: number }
  | { kind: "choice"; scores: Record<string, number> }
  | { kind: "bands"; bands: { min: number; max: number; score: number }[] };

/** The score rule this module implements. Stored with every published version so a score names the rule it used. */
export const TEMPLATE_SCORING_RULE = "weighted-average-v1";

export interface LogicQuestion {
  key: string;
  type: QuestionTypeValue;
  prompt: string;
  mandatory: boolean;
  weight: number;
  options: readonly ChoiceOption[];
  min: number | null;
  max: number | null;
  showWhen: Condition | null;
  requireWhen: Condition | null;
  scoring: ScoringConfig | null;
  followUpOf: string | null;
}

const isClause = (c: Condition): c is Clause => "question" in c;

// ───────────────────────────── Answers ─────────────────────────────

export function isAnswered(value: AnswerValue | null | undefined): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "number") return Number.isFinite(value);
  return true;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const validDay = (s: string) => ISO_DAY.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);

/** Why an answer cannot be accepted for a question, or null when it can (or is empty). */
export function answerProblem(q: Pick<LogicQuestion, "type" | "options" | "min" | "max">, value: AnswerValue | null | undefined): string | null {
  if (!isAnswered(value)) return null;
  const optionValues = new Set(q.options.map((o) => o.value));
  switch (q.type) {
    case "YES_NO":
      return typeof value === "boolean" ? null : "Answer yes or no.";
    case "SINGLE_CHOICE":
      return typeof value === "string" && optionValues.has(value) ? null : "Choose one of the options.";
    case "MULTIPLE_CHOICE":
      return Array.isArray(value) && value.every((v) => optionValues.has(v)) && new Set(value).size === value.length ? null : "Choose from the options.";
    case "FREE_TEXT":
      return typeof value === "string" && value.length <= 10_000 ? null : "Write at most 10,000 characters.";
    case "NUMERIC":
    case "PERCENTAGE": {
      if (typeof value !== "number" || !Number.isFinite(value)) return "Enter a number.";
      const min = q.type === "PERCENTAGE" ? Math.max(0, q.min ?? 0) : q.min;
      const max = q.type === "PERCENTAGE" ? Math.min(100, q.max ?? 100) : q.max;
      if (min !== null && value < min) return `Enter at least ${min}.`;
      if (max !== null && value > max) return `Enter at most ${max}.`;
      return null;
    }
    case "DATE":
      return typeof value === "string" && validDay(value) ? null : "Enter a date.";
    case "FILE_ATTACHMENT":
    case "EVIDENCE_REQUIREMENT":
      return Array.isArray(value) && value.every((v) => typeof v === "string" && v.length > 0 && v.length <= 300) ? null : "Attach a file or name the evidence.";
  }
}

// ───────────────────────────── Conditions ─────────────────────────────

export function conditionReferences(cond: Condition): Set<string> {
  const out = new Set<string>();
  const walk = (c: Condition) => {
    if (isClause(c)) out.add(c.question);
    else if ("all" in c) c.all.forEach(walk);
    else if ("any" in c) c.any.forEach(walk);
    else walk(c.not);
  };
  walk(cond);
  return out;
}

function clauseCount(cond: Condition): number {
  if (isClause(cond)) return 1;
  if ("all" in cond) return cond.all.reduce((n, c) => n + clauseCount(c), 0);
  if ("any" in cond) return cond.any.reduce((n, c) => n + clauseCount(c), 0);
  return clauseCount(cond.not);
}

type QuestionShape = Pick<LogicQuestion, "key" | "type" | "options">;

function clauseProblems(c: Clause, questions: ReadonlyMap<string, QuestionShape>): string[] {
  const q = questions.get(c.question);
  if (!q) return [`refers to ${c.question}, which is not a question of this version`];
  if (!OPERATORS_BY_TYPE[q.type].includes(c.op)) return [`"${OPERATOR_LABEL[c.op]}" cannot be used with ${q.key}`];
  if (c.op === "answered" || c.op === "notAnswered") return c.value === undefined ? [] : [`"${OPERATOR_LABEL[c.op]}" on ${q.key} takes no value`];
  switch (q.type) {
    case "YES_NO":
      return typeof c.value === "boolean" ? [] : [`the condition on ${q.key} needs yes or no`];
    case "SINGLE_CHOICE":
    case "MULTIPLE_CHOICE":
      return typeof c.value === "string" && q.options.some((o) => o.value === c.value) ? [] : [`the condition on ${q.key} names an option it does not have`];
    case "NUMERIC":
    case "PERCENTAGE":
      return typeof c.value === "number" && Number.isFinite(c.value) ? [] : [`the condition on ${q.key} needs a number`];
    case "DATE":
      return typeof c.value === "string" && validDay(c.value) ? [] : [`the condition on ${q.key} needs a date`];
    default:
      return [`"${OPERATOR_LABEL[c.op]}" cannot be used with ${q.key}`];
  }
}

/** What is wrong with a condition, as fragments of a sentence ("refers to Q9, which …"). Empty means valid. */
export function conditionProblems(cond: Condition, questions: ReadonlyMap<string, QuestionShape>): string[] {
  const problems: string[] = [];
  if (clauseCount(cond) > MAX_CONDITION_CLAUSES) problems.push(`has more than ${MAX_CONDITION_CLAUSES} clauses`);
  const walk = (c: Condition, depth: number) => {
    if (depth > MAX_CONDITION_DEPTH) {
      problems.push(`is nested more than ${MAX_CONDITION_DEPTH} levels deep`);
      return;
    }
    if (isClause(c)) problems.push(...clauseProblems(c, questions));
    else if ("all" in c || "any" in c) {
      const list = "all" in c ? c.all : c.any;
      if (list.length === 0) problems.push("has an empty group");
      list.forEach((x) => walk(x, depth + 1));
    } else walk(c.not, depth + 1);
  };
  walk(cond, 1);
  return [...new Set(problems)];
}

function clauseHolds(c: Clause, type: QuestionTypeValue | undefined, value: AnswerValue | null): boolean {
  const answered = isAnswered(value);
  if (c.op === "notAnswered") return !answered;
  if (!answered || value === null || type === undefined) return false;
  switch (c.op) {
    case "answered":
      return true;
    case "is":
    case "isNot": {
      const same = type === "NUMERIC" || type === "PERCENTAGE" ? Number(value) === c.value : value === c.value;
      return c.op === "is" ? same : !same;
    }
    case "includes":
    case "excludes": {
      const has = Array.isArray(value) && typeof c.value === "string" && value.includes(c.value);
      return c.op === "includes" ? has : !has;
    }
    case "gt":
    case "gte":
    case "lt":
    case "lte": {
      if (typeof value !== "number" || typeof c.value !== "number") return false;
      return c.op === "gt" ? value > c.value : c.op === "gte" ? value >= c.value : c.op === "lt" ? value < c.value : value <= c.value;
    }
    case "before":
    case "after":
      if (typeof value !== "string" || typeof c.value !== "string") return false;
      return c.op === "before" ? value < c.value : value > c.value;
  }
}

/** Whether a condition holds for the given answers. Questions it refers to that are unknown count as unanswered. */
export function conditionHolds(cond: Condition, typeOf: (key: string) => QuestionTypeValue | undefined, answerOf: (key: string) => AnswerValue | null): boolean {
  if (isClause(cond)) return clauseHolds(cond, typeOf(cond.question), answerOf(cond.question));
  if ("all" in cond) return cond.all.every((c) => conditionHolds(c, typeOf, answerOf));
  if ("any" in cond) return cond.any.some((c) => conditionHolds(c, typeOf, answerOf));
  return !conditionHolds(cond.not, typeOf, answerOf);
}

/** A condition in words, for the builder, the version page and the preview. */
export function describeCondition(cond: Condition, labelOf: (key: string) => string = (k) => k, optionLabel: (key: string, value: string) => string = (_, v) => v): string {
  if (isClause(cond)) {
    const subject = labelOf(cond.question);
    if (cond.value === undefined) return `${subject} ${OPERATOR_LABEL[cond.op]}`;
    const v = typeof cond.value === "boolean" ? (cond.value ? "Yes" : "No") : typeof cond.value === "string" ? `"${optionLabel(cond.question, cond.value)}"` : String(cond.value);
    return `${subject} ${OPERATOR_LABEL[cond.op]} ${v}`;
  }
  if ("all" in cond) return cond.all.length === 1 ? describeCondition(cond.all[0]!, labelOf, optionLabel) : `all of (${cond.all.map((c) => describeCondition(c, labelOf, optionLabel)).join("; ")})`;
  if ("any" in cond) return cond.any.length === 1 ? describeCondition(cond.any[0]!, labelOf, optionLabel) : `any of (${cond.any.map((c) => describeCondition(c, labelOf, optionLabel)).join("; ")})`;
  return `not (${describeCondition(cond.not, labelOf, optionLabel)})`;
}

// ───────────────────────────── Dependencies ─────────────────────────────

type DependencyShape = Pick<LogicQuestion, "key" | "showWhen" | "requireWhen">;

function dependencies(q: DependencyShape): string[] {
  const refs = new Set<string>();
  for (const c of [q.showWhen, q.requireWhen]) if (c) for (const r of conditionReferences(c)) refs.add(r);
  return [...refs];
}

/**
 * Every cycle among the questions' conditions, each as the keys around it starting from its
 * smallest key (["Q2", "Q5", "Q2"] means Q2 depends on Q5, which depends on Q2). Empty means the
 * questions can be evaluated in order.
 */
export function dependencyCycles(questions: readonly DependencyShape[]): string[][] {
  const byKey = new Map(questions.map((q) => [q.key, q]));
  const state = new Map<string, "visiting" | "done">();
  const stack: string[] = [];
  const found = new Map<string, string[]>();
  const visit = (key: string) => {
    state.set(key, "visiting");
    stack.push(key);
    const q = byKey.get(key);
    for (const dep of q ? dependencies(q) : []) {
      if (!byKey.has(dep)) continue;
      const s = state.get(dep);
      if (s === "visiting") {
        const loop = stack.slice(stack.indexOf(dep));
        const start = loop.indexOf([...loop].sort()[0]!);
        const rotated = [...loop.slice(start), ...loop.slice(0, start)];
        found.set(rotated.join(">"), [...rotated, rotated[0]!]);
      } else if (s === undefined) visit(dep);
    }
    stack.pop();
    state.set(key, "done");
  };
  for (const q of questions) if (!state.has(q.key)) visit(q.key);
  return [...found.values()];
}

/** The questions in an order where every question comes after those its conditions refer to, or null when there is a cycle. */
export function dependencyOrder<T extends DependencyShape>(questions: readonly T[]): T[] | null {
  if (dependencyCycles(questions).length > 0) return null;
  const byKey = new Map(questions.map((q) => [q.key, q]));
  const done = new Set<string>();
  const out: T[] = [];
  const visit = (q: T) => {
    if (done.has(q.key)) return;
    done.add(q.key);
    for (const dep of dependencies(q)) {
      const d = byKey.get(dep);
      if (d) visit(d);
    }
    out.push(q);
  };
  questions.forEach(visit);
  return out;
}

// ───────────────────────────── Scoring ─────────────────────────────

/** What is wrong with a question's scoring rule. Empty means valid. */
export function scoringProblems(q: Pick<LogicQuestion, "key" | "type" | "options">, s: ScoringConfig): string[] {
  const inRange = (n: number) => Number.isFinite(n) && n >= 0 && n <= 100;
  switch (s.kind) {
    case "yesNo":
      if (q.type !== "YES_NO") return [`${q.key}: yes/no scoring is only for yes/no questions`];
      return inRange(s.yes) && inRange(s.no) ? [] : [`${q.key}: scores are from 0 to 100`];
    case "choice": {
      if (q.type !== "SINGLE_CHOICE" && q.type !== "MULTIPLE_CHOICE") return [`${q.key}: option scoring is only for choice questions`];
      const values = new Set(q.options.map((o) => o.value));
      const problems: string[] = [];
      if (Object.keys(s.scores).some((v) => !values.has(v))) problems.push(`${q.key}: a score names an option the question does not have`);
      if (Object.values(s.scores).some((n) => !inRange(n))) problems.push(`${q.key}: scores are from 0 to 100`);
      if (Object.keys(s.scores).length === 0) problems.push(`${q.key}: score at least one option`);
      return problems;
    }
    case "bands": {
      if (q.type !== "NUMERIC" && q.type !== "PERCENTAGE") return [`${q.key}: band scoring is only for numeric and percentage questions`];
      if (s.bands.length === 0 || s.bands.length > 20) return [`${q.key}: give from 1 to 20 bands`];
      const problems: string[] = [];
      if (s.bands.some((b) => !Number.isFinite(b.min) || !Number.isFinite(b.max) || b.min > b.max)) problems.push(`${q.key}: each band's lower bound must not exceed its upper bound`);
      if (s.bands.some((b) => !inRange(b.score))) problems.push(`${q.key}: scores are from 0 to 100`);
      const sorted = [...s.bands].sort((a, b) => a.min - b.min);
      if (sorted.some((b, i) => i > 0 && b.min <= sorted[i - 1]!.max)) problems.push(`${q.key}: bands must not overlap`);
      return problems;
    }
  }
}

/** The score of one answer from 0 to 100, or null when the answer has no score. */
export function answerScore(q: Pick<LogicQuestion, "type" | "scoring">, value: AnswerValue | null | undefined): number | null {
  const s = q.scoring;
  if (!s || !isAnswered(value) || value === null || value === undefined) return null;
  if (s.kind === "yesNo") return typeof value === "boolean" ? (value ? s.yes : s.no) : null;
  if (s.kind === "choice") {
    if (typeof value === "string") return s.scores[value] ?? null;
    if (Array.isArray(value)) {
      const scored = value.flatMap((v) => (s.scores[v] === undefined ? [] : [s.scores[v]!]));
      return scored.length ? Math.min(100, scored.reduce((a, b) => a + b, 0)) : null;
    }
    return null;
  }
  if (typeof value !== "number") return null;
  return s.bands.find((b) => value >= b.min && value <= b.max)?.score ?? null;
}

// ───────────────────────────── Evaluation ─────────────────────────────

export interface QuestionState {
  key: string;
  visible: boolean;
  required: boolean;
  answered: boolean;
  missing: boolean;
  score: number | null;
}

export interface ScoreExplanation {
  rule: typeof TEMPLATE_SCORING_RULE;
  /** Weighted average from 0 to 100, one decimal; null when nothing scored was answered. */
  value: number | null;
  contributions: { key: string; prompt: string; weight: number; score: number }[];
  /** Visible scored questions without an answer (or with an answer that has no score). */
  notScored: string[];
}

export interface Evaluation {
  questions: QuestionState[];
  missing: string[];
  score: ScoreExplanation;
}

/**
 * Evaluates a template's questions for a set of answers: which questions are asked, which are
 * required, which required ones are missing, and the score with its inputs. Throws when the
 * conditions have a cycle; publication refuses such a template, so it never reaches here from
 * a published version.
 */
export function evaluateTemplate(questions: readonly LogicQuestion[], answers: Answers): Evaluation {
  const order = dependencyOrder(questions);
  if (!order) throw new Error("The template's conditions depend on each other in a cycle.");
  const types = new Map(questions.map((q) => [q.key, q.type]));
  const effective = new Map<string, AnswerValue | null>();
  const states = new Map<string, QuestionState>();
  const typeOf = (k: string) => types.get(k);
  const answerOf = (k: string) => effective.get(k) ?? null;
  for (const q of order) {
    const visible = q.showWhen ? conditionHolds(q.showWhen, typeOf, answerOf) : true;
    const raw = visible ? (answers[q.key] ?? null) : null;
    const answered = isAnswered(raw) && answerProblem(q, raw) === null;
    effective.set(q.key, answered ? raw : null);
    const required = visible && (q.mandatory || (q.requireWhen ? conditionHolds(q.requireWhen, typeOf, answerOf) : false));
    states.set(q.key, { key: q.key, visible, required, answered, missing: required && !answered, score: answered ? answerScore(q, raw) : null });
  }
  const ordered = questions.map((q) => states.get(q.key)!);
  const contributions: ScoreExplanation["contributions"] = [];
  const notScored: string[] = [];
  for (const q of questions) {
    const st = states.get(q.key)!;
    if (!st.visible || !q.scoring || q.weight <= 0) continue;
    if (st.score === null) notScored.push(q.key);
    else contributions.push({ key: q.key, prompt: q.prompt, weight: q.weight, score: st.score });
  }
  const totalWeight = contributions.reduce((a, c) => a + c.weight, 0);
  const value = totalWeight > 0 ? Math.round((contributions.reduce((a, c) => a + c.weight * c.score, 0) / totalWeight) * 10) / 10 : null;
  return {
    questions: ordered,
    missing: ordered.filter((s) => s.missing).map((s) => s.key),
    score: { rule: TEMPLATE_SCORING_RULE, value, contributions, notScored },
  };
}

/**
 * Finding rules whose condition holds for the answers, evaluated with the same visibility as the
 * questions. A rule attached to a question (`question`) is skipped when that question was not
 * asked, so "not answered" never fires for a follow-up the respondent never saw.
 */
export function matchingFindingRules<R extends { key: string; condition: Condition; question?: string }>(questions: readonly LogicQuestion[], rules: readonly R[], answers: Answers): R[] {
  const ev = evaluateTemplate(questions, answers);
  const visible = new Map(ev.questions.map((s) => [s.key, s.visible]));
  const types = new Map(questions.map((q) => [q.key, q.type]));
  const answerOf = (k: string) => {
    const st = ev.questions.find((s) => s.key === k);
    return visible.get(k) && st?.answered ? (answers[k] ?? null) : null;
  };
  return rules.filter((r) => (r.question === undefined || visible.get(r.question) === true) && conditionHolds(r.condition, (k) => types.get(k), answerOf));
}
