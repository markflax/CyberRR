import type { EngagementAssessmentStatus } from "@/generated/prisma/enums";
import { contentSha256 } from "@/server/canonical";
import { toCsv } from "@/server/csv";
import type { FieldIssue } from "@/server/errors";
import { missingRequiredFields, type WorkflowDefinition } from "@/server/platform/workflow/definition";
import {
  evaluateCondition,
  parseTemplateContent,
  visibleQuestionKeys,
  type TemplateCondition,
  type TemplateContent,
  type VisibilityRule,
} from "@/server/domains/template/rules";

/**
 * Pure rules for engagement assessments (G15, ADR-036): lifecycle, submission content, mandatory
 * questions and CSV export. No database access.
 */

export const ENGAGEMENT_CONTENT_FORMAT = "cyberrr-engagement-assessment";
export const ENGAGEMENT_CONTENT_FORMAT_VERSION = 1;

export const MIN_SCOPE_CHARS = 10;
export const MIN_EXECUTIVE_SUMMARY = 10;

export const ENGAGEMENT_TRANSITIONS: Record<EngagementAssessmentStatus, readonly EngagementAssessmentStatus[]> = {
  DRAFT: ["ASSIGNED", "IN_PROGRESS"],
  ASSIGNED: ["IN_PROGRESS", "DRAFT"],
  IN_PROGRESS: ["SUBMITTED", "UNDER_REVIEW"],
  SUBMITTED: ["UNDER_REVIEW"],
  UNDER_REVIEW: ["IN_PROGRESS", "APPROVED", "REMEDIATION_REQUIRED"],
  APPROVED: ["CLOSED", "REASSESSMENT_DUE"],
  REMEDIATION_REQUIRED: ["IN_PROGRESS"],
  CLOSED: ["REASSESSMENT_DUE"],
  REASSESSMENT_DUE: ["DRAFT", "IN_PROGRESS"],
};

export function transitionAllowed(from: EngagementAssessmentStatus, to: EngagementAssessmentStatus): boolean {
  return ENGAGEMENT_TRANSITIONS[from].includes(to);
}

export interface EngagementSubmissionContent {
  format: typeof ENGAGEMENT_CONTENT_FORMAT;
  formatVersion: typeof ENGAGEMENT_CONTENT_FORMAT_VERSION;
  assessmentNumber: string;
  title: string;
  scopeStatement: string;
  executiveSummary: string | null;
  templateNumber: string;
  templatePublicationVersion: number;
  templateContentSha256: string;
  responses: Record<string, unknown>;
}

export interface EngagementSubmissionSource {
  scopeStatement: string;
  executiveSummary: string | null;
  template: TemplateContent;
  visibilityRules: readonly VisibilityRule[];
  followUpRules: readonly { followUpQuestionKey: string; condition: TemplateCondition }[];
  responses: Readonly<Record<string, unknown>>;
}

const filled = (v: string | null | undefined, min = 1) => (v ?? "").trim().length >= min;

export function buildSubmissionContent(input: Omit<EngagementSubmissionContent, "format" | "formatVersion">): EngagementSubmissionContent {
  return { format: ENGAGEMENT_CONTENT_FORMAT, formatVersion: ENGAGEMENT_CONTENT_FORMAT_VERSION, ...input };
}

export function parseSubmissionContent(raw: unknown): EngagementSubmissionContent {
  const c = raw as EngagementSubmissionContent;
  if (c?.format !== ENGAGEMENT_CONTENT_FORMAT || c.formatVersion !== ENGAGEMENT_CONTENT_FORMAT_VERSION) {
    throw new Error("Unrecognized engagement assessment submission content.");
  }
  return c;
}

export function submissionContentSha256(content: EngagementSubmissionContent): string {
  return contentSha256(content);
}

/** Whether an assignee may edit a question: whole-assessment assignee, section assignee, or question assignee. */
export function assigneeCanEditQuestion(
  assigneeId: string,
  questionKey: string,
  sectionQuestionKeys: ReadonlyMap<string, readonly string[]>,
  assignments: readonly { assigneeId: string; sectionKey: string | null; questionKey: string | null }[],
): boolean {
  const mine = assignments.filter((a) => a.assigneeId === assigneeId);
  if (mine.some((a) => a.sectionKey === null && a.questionKey === null)) return true;
  if (mine.some((a) => a.questionKey === questionKey)) return true;
  for (const [sectionKey, keys] of sectionQuestionKeys) {
    if (keys.includes(questionKey) && mine.some((a) => a.sectionKey === sectionKey && a.questionKey === null)) return true;
  }
  return false;
}

/** Submission-time check: a reviewer must not be the assessor (service also enforces via reviewers table). */
export function reviewerBlocker(assessorId: string | null, reviewerIds: readonly string[]): string | null {
  if (!assessorId) return null;
  return reviewerIds.includes(assessorId) ? "The assessor cannot also be a reviewer on this assessment." : null;
}

export function engagementSubmissionIssues(definition: WorkflowDefinition, source: EngagementSubmissionSource): FieldIssue[] {
  const issues: FieldIssue[] = missingRequiredFields(definition, "SUBMIT", {
    scopeStatement: filled(source.scopeStatement, MIN_SCOPE_CHARS),
    executiveSummary: filled(source.executiveSummary, MIN_EXECUTIVE_SUMMARY),
  }).map((f) => {
    if (f === "scopeStatement") return { path: f, message: "Describe the scope before submitting (at least 10 characters)." };
    return { path: f, message: "Write an executive summary before submitting (at least 10 characters)." };
  });
  const questionKeys = source.template.sections.flatMap((s) => s.questions.map((q) => q.questionKey));
  const visible = visibleQuestionKeys({
    questionKeys,
    visibilityRules: source.visibilityRules,
    followUpRules: source.followUpRules,
    answers: source.responses,
  });
  for (const sec of source.template.sections) {
    for (const q of sec.questions) {
      if (!q.isMandatory || !visible.has(q.questionKey)) continue;
      const v = source.responses[q.questionKey];
      const answered = v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && v.length === 0);
      if (!answered) issues.push({ path: `responses.${q.questionKey}`, message: `${q.prompt}: answer this mandatory question.` });
    }
  }
  return issues;
}

export function loadTemplateFromPublication(recordContent: unknown): TemplateContent {
  return parseTemplateContent(recordContent);
}

export const ENGAGEMENT_CSV_HEADER = [
  "assessmentNumber",
  "title",
  "status",
  "assessmentType",
  "templateNumber",
  "templateVersion",
  "questionKey",
  "prompt",
  "answer",
] as const;

export function engagementCsv(
  rows: readonly {
    assessmentNumber: string;
    title: string;
    status: string;
    assessmentType: string;
    templateNumber: string;
    templateVersion: number;
    questionKey: string;
    prompt: string;
    answer: string;
  }[],
): string {
  return toCsv(
    ENGAGEMENT_CSV_HEADER as unknown as string[],
    rows.map((r) => [
      r.assessmentNumber,
      r.title,
      r.status,
      r.assessmentType,
      r.templateNumber,
      String(r.templateVersion),
      r.questionKey,
      r.prompt,
      r.answer,
    ]),
  );
}

export { evaluateCondition, visibleQuestionKeys };