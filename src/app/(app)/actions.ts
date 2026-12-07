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
  latestTestsFor,
  saveAssessmentDraft,
  startAssessment,
  submitAssessment,
} from "@/server/domains/assessment/service";
import { getActivePrioritizationWeights } from "@/server/domains/assessment-config/service";
import { computePriorityFromAssessment, factorMapFromRows, riskHasCrownJewelExposure } from "@/server/domains/prioritization/apply";
import { loadScoringDefinition } from "@/server/domains/scoring/repository";
import {
  addControlApplicability,
  addControlCompensation,
  createControl,
  reassignControlOwners,
  removeControlApplicability,
  removeControlCompensation,
  setControlDesignation,
  updateControl,
} from "@/server/domains/control/service";
import {
  addEvidenceVersion,
  createEvidence,
  linkExistingEvidence,
  reviewEvidenceVersion,
  supersedeEvidence,
  updateEvidenceCatalog,
  updateEvidenceControls,
} from "@/server/domains/evidence/service";
import type { EvidenceSubjectType } from "@/generated/prisma/enums";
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
  decideFindingDefaultChange,
  decidePrioritizationChange,
  decideScoringModelChange,
  proposeFindingDefaultChange,
  proposePrioritizationChange,
  proposeScoringModelChange,
} from "@/server/domains/assessment-config/service";
import {
  decideAppetiteChange,
  decideScoringChange,
  previewAppetiteChange,
  proposeAppetiteChange,
  proposeScoringChange,
} from "@/server/domains/methodology/service";
import { commitAssetImport, dryRunAssetImport } from "@/server/domains/inventory/import";
import {
  createAsset,
  createProcess,
  linkProcessAsset,
  linkRiskAsset,
  linkRiskProcess,
  reactivateAsset,
  reactivateProcess,
  retireAsset,
  retireProcess,
  unlinkProcessAsset,
  unlinkRiskAsset,
  unlinkRiskProcess,
  updateAsset,
  updateProcess,
} from "@/server/domains/inventory/service";
import {
  confirmVendorTier,
  createVendor,
  linkRiskVendor,
  overrideVendorTier,
  reactivateVendor,
  retireVendor,
  unlinkRiskVendor,
  updateTierFactors,
  updateVendor,
} from "@/server/domains/vendor/service";
import {
  advanceVendorOnboarding,
  approveVendorOnboarding,
  completeVendorIntakeQuestionnaire,
  recordVendorRiskAcceptance,
  saveVendorIntakeResponse,
  startVendorIntake,
} from "@/server/domains/vendor/intake/service";
import {
  createVendorContract,
  recordContractLegalSignOff,
  reviewContractClause,
} from "@/server/domains/vendor/contracts/service";
import {
  completeOffboardingItem,
  startVendorOffboarding,
  validateOffboardingItem,
} from "@/server/domains/vendor/offboarding/service";
import {
  createMonitoringSignal,
  createVendorDependency,
  verifyMonitoringSignal,
} from "@/server/domains/vendor/monitoring/service";
import {
  createBusinessUnit,
  createLegalEntity,
  createRegion,
  updateBusinessUnit,
  updateLegalEntity,
  updateRegion,
} from "@/server/domains/organization/service";
import { commitImport, dryRunImport } from "@/server/domains/risk/import";
import { viewPath } from "@/server/domains/savedview/rules";
import { createSavedView, deleteSavedView } from "@/server/domains/savedview/service";
import { captureReportSnapshot } from "@/server/domains/reporting/service";
import { createReportSchedule, createReportTemplate, updateReportTemplate } from "@/server/domains/report-builder/service";
import {
  createBoardRecord,
  decideBoardStep,
  submitBoardRecord,
  updateBoardRecordDraft,
} from "@/server/domains/board/service";
import { captureSnapshot } from "@/server/domains/snapshot/service";
import { assignOwner, closeRisk, createRisk, identifyRisk, reopenRisk, updateRisk } from "@/server/domains/risk/service";
import { progressTreatment } from "@/server/domains/treatment/service";
import { createUser, setUserActive, setUserRoles, setUserScope } from "@/server/domains/user/service";
import { AppError, type FieldIssue } from "@/server/errors";
import { addComment } from "@/server/platform/comments/service";
import type { RecordRef } from "@/server/platform/records/types";
import {
  createPolicy,
  decidePolicyStep,
  linkPolicyControl,
  publishPolicyVersion,
  savePolicyDraft,
  startNewPolicyVersion,
  submitPolicyVersion,
  unlinkPolicyControl,
  updatePolicyDocument,
  withdrawPolicyVersion,
  acknowledgePolicy,
  closeAcknowledgementCampaign,
  launchAcknowledgementCampaign,
} from "@/server/domains/policy/service";
import { createDelegation, revokeDelegation } from "@/server/domains/delegation/service";
import { createMapping, decideMappingStep, retireMapping, reviseMapping, submitMapping, updateMapping } from "@/server/domains/framework/mapping";
import {
  addSoaControl,
  attestSoaLicence,
  createSoa,
  decideSoaStep,
  linkSoaEvidence,
  linkSoaRisk,
  removeSoaControl,
  submitSoa,
  unlinkSoaEvidence,
  unlinkSoaRisk,
  updateSoa,
  updateSoaEntry,
  withdrawSoa,
} from "@/server/domains/soa/service";
import {
  archiveTemplate,
  createQuestionRule,
  createTemplate,
  createTemplateQuestion,
  createTemplateSection,
  decideTemplateStep,
  deleteQuestionRule,
  deleteTemplateQuestion,
  deleteTemplateSection,
  previewTemplate,
  submitTemplate,
  updateTemplateMeta,
  updateTemplateQuestion,
  updateTemplateSection,
  withdrawTemplate,
} from "@/server/domains/template/service";
import {
  assignEngagement,
  createEngagementAssessment,
  decideEngagementStep,
  saveEngagementResponse,
  submitEngagement,
  updateEngagementMetadata,
  withdrawEngagement,
} from "@/server/domains/engagement/service";
import {
  closeCampaign,
  createCampaignDraft,
  createSchedule,
  launchCampaign,
  setCampaignTargets,
} from "@/server/domains/campaign/service";
import {
  addMitigationScenario,
  approveQuantAnalysis,
  createQuantAnalysis,
  deleteMitigationScenario,
  returnQuantAnalysis,
  runQuantSimulationAction as executeQuantSimulation,
  saveScenarioInputs,
  submitQuantAnalysis,
} from "@/server/domains/quant/service";
import {
  addBuiltInFramework,
  addObligationDeadline,
  checkFrameworkImport,
  createObligation,
  decideFrameworkVersion,
  importFrameworkVersion,
  retireObligationDeadline,
  setDeadlineDueDate,
  setFrameworkApplicability,
  updateObligation,
} from "@/server/domains/framework/service";
import { closeFinding, createFinding, linkFinding, reopenFinding, unlinkFinding, updateFinding } from "@/server/domains/finding/service";
import { acceptProposedFinding, dismissProposedFinding, mergeProposedFinding } from "@/server/domains/finding/triage";
import { proposeRiskFromException, proposeRiskFromFinding } from "@/server/domains/finding/proposal";
import { finalizeDeficiencyClassification, proposeDeficiencyClassification } from "@/server/domains/finding/deficiency";
import {
  cancelControlTest,
  createControlTest,
  createTestPlan,
  retireTestPlan,
  returnControlTest,
  reviewControlTest,
  submitControlTest,
  updateControlTest,
  updateTestPlan,
} from "@/server/domains/controltest/service";
import {
  addRemediationDependency,
  createRemediationAction,
  progressRemediation,
  removeRemediationDependency,
  updateRemediationAction,
  type RemediationParent,
} from "@/server/domains/remediation/service";
import {
  createAuditEngagement,
  createAuditRequest,
  createAuditorAccessGrant,
  fulfillRequestWithEvidence,
  revokeAuditorAccessGrant,
} from "@/server/domains/audit-engagement/service";
import { acknowledgeAnalyticsAlert } from "@/server/domains/intelligence/alerts/service";
import { markAllNotificationsRead, markNotificationRead, updateMyNotificationPreferences } from "@/server/domains/notification/service";
import { decideWorkflowDefinition, proposeWorkflowDefinition } from "@/server/platform/workflow/definitions";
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
  treatmentPriority: { score: number; level: string; explanation: string };
  issues: FieldIssue[];
}

