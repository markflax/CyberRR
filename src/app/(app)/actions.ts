"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { getContext } from "@/server/auth/session";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { submissionIssues } from "@/server/domains/assessment/rules";
import {
  decideApproval,
  evaluateAppetiteForRisk,
  factsOf,
  saveAssessmentDraft,
  startAssessment,
  submitAssessment,
} from "@/server/domains/assessment/service";
import { createControl } from "@/server/domains/control/service";
import { addEvidenceVersion, createEvidence, supersedeEvidence, updateEvidenceControls } from "@/server/domains/evidence/service";
import {
  createExceptionDraft,
  decideExceptionStep,
  exceptionDraftView,
  linkExceptionRisk,
  recordExceptionReview,
  reinstateException,
  requestExceptionClosure,
  requestExceptionInformation,
  revokeException,
  saveExceptionDraft,
  startExceptionRenewal,
  submitException,
  suspendException,
  unlinkExceptionRisk,
  validateExceptionClosure,
  withdrawException,
  withdrawExceptionRenewal,
  type ExceptionDraftView,
} from "@/server/domains/exception/service";
import {
  decideAppetiteChange,
  decideScoringChange,
  previewAppetiteChange,
  proposeAppetiteChange,
  proposeScoringChange,
} from "@/server/domains/methodology/service";
import { commitImport, dryRunImport } from "@/server/domains/risk/import";
import { viewPath } from "@/server/domains/savedview/rules";
import { createSavedView, deleteSavedView } from "@/server/domains/savedview/service";
import { captureSnapshot } from "@/server/domains/snapshot/service";
import { assignOwner, closeRisk, createRisk, identifyRisk, reopenRisk, updateRisk } from "@/server/domains/risk/service";
import { progressTreatment } from "@/server/domains/treatment/service";
import { createUser, setUserActive, setUserRoles, setUserScope } from "@/server/domains/user/service";
import { AppError, type FieldIssue } from "@/server/errors";
import { addComment } from "@/server/platform/comments/service";
import type { RecordRef } from "@/server/platform/records/types";
import { todayUtc } from "@/server/validation";

/**
 * Server actions: the only mutation entry points used by the interface.
 * Each resolves the caller from the session and delegates to a domain service, which
 * enforces authorization, validation, workflow rules and audit. Nothing here trusts the client.
 */

export type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; message: string; issues: FieldIssue[] };

async function run<T>(fn: (ctx: RequestContext) => Promise<T>): Promise<ActionResult<T>> {
  try {
    const ctx = await getContext();
    return { ok: true, data: await fn(ctx) };
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof AppError) return { ok: false, message: error.message, issues: error.issues };
    // Unexpected errors are logged without request payloads and reported generically.
    console.error(JSON.stringify({ level: "error", event: "action.failed", message: error instanceof Error ? error.message : "unknown" }));
    return { ok: false, message: "Something went wrong and the change was not saved. Try again; if it persists, contact an administrator.", issues: [] };
  }
}

function formObject(formData: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of formData.entries()) if (typeof value === "string" && !key.startsWith("$")) out[key] = value;
  return out;
}

export type FormState = { message: string; issues: FieldIssue[] } | null;

export async function createRiskAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const result = await run((ctx) => createRisk(ctx, formObject(formData)));
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidatePath("/risks");
  redirect(`/risks/${result.data.riskNumber}`);
}

export async function checkRiskImportAction(content: string, fileName: string) {
  return run((ctx) => dryRunImport(ctx, { content, fileName }));
}

export async function importRisksAction(content: string, fileName: string, sha256: string) {
  const result = await run((ctx) => commitImport(ctx, { content, fileName, sha256 }));
  if (result.ok) {
    revalidatePath("/risks");
    revalidatePath("/dashboard");
  }
  return result;
}

export async function updateRiskAction(riskId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const result = await run((ctx) => updateRisk(ctx, riskId, formObject(formData)));
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidatePath(`/risks/${result.data.riskNumber}`);
  redirect(`/risks/${result.data.riskNumber}`);
}

export async function assignOwnerAction(riskId: string, input: { ownerId: string; rationale?: string }) {
  const result = await run((ctx) => assignOwner(ctx, riskId, input));
  if (result.ok) revalidatePath(`/risks/${result.data.riskNumber}`);
  return result.ok ? { ok: true as const, data: undefined } : result;
}

