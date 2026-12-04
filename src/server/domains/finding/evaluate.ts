import type { FindingSeverity } from "@/generated/prisma/enums";
import { conditionReferences, describeCondition, matchingFindingRules, type Answers, type AnswerValue, type Condition } from "@/lib/template-logic";
import type { AssessmentContent } from "@/server/domains/assessmentrecord/rules";
import { contentLogicQuestions, type TemplateContent } from "@/server/domains/assessmenttemplate/rules";

/**
 * Automated findings (G16, ADR-037): which of a template version's finding rules match a
 * submitted assessment, and the citation each generated finding keeps. Pure, so it is unit tested.
 *
 * Rules are evaluated against the answers in the submitted snapshot, with the template's
 * visibility: a rule on a question the respondent was not asked is skipped, and a condition on a
 * hidden question reads it as unanswered. Numeric thresholds are the template's `gt`, `gte`, `lt`
 * and `lte` operators. A matching rule proposes a finding; it never creates a risk.
 */

export const GENERATED_FINDING_FORMAT = "cyberrr-generated-finding";
export const GENERATED_FINDING_FORMAT_VERSION = 1;

export type EvaluationTrigger = "SUBMISSION" | "APPROVAL";

export interface CitedAnswer {
  key: string;
  prompt: string;
  asked: boolean;
  answer: AnswerValue | null;
  /** The answer as the respondent saw it: option labels, Yes or No, or "Not answered". */
  shown: string;
}

export interface GeneratedFindingCitation {
  format: typeof GENERATED_FINDING_FORMAT;
  formatVersion: typeof GENERATED_FINDING_FORMAT_VERSION;
  assessment: { assessmentNumber: string; title: string };
  template: { templateNumber: string; name: string; version: number; contentSha256: string };
  rule: { key: string; condition: string; severity: FindingSeverity; title: string; recommendation: string | null };
  question: CitedAnswer & { section: string };
  /** Other questions the rule's condition reads, with their answers. */
  alsoRead: CitedAnswer[];
  submission: { recordVersion: number; contentSha256: string; trigger: EvaluationTrigger };
}

export interface FindingProposal {
  ruleKey: string;
  questionKey: string;
  severity: FindingSeverity;
  title: string;
  description: string;
  recommendation: string | null;
  /** Codes of the controls the template maps to the rule's question. */
  controlCodes: string[];
  citation: GeneratedFindingCitation;
}

export interface SubmissionRef {
  recordVersion: number;
  contentSha256: string;
  trigger: EvaluationTrigger;
}

function shownAnswer(q: AssessmentContent["sections"][number]["questions"][number]): string {
  if (!q.visible) return "Not asked";
  if (q.answer === null || (Array.isArray(q.answer) && q.answer.length === 0) || q.answer === "") return "Not answered";
  if (q.answerLabel) return q.answerLabel;
  if (typeof q.answer === "boolean") return q.answer ? "Yes" : "No";
  return Array.isArray(q.answer) ? q.answer.join(", ") : String(q.answer);
}

/** The answers in a submitted snapshot, as the evaluator takes them. */
export function snapshotAnswers(content: Pick<AssessmentContent, "sections">): Answers {
  return Object.fromEntries(content.sections.flatMap((s) => s.questions.map((q) => [q.key, q.answer])));
}

/**
 * The findings a submission proposes: one per matching rule, in template order, each with a
 * description and a citation that read on their own.
 */
export function findingProposals(template: Pick<TemplateContent, "sections">, content: AssessmentContent, submission: SubmissionRef): FindingProposal[] {
  const questions = contentLogicQuestions(template);
  const answers = snapshotAnswers(content);
  const rules = template.sections.flatMap((s) => s.questions.flatMap((q) => q.findingRules.map((f) => ({ ...f, question: q.key, sectionTitle: s.title, controls: q.controls }))));
  const asked = new Map(content.sections.flatMap((s) => s.questions.map((q) => [q.key, q] as const)));
  const prompts = new Map(questions.map((q) => [q.key, q.prompt]));
  const optionLabels = new Map(questions.map((q) => [q.key, new Map(q.options.map((o) => [o.value, o.label]))]));
  const cite = (key: string): CitedAnswer => {
    const q = asked.get(key);
    return { key, prompt: prompts.get(key) ?? key, asked: q?.visible ?? false, answer: q?.visible ? q.answer : null, shown: q ? shownAnswer(q) : "Not asked" };
  };
  const describe = (c: Condition) => describeCondition(c, (k) => k, (k, v) => optionLabels.get(k)?.get(v) ?? v);
  const { methodology, assessment } = content;
  return matchingFindingRules(questions, rules, answers).map((r) => {
    const question = { ...cite(r.question), section: r.sectionTitle };
    const alsoRead = [...conditionReferences(r.condition)].filter((k) => k !== r.question).sort((a, b) => a.localeCompare(b, "en", { numeric: true })).map(cite);
    const condition = describe(r.condition);
    const citation: GeneratedFindingCitation = {
      format: GENERATED_FINDING_FORMAT,
      formatVersion: GENERATED_FINDING_FORMAT_VERSION,
      assessment: { assessmentNumber: assessment.assessmentNumber, title: assessment.title },
      template: { templateNumber: methodology.template.templateNumber, name: methodology.template.name, version: methodology.template.version, contentSha256: methodology.template.contentSha256 },
      rule: { key: r.key, condition, severity: r.severity, title: r.title, recommendation: r.recommendation },
      question,
      alsoRead,
      submission,
    };
    return {
      ruleKey: r.key,
      questionKey: r.question,
      severity: r.severity,
      title: r.title,
      description: generatedDescription(citation),
      recommendation: r.recommendation,
      controlCodes: r.controls.map((c) => c.code),
      citation,
    };
  });
}

/** The description of a generated finding: what matched, from which submission. */
export function generatedDescription(c: GeneratedFindingCitation): string {
  const when = c.submission.trigger === "APPROVAL" ? "approved" : "submitted";
  const lines = [
    `Proposed by finding rule ${c.rule.key} of ${c.template.templateNumber} ${c.template.name} version ${c.template.version}, when ${c.assessment.assessmentNumber} was ${when} (record version ${c.submission.recordVersion}).`,
    `Question ${c.question.key}: ${c.question.prompt}`,
    `Answer: ${c.question.shown}`,
    ...c.alsoRead.map((a) => `Also read ${a.key} (${a.prompt}): ${a.shown}`),
    `Rule: ${c.rule.condition}.`,
  ];
  return lines.join("\n");
}

/** Reads a stored citation, or null when it is not one of this format. */
export function readCitation(raw: unknown): GeneratedFindingCitation | null {
  if (!raw || typeof raw !== "object") return null;
  const c = raw as Partial<GeneratedFindingCitation>;
  return c.format === GENERATED_FINDING_FORMAT && typeof c.rule === "object" && typeof c.question === "object" ? (c as GeneratedFindingCitation) : null;
}