export async function saveDraftAction(assessmentId: string, patch: Record<string, unknown>): Promise<ActionResult<DraftView>> {
  return run(async (ctx) => {
    const db = getDb();
    const draft = await saveAssessmentDraft(ctx, assessmentId, patch);
    const appetite = await evaluateAppetiteForRisk(db, ctx.organizationId, draft.risk.categoryId, draft.residualScore);
    const [definition, priRules, crownJewel] = await Promise.all([
      loadScoringDefinition(db, ctx.organizationId, draft.scoringModelVersionId),
      getActivePrioritizationWeights(db, ctx.organizationId),
      riskHasCrownJewelExposure(db, ctx.organizationId, draft.riskId),
    ]);
    const treatmentPriority = computePriorityFromAssessment(definition, priRules.weights, {
      residualScore: draft.residualScore,
      residualRating: draft.residualRating,
      appetiteStatus: appetite.status,
      crownJewelExposure: crownJewel,
      factorRatings: factorMapFromRows(draft.factorRatings),
      confidence: draft.confidence,
    });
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
      treatmentPriority: { score: treatmentPriority.score, level: treatmentPriority.level, explanation: treatmentPriority.explanation },
      issues: submissionIssues(factsOf(draft, await latestTestsFor(db, draft)), todayUtc()),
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

export async function proposeScoringModelSelectionAction(input: unknown) {
  const result = await run((ctx) => proposeScoringModelChange(ctx, input));
  if (result.ok) revalidatePath("/assessments/configuration");
  return result;
}

export async function proposePrioritizationChangeAction(input: unknown) {
  const result = await run((ctx) => proposePrioritizationChange(ctx, input));
  if (result.ok) revalidatePath("/assessments/configuration");
  return result;
}

export async function proposeFindingDefaultChangeAction(input: unknown) {
  const result = await run((ctx) => proposeFindingDefaultChange(ctx, input));
  if (result.ok) revalidatePath("/assessments/configuration");
  return result;
}

export async function decideAssessmentConfigAction(
  kind: "scoringModel" | "prioritization" | "findingDefault",
  id: string,
  input: unknown,
) {
  const result = await run((ctx) => {
    if (kind === "scoringModel") return decideScoringModelChange(ctx, id, input);
    if (kind === "prioritization") return decidePrioritizationChange(ctx, id, input);
    return decideFindingDefaultChange(ctx, id, input);
  });
  if (result.ok) revalidatePath("/assessments/configuration");
  return result;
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

export async function captureReportSnapshotAction(input: { label: string; period: string }) {
  const result = await run((ctx) => captureReportSnapshot(ctx, input));
  if (result.ok) revalidatePath("/reporting/snapshots");
  return result;
}

export async function saveReportTemplateAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const body = formObject(formData);
  let definition: unknown;
  try {
    definition = JSON.parse(String(body.definition ?? "{}"));
  } catch {
    return { message: "The report definition could not be read. Reload and try again.", issues: [] };
  }
  const result = await run((ctx) =>
    createReportTemplate(ctx, {
      name: body.name,
      description: body.description ?? "",
      datasetKey: body.datasetKey,
      definition,
    }),
  );
  if (result.ok) {
    revalidatePath("/reporting/builder");
    return null;
  }
  return { message: result.message, issues: result.issues };
}

export async function updateReportTemplateAction(templateId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const body = formObject(formData);
  let definition: unknown;
  try {
    definition = JSON.parse(String(body.definition ?? "{}"));
  } catch {
    return { message: "The report definition could not be read. Reload and try again.", issues: [] };
  }
  const result = await run((ctx) =>
    updateReportTemplate(ctx, templateId, {
      name: body.name,
      description: body.description ?? "",
      datasetKey: body.datasetKey,
      definition,
      rowVersion: Number(body.rowVersion),
    }),
  );
  if (result.ok) {
    revalidatePath("/reporting/builder");
    return null;
  }
  return { message: result.message, issues: result.issues };
}

export async function createReportScheduleAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const body = formObject(formData);
  const recipientIds = formData.getAll("recipientIds").map(String).filter(Boolean);
  const result = await run((ctx) =>
    createReportSchedule(ctx, {
      title: body.title,
      templateId: body.templateId,
      frequency: body.frequency,
      firstRunOn: body.firstRunOn,
      recipientIds,
      enabled: body.enabled !== "false",
    }),
  );
  if (result.ok) {
    revalidatePath("/reporting/scheduled");
    return null;
  }
  return { message: result.message, issues: result.issues };
}

export async function createBoardRecordAction(_prev: ActionResult<unknown> | null, formData: FormData): Promise<ActionResult<{ boardNumber: string }>> {
  const body = formObject(formData);
  const result = await run((ctx) => createBoardRecord(ctx, { title: body.title, reportSnapshotId: body.reportSnapshotId }));
  if (result.ok) revalidatePath("/reporting/board");
  return result;
}

export async function updateBoardRecordDraftAction(boardNumber: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const body = formObject(formData);
  const result = await run((ctx) =>
    updateBoardRecordDraft(ctx, boardNumber, {
      rowVersion: Number(body.rowVersion),
      managementActions: body.managementActions,
      decisionsRequiringAttention: body.decisionsRequiringAttention,
    }),
  );
  if (result.ok) revalidatePath(`/reporting/board/${boardNumber}`);
  if (!result.ok) return { message: result.message, issues: result.issues };
  return null;
}

export async function submitBoardRecordAction(boardNumber: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const body = formObject(formData);
  const result = await run((ctx) =>
    submitBoardRecord(ctx, boardNumber, {
      rowVersion: Number(body.rowVersion),
      contentSha256: body.contentSha256,
    }),
  );
  if (result.ok) revalidatePath(`/reporting/board/${boardNumber}`);
  if (!result.ok) return { message: result.message, issues: result.issues };
  return null;
}

export async function decideBoardStepAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const body = formObject(formData);
  const result = await run((ctx) =>
    decideBoardStep(ctx, {
      stepId: body.stepId,
      recordVersionId: body.recordVersionId,
      contentSha256: body.contentSha256,
      decision: body.decision,
      rationale: body.rationale,
    }),
  );
  if (result.ok) {
    revalidatePath("/reporting/board");
    revalidatePath(`/reporting/board/${result.data.boardNumber}`);
  }
  if (!result.ok) return { message: result.message, issues: result.issues };
  return null;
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

// ───────────────────────────── Control library (G9) ─────────────────────────────

export async function createControlAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const result = await run((ctx) => createControl(ctx, formObject(formData)));
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidatePath("/controls");
  redirect(`/controls/${result.data.controlCode}`);
}

export async function updateControlAction(controlId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const result = await run((ctx) => updateControl(ctx, controlId, formObject(formData)));
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidatePath("/controls");
  redirect(`/controls/${result.data.controlCode}`);
}

function controlChanged<T extends { controlCode: string }>(result: ActionResult<T>): ActionResult {
  if (!result.ok) return result;
  revalidatePath("/controls");
  revalidatePath(`/controls/${result.data.controlCode}`);
  return { ok: true, data: undefined };
}

export async function setControlDesignationAction(controlId: string, input: Record<string, unknown>) {
  return controlChanged(await run((ctx) => setControlDesignation(ctx, controlId, input)));
}

export async function addControlApplicabilityAction(controlId: string, controlCode: string, input: Record<string, unknown>) {
  const result = await run((ctx) => addControlApplicability(ctx, controlId, input));
  return controlChanged(result.ok ? { ok: true, data: { controlCode } } : result);
}

export async function removeControlApplicabilityAction(controlId: string, applicabilityId: string) {
  return controlChanged(await run((ctx) => removeControlApplicability(ctx, controlId, { applicabilityId })));
}

export async function addControlCompensationAction(controlId: string, controlCode: string, input: Record<string, unknown>) {
  const result = await run((ctx) => addControlCompensation(ctx, controlId, input));
  if (result.ok) revalidatePath("/controls", "layout");
  return controlChanged(result.ok ? { ok: true, data: { controlCode } } : result);
}

export async function removeControlCompensationAction(controlId: string, compensationId: string) {
  const result = await run((ctx) => removeControlCompensation(ctx, controlId, { compensationId }));
  if (result.ok) revalidatePath("/controls", "layout");
  return controlChanged(result);
}

export type BulkState = { ok: boolean; message: string; issues: FieldIssue[] } | null;

/** Bulk owner reassignment from the register. Each checkbox carries "id:rowVersion". */
export async function reassignControlOwnersAction(_prev: BulkState, formData: FormData): Promise<BulkState> {
  const input = {
    selected: formData.getAll("selected").filter((v): v is string => typeof v === "string"),
    ownerId: formData.get("ownerId"),
    reason: formData.get("reason"),
  };
  const result = await run((ctx) => reassignControlOwners(ctx, input));
  if (!result.ok) return { ok: false, message: result.message, issues: result.issues };
  revalidatePath("/controls");
  const { changed, unchanged } = result.data;
  const message = `Owner reassigned on ${changed} control${changed === 1 ? "" : "s"}.${unchanged > 0 ? ` ${unchanged} already had this owner and ${unchanged === 1 ? "was" : "were"} left unchanged.` : ""}`;
  return { ok: true, message, issues: [] };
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

type EvidenceResult = { subjectHref: string | null; evidenceNumber: string };

/** Refreshes the record a document was changed through, and the library pages. */
function revalidateEvidence(r: EvidenceResult) {
  if (r.subjectHref) revalidatePath(r.subjectHref.split("?")[0] ?? r.subjectHref);
  revalidatePath("/evidence");
  revalidatePath(`/evidence/${r.evidenceNumber}`);
}

async function evidenceAction(fn: (ctx: RequestContext) => Promise<EvidenceResult>) {
  const result = await run(fn);
  if (result.ok) revalidateEvidence(result.data);
  return result;
}

/** Adds a note or a link as evidence to a record. Files are uploaded through the upload routes, which take the bytes. */
export async function createEvidenceAction(subject: { type: EvidenceSubjectType; id: string }, input: Record<string, unknown>) {
  return evidenceAction((ctx) => createEvidence(ctx, { type: subject.type, id: subject.id }, input));
}

export async function addEvidenceVersionAction(evidenceId: string, input: Record<string, unknown>, scope?: { type: EvidenceSubjectType; id: string }) {
  return evidenceAction((ctx) => addEvidenceVersion(ctx, evidenceId, input, undefined, { scope }));
}

export async function updateEvidenceControlsAction(evidenceId: string, input: Record<string, unknown>, scope?: { type: EvidenceSubjectType; id: string }) {
  return evidenceAction((ctx) => updateEvidenceControls(ctx, evidenceId, input, new Date(), scope));
}

export async function supersedeEvidenceAction(evidenceId: string, input: Record<string, unknown>, scope?: { type: EvidenceSubjectType; id: string }) {
  return evidenceAction((ctx) => supersedeEvidence(ctx, evidenceId, input, new Date(), scope));
}

/** Links an existing library document to another record. */
export async function linkEvidenceAction(evidenceId: string, input: Record<string, unknown>) {
  return evidenceAction((ctx) => linkExistingEvidence(ctx, evidenceId, input));
}

export async function updateEvidenceCatalogAction(evidenceId: string, input: Record<string, unknown>) {
  return evidenceAction((ctx) => updateEvidenceCatalog(ctx, evidenceId, input));
}

export async function reviewEvidenceAction(evidenceId: string, input: Record<string, unknown>) {
  return evidenceAction((ctx) => reviewEvidenceVersion(ctx, evidenceId, input));
}

/** Adds a comment to any registered record. The record's adapter decides whether the caller may see it and comment. */
export async function addRecordCommentAction(ref: RecordRef, input: Record<string, unknown>) {
  const result = await run((ctx) => addComment(ctx, ref, input));
  if (result.ok) revalidatePath(result.data.href);
  return result.ok ? { ok: true as const, data: { commentId: result.data.commentId } } : result;
}

// ───────────────────────────── Organization context and inventory (G3) ─────────────────────────────

export async function createAssetAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const result = await run((ctx) => createAsset(ctx, formObject(formData)));
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidatePath("/inventory/assets");
  redirect(`/inventory/assets/${result.data.assetNumber}`);
}

export async function updateAssetAction(assetId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const result = await run((ctx) => updateAsset(ctx, assetId, formObject(formData)));
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidatePath(`/inventory/assets/${result.data.assetNumber}`);
  redirect(`/inventory/assets/${result.data.assetNumber}`);
}

export async function setAssetRetiredAction(assetId: string, retire: boolean, input: { rationale: string; rowVersion: number }) {
  const result = await run((ctx) => (retire ? retireAsset(ctx, assetId, input) : reactivateAsset(ctx, assetId, input)));
  if (result.ok) {
    revalidatePath("/inventory/assets");
    revalidatePath(`/inventory/assets/${result.data.assetNumber}`);
  }
  return result.ok ? { ok: true as const, data: undefined } : result;
}

export async function createProcessAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const result = await run((ctx) => createProcess(ctx, formObject(formData)));
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidatePath("/inventory/processes");
  redirect(`/inventory/processes/${result.data.processNumber}`);
}