export async function identifyRiskAction(riskId: string) {
  const result = await run((ctx) => identifyRisk(ctx, riskId));
  if (result.ok) revalidatePath(`/risks/${result.data.riskNumber}`);
  return result.ok ? { ok: true as const, data: undefined } : result;
}

export async function startAssessmentAction(riskId: string, riskNumber: string) {
  const result = await run((ctx) => startAssessment(ctx, riskId));
  if (!result.ok) return result;
  revalidatePath(`/risks/${riskNumber}`);
  redirect(`/risks/${riskNumber}/assess`);
}

export interface DraftView {
  rowVersion: number;
  wizardStep: number;
  inherentImpact: number | null;
  inherentScore: number | null;
  inherentRating: string | null;
  residualScore: number | null;
  residualRating: string | null;
  targetScore: number | null;
  targetRating: string | null;
  appetite: { status: string; explanation: string };
  issues: FieldIssue[];
}

export async function saveDraftAction(assessmentId: string, patch: Record<string, unknown>): Promise<ActionResult<DraftView>> {
  return run(async (ctx) => {
    const draft = await saveAssessmentDraft(ctx, assessmentId, patch);
    const appetite = await evaluateAppetiteForRisk(getDb(), ctx.organizationId, draft.risk.categoryId, draft.residualScore);
    return {
      rowVersion: draft.rowVersion,
      wizardStep: draft.wizardStep,
      inherentImpact: draft.inherentImpact,
      inherentScore: draft.inherentScore,
      inherentRating: draft.inherentRating,
      residualScore: draft.residualScore,
      residualRating: draft.residualRating,
      targetScore: draft.targetScore,
      targetRating: draft.targetRating,
      appetite: { status: appetite.status, explanation: appetite.explanation },
      issues: submissionIssues(factsOf(draft), todayUtc()),
    };
  });
}

export async function submitAssessmentAction(assessmentId: string, riskNumber: string) {
  const result = await run((ctx) => submitAssessment(ctx, assessmentId));
  if (!result.ok) return result;
  revalidatePath(`/risks/${riskNumber}`);
  revalidatePath("/approvals");
  redirect(`/risks/${riskNumber}?tab=approvals&submitted=1`);
}

export async function decideApprovalAction(approvalId: string, input: { decision: "APPROVE" | "REJECT"; rationale?: string }) {
  const result = await run((ctx) => decideApproval(ctx, approvalId, input));
  if (result.ok) {
    revalidatePath("/approvals");
    revalidatePath("/dashboard");
    revalidatePath(`/risks/${result.data.riskNumber}`);
  }
  return result;
}

/** Proposes a scoring methodology change. Nothing takes effect until another person approves it. */
export async function proposeScoringChangeAction(input: unknown) {
  const result = await run((ctx) => proposeScoringChange(ctx, input));
  if (result.ok) revalidatePath("/admin/methodology");
  return result;
}

export async function proposeAppetiteChangeAction(input: unknown) {
  const result = await run((ctx) => proposeAppetiteChange(ctx, input));
  if (result.ok) revalidatePath("/admin/methodology");
  return result;
}

/** Simulated impact of an appetite proposal. Reads only. */
export async function previewAppetiteChangeAction(input: unknown) {
  return run((ctx) => previewAppetiteChange(ctx, input));
}

export async function decideMethodologyChangeAction(kind: "scoring" | "appetite", id: string, input: unknown) {
  const result = await run((ctx) =>
    kind === "scoring" ? decideScoringChange(ctx, id, input) : decideAppetiteChange(ctx, id, input),
  );
  if (result.ok) {
    revalidatePath("/admin/methodology");
    revalidatePath("/dashboard");
  }
  return result;
}

export async function captureSnapshotAction(input: { label: string }) {
  const result = await run((ctx) => captureSnapshot(ctx, input));
  if (result.ok) revalidatePath("/snapshots");
  return result;
}

/** Saves a register's current filters, sort order and columns as a view that only the caller can see. */
export async function createSavedViewAction(input: { module: string; name: string; query: Record<string, string>; columns: string[] }) {
  const result = await run((ctx) => createSavedView(ctx, input));
  if (result.ok) revalidatePath(viewPath(result.data.module));
  return result;
}

export async function deleteSavedViewAction(id: string) {
  const result = await run((ctx) => deleteSavedView(ctx, id));
  if (result.ok) revalidatePath(viewPath(result.data.module));
  return result.ok ? { ok: true as const, data: undefined } : result;
}

