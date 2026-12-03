import type { AssessmentAssignmentStatus, AssessmentEvidenceRequestStatus, AssessmentRecordStatus } from "@/generated/prisma/enums";
import { answerProblem, evaluateTemplate, isAnswered, type Answers, type AnswerValue, type Evaluation, type LogicQuestion } from "@/lib/template-logic";

/**
 * Assessment records (G15, ADR-036): the lifecycle, who answers which question, and the submission
 * rules. Pure and free of server imports, so the questionnaire shows exactly the problems the
 * server refuses a submission for. The database triggers enforce the same lifecycle again.
 */

export type AssessmentStatusValue = AssessmentRecordStatus;
/** What a register shows: the stored status, or "reassessment due" for a closed assessment past its reassessment date. */
export type AssessmentDisplayStatus = AssessmentRecordStatus | "REASSESSMENT_DUE";

export const ASSESSMENT_STATUS_LABEL: Record<AssessmentDisplayStatus, string> = {
  DRAFT: "Draft",
  ASSIGNED: "Assigned",
  IN_PROGRESS: "In progress",
  SUBMITTED: "Submitted",
  UNDER_REVIEW: "Under review",
  APPROVED: "Approved",
  REMEDIATION_REQUIRED: "Remediation required",
  CLOSED: "Closed",
  REASSESSMENT_DUE: "Reassessment due",
  CANCELLED: "Cancelled",
};

export const ASSESSMENT_STATUS_TONE: Record<AssessmentDisplayStatus, "neutral" | "info" | "warning" | "success" | "danger"> = {
  DRAFT: "neutral",
  ASSIGNED: "info",
  IN_PROGRESS: "info",
  SUBMITTED: "warning",
  UNDER_REVIEW: "warning",
  APPROVED: "success",
  REMEDIATION_REQUIRED: "danger",
  CLOSED: "neutral",
  REASSESSMENT_DUE: "danger",
  CANCELLED: "neutral",
};

export const ASSIGNMENT_STATUS_LABEL: Record<AssessmentAssignmentStatus, string> = { ACTIVE: "Active", DELEGATED: "Delegated", REVOKED: "Revoked" };
export const EVIDENCE_REQUEST_STATUS_LABEL: Record<AssessmentEvidenceRequestStatus, string> = { OPEN: "Open", PROVIDED: "Provided", CANCELLED: "Cancelled" };

// ───────────────────────────── Lifecycle ─────────────────────────────

/**
 * Every move an assessment can make, with the statuses it starts from. "Return" covers a reviewer
 * returning it and "request more evidence", which is a return that also opens evidence requests.
 * Reassessment due is not a move: it is read from the date (`displayStatus`).
 */
export const LIFECYCLE = {
  launch: { from: ["DRAFT"], to: "ASSIGNED", label: "Launch" },
  startAnswering: { from: ["ASSIGNED"], to: "IN_PROGRESS", label: "First answer saved" },
  submit: { from: ["IN_PROGRESS"], to: "SUBMITTED", label: "Submit for review" },
  startReview: { from: ["SUBMITTED"], to: "UNDER_REVIEW", label: "Start review" },
  return: { from: ["SUBMITTED", "UNDER_REVIEW"], to: "IN_PROGRESS", label: "Return or request more evidence" },
  withdraw: { from: ["SUBMITTED", "UNDER_REVIEW"], to: "IN_PROGRESS", label: "Withdraw" },
  approve: { from: ["UNDER_REVIEW"], to: "APPROVED", label: "Final approval" },
  requireRemediation: { from: ["APPROVED"], to: "REMEDIATION_REQUIRED", label: "Remediation required" },
  close: { from: ["APPROVED", "REMEDIATION_REQUIRED"], to: "CLOSED", label: "Close" },
  cancel: { from: ["DRAFT", "ASSIGNED", "IN_PROGRESS"], to: "CANCELLED", label: "Cancel" },
} as const satisfies Record<string, { from: readonly AssessmentRecordStatus[]; to: AssessmentRecordStatus; label: string }>;