export async function updateProcessAction(processId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const result = await run((ctx) => updateProcess(ctx, processId, formObject(formData)));
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidatePath(`/inventory/processes/${result.data.processNumber}`);
  redirect(`/inventory/processes/${result.data.processNumber}`);
}

export async function setProcessRetiredAction(processId: string, retire: boolean, input: { rationale: string; rowVersion: number }) {
  const result = await run((ctx) => (retire ? retireProcess(ctx, processId, input) : reactivateProcess(ctx, processId, input)));
  if (result.ok) {
    revalidatePath("/inventory/processes");
    revalidatePath(`/inventory/processes/${result.data.processNumber}`);
  }
  return result.ok ? { ok: true as const, data: undefined } : result;
}

export async function linkProcessAssetAction(processId: string, targetId: string) {
  const result = await run((ctx) => linkProcessAsset(ctx, processId, { targetId }));
  if (result.ok) {
    revalidatePath(`/inventory/processes/${result.data.processNumber}`);
    revalidatePath(`/inventory/assets/${result.data.assetNumber}`);
  }
  return result.ok ? { ok: true as const, data: undefined } : result;
}

export async function unlinkProcessAssetAction(processId: string, assetId: string) {
  const result = await run((ctx) => unlinkProcessAsset(ctx, processId, assetId));
  if (result.ok) {
    revalidatePath(`/inventory/processes/${result.data.processNumber}`);
    revalidatePath(`/inventory/assets/${result.data.assetNumber}`);
  }
  return result.ok ? { ok: true as const, data: undefined } : result;
}

export async function linkRiskInventoryAction(riskId: string, kind: "asset" | "process" | "vendor", targetId: string) {
  const result = await run(async (ctx) => {
    if (kind === "vendor") {
      const linked = await linkRiskVendor(ctx, riskId, { targetId });
      return { riskNumber: linked.riskNumber, href: `/vendors/inventory/${linked.vendorNumber}` };
    }
    const linked = kind === "asset" ? await linkRiskAsset(ctx, riskId, { targetId }) : await linkRiskProcess(ctx, riskId, { targetId });
    return { riskNumber: linked.riskNumber, href: "assetNumber" in linked ? `/inventory/assets/${linked.assetNumber}` : `/inventory/processes/${linked.processNumber}` };
  });
  if (result.ok) {
    revalidatePath(`/risks/${result.data.riskNumber}`);
    revalidatePath(result.data.href);
  }
  return result.ok ? { ok: true as const, data: undefined } : result;
}

export async function unlinkRiskInventoryAction(riskId: string, kind: "asset" | "process" | "vendor", targetId: string) {
  const result = await run(async (ctx) => {
    if (kind === "vendor") {
      const removed = await unlinkRiskVendor(ctx, riskId, targetId);
      return { riskNumber: removed.riskNumber, href: `/vendors/inventory/${removed.vendorNumber}` };
    }
    const removed = kind === "asset" ? await unlinkRiskAsset(ctx, riskId, targetId) : await unlinkRiskProcess(ctx, riskId, targetId);
    return { riskNumber: removed.riskNumber, href: "assetNumber" in removed ? `/inventory/assets/${removed.assetNumber}` : `/inventory/processes/${removed.processNumber}` };
  });
  if (result.ok) {
    revalidatePath(`/risks/${result.data.riskNumber}`);
    revalidatePath(result.data.href);
  }
  return result.ok ? { ok: true as const, data: undefined } : result;
}

function vendorFormPayload(formData: FormData) {
  return { ...formObject(formData), businessUnitIds: formData.getAll("businessUnitIds") };
}

