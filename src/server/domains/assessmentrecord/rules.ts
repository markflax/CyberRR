import type { AssessmentEvidenceRequestStatus, AssessmentType, Classification, FindingSeverity, QuestionType } from "@/generated/prisma/enums";
import { evaluateAnswers } from "@/lib/assessment-records";
import { matchingFindingRules, type Answers, type AnswerValue, type LogicQuestion, type ScoreExplanation } from "@/lib/template-logic";
import { contentLogicQuestions, type TemplateContent, type TemplateContentQuestion } from "@/server/domains/assessmenttemplate/rules";

/**
 * The content of an assessment as approval binds to it (G15, ADR-036). Every submission snapshots
 * it into a record version; the History tab reconstructs the submitted answers from it, and the
 * approved score is the score in the approved snapshot. Pure, so it is unit tested.
 */

export const ASSESSMENT_CONTENT_FORMAT = "cyberrr-assessment";
export const ASSESSMENT_CONTENT_FORMAT_VERSION = 1;

export type QuestionWithSection = LogicQuestion & { sectionKey: string };

/** The evaluator's questions from published template content, each with its section. */
export function questionsOf(content: Pick<TemplateContent, "sections">): QuestionWithSection[] {
  return content.sections.flatMap((s) => contentLogicQuestions({ sections: [s] }).map((q) => ({ ...q, sectionKey: s.key })));
}

export function questionByKey(content: Pick<TemplateContent, "sections">, key: string): (TemplateContentQuestion & { sectionKey: string }) | null {
  for (const s of content.sections) {
    const q = s.questions.find((x) => x.key === key);
    if (q) return { ...q, sectionKey: s.key };
  }
  return null;
}

type Person = { id: string; name: string } | null;
type Named = { id: string; name: string };

export interface ContentSource {
  assessment: {
    assessmentNumber: string;
    title: string;
    assessmentType: AssessmentType;
    scope: string;
    assumptions: string | null;
    executiveSummary: string | null;
    classification: Classification;
    crownJewel: boolean;
    businessUnit: string | null;
    legalEntity: string | null;
    region: string | null;
    owner: Named;
    assessor: Person;
    reviewers: Named[];
    assets: { number: string; name: string }[];
    processes: { number: string; name: string }[];
    frameworks: { key: string; name: string }[];
    startDate: string | null;
    dueDate: string | null;
    reassessmentDueOn: string | null;
  };
  template: { templateNumber: string; name: string; version: number; contentSha256: string; content: TemplateContent };
  scoringModelVersion: number;
  responses: { questionKey: string; value: AnswerValue | null; note: string | null; answeredBy: Named }[];
  evidence: { id: string; evidenceNumber: string; title: string; role: string }[];
  evidenceRequests: { questionKey: string | null; description: string; status: AssessmentEvidenceRequestStatus; responseNote: string | null; evidenceNumber: string | null }[];
}

export interface ContentQuestion {
  key: string;
  type: QuestionType;
  prompt: string;
  visible: boolean;
  required: boolean;
  answer: AnswerValue | null;
  /** The option labels a choice answer showed, so the snapshot reads on its own; null otherwise. */
  answerLabel: string | null;
  note: string | null;
  answeredBy: Person;
  score: number | null;
}

export interface AssessmentContent {
  format: typeof ASSESSMENT_CONTENT_FORMAT;
  formatVersion: typeof ASSESSMENT_CONTENT_FORMAT_VERSION;
  assessment: ContentSource["assessment"];
  methodology: { template: Omit<ContentSource["template"], "content">; scoringModelVersion: number; scoringRule: ScoreExplanation["rule"] };
  sections: { key: string; title: string; questions: ContentQuestion[] }[];
  evaluation: { missing: string[]; score: ScoreExplanation };
  potentialFindings: { question: string; key: string; severity: FindingSeverity; title: string }[];
  evidence: { evidenceNumber: string; title: string; role: string }[];
  evidenceRequests: ContentSource["evidenceRequests"];
}

/** Answers keyed by question, as the evaluator takes them. */
export function answersOf(responses: readonly { questionKey: string; value: AnswerValue | null }[]): Answers {
  return Object.fromEntries(responses.map((r) => [r.questionKey, r.value]));
}

function choiceLabel(q: TemplateContentQuestion, value: AnswerValue | null): string | null {
  if (q.type !== "SINGLE_CHOICE" && q.type !== "MULTIPLE_CHOICE") return null;
  const values = typeof value === "string" ? [value] : Array.isArray(value) ? value : [];
  if (values.length === 0) return null;
  const labels = new Map(q.options.map((o) => [o.value, o.label]));
  return values.map((v) => labels.get(v) ?? v).join(", ");
}

/**
 * The content a submission binds to. Ordered as the template shows it, with every question, its
 * answer and whether it was asked; references to evidence are by EVD number, so the snapshot reads
 * on its own. Timestamps are left out so an unchanged resubmission has an unchanged hash.
 */
export function assessmentContent(s: ContentSource): AssessmentContent {
  const questions = questionsOf(s.template.content);
  const answers = answersOf(s.responses);
  const ev = evaluateAnswers({ questions, answers });
  const state = new Map(ev.questions.map((q) => [q.key, q]));
  const byQuestion = new Map(s.responses.map((r) => [r.questionKey, r]));
  const evidenceNumber = new Map(s.evidence.map((e) => [e.id, e.evidenceNumber]));
  const rules = s.template.content.sections.flatMap((sec) => sec.questions.flatMap((q) => q.findingRules.map((f) => ({ ...f, question: q.key }))));
  const { content: _content, ...template } = s.template;
  return {
    format: ASSESSMENT_CONTENT_FORMAT,
    formatVersion: ASSESSMENT_CONTENT_FORMAT_VERSION,
    assessment: s.assessment,
    methodology: { template, scoringModelVersion: s.scoringModelVersion, scoringRule: ev.score.rule },
    sections: s.template.content.sections.map((sec) => ({
      key: sec.key,
      title: sec.title,
      questions: sec.questions.map((q) => {
        const r = byQuestion.get(q.key);
        const st = state.get(q.key);
        const raw = r?.value ?? null;
        const isAttachment = q.type === "FILE_ATTACHMENT" || q.type === "EVIDENCE_REQUIREMENT";
        const answer = isAttachment && Array.isArray(raw) ? raw.map((id) => evidenceNumber.get(id) ?? id) : raw;
        return {
          key: q.key,
          type: q.type,
          prompt: q.prompt,
          visible: st?.visible ?? false,
          required: st?.required ?? false,
          answer,
          answerLabel: choiceLabel(q, raw),
          note: r?.note ?? null,
          answeredBy: r ? r.answeredBy : null,
          score: st?.score ?? null,
        };
      }),
    })),
    evaluation: { missing: ev.missing, score: ev.score },
    potentialFindings: matchingFindingRules(questions, rules, answers).map((f) => ({ question: f.question, key: f.key, severity: f.severity, title: f.title })),
    evidence: [...s.evidence].sort((a, b) => a.evidenceNumber.localeCompare(b.evidenceNumber)).map(({ evidenceNumber: n, title, role }) => ({ evidenceNumber: n, title, role })),
    evidenceRequests: s.evidenceRequests,
  };
}

/** Reads a stored snapshot, or null when it is not one of this format. */
export function readContent(raw: unknown): AssessmentContent | null {
  if (!raw || typeof raw !== "object") return null;
  const c = raw as Partial<AssessmentContent>;
  return c.format === ASSESSMENT_CONTENT_FORMAT && Array.isArray(c.sections) ? (c as AssessmentContent) : null;
}