export type AssessmentMove = keyof typeof LIFECYCLE;

/** The status a move leads to from a status, or null when the move is not allowed there. */
export function nextStatus(from: AssessmentRecordStatus, move: AssessmentMove): AssessmentRecordStatus | null {
  const m = LIFECYCLE[move];
  return (m.from as readonly AssessmentRecordStatus[]).includes(from) ? m.to : null;
}

/** Every status each status can move to, as the database trigger allows. */
export function transitionsFrom(from: AssessmentRecordStatus): AssessmentRecordStatus[] {
  const out = new Set<AssessmentRecordStatus>();
  for (const m of Object.values(LIFECYCLE)) if ((m.from as readonly AssessmentRecordStatus[]).includes(from)) out.add(m.to);
  return [...out];
}

/** Scope, people, dates and evidence change only in these statuses. */
export const EDITABLE_STATUSES: readonly AssessmentRecordStatus[] = ["DRAFT", "ASSIGNED", "IN_PROGRESS"];
/** Answers are saved only in these statuses. */
export const ANSWERABLE_STATUSES: readonly AssessmentRecordStatus[] = ["ASSIGNED", "IN_PROGRESS"];
/** A run of the approval workflow is in progress in these statuses. */
export const IN_REVIEW_STATUSES: readonly AssessmentRecordStatus[] = ["SUBMITTED", "UNDER_REVIEW"];
/** Approved assessments: bound to one record version and never recalculated. */
export const APPROVED_STATUSES: readonly AssessmentRecordStatus[] = ["APPROVED", "REMEDIATION_REQUIRED", "CLOSED"];

const day = (d: Date) => d.toISOString().slice(0, 10);

/** A closed assessment whose reassessment date has come is shown as reassessment due. */
export function displayStatus(a: { status: AssessmentRecordStatus; reassessmentDueOn: Date | null }, today: Date): AssessmentDisplayStatus {
  if (a.status === "CLOSED" && a.reassessmentDueOn && day(a.reassessmentDueOn) <= day(today)) return "REASSESSMENT_DUE";
  return a.status;
}

// ───────────────────────────── Assignments ─────────────────────────────

export interface AssignmentShape {
  sectionKey: string | null;
  questionKey: string | null;
  assigneeId: string;
}

export type AnswererSource = "question" | "section" | "lead";

/**
 * Who answers a question: the person it is assigned to, else the person its section is assigned
 * to, else the lead assessor. Only active assignments count. Null when no one does yet.
 */
export function answererOf(
  question: { key: string; sectionKey: string },
  active: readonly AssignmentShape[],
  leadAssessorId: string | null,
): { userId: string | null; via: AnswererSource } {
  const own = active.find((a) => a.questionKey === question.key);
  if (own) return { userId: own.assigneeId, via: "question" };
  const section = active.find((a) => a.sectionKey === question.sectionKey);
  if (section) return { userId: section.assigneeId, via: "section" };
  return { userId: leadAssessorId, via: "lead" };
}

// ───────────────────────────── Submission ─────────────────────────────

export interface SubmissionIssue {
  path: string;
  message: string;
}

export interface SubmissionSource {
  questions: readonly (LogicQuestion & { sectionKey: string })[];
  answers: Answers;
  /** Evidence ids currently linked to the assessment; attachment answers must name only these. */
  linkedEvidenceIds: ReadonlySet<string>;
  openEvidenceRequests: number;
  fields: { executiveSummary: string | null; assumptions: string | null; startDate: string | null };
  /** Fields the active workflow definition requires on submission. */
  requiredFields: readonly string[];
}

export const MIN_EXECUTIVE_SUMMARY = 20;
export const MIN_ASSUMPTIONS = 10;

const ATTACHMENT_TYPES = new Set(["FILE_ATTACHMENT", "EVIDENCE_REQUIREMENT"]);