export async function progressTreatmentAction(treatmentId: string, riskNumber: string, input: Record<string, unknown>) {
  const result = await run((ctx) => progressTreatment(ctx, treatmentId, input));
  if (result.ok) {
    revalidatePath(`/risks/${riskNumber}`);
    revalidatePath("/dashboard");
  }
  return result.ok ? { ok: true as const, data: undefined } : result;
}

export async function closeRiskAction(riskId: string, input: { rationale: string }) {
  const result = await run((ctx) => closeRisk(ctx, riskId, input));
  if (result.ok) {
    revalidatePath(`/risks/${result.data.riskNumber}`);
    revalidatePath("/dashboard");
  }
  return result.ok ? { ok: true as const, data: undefined } : result;
}

export async function reopenRiskAction(riskId: string, input: { rationale: string }) {
  const result = await run((ctx) => reopenRisk(ctx, riskId, input));
  if (result.ok) {
    revalidatePath(`/risks/${result.data.riskNumber}`);
    revalidatePath("/dashboard");
  }
  return result.ok ? { ok: true as const, data: undefined } : result;
}

export async function createUserAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const result = await run((ctx) => createUser(ctx, { ...formObject(formData), roles: formData.getAll("roles") }));
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidatePath("/admin/users");
  redirect(`/admin/users/${result.data.id}?created=1`);
}

export async function setUserRolesAction(userId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const result = await run((ctx) => setUserRoles(ctx, userId, { roles: formData.getAll("roles"), rationale: formData.get("rationale") }));
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidatePath("/admin/users");
  redirect(`/admin/users/${userId}?saved=roles`);
}

export async function setUserScopeAction(userId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const result = await run((ctx) =>
    setUserScope(ctx, userId, {
      businessUnitIds: formData.getAll("businessUnitIds"),
      legalEntityIds: formData.getAll("legalEntityIds"),
      regionIds: formData.getAll("regionIds"),
      rationale: formData.get("rationale"),
    }),
  );
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidatePath("/admin/users");
  redirect(`/admin/users/${userId}?saved=scope`);
}

export async function setUserActiveAction(userId: string, isActive: boolean, _prev: FormState, formData: FormData): Promise<FormState> {
  const result = await run((ctx) => setUserActive(ctx, userId, { isActive, rationale: formData.get("rationale") }));
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidatePath("/admin/users");
  redirect(`/admin/users/${userId}?saved=status`);
}

export async function createControlAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const result = await run((ctx) => createControl(ctx, formObject(formData)));
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidatePath("/controls");
  redirect("/controls");
}

export async function createExceptionAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const result = await run((ctx) => createExceptionDraft(ctx, formObject(formData)));
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidatePath("/exceptions/register");
  redirect(`/exceptions/${result.data.exceptionNumber}/edit`);
}

export async function saveExceptionDraftAction(exceptionId: string, patch: Record<string, unknown>): Promise<ActionResult<ExceptionDraftView>> {
  return run(async (ctx) => exceptionDraftView(ctx, await saveExceptionDraft(ctx, exceptionId, patch)));
}

export async function submitExceptionAction(exceptionId: string, rowVersion: number) {
  const result = await run((ctx) => submitException(ctx, exceptionId, { rowVersion }));
  if (!result.ok) return result;
  revalidatePath("/exceptions/register");
  revalidatePath("/exceptions/approvals");
  redirect(`/exceptions/${result.data.exceptionNumber}?tab=approvals&submitted=1`);
}

/** Decides one approval step of the current version. The server re-checks authority, segregation of duties and staleness. */
export async function decideExceptionStepAction(exceptionId: string, input: Record<string, unknown>) {
  const result = await run((ctx) => decideExceptionStep(ctx, exceptionId, input));
  if (result.ok) {
    revalidatePath(`/exceptions/${result.data.exceptionNumber}`);
    revalidatePath("/exceptions/approvals");
    revalidatePath("/exceptions/register");
  }
  return result;
}

export async function requestExceptionInformationAction(exceptionId: string, input: Record<string, unknown>) {
  const result = await run((ctx) => requestExceptionInformation(ctx, exceptionId, input));
  if (result.ok) {
    revalidatePath(`/exceptions/${result.data.exceptionNumber}`);
    revalidatePath("/exceptions/approvals");
  }
  return result;
}