export async function createVendorAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const result = await run((ctx) => createVendor(ctx, vendorFormPayload(formData)));
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidatePath("/vendors/inventory");
  redirect(`/vendors/inventory/${result.data.vendorNumber}`);
}

export async function updateVendorAction(vendorId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const result = await run((ctx) => updateVendor(ctx, vendorId, vendorFormPayload(formData)));
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidatePath("/vendors/inventory");
  revalidatePath(`/vendors/inventory/${result.data.vendorNumber}`);
  redirect(`/vendors/inventory/${result.data.vendorNumber}`);
}

export async function setVendorRetiredAction(vendorId: string, retire: boolean, input: { rationale: string; rowVersion: number }) {
  const payload = { rowVersion: input.rowVersion, reason: input.rationale };
  const result = await run((ctx) => (retire ? retireVendor(ctx, vendorId, payload) : reactivateVendor(ctx, vendorId, payload)));
  if (result.ok) {
    revalidatePath("/vendors/inventory");
    revalidatePath(`/vendors/inventory/${result.data.vendorNumber}`);
  }
  return result.ok ? { ok: true as const, data: undefined } : result;
}

export async function updateVendorTierFactorsAction(vendorId: string, input: Record<string, unknown>) {
  const result = await run((ctx) => updateTierFactors(ctx, vendorId, input));
  if (result.ok) revalidatePath("/vendors/inventory", "layout");
  return result.ok ? { ok: true as const, data: undefined } : result;
}

export async function confirmVendorTierAction(vendorId: string, rowVersion: number) {
  const result = await run((ctx) => confirmVendorTier(ctx, vendorId, { rowVersion, acceptRecommended: true as const }));
  if (result.ok) revalidatePath("/vendors/inventory", "layout");
  return result.ok ? { ok: true as const, data: undefined } : result;
}

export async function overrideVendorTierAction(vendorId: string, input: { rowVersion: number; overrideTier: string; justification: string }) {
  const result = await run((ctx) => overrideVendorTier(ctx, vendorId, input));
  if (result.ok) revalidatePath("/vendors/inventory", "layout");
  return result.ok ? { ok: true as const, data: undefined } : result;
}

export async function startVendorIntakeAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const result = await run((ctx) => startVendorIntake(ctx, { ...vendorFormPayload(formData), title: String(formData.get("title") ?? "") || undefined }));
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidatePath("/vendors/intake");
  redirect(`/vendors/intake/${result.data.vendorNumber}`);
}

export async function saveVendorIntakeResponseAction(vendorNumber: string, questionKey: string, value: unknown, rowVersion?: number) {
  return run((ctx) => saveVendorIntakeResponse(ctx, vendorNumber, questionKey, value, rowVersion));
}

export async function completeVendorIntakeAction(vendorNumber: string, rowVersion: number) {
  const result = await run((ctx) => completeVendorIntakeQuestionnaire(ctx, vendorNumber, { rowVersion }));
  if (result.ok) revalidatePath(`/vendors/intake/${vendorNumber}`);
  return result;
}

export async function advanceVendorOnboardingAction(vendorNumber: string, rowVersion: number) {
  const result = await run((ctx) => advanceVendorOnboarding(ctx, vendorNumber, { rowVersion }));
  if (result.ok) revalidatePath(`/vendors/intake/${vendorNumber}`);
  return result;
}

export async function recordVendorRiskAcceptanceAction(vendorNumber: string, input: Record<string, unknown>) {
  const result = await run((ctx) => recordVendorRiskAcceptance(ctx, vendorNumber, input));
  if (result.ok) revalidatePath(`/vendors/intake/${vendorNumber}`);
  return result;
}

export async function approveVendorOnboardingAction(vendorNumber: string, rowVersion: number) {
  const result = await run((ctx) => approveVendorOnboarding(ctx, vendorNumber, { rowVersion }));
  if (result.ok) {
    revalidatePath("/vendors/intake");
    revalidatePath(`/vendors/intake/${vendorNumber}`);
    revalidatePath(`/vendors/inventory/${vendorNumber}`);
  }
  return result;
}

export async function createVendorContractAction(input: Record<string, unknown>) {
  const result = await run((ctx) => createVendorContract(ctx, input));
  if (result.ok) {
    revalidatePath("/vendors/contracts");
    if (result.data.vendorNumber) revalidatePath(`/vendors/inventory/${result.data.vendorNumber}`);
    if (result.data.contractNumber) revalidatePath(`/vendors/contracts/${result.data.contractNumber}`);
  }
  return result;
}

export async function reviewContractClauseAction(contractNumber: string, input: Record<string, unknown>) {
  const result = await run((ctx) => reviewContractClause(ctx, contractNumber, input));
  if (result.ok) revalidatePath(`/vendors/contracts/${contractNumber}`);
  return result;
}

export async function recordContractLegalSignOffAction(contractNumber: string, input: Record<string, unknown>) {
  const result = await run((ctx) => recordContractLegalSignOff(ctx, contractNumber, input));
  if (result.ok) revalidatePath(`/vendors/contracts/${contractNumber}`);
  return result;
}

export async function startVendorOffboardingAction(vendorNumber: string, rowVersion: number) {
  const result = await run((ctx) => startVendorOffboarding(ctx, { vendorNumber, rowVersion }));
  if (result.ok) {
    revalidatePath("/vendors/offboarding");
    revalidatePath(`/vendors/offboarding/${vendorNumber}`);
    revalidatePath(`/vendors/inventory/${vendorNumber}`);
  }
  return result;
}

export async function completeOffboardingItemAction(vendorNumber: string, input: Record<string, unknown>) {
  const result = await run((ctx) => completeOffboardingItem(ctx, vendorNumber, input));
  if (result.ok) revalidatePath(`/vendors/offboarding/${vendorNumber}`);
  return result;
}

export async function validateOffboardingItemAction(vendorNumber: string, input: Record<string, unknown>) {
  const result = await run((ctx) => validateOffboardingItem(ctx, vendorNumber, input));
  if (result.ok) {
    revalidatePath("/vendors/offboarding");
    revalidatePath(`/vendors/offboarding/${vendorNumber}`);
    revalidatePath(`/vendors/inventory/${vendorNumber}`);
  }
  return result;
}

export async function createMonitoringSignalAction(input: Record<string, unknown>) {
  const result = await run((ctx) => createMonitoringSignal(ctx, input));
  if (result.ok) {
    revalidatePath("/vendors/monitoring");
    revalidatePath("/vendors");
  }
  return result;
}

export async function verifyMonitoringSignalAction(input: Record<string, unknown>) {
  const result = await run((ctx) => verifyMonitoringSignal(ctx, input));
  if (result.ok) {
    revalidatePath("/vendors/monitoring");
    revalidatePath("/vendors/findings");
    revalidatePath("/findings");
  }
  return result;
}

export async function createVendorDependencyAction(input: Record<string, unknown>) {
  const result = await run((ctx) => createVendorDependency(ctx, input));
  if (result.ok) {
    revalidatePath("/vendors/fourth-party");
    revalidatePath("/vendors");
    if (result.data.vendorNumber) revalidatePath(`/vendors/inventory/${result.data.vendorNumber}`);
  }
  return result;
}

export async function checkAssetImportAction(content: string, fileName: string) {
  return run((ctx) => dryRunAssetImport(ctx, { content, fileName }));
}

export async function importAssetsAction(content: string, fileName: string, sha256: string) {
  const result = await run((ctx) => commitAssetImport(ctx, { content, fileName, sha256 }));
  if (result.ok) revalidatePath("/inventory/assets");
  return result;
}

const ORGANIZATION_CHANGES = {
  createLegalEntity,
  updateLegalEntity,
  createRegion,
  updateRegion,
  createBusinessUnit,
  updateBusinessUnit,
} as const;

/** Organization structure administration. The service authorizes, validates and audits each change. */
export async function changeOrganizationStructureAction(change: keyof typeof ORGANIZATION_CHANGES, input: Record<string, unknown>) {
  if (!Object.hasOwn(ORGANIZATION_CHANGES, change)) return { ok: false as const, message: "Unknown change.", issues: [] };
  const service = ORGANIZATION_CHANGES[change];
  const result = await run((ctx) => service(ctx, input));
  if (result.ok) revalidatePath("/admin/organization");
  return result.ok ? { ok: true as const, data: undefined } : result;
}

// ───────────────────────────── Policy Library ─────────────────────────────