/** Evaluates the answers the way submission does: hidden questions' answers do not count. */
export function evaluateAnswers(s: Pick<SubmissionSource, "questions" | "answers">): Evaluation {
  return evaluateTemplate(s.questions, s.answers);
}

/**
 * What stops an assessment from being submitted: unanswered required questions, answers the
 * template does not accept, attachments to evidence no longer linked, open evidence requests, and
 * the fields the workflow definition requires. Empty means it can be submitted.
 */
export function submissionIssues(s: SubmissionSource): SubmissionIssue[] {
  const issues: SubmissionIssue[] = [];
  const ev = evaluateAnswers(s);
  const state = new Map(ev.questions.map((q) => [q.key, q]));
  for (const q of s.questions) {
    const st = state.get(q.key);
    if (!st?.visible) continue;
    const value: AnswerValue | null | undefined = s.answers[q.key];
    const problem = answerProblem(q, value);
    if (problem) {
      issues.push({ path: `questions.${q.key}`, message: `${q.key}: ${problem}` });
      continue;
    }
    if (st.missing) issues.push({ path: `questions.${q.key}`, message: `${q.key}: answer "${q.prompt}".` });
    if (ATTACHMENT_TYPES.has(q.type) && isAnswered(value) && Array.isArray(value) && value.some((id) => !s.linkedEvidenceIds.has(id))) {
      issues.push({ path: `questions.${q.key}`, message: `${q.key}: an attached document is no longer linked to this assessment.` });
    }
  }
  if (s.openEvidenceRequests > 0) {
    issues.push({ path: "evidenceRequests", message: `Answer or cancel the ${s.openEvidenceRequests} open evidence request${s.openEvidenceRequests === 1 ? "" : "s"}.` });
  }
  const required = new Set(s.requiredFields);
  if (required.has("executiveSummary") && (s.fields.executiveSummary ?? "").trim().length < MIN_EXECUTIVE_SUMMARY) {
    issues.push({ path: "executiveSummary", message: `Write the executive summary (at least ${MIN_EXECUTIVE_SUMMARY} characters).` });
  }
  if (required.has("assumptions") && (s.fields.assumptions ?? "").trim().length < MIN_ASSUMPTIONS) {
    issues.push({ path: "assumptions", message: `Record the assumptions (at least ${MIN_ASSUMPTIONS} characters).` });
  }
  if (required.has("startDate") && !s.fields.startDate) issues.push({ path: "startDate", message: "Set the start date." });
  return issues;
}

// ───────────────────────────── Evidence ─────────────────────────────

/** The roles a document can play on an assessment. */
export const ASSESSMENT_EVIDENCE_ROLES = ["RESPONSE_EVIDENCE", "REQUESTED_EVIDENCE", "SUPPORTING_DOCUMENT"] as const;
export const ASSESSMENT_EVIDENCE_ROLE_LABEL: Record<(typeof ASSESSMENT_EVIDENCE_ROLES)[number], string> = {
  RESPONSE_EVIDENCE: "Evidence for an answer",
  REQUESTED_EVIDENCE: "Requested evidence",
  SUPPORTING_DOCUMENT: "Supporting document",
};

// ───────────────────────────── Register ─────────────────────────────

export const ASSESSMENT_PRESETS = [
  { name: "Open", query: { open: "1" } },
  { name: "Mine", query: { mine: "1", open: "1" } },
  { name: "Submitted", query: { status: "SUBMITTED" } },
  { name: "Under review", query: { status: "UNDER_REVIEW" } },
  { name: "Past due date", query: { overdue: "1" } },
  { name: "Reassessment due", query: { reassessmentDue: "1" } },
] as const;

export const ASSESSMENT_STATUS_OPTIONS = (["DRAFT", "ASSIGNED", "IN_PROGRESS", "SUBMITTED", "UNDER_REVIEW", "APPROVED", "REMEDIATION_REQUIRED", "CLOSED", "CANCELLED"] as const).map((id) => ({ id, name: ASSESSMENT_STATUS_LABEL[id] }));