export async function withdrawExceptionAction(exceptionId: string, input: Record<string, unknown>) {
  const result = await run((ctx) => withdrawException(ctx, exceptionId, input));
  if (result.ok) revalidatePath(`/exceptions/${result.data.exceptionNumber}`);
  return result;
}

export async function linkExceptionRiskAction(exceptionId: string, input: Record<string, unknown>) {
  const result = await run((ctx) => linkExceptionRisk(ctx, exceptionId, input));
  if (result.ok) {
    revalidatePath(`/exceptions/${result.data.exceptionNumber}`);
    revalidatePath(`/risks/${result.data.riskNumber}`);
  }
  return result;
}

export async function unlinkExceptionRiskAction(exceptionId: string, input: Record<string, unknown>) {
  const result = await run((ctx) => unlinkExceptionRisk(ctx, exceptionId, input));
  if (result.ok) revalidatePath(`/exceptions/${result.data.exceptionNumber}`);
  return result;
}

type ExceptionLifecycleService = (ctx: RequestContext, exceptionId: string, input: Record<string, unknown>) => Promise<{ exceptionNumber: string }>;

const EXCEPTION_LIFECYCLE = {
  startRenewal: startExceptionRenewal,
  withdrawRenewal: withdrawExceptionRenewal,
  suspend: suspendException,
  reinstate: reinstateException,
  revoke: revokeException,
  requestClosure: requestExceptionClosure,
  validateClosure: validateExceptionClosure,
  review: recordExceptionReview,
} satisfies Record<string, ExceptionLifecycleService>;
export type ExceptionLifecycleAction = keyof typeof EXCEPTION_LIFECYCLE;

/** Renewal, suspension, revocation, closure and periodic review. The service authorizes, validates and audits each. */
export async function exceptionLifecycleAction(action: ExceptionLifecycleAction, exceptionId: string, input: Record<string, unknown>) {
  if (!Object.hasOwn(EXCEPTION_LIFECYCLE, action)) return { ok: false as const, message: "Unknown action.", issues: [] };
  const service: ExceptionLifecycleService = EXCEPTION_LIFECYCLE[action];
  const result = await run((ctx) => service(ctx, exceptionId, input));
  if (result.ok) {
    revalidatePath(`/exceptions/${result.data.exceptionNumber}`);
    revalidatePath("/exceptions/register");
    revalidatePath("/exceptions/renewals");
    revalidatePath("/exceptions/approvals");
  }
  return result;
}

type EvidenceResult = Promise<{ subjectLabel: string }>;

/** The evidence library is module-neutral; these actions serve the exception screens, so the record is always an exception. */

/** Adds a note or a link as evidence. Files are uploaded through the upload route, which takes the bytes. */
export async function createEvidenceAction(exceptionId: string, input: Record<string, unknown>) {
  const result = await run((ctx): EvidenceResult => createEvidence(ctx, { type: "EXCEPTION", id: exceptionId }, input));
  if (result.ok) revalidatePath(`/exceptions/${result.data.subjectLabel}`);
  return result;
}

export async function addEvidenceVersionAction(evidenceId: string, input: Record<string, unknown>) {
  const result = await run((ctx): EvidenceResult => addEvidenceVersion(ctx, evidenceId, input));
  if (result.ok) revalidatePath(`/exceptions/${result.data.subjectLabel}`);
  return result;
}

export async function updateEvidenceControlsAction(evidenceId: string, input: Record<string, unknown>) {
  const result = await run((ctx): EvidenceResult => updateEvidenceControls(ctx, evidenceId, input));
  if (result.ok) revalidatePath(`/exceptions/${result.data.subjectLabel}`);
  return result;
}

export async function supersedeEvidenceAction(evidenceId: string, input: Record<string, unknown>) {
  const result = await run((ctx): EvidenceResult => supersedeEvidence(ctx, evidenceId, input));
  if (result.ok) revalidatePath(`/exceptions/${result.data.subjectLabel}`);
  return result;
}

/** Adds a comment to any registered record. The record's adapter decides whether the caller may see it and comment. */
export async function addRecordCommentAction(ref: RecordRef, input: Record<string, unknown>) {
  const result = await run((ctx) => addComment(ctx, ref, input));
  if (result.ok) revalidatePath(result.data.href);
  return result.ok ? { ok: true as const, data: { commentId: result.data.commentId } } : result;
}