function revalidatePolicy(policyNumber: string) {
  revalidatePath(`/policies/${policyNumber}`);
  revalidatePath("/policies");
  revalidatePath("/approvals");
}

export async function createPolicyAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const result = await run((ctx) => createPolicy(ctx, formObject(formData)));
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidatePath("/policies");
  redirect(`/policies/${result.data.policyNumber}?tab=versions`);
}

export async function updatePolicyDocumentAction(policyNumber: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const result = await run((ctx) => updatePolicyDocument(ctx, policyNumber, formObject(formData)));
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidatePolicy(result.data.policyNumber);
  redirect(`/policies/${result.data.policyNumber}?saved=document`);
}

export async function savePolicyDraftAction(policyNumber: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const result = await run((ctx) =>
    savePolicyDraft(ctx, policyNumber, { ...formObject(formData), businessUnitIds: formData.getAll("businessUnitIds"), regionIds: formData.getAll("regionIds") }),
  );
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidatePolicy(result.data.policyNumber);
  redirect(`/policies/${result.data.policyNumber}?tab=versions&saved=${result.data.invalidated > 0 ? "invalidated" : result.data.changed ? "draft" : "unchanged"}`);
}

const POLICY_VERSION_ACTIONS = {
  submit: submitPolicyVersion,
  publish: publishPolicyVersion,
  withdraw: withdrawPolicyVersion,
} as const;

/** Submit, publish or withdraw the open version. The service authorizes, validates, checks the row version and audits. */
export async function policyVersionAction(policyNumber: string, action: keyof typeof POLICY_VERSION_ACTIONS, input: Record<string, unknown>) {
  if (!Object.hasOwn(POLICY_VERSION_ACTIONS, action)) return { ok: false as const, message: "Unknown action.", issues: [] };
  const result = await run((ctx) => POLICY_VERSION_ACTIONS[action](ctx, policyNumber, input));
  if (result.ok) revalidatePolicy(policyNumber);
  return result.ok ? { ok: true as const, data: undefined } : result;
}

export async function startPolicyVersionAction(policyNumber: string) {
  const result = await run((ctx) => startNewPolicyVersion(ctx, policyNumber));
  if (result.ok) revalidatePolicy(policyNumber);
  return result.ok ? { ok: true as const, data: undefined } : result;
}

/** One decision on one policy approval step, bound to the record version and hash the approver was shown. */
export async function decidePolicyStepAction(input: Record<string, unknown>) {
  const result = await run((ctx) => decidePolicyStep(ctx, input));
  if (result.ok) revalidatePolicy(result.data.policyNumber);
  return result;
}

export async function policyControlAction(policyNumber: string, link: boolean, input: Record<string, unknown>) {
  const result = await run((ctx) => (link ? linkPolicyControl(ctx, policyNumber, input) : unlinkPolicyControl(ctx, policyNumber, input)));
  if (result.ok) revalidatePolicy(policyNumber);
  return result.ok ? { ok: true as const, data: undefined } : result;
}

// ───────────────────────────── Workflow definitions ─────────────────────────────

export async function proposeWorkflowDefinitionAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const result = await run((ctx) => proposeWorkflowDefinition(ctx, formObject(formData)));
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidatePath("/admin/workflows");
  redirect("/admin/workflows?proposed=1");
}

export async function decideWorkflowDefinitionAction(versionId: string, input: Record<string, unknown>) {
  const result = await run((ctx) => decideWorkflowDefinition(ctx, versionId, input));
  if (result.ok) revalidatePath("/admin/workflows");
  return result.ok ? { ok: true as const, data: undefined } : result;
}

// ───────────────────────────── My Work, notifications and delegation (G6) ─────────────────────────────

const revalidateMyWork = () => {
  revalidatePath("/workspace");
  revalidatePath("/notifications");
};

export async function markNotificationReadAction(notificationId: string) {
  const result = await run((ctx) => markNotificationRead(ctx, { notificationId }));
  if (result.ok) revalidateMyWork();
  return result;
}

export async function markAllNotificationsReadAction() {
  const result = await run((ctx) => markAllNotificationsRead(ctx));
  if (result.ok) revalidateMyWork();
  return result;
}

export async function updateNotificationPreferencesAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const result = await run((ctx) => updateMyNotificationPreferences(ctx, formObject(formData)));
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidatePath("/notifications");
  redirect(`/notifications?tab=preferences&saved=${result.data.changed > 0 ? "1" : "0"}`);
}

export async function createDelegationAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const result = await run((ctx) => createDelegation(ctx, formObject(formData)));
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidatePath("/workspace");
  redirect("/workspace?delegation=created#delegations");
}

export async function revokeDelegationAction(input: Record<string, unknown>) {
  const result = await run((ctx) => revokeDelegation(ctx, input));
  if (result.ok) revalidatePath("/workspace");
  return result.ok ? { ok: true as const, data: undefined } : result;
}

export async function launchAcknowledgementCampaignAction(policyNumber: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const result = await run((ctx) => launchAcknowledgementCampaign(ctx, policyNumber, { ...formObject(formData), audienceRoles: formData.getAll("audienceRoles") }));
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidatePolicy(policyNumber);
  redirect(`/policies/${policyNumber}?saved=campaign`);
}

export async function closeAcknowledgementCampaignAction(policyNumber: string, input: Record<string, unknown>) {
  const result = await run((ctx) => closeAcknowledgementCampaign(ctx, policyNumber, input));
  if (result.ok) revalidatePolicy(policyNumber);
  return result.ok ? { ok: true as const, data: undefined } : result;
}

export async function acknowledgePolicyAction(acknowledgementId: string) {
  const result = await run((ctx) => acknowledgePolicy(ctx, { acknowledgementId }));
  if (result.ok) {
    revalidateMyWork();
    revalidatePolicy(result.data.policyNumber);
  }
  return result.ok ? { ok: true as const, data: undefined } : result;
}

// ───────────────────────────── Framework library, mapping and obligations (G10) ─────────────────────────────

const revalidateFrameworks = () => {
  revalidatePath("/frameworks", "layout");
  revalidatePath("/obligations");
  revalidatePath("/controls", "layout");
  revalidatePath("/approvals");
  revalidatePath("/workspace");
};

/** Checks an import file without writing anything. */
export async function checkFrameworkImportAction(input: Record<string, unknown>) {
  return run((ctx) => checkFrameworkImport(ctx, input));
}

/** Imports a checked file as a version awaiting activation. */
export async function importFrameworkAction(input: Record<string, unknown>) {
  const result = await run((ctx) => importFrameworkVersion(ctx, input));
  if (result.ok) revalidateFrameworks();
  return result;
}

export async function addBuiltInFrameworkAction(file: string) {
  const result = await run((ctx) => addBuiltInFramework(ctx, { file }));
  if (result.ok) revalidateFrameworks();
  return result;
}

export async function decideFrameworkVersionAction(input: Record<string, unknown>) {
  const result = await run((ctx) => decideFrameworkVersion(ctx, input));
  if (result.ok) revalidateFrameworks();
  return result.ok ? { ok: true as const, data: undefined } : result;
}

export async function setFrameworkApplicabilityAction(key: string, input: Record<string, unknown>) {
  const result = await run((ctx) => setFrameworkApplicability(ctx, key, input));
  if (result.ok) revalidateFrameworks();
  return result.ok ? { ok: true as const, data: undefined } : result;
}

export async function createMappingAction(input: Record<string, unknown>) {
  const result = await run((ctx) => createMapping(ctx, input));
  if (result.ok) revalidateFrameworks();
  return result;
}

const MAPPING_ACTIONS = {
  update: updateMapping,
  submit: submitMapping,
  revise: reviseMapping,
  retire: retireMapping,
} as const;

/** Edit, submit, revise or retire a mapping. The service authorizes, validates, checks the row version and audits. */
export async function mappingAction(mappingId: string, action: keyof typeof MAPPING_ACTIONS, input: Record<string, unknown>) {
  if (!Object.hasOwn(MAPPING_ACTIONS, action)) return { ok: false as const, message: "Unknown action.", issues: [] };
  const result = await run((ctx) => MAPPING_ACTIONS[action](ctx, mappingId, input));
  if (result.ok) revalidateFrameworks();
  return result.ok ? { ok: true as const, data: undefined } : result;
}

/** One decision on one mapping approval step, bound to the record version and hash the approver was shown. */
export async function decideMappingStepAction(input: Record<string, unknown>) {
  const result = await run((ctx) => decideMappingStep(ctx, input));
  if (result.ok) revalidateFrameworks();
  return result.ok ? { ok: true as const, data: undefined } : result;
}

const OBLIGATION_ACTIONS = {
  create: (ctx: RequestContext, id: string, input: Record<string, unknown>) => createObligation(ctx, id, input),
  update: (ctx: RequestContext, id: string, input: Record<string, unknown>) => updateObligation(ctx, id, input),
  addDeadline: (ctx: RequestContext, id: string, input: Record<string, unknown>) => addObligationDeadline(ctx, id, input),
  setDue: (ctx: RequestContext, _id: string, input: Record<string, unknown>) => setDeadlineDueDate(ctx, input),
  retireDeadline: (ctx: RequestContext, _id: string, input: Record<string, unknown>) => retireObligationDeadline(ctx, input),
} as const;

/** Obligation details and deadlines. `id` is the requirement for create and the obligation otherwise. */
export async function obligationAction(action: keyof typeof OBLIGATION_ACTIONS, id: string, input: Record<string, unknown>) {
  if (!Object.hasOwn(OBLIGATION_ACTIONS, action)) return { ok: false as const, message: "Unknown action.", issues: [] };
  const result = await run((ctx) => OBLIGATION_ACTIONS[action](ctx, id, input));
  if (result.ok) revalidateFrameworks();
  return result.ok ? { ok: true as const, data: undefined } : result;
}

// ───────────────────────────── Findings and remediation (G11) ─────────────────────────────

function revalidateFindings() {
  revalidatePath("/findings", "layout");
  revalidatePath("/remediation", "layout");
  revalidatePath("/exceptions", "layout");
  revalidatePath("/risks", "layout");
  revalidatePath("/workspace");
}

export async function createFindingAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const result = await run((ctx) => createFinding(ctx, formObject(formData)));
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidateFindings();
  redirect(`/findings/${result.data.findingNumber}`);
}

export async function updateFindingAction(findingId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const result = await run((ctx) => updateFinding(ctx, findingId, formObject(formData)));
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidateFindings();
  redirect(`/findings/${result.data.findingNumber}`);
}

const FINDING_ACTIONS = {
  close: (ctx: RequestContext, id: string, input: Record<string, unknown>) => closeFinding(ctx, id, input),
  reopen: (ctx: RequestContext, id: string, input: Record<string, unknown>) => reopenFinding(ctx, id, input),
  link: (ctx: RequestContext, id: string, input: Record<string, unknown>) => linkFinding(ctx, id, input),
  unlink: (ctx: RequestContext, id: string, input: Record<string, unknown>) => unlinkFinding(ctx, id, input),
  triageAccept: (ctx: RequestContext, id: string, input: Record<string, unknown>) => acceptProposedFinding(ctx, id, input),
  triageDismiss: (ctx: RequestContext, id: string, input: Record<string, unknown>) => dismissProposedFinding(ctx, id, input),
  triageMerge: (ctx: RequestContext, id: string, input: Record<string, unknown>) => mergeProposedFinding(ctx, id, input),
} as const;

/** Close, reopen, link or unlink a finding. The service authorizes, validates, checks the row version and audits. */
export async function findingAction(findingId: string, action: keyof typeof FINDING_ACTIONS, input: Record<string, unknown>) {
  if (!Object.hasOwn(FINDING_ACTIONS, action)) return { ok: false as const, message: "Unknown action.", issues: [] };
  const result = await run((ctx) => FINDING_ACTIONS[action](ctx, findingId, input));
  if (result.ok) revalidateFindings();
  return result.ok ? { ok: true as const, data: undefined } : result;
}

/** Creates a Draft risk proposed from a finding or an exception, linked back to it, and opens the risk. */
export async function proposeRiskAction(source: { kind: "finding" | "exception"; id: string }, _prev: FormState, formData: FormData): Promise<FormState> {
  const input = formObject(formData);
  const result = await run(async (ctx): Promise<{ riskNumber: string }> =>
    source.kind === "finding" ? proposeRiskFromFinding(ctx, String(source.id), input) : proposeRiskFromException(ctx, String(source.id), input),
  );
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidateFindings();
  redirect(`/risks/${result.data.riskNumber}`);
}

export async function addRemediationAction(parent: RemediationParent, input: Record<string, unknown>) {
  const target: RemediationParent = "findingId" in parent ? { findingId: String(parent.findingId) } : { exceptionId: String(parent.exceptionId) };
  const result = await run((ctx) => createRemediationAction(ctx, target, input));
  if (result.ok) revalidateFindings();
  return result.ok ? { ok: true as const, data: { actionNumber: result.data.actionNumber } } : result;
}

export async function updateRemediationFormAction(actionId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const result = await run((ctx) => updateRemediationAction(ctx, actionId, formObject(formData)));
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidateFindings();
  redirect(`/remediation/${result.data.actionNumber}`);
}

const REMEDIATION_ACTIONS = {
  progress: (ctx: RequestContext, id: string, input: Record<string, unknown>) => progressRemediation(ctx, id, input),
  addDependency: (ctx: RequestContext, id: string, input: Record<string, unknown>) => addRemediationDependency(ctx, id, input),
  removeDependency: (ctx: RequestContext, id: string, input: Record<string, unknown>) => removeRemediationDependency(ctx, id, input),
} as const;

/** Progress, due-date changes, validation and dependencies of one remediation action. */
export async function remediationAction(actionId: string, action: keyof typeof REMEDIATION_ACTIONS, input: Record<string, unknown>) {
  if (!Object.hasOwn(REMEDIATION_ACTIONS, action)) return { ok: false as const, message: "Unknown action.", issues: [] };
  const result = await run((ctx) => REMEDIATION_ACTIONS[action](ctx, actionId, input));
  if (result.ok) revalidateFindings();
  return result.ok ? { ok: true as const, data: undefined } : result;
}

// ───────────────────────────── Control testing (G12) ─────────────────────────────

function revalidateControlTesting() {
  revalidatePath("/controls", "layout");
  revalidateFindings();
}

export async function createControlTestAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const result = await run((ctx) => createControlTest(ctx, formObject(formData)));
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidateControlTesting();
  redirect(`/controls/tests/${result.data.testNumber}`);
}

export async function updateControlTestAction(testId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const result = await run((ctx) => updateControlTest(ctx, testId, formObject(formData)));
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidateControlTesting();
  redirect(`/controls/tests/${result.data.testNumber}`);
}

const CONTROL_TEST_ACTIONS = {
  submit: (ctx: RequestContext, id: string, input: Record<string, unknown>) => submitControlTest(ctx, id, input),
  return: (ctx: RequestContext, id: string, input: Record<string, unknown>) => returnControlTest(ctx, id, input),
  cancel: (ctx: RequestContext, id: string, input: Record<string, unknown>) => cancelControlTest(ctx, id, input),
  review: (ctx: RequestContext, id: string, input: Record<string, unknown>) => reviewControlTest(ctx, id, input),
} as const;

/** Submit, return, cancel or conclude a control test. The service authorizes, validates, checks the row version and audits. */
export async function controlTestAction(testId: string, action: keyof typeof CONTROL_TEST_ACTIONS, input: Record<string, unknown>) {
  if (!Object.hasOwn(CONTROL_TEST_ACTIONS, action)) return { ok: false as const, message: "Unknown action.", issues: [] };
  const result = await run(async (ctx) => {
    await CONTROL_TEST_ACTIONS[action](ctx, testId, input);
  });
  if (result.ok) revalidateControlTesting();
  return result.ok ? { ok: true as const, data: undefined } : result;
}

export async function saveTestPlanAction(target: { controlId: string } | { planId: string }, _prev: FormState, formData: FormData): Promise<FormState> {
  const input = formObject(formData);
  const result = await run(async (ctx) => {
    if ("planId" in target) await updateTestPlan(ctx, String(target.planId), input);
    else await createTestPlan(ctx, String(target.controlId), input);
  });
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidateControlTesting();
  return null;
}

export async function retireTestPlanAction(planId: string, input: Record<string, unknown>) {
  const result = await run((ctx) => retireTestPlan(ctx, planId, input));
  if (result.ok) revalidateControlTesting();
  return result.ok ? { ok: true as const, data: undefined } : result;
}

const DEFICIENCY_ACTIONS = {
  propose: (ctx: RequestContext, id: string, input: Record<string, unknown>) => proposeDeficiencyClassification(ctx, id, input),
  finalize: (ctx: RequestContext, id: string, input: Record<string, unknown>) => finalizeDeficiencyClassification(ctx, id, input),
} as const;

/** Propose or finalize the classification of a control deficiency. */
export async function deficiencyAction(findingId: string, action: keyof typeof DEFICIENCY_ACTIONS, input: Record<string, unknown>) {
  if (!Object.hasOwn(DEFICIENCY_ACTIONS, action)) return { ok: false as const, message: "Unknown action.", issues: [] };
  const result = await run((ctx) => DEFICIENCY_ACTIONS[action](ctx, findingId, input));
  if (result.ok) revalidateControlTesting();
  return result.ok ? { ok: true as const, data: undefined } : result;
}

// ───────────────────────────── Statement of Applicability (G13) ─────────────────────────────

function revalidateSoa() {
  revalidatePath("/soa", "layout");
  revalidatePath("/approvals");
  revalidatePath("/my-work");
}

export async function createSoaAction(input: Record<string, unknown>) {
  const result = await run((ctx) => createSoa(ctx, input));
  if (result.ok) revalidateSoa();
  return result.ok ? { ok: true as const, data: { id: result.data.id } } : result;
}

const SOA_ACTIONS = {
  update: updateSoa,
  attest: attestSoaLicence,
  addControl: addSoaControl,
  submit: submitSoa,
  withdraw: withdrawSoa,
} as const;

/** Edit, attest, add a control to, submit or withdraw a statement. The service authorizes, validates, checks the row version and audits. */
export async function soaAction(soaId: string, action: keyof typeof SOA_ACTIONS, input: Record<string, unknown>) {
  if (!Object.hasOwn(SOA_ACTIONS, action)) return { ok: false as const, message: "Unknown action.", issues: [] };
  const result = await run(async (ctx) => (await SOA_ACTIONS[action](ctx, soaId, input)).id);
  if (result.ok) revalidateSoa();
  return result;
}

const SOA_ENTRY_ACTIONS = {
  update: (ctx: RequestContext, id: string, input: Record<string, unknown>) => updateSoaEntry(ctx, id, input),
  remove: (ctx: RequestContext, id: string, input: Record<string, unknown>) => removeSoaControl(ctx, id, input),
  linkRisk: (ctx: RequestContext, id: string, input: Record<string, unknown>) => linkSoaRisk(ctx, id, input),
  linkEvidence: (ctx: RequestContext, id: string, input: Record<string, unknown>) => linkSoaEvidence(ctx, id, input),
  unlinkRisk: (ctx: RequestContext, _id: string, input: Record<string, unknown>) => unlinkSoaRisk(ctx, String(input.linkId ?? "")),
  unlinkEvidence: (ctx: RequestContext, _id: string, input: Record<string, unknown>) => unlinkSoaEvidence(ctx, String(input.linkId ?? "")),
} as const;

/** Change one entry of a statement: its decision, links, or removal of an organization control. */
export async function soaEntryAction(entryId: string, action: keyof typeof SOA_ENTRY_ACTIONS, input: Record<string, unknown>) {
  if (!Object.hasOwn(SOA_ENTRY_ACTIONS, action)) return { ok: false as const, message: "Unknown action.", issues: [] };
  const result = await run(async (ctx) => {
    await SOA_ENTRY_ACTIONS[action](ctx, entryId, input);
  });
  if (result.ok) revalidateSoa();
  return result.ok ? { ok: true as const, data: undefined } : result;
}

/** One decision on one statement approval step, bound to the record version and hash the approver was shown. */
export async function decideSoaStepAction(input: Record<string, unknown>) {
  const result = await run((ctx) => decideSoaStep(ctx, input));
  if (result.ok) revalidateSoa();
  return result.ok ? { ok: true as const, data: undefined } : result;
}

// ───────────────────────────── Assessment templates (G14) ─────────────────────────────

function revalidateTemplates() {
  revalidatePath("/assessments", "layout");
  revalidatePath("/approvals");
  revalidatePath("/workspace");
}

export async function createTemplateAction(input: Record<string, unknown>) {
  const result = await run((ctx) => createTemplate(ctx, input));
  if (result.ok) revalidateTemplates();
  return result.ok ? { ok: true as const, data: result.data } : result;
}

export async function updateTemplateAction(templateId: string, input: Record<string, unknown>) {
  const result = await run((ctx) => updateTemplateMeta(ctx, templateId, input));
  if (result.ok) revalidateTemplates();
  return result;
}

export async function submitTemplateAction(templateId: string, input: Record<string, unknown>) {
  const result = await run((ctx) => submitTemplate(ctx, templateId, input));
  if (result.ok) revalidateTemplates();
  return result;
}

export async function withdrawTemplateAction(templateId: string, input: Record<string, unknown>) {
  const result = await run((ctx) => withdrawTemplate(ctx, templateId, input));
  if (result.ok) revalidateTemplates();
  return result;
}

export async function decideTemplateStepAction(input: Record<string, unknown>) {
  const result = await run((ctx) => decideTemplateStep(ctx, input));
  if (result.ok) revalidateTemplates();
  return result.ok ? { ok: true as const, data: undefined } : result;
}

export async function templateSectionAction(templateId: string, action: "create" | "update" | "delete", input: Record<string, unknown>, sectionId?: string) {
  const result = await run(async (ctx) => {
    if (action === "create") return createTemplateSection(ctx, templateId, input);
    if (action === "update" && sectionId) return updateTemplateSection(ctx, sectionId, input);
    if (action === "delete" && sectionId) return deleteTemplateSection(ctx, sectionId, Number(input.rowVersion));
    throw new Error("Unknown action");
  });
  if (result.ok) revalidateTemplates();
  return result;
}

export async function templateQuestionAction(templateId: string, sectionId: string, action: "create" | "update" | "delete", input: Record<string, unknown>, questionId?: string) {
  const result = await run(async (ctx) => {
    if (action === "create") return createTemplateQuestion(ctx, templateId, sectionId, input);
    if (action === "update" && questionId) return updateTemplateQuestion(ctx, questionId, input);
    if (action === "delete" && questionId) return deleteTemplateQuestion(ctx, questionId, Number(input.rowVersion));
    throw new Error("Unknown action");
  });
  if (result.ok) revalidateTemplates();
  return result;
}

export async function templatePreviewAction(templateId: string, input: Record<string, unknown>) {
  return run((ctx) => previewTemplate(ctx, templateId, input));
}

export async function templateRuleAction(templateId: string, action: "create" | "delete", input: Record<string, unknown>, ruleId?: string) {
  const result = await run(async (ctx) => {
    if (action === "create") return createQuestionRule(ctx, templateId, input);
    if (action === "delete" && ruleId) return deleteQuestionRule(ctx, ruleId);
    throw new Error("Unknown action");
  });
  if (result.ok) revalidateTemplates();
  return result;
}

export async function archiveTemplateAction(templateId: string, rowVersion: number) {
  const result = await run((ctx) => archiveTemplate(ctx, templateId, rowVersion));
  if (result.ok) revalidateTemplates();
  return result;
}

// ───────────────────────────── Engagement assessments (G15) ─────────────────────────────

function revalidateEngagements() {
  revalidatePath("/assessments", "layout");
  revalidatePath("/controls/assessments");
  revalidatePath("/approvals");
  revalidatePath("/workspace");
}

export async function createEngagementAction(input: Record<string, unknown>) {
  const result = await run((ctx) => createEngagementAssessment(ctx, input));
  if (result.ok) revalidateEngagements();
  return result.ok ? { ok: true as const, data: result.data } : result;
}

export async function updateEngagementAction(assessmentNumber: string, input: Record<string, unknown>) {
  const result = await run((ctx) => updateEngagementMetadata(ctx, assessmentNumber, input));
  if (result.ok) revalidateEngagements();
  return result;
}

export async function assignEngagementAction(assessmentNumber: string, input: Record<string, unknown>) {
  const result = await run((ctx) => assignEngagement(ctx, assessmentNumber, input));
  if (result.ok) revalidateEngagements();
  return result;
}

export async function saveEngagementResponseAction(assessmentNumber: string, input: Record<string, unknown>) {
  const result = await run((ctx) => saveEngagementResponse(ctx, assessmentNumber, input));
  if (result.ok) revalidateEngagements();
  return result;
}

export async function submitEngagementAction(assessmentNumber: string, input: Record<string, unknown>) {
  const result = await run((ctx) => submitEngagement(ctx, assessmentNumber, input));
  if (result.ok) revalidateEngagements();
  return result;
}

export async function decideEngagementStepAction(input: Record<string, unknown>) {
  const result = await run((ctx) => decideEngagementStep(ctx, input));
  if (result.ok) revalidateEngagements();
  return result.ok ? { ok: true as const, data: undefined } : result;
}

export async function withdrawEngagementAction(assessmentNumber: string, input: Record<string, unknown>) {
  const result = await run((ctx) => withdrawEngagement(ctx, assessmentNumber, input));
  if (result.ok) revalidateEngagements();
  return result;
}

// ───────────────────────────── Assessment campaigns and schedules (G18) ─────────────────────────────

function revalidateCampaigns() {
  revalidateEngagements();
  revalidatePath("/assessments/campaigns");
  revalidatePath("/assessments/scheduled");
}

export async function createCampaignDraftAction(_prev: unknown, formData: FormData) {
  const result = await run((ctx) => createCampaignDraft(ctx, Object.fromEntries(formData)));
  if (result.ok) revalidateCampaigns();
  return result.ok ? { ok: true as const, data: result.data } : result;
}

export async function setCampaignTargetsAction(campaignId: string, input: Record<string, unknown>) {
  const result = await run((ctx) => setCampaignTargets(ctx, campaignId, input));
  if (result.ok) revalidateCampaigns();
  return result;
}

export async function launchCampaignAction(campaignId: string, input: Record<string, unknown>) {
  const raw = input as { rowVersion: number; targets?: { targetKind: string; targetId: string }[] };
  const result = await run(async (ctx) => {
    if (raw.targets?.length) {
      const campaign = await getDb().assessmentCampaign.findFirst({
        where: { id: campaignId, organizationId: ctx.organizationId },
        select: { rowVersion: true },
      });
      if (!campaign) throw new Error("Campaign not found");
      await setCampaignTargets(ctx, campaignId, { rowVersion: campaign.rowVersion, targets: raw.targets });
    }
    return launchCampaign(ctx, campaignId, input);
  });
  if (result.ok) revalidateCampaigns();
  return result;
}

export async function closeCampaignAction(input: Record<string, unknown>) {
  const result = await run((ctx) => closeCampaign(ctx, input));
  if (result.ok) revalidateCampaigns();
  return result;
}

export async function createScheduleAction(input: Record<string, unknown>) {
  const result = await run((ctx) => createSchedule(ctx, input));
  if (result.ok) revalidateCampaigns();
  return result.ok ? { ok: true as const, data: result.data } : result;
}

// ───────────────────────────── Quantitative analysis (G19) ─────────────────────────────

function revalidateQuant(analysisNumber?: string) {
  revalidatePath("/assessments/quantitative");
  if (analysisNumber) revalidatePath(`/assessments/quantitative/${analysisNumber}`);
}

export async function createQuantAnalysisAction(formData: FormData) {
  const raw = Object.fromEntries(formData);
  const result = await run((ctx) => createQuantAnalysis(ctx, raw));
  if (result.ok) revalidateQuant(result.data.analysisNumber);
  return result.ok ? { ok: true as const, data: result.data } : result;
}

export async function saveScenarioInputsAction(analysisNumber: string, input: Record<string, unknown>) {
  const result = await run((ctx) => saveScenarioInputs(ctx, analysisNumber, input));
  if (result.ok) revalidateQuant(analysisNumber);
  return result;
}

export async function addMitigationScenarioAction(analysisNumber: string, input: Record<string, unknown>) {
  const result = await run((ctx) => addMitigationScenario(ctx, analysisNumber, input));
  if (result.ok) revalidateQuant(analysisNumber);
  return result;
}

export async function deleteMitigationScenarioAction(analysisNumber: string, input: Record<string, unknown>) {
  const result = await run((ctx) => deleteMitigationScenario(ctx, analysisNumber, input));
  if (result.ok) revalidateQuant(analysisNumber);
  return result;
}

export async function runQuantSimulationAction(analysisNumber: string, input: Record<string, unknown>) {
  const result = await run((ctx) => executeQuantSimulation(ctx, analysisNumber, input));
  if (result.ok) revalidateQuant(analysisNumber);
  return result;
}

export async function submitQuantAnalysisAction(analysisNumber: string, input: Record<string, unknown>) {
  const result = await run((ctx) => submitQuantAnalysis(ctx, analysisNumber, input));
  if (result.ok) revalidateQuant(analysisNumber);
  return result;
}

export async function approveQuantAnalysisAction(analysisNumber: string, input: Record<string, unknown>) {
  const result = await run((ctx) => approveQuantAnalysis(ctx, analysisNumber, input));
  if (result.ok) revalidateQuant(analysisNumber);
  return result;
}

export async function returnQuantAnalysisAction(analysisNumber: string, input: Record<string, unknown>) {
  const result = await run((ctx) => returnQuantAnalysis(ctx, analysisNumber, input));
  if (result.ok) revalidateQuant(analysisNumber);
  return result;
}

export async function createVendorPortalInvitationAction(input: Record<string, unknown>) {
  const result = await run((ctx) => import("@/server/domains/vendor/portal/service").then((m) => m.createVendorPortalInvitation(ctx, input)));
  if (result.ok) revalidatePath(`/assessments/${(input.assessmentNumber as string) ?? ""}`);
  return result;
}

export async function revokeVendorPortalInvitationAction(input: Record<string, unknown>) {
  const result = await run((ctx) => import("@/server/domains/vendor/portal/service").then((m) => m.revokeVendorPortalInvitation(ctx, input)));
  if (result.ok) revalidatePath("/assessments");
  return result;
}

export async function createVendorPortalFollowUpAction(input: Record<string, unknown>) {
  return run((ctx) => import("@/server/domains/vendor/portal/service").then((m) => m.createVendorPortalFollowUp(ctx, input)));
}

// ── Audit engagements (G30) ─────────────────────────────────────────────────

function revalidateAudits(engagementNumber?: string, requestNumber?: string) {
  revalidatePath("/audits");
  revalidatePath("/reporting/audits");
  if (engagementNumber) revalidatePath(`/audits/${engagementNumber}`);
  if (requestNumber) revalidatePath(`/audits/requests/${requestNumber}`);
}

export async function createAuditEngagementAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const result = await run((ctx) => createAuditEngagement(ctx, formObject(formData)));
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidateAudits(result.data.engagementNumber);
  redirect(`/audits/${result.data.engagementNumber}`);
}

export async function createAuditRequestAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const result = await run((ctx) => createAuditRequest(ctx, formObject(formData)));
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidateAudits(formData.get("engagementNumber") as string, result.data.requestNumber);
  return null;
}

export async function fulfillAuditRequestAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const result = await run((ctx) =>
    fulfillRequestWithEvidence(ctx, {
      requestNumber: String(formData.get("requestNumber")),
      evidenceNumber: String(formData.get("evidenceNumber")),
      role: formData.get("role"),
      required: formData.get("required"),
    }),
  );
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidateAudits(undefined, String(formData.get("requestNumber")));
  return null;
}

export async function createAuditorAccessGrantAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const validUntilRaw = formData.get("validUntil");
  const result = await run((ctx) =>
    createAuditorAccessGrant(ctx, {
      engagementNumber: formData.get("engagementNumber"),
      inviteeEmail: formData.get("inviteeEmail"),
      validUntil: validUntilRaw ? new Date(String(validUntilRaw)) : undefined,
      scope: [],
    }),
  );
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidateAudits(String(formData.get("engagementNumber")));
  return { message: `Access grant created. Share this link securely: ${result.data.acceptUrl}`, issues: [] };
}

export async function revokeAuditorAccessGrantAction(input: Record<string, unknown>) {
  const result = await run((ctx) => revokeAuditorAccessGrant(ctx, input));
  if (result.ok) revalidateAudits();
  return result;
}

export async function acknowledgeAnalyticsAlertAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const result = await run((ctx) =>
    acknowledgeAnalyticsAlert(ctx, {
      alertNumber: String(formData.get("alertNumber") ?? ""),
      rowVersion: Number(formData.get("rowVersion") ?? 0),
      note: formData.get("note") ? String(formData.get("note")) : undefined,
    }),
  );
  if (!result.ok) return { message: result.message, issues: result.issues };
  revalidatePath("/intelligence");
  revalidatePath("/intelligence/emerging");
  return null;
}

