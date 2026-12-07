import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import type { ExceptionDocumentKind, ExceptionRiskRelationship, ExceptionStatus, RoleKey } from "@/generated/prisma/enums";
import { diff, recordAudit } from "@/server/audit/audit";
import {
  ASSET_ACCESS_SELECT,
  EXCEPTION_ACCESS_SELECT,
  can,
  canOnException,
  canViewAsset,
  canViewException,
  canViewRisk,
  exceptionApprovalBlocker,
  exceptionVisibilityWhere,
  requireOnException,
  requirePermission,
  RISK_ACCESS_SELECT,
  type RequestContext,
} from "@/server/authz/authorize";
import { grantScope, ROLE_GRANTS } from "@/server/authz/permissions";
import { scopeWriteBlocker } from "@/server/authz/scope";
import { getDb, type Db, type Tx } from "@/server/db";
import { AppError, conflict, forbidden, notFound, validation, workflow } from "@/server/errors";
import { evaluateAppetite, selectStatement, type AppetiteEvaluation } from "@/server/domains/appetite/evaluate";
import { allocateIdentifier } from "@/server/domains/ids";
import { findVisibleAsset, listAssetChoices } from "@/server/domains/inventory/service";
import { requireDeviablePolicyVersion } from "@/server/domains/policy/service";
import { findVisibleRiskByNumber, loadRiskAccess } from "@/server/domains/risk/service";
import { ScoringError, aggregateImpact, scoreIfComplete } from "@/server/domains/scoring/engine";
import { getActiveScoringDefinition, loadScoringDefinition } from "@/server/domains/scoring/repository";
import { isoDay, parse, toDate, toDateOrNull, todayUtc } from "@/server/validation";
import { EVIDENCE_FROZEN_STATUSES } from "./evidence-rules";
import { effectiveStatusWhere, exceptionFilterWhere, mineWhere, reviewOverdueWhere, validOnWhere } from "./filters";
import {
  CLOSURE_REQUESTABLE,
  EDITABLE,
  EXCEPTION_WORKFLOW_VERSION,
  RENEWABLE,
  REVIEWABLE,
  REVOCABLE,
  SUSPENDABLE,
  TERMINAL,
  WITHDRAWABLE,
  addDays,
  canTransitionException,
  daysBetween,
  effectiveStatus,
  isReviewOverdue,
  isValidAuthorization,
  nextReviewDue,
  renewalGapDays,
  renewalPeriodStart,
  statusAfterReturnedClosure,
} from "./lifecycle";
import { DEFAULT_EXCEPTION_POLICY, readPolicy, type ExceptionPolicy } from "./policy";
import { retrospectiveStep, routeApprovals, STEP_LABEL } from "./routing";
import { canonicalJson, durationLimitDays, latestExpiry, reassessmentReason, submissionIssues, type ExceptionFacts } from "./rules";
import {
  ASSESSMENT_FIELDS,
  closureRequestSchema,
  closureValidationSchema,
  exceptionCreateSchema,
  exceptionDraftSchema,
  exceptionFilterSchema,
  exceptionListQuerySchema,
  exceptionNumberSchema,
  informationRequestSchema,
  lifecycleReasonSchema,
  renewalStartSchema,
  reviewSchema,
  riskLinkSchema,
  riskUnlinkSchema,
  stepDecisionSchema,
  withdrawSchema,
  type ExceptionDraftInput,
  type ExceptionFilters,
} from "./schemas";

const PERSON = { select: { id: true, name: true, title: true } } as const;

const DETAIL_INCLUDE = {
  category: true,
  subcategory: true,
  requester: PERSON,
  exceptionOwner: PERSON,
  businessOwner: PERSON,
  riskOwner: { select: { id: true, name: true, title: true, roles: { select: { role: true } } } },
  technicalOwner: PERSON,
  controlOwner: PERSON,
  submittedBy: PERSON,
  informationRequestedBy: PERSON,
  suspendedBy: PERSON,
  revokedBy: PERSON,
  closureRequestedBy: PERSON,
  closureValidatedBy: PERSON,
  businessUnit: true,
  legalEntity: true,
  region: true,
  policyVersion: true,
  assessment: {
    include: {
      impactRatings: { orderBy: { dimension: "asc" } },
      assessor: PERSON,
      scoringModelVersion: { include: { scoringModel: true } },
      appetiteStatement: true,
    },
  },
  scopeItems: {
    orderBy: [{ excluded: "asc" }, { kind: "asc" }, { identifier: "asc" }],
    include: { asset: { select: { ...ASSET_ACCESS_SELECT, id: true, assetNumber: true, name: true, status: true } } },
  },
  controls: {
    include: { control: { select: { id: true, controlCode: true, name: true } }, failedTest: { select: { testNumber: true } } },
    orderBy: { control: { controlCode: "asc" } },
  },
  documents: { include: { createdBy: PERSON }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
  evidenceLinks: { where: { evidence: { supersededAt: null, versions: { some: {} } } }, select: { role: true } },
  riskLinks: {
    include: {
      risk: {
        select: {
          ...RISK_ACCESS_SELECT,
          id: true,
          riskNumber: true,
          title: true,
          residualScore: true,
          residualRating: true,
          lifecycleStatus: true,
        },
      },
      createdBy: PERSON,
    },
    orderBy: { createdAt: "asc" },
  },
  versions: { orderBy: { version: "desc" }, include: { createdBy: PERSON } },
  steps: {
    orderBy: [{ createdAt: "asc" }, { sequence: "asc" }, { kind: "asc" }],
    include: {
      namedApprover: PERSON,
      decision: { include: { decidedBy: PERSON } },
      exceptionVersion: { select: { version: true, contentSha256: true } },
    },
  },
  acceptances: { include: { acceptedBy: PERSON, exceptionVersion: { select: { version: true } } }, orderBy: { acceptedAt: "desc" } },
  periods: {
    orderBy: [{ grantedAt: "asc" }, { effectiveFrom: "asc" }],
    include: { termination: { include: { terminatedBy: PERSON } }, exceptionVersion: { select: { version: true } } },
  },
  renewals: { orderBy: { sequence: "desc" }, include: { requestedBy: PERSON, version: { select: { version: true } } } },
  reviews: { orderBy: [{ reviewedAt: "desc" }, { id: "desc" }], include: { reviewedBy: PERSON } },
} satisfies Prisma.ExceptionInclude;

export type ExceptionDetail = Prisma.ExceptionGetPayload<{ include: typeof DETAIL_INCLUDE }>;

async function load(db: Db | Tx, ctx: RequestContext, exceptionId: string): Promise<ExceptionDetail> {
  const ex = await db.exception.findFirst({ where: { id: exceptionId, organizationId: ctx.organizationId }, include: DETAIL_INCLUDE });
  if (!ex || !canViewException(ctx, ex)) throw notFound("Exception");
  return ex;
}

const EVIDENCE_EXCEPTION_SELECT = {
  id: true,
  exceptionNumber: true,
  title: true,
  status: true,
  currentVersionId: true,
  currentVersion: { select: { version: true } },
  ...EXCEPTION_ACCESS_SELECT,
  category: { select: { requirements: true } },
  documents: { select: { kind: true } },
} satisfies Prisma.ExceptionSelect;

/** What the evidence domain needs to know about an exception, after the visibility check. */
export type EvidenceExceptionRecord = Prisma.ExceptionGetPayload<{ select: typeof EVIDENCE_EXCEPTION_SELECT }>;

/** The exception an evidence operation applies to. An exception the caller cannot see is not found. */
export async function findExceptionForEvidence(
  db: Db | Tx,
  ctx: RequestContext,
  where: { id: string } | { exceptionNumber: string },
): Promise<EvidenceExceptionRecord> {
  if ("exceptionNumber" in where && !exceptionNumberSchema.safeParse(where.exceptionNumber).success) throw notFound("Exception");
  const ex = await db.exception.findFirst({ where: { organizationId: ctx.organizationId, ...where }, select: EVIDENCE_EXCEPTION_SELECT });
  if (!ex || !canViewException(ctx, ex)) throw notFound("Exception");
  return ex;
}

/** The id of the exception with this number, if the caller can see it. For routes addressed by number. */
export async function findExceptionIdByNumber(ctx: RequestContext, exceptionNumber: string): Promise<string> {
  return (await findExceptionForEvidence(getDb(), ctx, { exceptionNumber })).id;
}

/** Locks the exception row for the rest of the transaction, so an evidence change and a status change are serialized. */
export async function lockExceptionForEvidence(tx: Tx, ctx: RequestContext, exceptionId: string): Promise<EvidenceExceptionRecord> {
  await tx.$queryRaw`SELECT "id" FROM "Exception" WHERE "id" = ${exceptionId} AND "organizationId" = ${ctx.organizationId} FOR UPDATE`;
  return findExceptionForEvidence(tx, ctx, { id: exceptionId });
}

/** Locks the exception row for the rest of the transaction, so concurrent decisions on it are serialized. */
async function lockAndLoad(tx: Tx, ctx: RequestContext, exceptionId: string): Promise<ExceptionDetail> {
  await tx.$queryRaw`SELECT "id" FROM "Exception" WHERE "id" = ${exceptionId} AND "organizationId" = ${ctx.organizationId} FOR UPDATE`;
  return load(tx, ctx, exceptionId);
}

async function activePolicy(db: Db | Tx, organizationId: string) {
  const row = await db.exceptionPolicyVersion.findFirst({ where: { organizationId, isActive: true } });
  if (!row) throw workflow("No active exception policy is configured for this organization.");
  return { row, policy: readPolicy(row.policy) };
}

const canAccept = (roles: readonly RoleKey[]) => roles.some((r) => ROLE_GRANTS[r]["exception.accept"] !== undefined);

type Renewal = ExceptionDetail["renewals"][number];

/** The renewal being prepared or approved, if any. At most one (database index). */
export function openRenewal(ex: { renewals: readonly Renewal[] }): Renewal | null {
  return ex.renewals.find((r) => r.status === "DRAFT" || r.status === "PENDING") ?? null;
}

/**
 * Content can be edited while a draft, while returned for information, and while a renewal is
 * being prepared. A renewal edits the working copy; the authorized content stays in the approved version.
 */
export function contentEditable(ex: { status: ExceptionStatus; renewals: readonly Renewal[] }): boolean {
  if (EDITABLE.includes(ex.status)) return true;
  return ex.status === "ACTIVE" && openRenewal(ex)?.status === "DRAFT";
}

const NOT_EDITABLE = "Only a draft, an exception returned for information, or an exception with a renewal being prepared can be edited.";

/**
 * Applies a status change that has already happened by date (APPROVED to ACTIVE, or to EXPIRED)
 * before any other change, with its own audit event. Reads never depend on this: they derive
 * the effective status from dates.
 */
async function materialize(tx: Tx, ctx: RequestContext, ex: ExceptionDetail, now: Date): Promise<ExceptionDetail> {
  const derived = effectiveStatus(ex, todayUtc(now));
  if (derived === ex.status) return ex;
  await tx.exception.update({ where: { id: ex.id }, data: { status: derived, rowVersion: { increment: 1 } } });
  await recordAudit(tx, ctx, {
    action: "exception.status_derived",
    recordType: "Exception",
    recordId: ex.id,
    recordLabel: ex.exceptionNumber,
    previousValues: { status: ex.status },
    newValues: { status: derived, basis: "authorization dates", workflowVersion: EXCEPTION_WORKFLOW_VERSION },
  });
  return load(tx, ctx, ex.id);
}

// ───────────────────────────── Create ─────────────────────────────

export async function createExceptionDraft(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  requirePermission(ctx, "exception.create");
  const input = parse(exceptionCreateSchema, raw);
  const db = getDb();
  const category = await db.exceptionCategory.findFirst({
    where: { id: input.categoryId, organizationId: ctx.organizationId, status: "ACTIVE", parentId: null },
  });
  if (!category) throw validation("Select an active exception category.", [{ path: "categoryId", message: "Select an active exception category." }]);
  const risk = input.riskNumber ? await findVisibleRiskByNumber(db, ctx, input.riskNumber) : null;
  const definition = await getActiveScoringDefinition(db, ctx.organizationId);

  return db.$transaction(async (tx) => {
    const exceptionNumber = await allocateIdentifier(tx, ctx.organizationId, "EXCEPTION", now);
    const ex = await tx.exception.create({
      data: {
        organizationId: ctx.organizationId,
        exceptionNumber,
        title: input.title,
        categoryId: category.id,
        requestSource: input.requestSource,
        requesterId: ctx.userId,
        exceptionOwnerId: ctx.userId,
        riskOwnerId: risk?.ownerId ?? null,
        businessUnitId: risk?.businessUnitId ?? null,
        regionId: risk?.regionId ?? null,
        legalEntityId: risk?.legalEntityId ?? null,
        // An exception is never less confidential than the risk it starts from.
        classification: risk?.classification === "RESTRICTED" ? "RESTRICTED" : "CONFIDENTIAL",
        emergency: input.emergency,
        createdAt: now,
        assessment: { create: { scoringModelVersionId: definition.versionId } },
      },
    });
    await recordAudit(tx, ctx, {
      action: "exception.created",
      recordType: "Exception",
      recordId: ex.id,
      recordLabel: exceptionNumber,
      newValues: {
        title: ex.title,
        category: category.code,
        status: ex.status,
        classification: ex.classification,
        scoringModelVersionId: definition.versionId,
        scoringModel: `${definition.modelName} v${definition.version}`,
        createdFromRisk: risk?.riskNumber ?? null,
        emergency: input.emergency,
      },
    });
    if (risk) {
      const rationale = `Exception requested from risk ${risk.riskNumber}.`;
      await tx.exceptionRiskLink.create({
        data: { organizationId: ctx.organizationId, exceptionId: ex.id, riskId: risk.id, relationship: "CREATED_FROM", rationale, createdById: ctx.userId },
      });
      await auditLink(tx, ctx, "linked", { id: ex.id, exceptionNumber }, risk, "CREATED_FROM", rationale);
    }
    return { id: ex.id, exceptionNumber };
  });
}

async function auditLink(
  tx: Tx,
  ctx: RequestContext,
  verb: "linked" | "unlinked",
  ex: { id: string; exceptionNumber: string },
  risk: { id: string; riskNumber: string },
  relationship: string,
  rationale: string,
) {
  await recordAudit(tx, ctx, {
    action: `exception.risk_${verb}`,
    recordType: "Exception",
    recordId: ex.id,
    recordLabel: ex.exceptionNumber,
    newValues: { riskId: risk.id, riskNumber: risk.riskNumber, relationship },
    rationale,
  });
  await recordAudit(tx, ctx, {
    action: `risk.exception_${verb}`,
    recordType: "Risk",
    recordId: risk.id,
    recordLabel: risk.riskNumber,
    newValues: { exceptionId: ex.id, exceptionNumber: ex.exceptionNumber, relationship },
    rationale,
  });
}

// ───────────────────────────── Save draft ─────────────────────────────

const EXCEPTION_SCALARS = [
  "title",
  "description",
  "categoryId",
  "subcategoryId",
  "requestSource",
  "tags",
  "classification",
  "businessPurpose",
  "constraints",
  "alternativesConsidered",
  "alternativesRejectedReason",
  "impactIfDenied",
  "estimatedRemediationCost",
  "dependencies",
  "fundingRequirements",
  "fundingStatus",
  "policyReference",
  "policyDocumentVersion",
  "deviatedPolicyVersionId",
  "requirement",
  "clauseReference",
  "expectedState",
  "actualState",
  "deviationReason",
  "proposedDeviation",
  "obligations",
  "exceptionOwnerId",
  "businessOwnerId",
  "riskOwnerId",
  "technicalOwnerId",
  "controlOwnerId",
  "businessUnitId",
  "department",
  "legalEntityId",
  "country",
  "regionId",
  "internetExposed",
  "crownJewel",
  "dataClassifications",
  "privacyImpact",
  "soxRelevant",
  "monitoringApproach",
  "exitStrategy",
] as const;
const EXCEPTION_DATES = ["remediationTargetDate", "requestedEffectiveDate", "requestedExpirationDate"] as const;
const ASSESSMENT_SCALARS = ASSESSMENT_FIELDS.filter((f) => f !== "impactRatings");
const PEOPLE_FIELDS = ["exceptionOwnerId", "businessOwnerId", "riskOwnerId", "technicalOwnerId", "controlOwnerId"] as const;

export async function saveExceptionDraft(ctx: RequestContext, exceptionId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(exceptionDraftSchema, raw);
  const db = getDb();
  const current = await load(db, ctx, exceptionId);
  requireOnException(ctx, "exception.edit", current);
  if (!contentEditable(current)) throw workflow(NOT_EDITABLE);
  const renewing = openRenewal(current);
  if (renewing && input.requestedEffectiveDate !== undefined && input.requestedEffectiveDate !== isoDay(current.requestedEffectiveDate)) {
    throw validation("A renewal starts the day after the current expiration date; its effective date cannot be changed.", [
      { path: "requestedEffectiveDate", message: "Fixed for a renewal." },
    ]);
  }
  const assessmentTouched = ASSESSMENT_FIELDS.some((f) => input[f] !== undefined);
  if (assessmentTouched && !canOnException(ctx, "exception.assess", current)) {
    throw forbidden("Your role cannot change the risk assessment. A risk assessor or the cyber risk team completes it.");
  }
  await validateReferences(db, ctx, input, current);

  const patch: Record<string, unknown> = {};
  for (const f of EXCEPTION_SCALARS) if (input[f] !== undefined) patch[f] = input[f];
  for (const f of EXCEPTION_DATES) if (input[f] !== undefined) patch[f] = toDateOrNull(input[f]);
  if (input.categoryId !== undefined && input.categoryId !== current.categoryId && input.subcategoryId === undefined) patch.subcategoryId = null;
  if (input.wizardStep !== undefined) patch.wizardStep = Math.max(current.wizardStep, input.wizardStep);

  const assessment = current.assessment;
  if (!assessment) throw workflow("This exception has no risk assessment record.");
  const aPatch: Record<string, unknown> = {};
  for (const f of ASSESSMENT_SCALARS) if (input[f] !== undefined) aPatch[f] = input[f];
  if (assessmentTouched) {
    const definition = await loadScoringDefinition(db, ctx.organizationId, assessment.scoringModelVersionId);
    const merged = { ...assessment, ...aPatch } as typeof assessment;
    try {
      if (input.impactRatings !== undefined) {
        if (new Set(input.impactRatings.map((r) => r.dimension)).size !== input.impactRatings.length) {
          throw validation("Each impact dimension can be rated only once.");
        }
        aPatch.inherentImpact = input.impactRatings.length > 0 ? aggregateImpact(definition, input.impactRatings).impact : null;
        merged.inherentImpact = aPatch.inherentImpact as number | null;
      }
      for (const stage of ["inherent", "residual", "projected", "target"] as const) {
        const scored = scoreIfComplete(definition, merged[`${stage}Likelihood`], merged[`${stage}Impact`]);
        aPatch[`${stage}Score`] = scored?.score ?? null;
        aPatch[`${stage}Rating`] = scored?.rating ?? null;
      }
    } catch (e) {
      if (e instanceof ScoringError) throw validation(e.message);
      throw e;
    }
    aPatch.assessorId = ctx.userId;
    aPatch.assessedAt = now;
  }

  const change = diff(current as unknown as Record<string, unknown>, patch);
  const aChange = diff(assessment as unknown as Record<string, unknown>, aPatch);

  return db.$transaction(async (tx) => {
    const updated = await tx.exception.updateMany({
      where: { id: current.id, rowVersion: input.rowVersion, status: { in: renewing ? ["ACTIVE"] : [...EDITABLE] } },
      data: { ...(patch as Prisma.ExceptionUncheckedUpdateManyInput), rowVersion: { increment: 1 } },
    });
    if (updated.count !== 1) throw conflict("This exception was changed elsewhere while you were editing. Reload to continue from the latest saved draft.");
    if (Object.keys(aPatch).length > 0) {
      await tx.exceptionRiskAssessment.update({ where: { id: assessment.id }, data: aPatch as Prisma.ExceptionRiskAssessmentUncheckedUpdateInput });
    }
    if (input.impactRatings !== undefined) {
      await tx.exceptionImpactRating.deleteMany({ where: { assessmentId: assessment.id } });
      await tx.exceptionImpactRating.createMany({ data: input.impactRatings.map((r) => ({ assessmentId: assessment.id, ...r })) });
    }
    if (input.scopeItems !== undefined) {
      await tx.exceptionScopeItem.deleteMany({ where: { exceptionId: current.id } });
      await tx.exceptionScopeItem.createMany({
        data: input.scopeItems.map((s) => ({
          exceptionId: current.id,
          kind: s.kind,
          identifier: s.identifier,
          description: s.description ?? null,
          excluded: s.excluded,
          assetId: s.assetId ?? null,
        })),
      });
    }
    if (input.controls !== undefined) {
      const failures = new Map(
        (await tx.exceptionControl.findMany({ where: { exceptionId: current.id, failedTestId: { not: null } }, select: { controlId: true, failedTestId: true, testFailureFlaggedAt: true } })).map((f) => [f.controlId, f]),
      );
      await tx.exceptionControl.deleteMany({ where: { exceptionId: current.id } });
      await tx.exceptionControl.createMany({
        data: input.controls.map((c) => ({
          failedTestId: failures.get(c.controlId)?.failedTestId ?? null,
          testFailureFlaggedAt: failures.get(c.controlId)?.testFailureFlaggedAt ?? null,
          exceptionId: current.id,
          controlId: c.controlId,
          status: c.status,
          required: c.required,
          originalRequirement: c.originalRequirement ?? null,
          mitigationRationale: c.mitigationRationale ?? null,
          designEffectiveness: c.designEffectiveness,
          operatingEffectiveness: c.operatingEffectiveness,
          evidenceReference: c.evidenceReference ?? null,
        })),
      });
    }
    if (input.documents !== undefined) {
      await tx.exceptionDocument.deleteMany({ where: { exceptionId: current.id } });
      await tx.exceptionDocument.createMany({
        data: input.documents.map((d) => ({
          exceptionId: current.id,
          kind: d.kind,
          title: d.title,
          description: d.description ?? null,
          reference: d.reference,
          classification: d.classification,
          createdById: ctx.userId,
        })),
      });
    }
    const lists: Record<string, unknown> = {};
    for (const key of ["impactRatings", "scopeItems", "controls", "documents"] as const) if (input[key] !== undefined) lists[key] = input[key];
    if (change.changed || aChange.changed || Object.keys(lists).length > 0) {
      await recordAudit(tx, ctx, {
        action: "exception.draft_saved",
        recordType: "Exception",
        recordId: current.id,
        recordLabel: current.exceptionNumber,
        previousValues: { ...change.previous, ...prefixed("assessment", aChange.previous) },
        newValues: { ...change.next, ...prefixed("assessment", aChange.next), ...lists },
      });
    }
    return load(tx, ctx, current.id);
  });
}

function prefixed(prefix: string, values: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(values)) if (k !== "assessedAt" && k !== "assessorId") out[`${prefix}.${k}`] = v;
  return out;
}

async function validateReferences(db: Db, ctx: RequestContext, input: ExceptionDraftInput, current: ExceptionDetail) {
  const org = { organizationId: ctx.organizationId };
  const categoryId = input.categoryId ?? current.categoryId;
  if (input.categoryId !== undefined) {
    const ok = await db.exceptionCategory.count({ where: { ...org, id: categoryId, status: "ACTIVE", parentId: null } });
    if (ok !== 1) throw validation("Select an active exception category.");
  }
  if (typeof input.subcategoryId === "string") {
    const ok = await db.exceptionCategory.count({ where: { ...org, id: input.subcategoryId, parentId: categoryId, status: "ACTIVE" } });
    if (ok !== 1) throw validation("Select a subcategory of the chosen category.");
  }
  if (typeof input.deviatedPolicyVersionId === "string" && input.deviatedPolicyVersionId !== current.deviatedPolicyVersionId) {
    await requireDeviablePolicyVersion(db, ctx, input.deviatedPolicyVersionId);
  }
  const userIds = PEOPLE_FIELDS.map((f) => input[f]).filter((v): v is string => typeof v === "string");
  if (userIds.length > 0) {
    const unique = [...new Set(userIds)];
    const found = await db.user.count({ where: { ...org, id: { in: unique }, isActive: true } });
    if (found !== unique.length) throw validation("Select active people from this organization as owners.");
  }
  const units = await Promise.all([
    input.businessUnitId ? db.businessUnit.count({ where: { ...org, id: input.businessUnitId } }) : 1,
    input.legalEntityId ? db.legalEntity.count({ where: { ...org, id: input.legalEntityId } }) : 1,
    input.regionId ? db.region.count({ where: { ...org, id: input.regionId } }) : 1,
  ]);
  if (units.some((n) => n !== 1)) throw validation("One of the selected organizational units does not exist in this organization.");
  const placement = {
    businessUnitId: input.businessUnitId !== undefined ? input.businessUnitId : current.businessUnitId,
    legalEntityId: input.legalEntityId !== undefined ? input.legalEntityId : current.legalEntityId,
    regionId: input.regionId !== undefined ? input.regionId : current.regionId,
  };
  const moved =
    placement.businessUnitId !== current.businessUnitId || placement.legalEntityId !== current.legalEntityId || placement.regionId !== current.regionId;
  const blocker = moved ? scopeWriteBlocker(ctx.scope, placement) : null;
  if (blocker) throw forbidden(blocker);
  const controls = input.controls;
  if (controls) {
    const ids = [...new Set(controls.map((c) => c.controlId))];
    if (ids.length !== controls.length) throw validation("A control can be listed only once per exception.");
    const found = await db.control.count({ where: { ...org, id: { in: ids } } });
    if (found !== ids.length) throw validation("One of the selected controls does not exist in this organization.");
  }
  if (input.scopeItems) await validateScopeAssets(db, ctx, input.scopeItems, current);
}

/**
 * A scope item may point at an inventory asset. Pointing at a new asset needs view access to it and
 * the asset must be active. An item that keeps the asset it already had is not re-checked, so an
 * editor who cannot see that asset (or who sees it retired) does not lose it by saving.
 */
async function validateScopeAssets(db: Db, ctx: RequestContext, items: NonNullable<ExceptionDraftInput["scopeItems"]>, current: ExceptionDetail) {
  const kept = new Set(current.scopeItems.map((s) => s.assetId).filter((id): id is string => id !== null));
  const added = [...new Set(items.map((s) => s.assetId).filter((id): id is string => !!id && !kept.has(id)))];
  for (const id of added) {
    try {
      const asset = await findVisibleAsset(db, ctx, id);
      if (asset.status === "RETIRED") throw validation("A retired asset cannot be added to an exception's scope.", [{ path: "scopeItems", message: `${asset.assetNumber} is retired.` }]);
    } catch (e) {
      if (e instanceof AppError && e.code === "NOT_FOUND") throw validation("Choose an asset from the inventory that you can see.", [{ path: "scopeItems", message: "Asset not found." }]);
      throw e;
    }
  }
}

// ───────────────────────────── Submission rules ─────────────────────────────

export function factsOf(ex: ExceptionDetail, canAssess: boolean): ExceptionFacts {
  const a = ex.assessment;
  return {
    description: ex.description,
    categoryRequirements: ex.category.requirements,
    categoryMaxDurationDays: ex.category.maxDurationDays,
    businessPurpose: ex.businessPurpose,
    alternativesConsidered: ex.alternativesConsidered,
    impactIfDenied: ex.impactIfDenied,
    policyReference: ex.policyReference,
    clauseReference: ex.clauseReference,
    requirement: ex.requirement,
    expectedState: ex.expectedState,
    actualState: ex.actualState,
    deviationReason: ex.deviationReason,
    obligations: ex.obligations,
    exceptionOwnerId: ex.exceptionOwnerId,
    riskOwnerId: ex.riskOwnerId,
    riskOwnerCanAccept: ex.riskOwner ? canAccept(ex.riskOwner.roles.map((r) => r.role)) : false,
    scopeItems: ex.scopeItems.map((s) => ({ kind: s.kind, excluded: s.excluded })),
    dataClassifications: ex.dataClassifications,
    privacyImpact: ex.privacyImpact,
    soxRelevant: ex.soxRelevant,
    canAssess,
    threatScenario: a?.threatScenario ?? null,
    inherentLikelihood: a?.inherentLikelihood ?? null,
    impactDimensions: a?.impactRatings.map((r) => r.dimension) ?? [],
    inherentRationale: a?.inherentRationale ?? null,
    inherentScore: a?.inherentScore ?? null,
    residualLikelihood: a?.residualLikelihood ?? null,
    residualImpact: a?.residualImpact ?? null,
    residualScore: a?.residualScore ?? null,
    residualRating: a?.residualRating ?? null,
    residualRationale: a?.residualRationale ?? null,
    overrideRationale: a?.overrideRationale ?? null,
    projectedLikelihood: a?.projectedLikelihood ?? null,
    projectedImpact: a?.projectedImpact ?? null,
    projectedScore: a?.projectedScore ?? null,
    projectedRationale: a?.projectedRationale ?? null,
    targetLikelihood: a?.targetLikelihood ?? null,
    targetImpact: a?.targetImpact ?? null,
    targetScore: a?.targetScore ?? null,
    targetRationale: a?.targetRationale ?? null,
    confidence: a?.confidence ?? null,
    controls: ex.controls.map((c) => ({
      controlCode: c.control.controlCode,
      status: c.status,
      designEffectiveness: c.designEffectiveness,
      operatingEffectiveness: c.operatingEffectiveness,
      evidenceReference: c.evidenceReference,
    })),
    monitoringApproach: ex.monitoringApproach,
    exitStrategy: ex.exitStrategy,
    remediationTargetDate: ex.remediationTargetDate,
    requestedEffectiveDate: ex.requestedEffectiveDate,
    requestedExpirationDate: ex.requestedExpirationDate,
    documentKinds: [...ex.documents.map((d) => d.kind), ...ex.evidenceLinks.map((a) => a.role as ExceptionDocumentKind)],
    emergency: ex.emergency,
    renewalOf: renewalFacts(ex),
  };
}

function renewalFacts(ex: ExceptionDetail): ExceptionFacts["renewalOf"] {
  const r = openRenewal(ex);
  return r ? { previousExpirationDate: r.previousExpirationDate } : null;
}

/** Missing information, using the rules the server applies at submission. */
export async function draftIssues(ctx: RequestContext, ex: ExceptionDetail, now: Date = new Date()) {
  const { policy } = await activePolicy(getDb(), ctx.organizationId);
  return submissionIssues(factsOf(ex, canOnException(ctx, "exception.assess", ex)), policy, todayUtc(now));
}

async function appetiteFor(db: Db | Tx, organizationId: string, riskCategoryId: string | null, residualScore: number | null): Promise<AppetiteEvaluation> {
  const statements = await db.appetiteStatement.findMany({ where: { organizationId, isActive: true, effectiveFrom: { lte: new Date() } } });
  return evaluateAppetite(residualScore, selectStatement(statements, riskCategoryId ?? ""));
}

/** Appetite status of the draft's current residual, for the wizard preview. Changes nothing. */
export async function previewAppetite(ctx: RequestContext, ex: ExceptionDetail) {
  return appetiteFor(getDb(), ctx.organizationId, ex.category.riskCategoryId, ex.assessment?.residualScore ?? null);
}

export interface ExceptionDraftView {
  rowVersion: number;
  wizardStep: number;
  scores: Record<"inherent" | "residual" | "projected" | "target", { score: number | null; rating: string | null }>;
  appetite: { status: string; explanation: string };
  maxDurationDays: number | null;
  issues: { path: string; message: string }[];
}

/** What the wizard shows after each save: engine scores, the appetite preview and the server's own submission checks. */
export async function exceptionDraftView(ctx: RequestContext, ex: ExceptionDetail, now: Date = new Date()): Promise<ExceptionDraftView> {
  const db = getDb();
  const [{ policy }, appetite] = await Promise.all([activePolicy(db, ctx.organizationId), previewAppetite(ctx, ex)]);
  const a = ex.assessment;
  const pos = (stage: "inherent" | "residual" | "projected" | "target") => ({ score: a?.[`${stage}Score`] ?? null, rating: a?.[`${stage}Rating`] ?? null });
  return {
    rowVersion: ex.rowVersion,
    wizardStep: ex.wizardStep,
    scores: { inherent: pos("inherent"), residual: pos("residual"), projected: pos("projected"), target: pos("target") },
    appetite: { status: appetite.status, explanation: appetite.explanation },
    maxDurationDays: durationLimitDays(policy, a?.residualRating ?? null, ex.category.maxDurationDays, ex.emergency),
    issues: submissionIssues(factsOf(ex, canOnException(ctx, "exception.assess", ex)), policy, todayUtc(now)),
  };
}

/**
 * Everything the wizard needs for one exception. The scoring definition is the version the draft
 * is scored under, which stays fixed even if the organization's methodology changes meanwhile.
 */
export async function getExceptionWorkspace(ctx: RequestContext, exceptionNumber: string, now: Date = new Date()) {
  const exception = await getExceptionByNumber(ctx, exceptionNumber);
  requireOnException(ctx, "exception.edit", exception);
  if (!contentEditable(exception)) throw workflow(NOT_EDITABLE);
  if (!exception.assessment) throw workflow("This exception has no risk assessment record.");
  const db = getDb();
  const [definition, options, view, activeAssets] = await Promise.all([
    loadScoringDefinition(db, ctx.organizationId, exception.assessment.scoringModelVersionId),
    getExceptionFormOptions(ctx),
    exceptionDraftView(ctx, exception, now),
    listAssetChoices(ctx),
  ]);
  return {
    exception,
    definition,
    options,
    view,
    assets: scopeAssetChoices(ctx, exception, activeAssets),
    canAssess: canOnException(ctx, "exception.assess", exception),
    renewal: openRenewal(exception),
  };
}

/**
 * The material content an approval is bound to: everything a reviewer judges, and nothing that
 * only records workflow progress. Any change to it produces a different SHA-256.
 */
export function materialContent(ex: ExceptionDetail) {
  const a = ex.assessment;
  return {
    exceptionNumber: ex.exceptionNumber,
    title: ex.title,
    description: ex.description,
    category: ex.category.code,
    subcategory: ex.subcategory?.code ?? null,
    requestSource: ex.requestSource,
    classification: ex.classification,
    tags: [...ex.tags].sort(),
    owners: {
      requester: ex.requesterId,
      exceptionOwner: ex.exceptionOwnerId,
      businessOwner: ex.businessOwnerId,
      riskOwner: ex.riskOwnerId,
      technicalOwner: ex.technicalOwnerId,
      controlOwner: ex.controlOwnerId,
    },
    organization: {
      businessUnitId: ex.businessUnitId,
      department: ex.department,
      legalEntityId: ex.legalEntityId,
      country: ex.country,
      regionId: ex.regionId,
    },
    deviation: {
      policyReference: ex.policyReference,
      policyDocumentVersion: ex.policyDocumentVersion,
      // Only when set, so the hashes of versions recorded before the Policy Library are unchanged.
      ...(ex.deviatedPolicyVersionId ? { libraryPolicyVersionId: ex.deviatedPolicyVersionId } : {}),
      requirement: ex.requirement,
      clauseReference: ex.clauseReference,
      expectedState: ex.expectedState,
      actualState: ex.actualState,
      deviationReason: ex.deviationReason,
      proposedDeviation: ex.proposedDeviation,
      obligations: ex.obligations,
    },
    justification: {
      businessPurpose: ex.businessPurpose,
      constraints: ex.constraints,
      alternativesConsidered: ex.alternativesConsidered,
      alternativesRejectedReason: ex.alternativesRejectedReason,
      impactIfDenied: ex.impactIfDenied,
      estimatedRemediationCost: ex.estimatedRemediationCost?.toString() ?? null,
      dependencies: ex.dependencies,
      fundingRequirements: ex.fundingRequirements,
      fundingStatus: ex.fundingStatus,
    },
    scope: {
      internetExposed: ex.internetExposed,
      crownJewel: ex.crownJewel,
      dataClassifications: [...ex.dataClassifications].sort(),
      privacyImpact: ex.privacyImpact,
      soxRelevant: ex.soxRelevant,
      items: ex.scopeItems
        // assetId is added only when set, so versions approved before the inventory keep their hash.
        .map((s) => ({ kind: s.kind, identifier: s.identifier, description: s.description, excluded: s.excluded, ...(s.assetId ? { assetId: s.assetId } : {}) }))
        .sort((x, y) => canonicalJson(x).localeCompare(canonicalJson(y))),
    },
    assessment: a
      ? {
          scoringModelVersionId: a.scoringModelVersionId,
          threatScenario: a.threatScenario,
          vulnerabilities: a.vulnerabilities,
          consequences: a.consequences,
          inherent: { likelihood: a.inherentLikelihood, impact: a.inherentImpact, score: a.inherentScore, rating: a.inherentRating, rationale: a.inherentRationale },
          impactRatings: a.impactRatings.map((r) => ({ dimension: r.dimension, level: r.level })).sort((x, y) => x.dimension.localeCompare(y.dimension)),
          residual: { likelihood: a.residualLikelihood, impact: a.residualImpact, score: a.residualScore, rating: a.residualRating, rationale: a.residualRationale, override: a.overrideRationale },
          projected: { likelihood: a.projectedLikelihood, impact: a.projectedImpact, score: a.projectedScore, rating: a.projectedRating, rationale: a.projectedRationale },
          target: { likelihood: a.targetLikelihood, impact: a.targetImpact, score: a.targetScore, rating: a.targetRating, rationale: a.targetRationale },
          confidence: a.confidence,
        }
      : null,
    controls: ex.controls
      .map((c) => ({
        control: c.control.controlCode,
        status: c.status,
        required: c.required,
        originalRequirement: c.originalRequirement,
        mitigationRationale: c.mitigationRationale,
        design: c.designEffectiveness,
        operation: c.operatingEffectiveness,
        evidence: c.evidenceReference,
      }))
      .sort((x, y) => x.control.localeCompare(y.control)),
    monitoringApproach: ex.monitoringApproach,
    exit: { exitStrategy: ex.exitStrategy, remediationTargetDate: isoDay(ex.remediationTargetDate) || null },
    period: { effective: isoDay(ex.requestedEffectiveDate) || null, expiration: isoDay(ex.requestedExpirationDate) || null },
    documents: ex.documents
      .map((d) => ({ kind: d.kind, title: d.title, description: d.description, reference: d.reference, classification: d.classification }))
      .sort((x, y) => canonicalJson(x).localeCompare(canonicalJson(y))),
    // Present only when they apply, so content submitted before they existed keeps its SHA-256.
    ...(ex.emergency ? { emergency: true } : {}),
    ...renewalContent(ex),
  };
}

function renewalContent(ex: ExceptionDetail) {
  const r = openRenewal(ex);
  if (!r) return {};
  return {
    renewal: {
      sequence: r.sequence,
      renewalNumber: ex.renewalCount + 1,
      justification: r.justification,
      progressSummary: r.progressSummary,
      previousExpiration: isoDay(r.previousExpirationDate),
      firstAuthorizedAt: ex.firstAuthorizedAt?.toISOString() ?? null,
      originalExpiration: isoDay(ex.originalExpirationDate) || null,
    },
  };
}

export function contentHash(content: unknown): string {
  return createHash("sha256").update(canonicalJson(content)).digest("hex");
}

// ───────────────────────────── Submit ─────────────────────────────

export async function submitException(ctx: RequestContext, exceptionId: string, raw: unknown, now: Date = new Date()) {
  const { rowVersion } = parse(withdrawSchema.pick({ rowVersion: true }), raw);
  const db = getDb();
  const ex = await load(db, ctx, exceptionId);
  requireOnException(ctx, "exception.edit", ex);
  if (openRenewal(ex)?.status === "DRAFT") return submitRenewal(ctx, ex, rowVersion, now);
  if (!EDITABLE.includes(ex.status)) throw workflow("Only a draft, or an exception returned for information, can be submitted.");
  if (ex.rowVersion !== rowVersion) throw conflict("This exception changed after you opened it. Reload and review it before submitting.");
  const { row: policyRow, policy } = await activePolicy(db, ctx.organizationId);
  const issues = submissionIssues(factsOf(ex, canOnException(ctx, "exception.assess", ex)), policy, todayUtc(now));
  if (issues.length > 0) throw workflow("The exception is not ready to submit.", issues);
  const a = ex.assessment!;
  const appetite = await appetiteFor(db, ctx.organizationId, ex.category.riskCategoryId, a.residualScore);
  const content = materialContent(ex);
  const sha = contentHash(content);

  return db.$transaction(async (tx) => {
    const locked = await lockAndLoad(tx, ctx, exceptionId);
    if (locked.rowVersion !== rowVersion || !EDITABLE.includes(locked.status)) {
      throw conflict("This exception changed while it was being submitted. Reload and try again.");
    }
    const previous = locked.versions[0] ?? null;
    const clearRequest = { informationRequest: null, informationRequestedById: null, informationRequestedAt: null };

    // Information provided without changing anything material: review continues on the same version.
    if (locked.status === "INFORMATION_REQUIRED" && previous && previous.contentSha256 === sha) {
      const securityDone = locked.steps.some((s) => s.exceptionVersionId === previous.id && s.kind === "SECURITY_CONCURRENCE" && s.status === "APPROVED");
      const resumed: ExceptionStatus = securityDone ? "PENDING_APPROVAL" : "UNDER_REVIEW";
      await tx.exception.update({ where: { id: locked.id }, data: { ...clearRequest, status: resumed, rowVersion: { increment: 1 } } });
      await recordAudit(tx, ctx, {
        action: "exception.information_provided",
        recordType: "Exception",
        recordId: locked.id,
        recordLabel: locked.exceptionNumber,
        previousValues: { status: locked.status },
        newValues: { status: resumed, version: previous.version, contentSha256: sha, materialChange: false, workflowVersion: EXCEPTION_WORKFLOW_VERSION },
      });
      return { exceptionNumber: locked.exceptionNumber, versionId: previous.id, version: previous.version, rerouted: false };
    }

    if (!canTransitionException(locked.status, "SUBMITTED") || !canTransitionException("SUBMITTED", "UNDER_REVIEW")) {
      throw workflow("This exception cannot be submitted from its current status.");
    }
    const versionNumber = (previous?.version ?? 0) + 1;
    const version = await tx.exceptionVersion.create({
      data: {
        organizationId: ctx.organizationId,
        exceptionId: locked.id,
        version: versionNumber,
        reason: previous ? "RESUBMISSION" : "SUBMISSION",
        content: JSON.parse(canonicalJson(content)) as Prisma.InputJsonValue,
        contentSha256: sha,
        createdById: ctx.userId,
        createdAt: now,
      },
    });
    const invalidated = await tx.exceptionApprovalStep.updateMany({
      where: { exceptionId: locked.id, status: { in: ["WAITING", "PENDING", "APPROVED"] } },
      data: { status: "INVALIDATED" },
    });
    const planned = routeApprovals(policy, {
      residualRating: a.residualRating,
      appetiteStatus: appetite.status,
      riskOwnerId: locked.riskOwnerId!,
      requesterId: locked.requesterId,
      submittedById: ctx.userId,
      renewalNumber: 0,
      emergency: locked.emergency,
    });
    await createSteps(tx, ctx, locked.id, version.id, policyRow.id, policy, planned, now);
    await recordAppetite(tx, a.id, appetite);
    await tx.exception.update({
      where: { id: locked.id },
      data: {
        ...clearRequest,
        status: "UNDER_REVIEW",
        submittedAt: now,
        submittedById: ctx.userId,
        currentVersionId: version.id,
        policyVersionId: policyRow.id,
        wizardStep: 7,
        rowVersion: { increment: 1 },
      },
    });
    await recordAudit(tx, ctx, {
      action: previous ? "exception.resubmitted" : "exception.submitted",
      recordType: "Exception",
      recordId: locked.id,
      recordLabel: locked.exceptionNumber,
      previousValues: { status: locked.status, version: previous?.version ?? null },
      newValues: {
        status: "UNDER_REVIEW",
        version: versionNumber,
        contentSha256: sha,
        residualScore: a.residualScore,
        residualRating: a.residualRating,
        appetiteStatus: appetite.status,
        appetiteBasis: appetite.explanation,
        policyVersion: policyRow.version,
        approvalSteps: planned.map((s) => ({ step: STEP_LABEL[s.kind], sequence: s.sequence, roles: s.eligibleRoles, namedApproverId: s.namedApproverId })),
        invalidatedSteps: invalidated.count,
        workflowVersion: EXCEPTION_WORKFLOW_VERSION,
      },
    });
    return { exceptionNumber: locked.exceptionNumber, versionId: version.id, version: versionNumber, rerouted: true };
  });
}

async function createSteps(
  tx: Tx,
  ctx: RequestContext,
  exceptionId: string,
  versionId: string,
  policyVersionId: string,
  policy: ExceptionPolicy,
  planned: ReturnType<typeof routeApprovals>,
  now: Date,
) {
  const first = Math.min(...planned.map((p) => p.sequence));
  for (const step of planned) {
    const active = step.sequence === first;
    await tx.exceptionApprovalStep.create({
      data: {
        organizationId: ctx.organizationId,
        exceptionId,
        exceptionVersionId: versionId,
        policyVersionId,
        kind: step.kind,
        sequence: step.sequence,
        eligibleRoles: step.eligibleRoles,
        namedApproverId: step.namedApproverId,
        status: active ? "PENDING" : "WAITING",
        activatedAt: active ? now : null,
        slaDueAt: active ? addDays(now, policy.approvalSlaDays) : null,
        createdAt: now,
      },
    });
  }
}

async function recordAppetite(tx: Tx, assessmentId: string, appetite: AppetiteEvaluation) {
  await tx.exceptionRiskAssessment.update({
    where: { id: assessmentId },
    data: {
      appetiteStatus: appetite.status,
      appetiteStatementId: appetite.statement?.id ?? null,
      appetiteMaxScore: appetite.statement?.appetiteMaxScore ?? null,
      toleranceMaxScore: appetite.statement?.toleranceMaxScore ?? null,
    },
  });
}

/**
 * Submits a prepared renewal as a new version, routed like the original request with the renewal
 * escalation applied. The authorization is unchanged until the renewal is approved: it still ends
 * on the current expiration date.
 */
async function submitRenewal(ctx: RequestContext, ex: ExceptionDetail, rowVersion: number, now: Date) {
  const db = getDb();
  const today = todayUtc(now);
  if (ex.rowVersion !== rowVersion) throw conflict("This exception changed after you opened it. Reload and review it before submitting.");
  if (effectiveStatus(ex, today) !== "ACTIVE") {
    throw workflow("The authorization has ended, so it can no longer be renewed. Withdraw the renewal and request a new exception.");
  }
  const { row: policyRow, policy } = await activePolicy(db, ctx.organizationId);
  const issues = submissionIssues(factsOf(ex, canOnException(ctx, "exception.assess", ex)), policy, today);
  if (issues.length > 0) throw workflow("The renewal is not ready to submit.", issues);
  const a = ex.assessment!;
  const appetite = await appetiteFor(db, ctx.organizationId, ex.category.riskCategoryId, a.residualScore);
  const content = materialContent(ex);
  const sha = contentHash(content);

  return db.$transaction(async (tx) => {
    const locked = await lockAndLoad(tx, ctx, ex.id);
    const renewal = openRenewal(locked);
    if (locked.rowVersion !== rowVersion || locked.status !== "ACTIVE" || renewal?.status !== "DRAFT") {
      throw conflict("This exception changed while the renewal was being submitted. Reload and try again.");
    }
    if (!canTransitionException(locked.status, "RENEWAL_PENDING")) throw workflow("This exception cannot be renewed from its current status.");
    const versionNumber = (locked.versions[0]?.version ?? 0) + 1;
    const version = await tx.exceptionVersion.create({
      data: {
        organizationId: ctx.organizationId,
        exceptionId: locked.id,
        version: versionNumber,
        reason: "RENEWAL",
        content: JSON.parse(canonicalJson(content)) as Prisma.InputJsonValue,
        contentSha256: sha,
        createdById: ctx.userId,
        createdAt: now,
      },
    });
    const renewalNumber = locked.renewalCount + 1;
    const planned = routeApprovals(policy, {
      residualRating: a.residualRating,
      appetiteStatus: appetite.status,
      riskOwnerId: locked.riskOwnerId!,
      requesterId: locked.requesterId,
      submittedById: ctx.userId,
      renewalNumber,
      emergency: false,
    });
    await createSteps(tx, ctx, locked.id, version.id, policyRow.id, policy, planned, now);
    await recordAppetite(tx, a.id, appetite);
    await tx.exceptionRenewal.update({ where: { id: renewal.id }, data: { status: "PENDING", submittedAt: now, versionId: version.id } });
    await tx.exception.update({
      where: { id: locked.id },
      data: {
        status: "RENEWAL_PENDING",
        submittedAt: now,
        submittedById: ctx.userId,
        currentVersionId: version.id,
        policyVersionId: policyRow.id,
        wizardStep: 7,
        rowVersion: { increment: 1 },
      },
    });
    await recordAudit(tx, ctx, {
      action: "exception.renewal_submitted",
      recordType: "Exception",
      recordId: locked.id,
      recordLabel: locked.exceptionNumber,
      previousValues: { status: locked.status, version: locked.versions[0]?.version ?? null },
      newValues: {
        status: "RENEWAL_PENDING",
        renewalSequence: renewal.sequence,
        renewalNumber,
        version: versionNumber,
        contentSha256: sha,
        currentExpirationDate: isoDay(locked.currentExpirationDate),
        requestedExpirationDate: isoDay(locked.requestedExpirationDate),
        residualScore: a.residualScore,
        residualRating: a.residualRating,
        appetiteStatus: appetite.status,
        policyVersion: policyRow.version,
        approvalSteps: planned.map((p) => ({ step: STEP_LABEL[p.kind], sequence: p.sequence, roles: p.eligibleRoles, namedApproverId: p.namedApproverId })),
        workflowVersion: EXCEPTION_WORKFLOW_VERSION,
      },
    });
    return { exceptionNumber: locked.exceptionNumber, versionId: version.id, version: versionNumber, rerouted: true };
  });
}

// ───────────────────────────── Review ─────────────────────────────

/** What the approval blocker needs to know about an exception and its steps. */
interface StepContext {
  status: ExceptionStatus;
  requesterId: string;
  submittedById: string | null;
  currentVersionId: string | null;
  assessment: { assessorId: string | null } | null;
  steps: {
    id: string;
    kind: ExceptionDetail["steps"][number]["kind"];
    status: ExceptionDetail["steps"][number]["status"];
    exceptionVersionId: string;
    eligibleRoles: RoleKey[];
    namedApproverId: string | null;
    decision: { decidedById: string } | null;
  }[];
}

function stepSubject<E extends StepContext>(ex: E, step: E["steps"][number]) {
  return {
    kind: step.kind,
    status: step.status,
    eligibleRoles: step.eligibleRoles,
    namedApproverId: step.namedApproverId,
    requesterId: ex.requesterId,
    submittedById: ex.submittedById,
    assessorId: ex.assessment?.assessorId ?? null,
    otherDeciderIds: ex.steps.flatMap((s) => (s.exceptionVersionId === step.exceptionVersionId && s.id !== step.id && s.decision ? [s.decision.decidedById] : [])),
  };
}

/** Pending steps of the current version, each with the reason the caller may not decide it (null when they may). */
export function pendingStepsFor<E extends StepContext>(ctx: RequestContext, ex: E): { step: E["steps"][number]; blocker: string | null }[] {
  return ex.steps
    .filter((s) => s.exceptionVersionId === ex.currentVersionId && s.status === "PENDING")
    .map((s) => ({ step: s, blocker: statusBlocker(ex.status, s.kind) ?? exceptionApprovalBlocker(ctx, stepSubject(ex, s)) }));
}

function statusBlocker(status: ExceptionStatus, kind: StepContext["steps"][number]["kind"]): string | null {
  if (status === "INFORMATION_REQUIRED") return "Waiting for the requester to provide information.";
  if (status === "SUSPENDED" && kind !== "RETROSPECTIVE_REVIEW") return "The exception is suspended. Reinstate it before deciding its renewal.";
  return null;
}

export async function requestExceptionInformation(ctx: RequestContext, exceptionId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(informationRequestSchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    const ex = await lockAndLoad(tx, ctx, exceptionId);
    if (!pendingStepsFor(ctx, ex).some((p) => p.blocker === null)) throw forbidden("Only an eligible approver of a pending step can request information.");
    if (openRenewal(ex)) {
      throw workflow("Information requests are not available for renewals. Reject the renewal with your questions; the requester can submit a new one.");
    }
    if (!canTransitionException(ex.status, "INFORMATION_REQUIRED")) throw workflow("Information can be requested only while the exception is under review.");
    if (ex.rowVersion !== input.rowVersion) throw conflict("This exception changed after you opened it. Reload and try again.");
    await tx.exception.update({
      where: { id: ex.id },
      data: { status: "INFORMATION_REQUIRED", informationRequest: input.question, informationRequestedById: ctx.userId, informationRequestedAt: now, rowVersion: { increment: 1 } },
    });
    await recordAudit(tx, ctx, {
      action: "exception.information_requested",
      recordType: "Exception",
      recordId: ex.id,
      recordLabel: ex.exceptionNumber,
      previousValues: { status: ex.status },
      newValues: { status: "INFORMATION_REQUIRED", workflowVersion: EXCEPTION_WORKFLOW_VERSION },
      rationale: input.question,
    });
    return { exceptionNumber: ex.exceptionNumber };
  });
}

export async function withdrawException(ctx: RequestContext, exceptionId: string, raw: unknown) {
  const input = parse(withdrawSchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    const ex = await lockAndLoad(tx, ctx, exceptionId);
    if (ex.requesterId !== ctx.userId && ex.exceptionOwnerId !== ctx.userId) throw forbidden("Only the requester or the exception owner can withdraw it.");
    if (!WITHDRAWABLE.includes(ex.status)) throw workflow("Only an exception that is a draft or under review can be withdrawn.");
    if (ex.rowVersion !== input.rowVersion) throw conflict("This exception changed after you opened it. Reload and try again.");
    const invalidated = await tx.exceptionApprovalStep.updateMany({
      where: { exceptionId: ex.id, status: { in: ["WAITING", "PENDING"] } },
      data: { status: "INVALIDATED" },
    });
    await tx.exception.update({ where: { id: ex.id }, data: { status: "WITHDRAWN", closedAt: new Date(), rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, {
      action: "exception.withdrawn",
      recordType: "Exception",
      recordId: ex.id,
      recordLabel: ex.exceptionNumber,
      previousValues: { status: ex.status },
      newValues: { status: "WITHDRAWN", invalidatedSteps: invalidated.count, workflowVersion: EXCEPTION_WORKFLOW_VERSION },
      rationale: input.rationale,
    });
    return { exceptionNumber: ex.exceptionNumber };
  });
}

/**
 * Decides one approval step. The exception row is locked, the decision must be for the current
 * version and the caller's last-seen rowVersion, and the step is claimed with a conditional update
 * so that two concurrent decisions cannot both succeed. The last approval authorizes the exception
 * (or the renewal): an authorization period and a risk acceptance record are written in the same
 * transaction. Rejecting a renewal leaves the current authorization as it was; rejecting the
 * retrospective review of an emergency exception revokes it.
 */
export async function decideExceptionStep(ctx: RequestContext, exceptionId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(stepDecisionSchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    let ex = await lockAndLoad(tx, ctx, exceptionId);
    const step = ex.steps.find((s) => s.id === input.stepId);
    if (!step) throw notFound("Approval step");
    const renewal = openRenewal(ex);
    const mode = step.kind === "RETROSPECTIVE_REVIEW" ? "retrospective" : renewal?.status === "PENDING" ? "renewal" : "initial";
    if (ex.status === "INFORMATION_REQUIRED") throw workflow("Waiting for the requester to provide the information requested.");
    if (mode === "initial" && ex.status !== "UNDER_REVIEW" && ex.status !== "PENDING_APPROVAL") throw workflow("This exception is not awaiting a decision.");
    if (mode === "renewal" && ex.status === "SUSPENDED") throw workflow("Reinstate the exception before deciding its renewal.");
    if (mode === "renewal" && ex.status !== "RENEWAL_PENDING" && ex.status !== "EXPIRED") throw workflow("This renewal is not awaiting a decision.");
    if (mode === "retrospective" && TERMINAL.includes(ex.status)) throw workflow("This exception has ended; its retrospective review can no longer be decided.");
    if (input.versionId !== ex.currentVersionId || step.exceptionVersionId !== ex.currentVersionId) {
      throw conflict("A newer version of this exception has been submitted. Reload and review the current version.");
    }
    if (ex.rowVersion !== input.rowVersion) throw conflict("This exception changed after you opened it. Reload and review it before deciding.");
    const blocker = exceptionApprovalBlocker(ctx, stepSubject(ex, step));
    if (blocker) throw forbidden(blocker);
    if (mode !== "initial") ex = await materialize(tx, ctx, ex, now);

    const version = ex.versions.find((v) => v.id === ex.currentVersionId)!;
    const shortened = input.decision === "APPROVE" && input.approvedExpirationDate ? toDate(input.approvedExpirationDate) : null;
    if (shortened && mode === "retrospective") {
      throw validation("A retrospective review confirms or revokes the emergency authorization; it does not change its dates.", [
        { path: "approvedExpirationDate", message: "Leave blank for a retrospective review." },
      ]);
    }
    if (shortened && (!ex.requestedExpirationDate || shortened.getTime() > ex.requestedExpirationDate.getTime())) {
      throw validation("An approver can shorten the requested period, never lengthen it.", [{ path: "approvedExpirationDate", message: "Choose a date on or before the requested expiration date." }]);
    }
    if (shortened && shortened.getTime() < todayUtc(now).getTime()) {
      throw validation("The approved expiration date cannot be in the past.", [{ path: "approvedExpirationDate", message: "Choose today or a later date." }]);
    }

    const claimed = await tx.exceptionApprovalStep.updateMany({
      where: { id: step.id, status: "PENDING" },
      data: { status: input.decision === "APPROVE" ? "APPROVED" : "REJECTED", decidedAt: now },
    });
    if (claimed.count !== 1) throw conflict("This step has just been decided by someone else. Reload to see the decision.");
    await tx.exceptionApprovalDecision.create({
      data: {
        organizationId: ctx.organizationId,
        stepId: step.id,
        exceptionId: ex.id,
        exceptionVersionId: version.id,
        contentSha256: version.contentSha256,
        decision: input.decision,
        rationale: input.rationale,
        conditions: input.conditions ?? null,
        approvedExpirationDate: shortened,
        decidedById: ctx.userId,
        requesterId: ex.requesterId,
        submittedById: ex.submittedById!,
        assessorId: ex.assessment?.assessorId ?? null,
        decidedAt: now,
      },
    });
    await recordAudit(tx, ctx, {
      action: "exception.step_decided",
      recordType: "Exception",
      recordId: ex.id,
      recordLabel: ex.exceptionNumber,
      newValues: {
        step: STEP_LABEL[step.kind],
        decision: input.decision,
        version: version.version,
        contentSha256: version.contentSha256,
        conditions: input.conditions ?? null,
        approvedExpirationDate: input.approvedExpirationDate ?? null,
        ...(mode === "renewal" && renewal ? { renewalSequence: renewal.sequence } : {}),
      },
      rationale: input.rationale,
      approvalReference: step.id,
    });

    if (mode === "retrospective") {
      if (input.decision === "REJECT") {
        await revokeWithin(tx, ctx, ex, `Retrospective review of the emergency authorization rejected: ${input.rationale}`, now, "retrospective review");
        return { exceptionNumber: ex.exceptionNumber, status: "REVOKED" as ExceptionStatus };
      }
      await tx.exception.update({ where: { id: ex.id }, data: { rowVersion: { increment: 1 } } });
      await recordAudit(tx, ctx, {
        action: "exception.retrospective_review_completed",
        recordType: "Exception",
        recordId: ex.id,
        recordLabel: ex.exceptionNumber,
        newValues: { version: version.version, status: ex.status, workflowVersion: EXCEPTION_WORKFLOW_VERSION },
        rationale: input.rationale,
      });
      return { exceptionNumber: ex.exceptionNumber, status: ex.status };
    }

    if (input.decision === "REJECT") {
      await tx.exceptionApprovalStep.updateMany({ where: { exceptionVersionId: version.id, status: { in: ["WAITING", "PENDING"] } }, data: { status: "INVALIDATED" } });
      if (mode === "renewal" && renewal) {
        const status = effectiveStatus({ ...ex, status: "ACTIVE" }, todayUtc(now));
        await tx.exceptionRenewal.update({ where: { id: renewal.id }, data: { status: "REJECTED", decidedAt: now, outcomeNote: input.rationale } });
        await tx.exception.update({ where: { id: ex.id }, data: { status, rowVersion: { increment: 1 } } });
        await recordAudit(tx, ctx, {
          action: "exception.renewal_rejected",
          recordType: "Exception",
          recordId: ex.id,
          recordLabel: ex.exceptionNumber,
          previousValues: { status: ex.status },
          newValues: {
            status,
            renewalSequence: renewal.sequence,
            step: STEP_LABEL[step.kind],
            currentExpirationDate: isoDay(ex.currentExpirationDate),
            workflowVersion: EXCEPTION_WORKFLOW_VERSION,
          },
          rationale: input.rationale,
        });
        return { exceptionNumber: ex.exceptionNumber, status };
      }
      await tx.exception.update({ where: { id: ex.id }, data: { status: "REJECTED", closedAt: now, rowVersion: { increment: 1 } } });
      await recordAudit(tx, ctx, {
        action: "exception.rejected",
        recordType: "Exception",
        recordId: ex.id,
        recordLabel: ex.exceptionNumber,
        previousValues: { status: ex.status },
        newValues: { status: "REJECTED", step: STEP_LABEL[step.kind], workflowVersion: EXCEPTION_WORKFLOW_VERSION },
        rationale: input.rationale,
      });
      return { exceptionNumber: ex.exceptionNumber, status: "REJECTED" as ExceptionStatus };
    }

    const versionSteps = ex.steps.filter((s) => s.exceptionVersionId === version.id);
    const statusAfter = (s: (typeof versionSteps)[number]) => (s.id === step.id ? "APPROVED" : s.status);
    const sequenceDone = versionSteps.filter((s) => s.sequence === step.sequence).every((s) => statusAfter(s) === "APPROVED");
    if (!sequenceDone) {
      await tx.exception.update({ where: { id: ex.id }, data: { rowVersion: { increment: 1 } } });
      return { exceptionNumber: ex.exceptionNumber, status: ex.status };
    }
    const nextSequence = Math.min(...versionSteps.filter((s) => s.sequence > step.sequence).map((s) => s.sequence));
    if (Number.isFinite(nextSequence)) {
      const policy = readPolicy((await tx.exceptionPolicyVersion.findUniqueOrThrow({ where: { id: step.policyVersionId } })).policy);
      await tx.exceptionApprovalStep.updateMany({
        where: { exceptionVersionId: version.id, sequence: nextSequence, status: "WAITING" },
        data: { status: "PENDING", activatedAt: now, slaDueAt: addDays(now, policy.approvalSlaDays) },
      });
      // A renewal keeps its status: the current authorization runs on unchanged while it is decided.
      const status: ExceptionStatus = mode === "renewal" ? ex.status : "PENDING_APPROVAL";
      await tx.exception.update({ where: { id: ex.id }, data: { status, rowVersion: { increment: 1 } } });
      if (status !== ex.status) {
        await recordAudit(tx, ctx, {
          action: "exception.concurrence_given",
          recordType: "Exception",
          recordId: ex.id,
          recordLabel: ex.exceptionNumber,
          previousValues: { status: ex.status },
          newValues: { status, workflowVersion: EXCEPTION_WORKFLOW_VERSION },
        });
      }
      return { exceptionNumber: ex.exceptionNumber, status };
    }
    return finalize(tx, ctx, ex, version, versionSteps, step.id, input, now, mode === "renewal" ? renewal : null);
  });
}

async function finalize(
  tx: Tx,
  ctx: RequestContext,
  ex: ExceptionDetail,
  version: ExceptionDetail["versions"][number],
  versionSteps: ExceptionDetail["steps"],
  decidedStepId: string,
  input: { rationale: string; conditions?: string; approvedExpirationDate?: string },
  now: Date,
  renewal: Renewal | null,
) {
  const a = ex.assessment!;
  const policyVersionId = versionSteps[0]?.policyVersionId;
  if (!policyVersionId) throw workflow("The exception has no approval steps for its current version.");
  const policyRow = await tx.exceptionPolicyVersion.findUniqueOrThrow({ where: { id: policyVersionId } });
  const policy: ExceptionPolicy = readPolicy(policyRow.policy);
  const today = todayUtc(now);
  const decisions = await tx.exceptionApprovalDecision.findMany({
    where: { exceptionVersionId: version.id },
    include: { step: true, decidedBy: { select: { id: true, name: true, roles: { select: { role: true } } } } },
  });

  // No backdating: the authorization starts on the requested date or on the day of approval,
  // whichever is later. A renewal starts the day after the previous expiry, or on approval after a lapse.
  const requestedEffective = ex.requestedEffectiveDate!;
  const effective = renewal
    ? renewalPeriodStart(renewal.previousExpirationDate, today)
    : requestedEffective.getTime() > today.getTime()
      ? requestedEffective
      : today;
  const maxDays = durationLimitDays(policy, a.residualRating, ex.category.maxDurationDays, ex.emergency);
  if (maxDays == null) throw workflow("The exception has no current residual rating, so its maximum duration cannot be determined.");
  const candidates = [ex.requestedExpirationDate!, latestExpiry(effective, maxDays), ...decisions.flatMap((d) => (d.approvedExpirationDate ? [d.approvedExpirationDate] : []))];
  const expiry = new Date(Math.min(...candidates.map((d) => d.getTime())));
  if (expiry.getTime() < effective.getTime()) {
    throw workflow(
      renewal
        ? "The requested renewal period has already ended. Reject the renewal so the requester can submit new dates."
        : "The requested period has already ended. Request information so the requester can propose new dates.",
    );
  }
  const status: ExceptionStatus = renewal || effective.getTime() <= today.getTime() ? "ACTIVE" : "APPROVED";
  const nextReview = nextReviewDue(today, ex.category.reviewFrequencyDays, expiry);

  await tx.exception.update({
    where: { id: ex.id },
    data: {
      status,
      approvedVersionId: version.id,
      approvedAt: now,
      // A renewal keeps the first authorization's start; the new period is recorded below.
      ...(renewal ? { renewalCount: { increment: 1 } } : { approvedEffectiveDate: effective }),
      originalExpirationDate: ex.originalExpirationDate ?? expiry,
      currentExpirationDate: expiry,
      firstAuthorizedAt: ex.firstAuthorizedAt ?? now,
      nextReviewDate: nextReview,
      rowVersion: { increment: 1 },
    },
  });
  const period = await tx.exceptionAuthorizationPeriod.create({
    data: { organizationId: ctx.organizationId, exceptionId: ex.id, exceptionVersionId: version.id, effectiveFrom: effective, expiresOn: expiry, grantedAt: now },
  });
  const acceptance = decisions.find((d) => d.step.kind === (ex.emergency ? "EMERGENCY_APPROVAL" : "RISK_ACCEPTANCE"));
  if (!acceptance) throw workflow(ex.emergency ? "The exception has no emergency approval decision." : "The exception has no business risk acceptance decision.");
  const authority = decisions
    .sort((x, y) => x.step.sequence - y.step.sequence || x.step.kind.localeCompare(y.step.kind))
    .map((d) => `${STEP_LABEL[d.step.kind]}: ${d.decidedBy.name} (${d.decidedBy.roles.map((r) => r.role).join(", ")})`)
    .join("; ");
  const conditions = decisions.flatMap((d) => (d.conditions ? [`${STEP_LABEL[d.step.kind]}: ${d.conditions}`] : [])).join("\n");
  const basis = ex.emergency
    ? " Emergency authorization; a retrospective review is required."
    : renewal
      ? ` Renewal ${ex.renewalCount + 1}; first authorized ${isoDay(ex.firstAuthorizedAt) || isoDay(now)}, original expiry ${isoDay(ex.originalExpirationDate)}.`
      : "";
  const record = await tx.riskAcceptanceRecord.create({
    data: {
      organizationId: ctx.organizationId,
      exceptionId: ex.id,
      exceptionVersionId: version.id,
      policyVersionId: policyRow.id,
      scoringModelVersionId: a.scoringModelVersionId,
      acceptedById: acceptance.decidedById,
      decisionAuthority: authority,
      acceptedScore: a.residualScore!,
      acceptedRating: a.residualRating!,
      appetiteStatus: a.appetiteStatus,
      rationale: acceptance.decidedById === ctx.userId && acceptance.stepId === decidedStepId ? input.rationale : acceptance.rationale,
      conditions: conditions || null,
      terms: `Authorized deviation from ${ex.policyReference ?? "the referenced policy"} from ${isoDay(effective)} to ${isoDay(expiry)} under exception policy v${policyRow.version}.${basis} Accepting the risk does not change its appetite status.`,
      acceptedAt: now,
      validFrom: effective,
      validTo: expiry,
    },
  });
  if (renewal) {
    await tx.exceptionRenewal.update({ where: { id: renewal.id }, data: { status: "APPROVED", decidedAt: now, periodId: period.id, outcomeNote: input.rationale } });
  }
  if (ex.emergency) {
    const review = retrospectiveStep(policy);
    await createSteps(tx, ctx, ex.id, version.id, policyRow.id, policy, [review], now);
  }
  const common = {
    status,
    version: version.version,
    contentSha256: version.contentSha256,
    expirationDate: isoDay(expiry),
    requestedExpirationDate: isoDay(ex.requestedExpirationDate),
    maxDurationDays: maxDays,
    policyVersion: policyRow.version,
    workflowVersion: EXCEPTION_WORKFLOW_VERSION,
  };
  if (renewal) {
    await recordAudit(tx, ctx, {
      action: "exception.renewed",
      recordType: "Exception",
      recordId: ex.id,
      recordLabel: ex.exceptionNumber,
      previousValues: { status: ex.status, currentExpirationDate: isoDay(ex.currentExpirationDate), renewalCount: ex.renewalCount },
      newValues: {
        ...common,
        renewalSequence: renewal.sequence,
        renewalCount: ex.renewalCount + 1,
        periodStart: isoDay(effective),
        previousExpirationDate: isoDay(renewal.previousExpirationDate),
        gapDays: renewalGapDays(renewal.previousExpirationDate, effective),
        originalExpirationDate: isoDay(ex.originalExpirationDate),
        cumulativeAgeDays: ex.firstAuthorizedAt ? daysBetween(todayUtc(ex.firstAuthorizedAt), expiry) : null,
      },
    });
  } else {
    await recordAudit(tx, ctx, {
      action: "exception.approved",
      recordType: "Exception",
      recordId: ex.id,
      recordLabel: ex.exceptionNumber,
      previousValues: { status: ex.status },
      newValues: {
        ...common,
        approvedEffectiveDate: isoDay(effective),
        requestedEffectiveDate: isoDay(ex.requestedEffectiveDate),
        ...(ex.emergency ? { emergency: true, retrospectiveReviewRoles: retrospectiveStep(policy).eligibleRoles } : {}),
      },
    });
  }
  await recordAudit(tx, ctx, {
    action: "exception.risk_accepted",
    recordType: "Exception",
    recordId: ex.id,
    recordLabel: ex.exceptionNumber,
    newValues: {
      riskAcceptanceRecordId: record.id,
      acceptedById: acceptance.decidedById,
      acceptedScore: a.residualScore,
      acceptedRating: a.residualRating,
      appetiteStatus: a.appetiteStatus,
      validFrom: isoDay(effective),
      validTo: isoDay(expiry),
    },
  });
  await flagReassessment(tx, ctx, ex, now);
  return { exceptionNumber: ex.exceptionNumber, status };
}

/**
 * Flags each linked risk whose approved residual is below the exception's current residual (or
 * that has no approved assessment). Changes only the link; the risk's scores are never written.
 */
async function flagReassessment(tx: Tx, ctx: RequestContext, ex: Pick<ExceptionDetail, "id" | "exceptionNumber" | "assessment" | "riskLinks">, now: Date) {
  const residual = { score: ex.assessment?.residualScore ?? null, rating: ex.assessment?.residualRating ?? null };
  for (const link of ex.riskLinks) {
    if (link.reassessmentRequired) continue;
    const reason = reassessmentReason(residual, link.risk);
    if (!reason) continue;
    await tx.exceptionRiskLink.update({ where: { id: link.id }, data: { reassessmentRequired: true, reassessmentReason: reason, reassessmentFlaggedAt: now } });
    for (const [recordType, recordId, recordLabel] of [
      ["Exception", ex.id, ex.exceptionNumber],
      ["Risk", link.risk.id, link.risk.riskNumber],
    ] as const) {
      await recordAudit(tx, ctx, {
        action: recordType === "Risk" ? "risk.reassessment_flagged" : "exception.reassessment_flagged",
        recordType,
        recordId,
        recordLabel,
        newValues: { exceptionNumber: ex.exceptionNumber, riskNumber: link.risk.riskNumber, reassessmentRequired: true },
        rationale: reason,
      });
    }
  }
}

/**
 * A reviewed control test found a control deficient (G12). Every open exception that relies on the
 * control as a required compensating control records the failed test, and each of its linked risks
 * is flagged for reassessment. Runs in the reviewer's transaction, under `control.reviewTest`: the
 * flag follows from the test, not from the reviewer's access to the exception. Nothing about the
 * exception's approval, status or scores changes. Returns the exception numbers flagged.
 */
export async function flagFailedCompensatingControl(tx: Tx, ctx: RequestContext, failure: { controlId: string; controlCode: string; testId: string; testNumber: string }, now: Date): Promise<string[]> {
  const rows = await tx.exceptionControl.findMany({
    where: { controlId: failure.controlId, required: true, exception: { organizationId: ctx.organizationId, status: { notIn: [...TERMINAL] } } },
    select: {
      id: true,
      exception: {
        select: {
          id: true,
          exceptionNumber: true,
          riskLinks: { select: { id: true, reassessmentRequired: true, risk: { select: { id: true, riskNumber: true } } } },
        },
      },
    },
    orderBy: { exception: { exceptionNumber: "asc" } },
  });
  const reason = `Required compensating control ${failure.controlCode} was found deficient by reviewed test ${failure.testNumber}.`;
  for (const row of rows) {
    const ex = row.exception;
    await tx.exceptionControl.update({ where: { id: row.id }, data: { failedTestId: failure.testId, testFailureFlaggedAt: now } });
    await recordAudit(tx, ctx, {
      action: "exception.control_test_failed",
      recordType: "Exception",
      recordId: ex.id,
      recordLabel: ex.exceptionNumber,
      newValues: { controlCode: failure.controlCode, testNumber: failure.testNumber, risksFlagged: ex.riskLinks.filter((l) => !l.reassessmentRequired).length },
      rationale: reason,
    });
    for (const link of ex.riskLinks) {
      if (link.reassessmentRequired) continue;
      await tx.exceptionRiskLink.update({ where: { id: link.id }, data: { reassessmentRequired: true, reassessmentReason: reason, reassessmentFlaggedAt: now } });
      for (const [recordType, recordId, recordLabel] of [
        ["Exception", ex.id, ex.exceptionNumber],
        ["Risk", link.risk.id, link.risk.riskNumber],
      ] as const) {
        await recordAudit(tx, ctx, {
          action: recordType === "Risk" ? "risk.reassessment_flagged" : "exception.reassessment_flagged",
          recordType,
          recordId,
          recordLabel,
          newValues: { exceptionNumber: ex.exceptionNumber, riskNumber: link.risk.riskNumber, reassessmentRequired: true },
          rationale: reason,
        });
      }
    }
  }
  return rows.map((r) => r.exception.exceptionNumber);
}

// ───────────────────────────── Renewal ─────────────────────────────

/**
 * Starts preparing a renewal of an active exception. Nothing about the authorization changes: the
 * working copy becomes editable, the renewal period is set to start the day after the current
 * expiry, and the requester proposes a new expiry in the wizard.
 */
export async function startExceptionRenewal(ctx: RequestContext, exceptionId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(renewalStartSchema, raw);
  return getDb().$transaction(async (tx) => {
    let ex = await lockAndLoad(tx, ctx, exceptionId);
    requireOnException(ctx, "exception.edit", ex);
    if (ex.rowVersion !== input.rowVersion) throw conflict("This exception changed after you opened it. Reload and try again.");
    ex = await materialize(tx, ctx, ex, now);
    if (ex.emergency) throw workflow("Emergency exceptions cannot be renewed. Request a new exception through the normal process.");
    if (openRenewal(ex)) throw workflow("A renewal of this exception is already open.");
    if (!RENEWABLE.includes(ex.status)) throw workflow("Only an active exception can be renewed. An expired exception needs a new request.");
    const sequence = Math.max(0, ...ex.renewals.map((r) => r.sequence)) + 1;
    const previous = ex.currentExpirationDate!;
    await tx.exceptionRenewal.create({
      data: {
        organizationId: ctx.organizationId,
        exceptionId: ex.id,
        sequence,
        justification: input.justification,
        progressSummary: input.progressSummary,
        previousExpirationDate: previous,
        requestedById: ctx.userId,
        requestedAt: now,
      },
    });
    await tx.exception.update({
      where: { id: ex.id },
      data: { requestedEffectiveDate: addDays(previous, 1), requestedExpirationDate: null, rowVersion: { increment: 1 } },
    });
    await recordAudit(tx, ctx, {
      action: "exception.renewal_started",
      recordType: "Exception",
      recordId: ex.id,
      recordLabel: ex.exceptionNumber,
      newValues: {
        renewalSequence: sequence,
        renewalNumber: ex.renewalCount + 1,
        currentExpirationDate: isoDay(previous),
        renewalPeriodStart: isoDay(addDays(previous, 1)),
        justification: input.justification,
        progressSummary: input.progressSummary,
      },
    });
    return { exceptionNumber: ex.exceptionNumber, sequence };
  });
}

/** Withdraws the open renewal. A pending renewal's steps are invalidated; the authorization is unchanged. */
export async function withdrawExceptionRenewal(ctx: RequestContext, exceptionId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(lifecycleReasonSchema, raw);
  return getDb().$transaction(async (tx) => {
    let ex = await lockAndLoad(tx, ctx, exceptionId);
    const renewal = openRenewal(ex);
    const party = [ex.requesterId, ex.exceptionOwnerId, renewal?.requestedById].includes(ctx.userId);
    if (!party && !canOnException(ctx, "exception.suspend", ex)) throw forbidden("Only the requester, the exception owner or the cyber risk team can withdraw a renewal.");
    if (!renewal) throw workflow("This exception has no open renewal.");
    if (ex.rowVersion !== input.rowVersion) throw conflict("This exception changed after you opened it. Reload and try again.");
    ex = await materialize(tx, ctx, ex, now);
    const invalidated = renewal.versionId
      ? await tx.exceptionApprovalStep.updateMany({ where: { exceptionVersionId: renewal.versionId, status: { in: ["WAITING", "PENDING"] } }, data: { status: "INVALIDATED" } })
      : { count: 0 };
    await tx.exceptionRenewal.update({ where: { id: renewal.id }, data: { status: "WITHDRAWN", decidedAt: now, outcomeNote: input.reason } });
    const status = ex.status === "RENEWAL_PENDING" ? "ACTIVE" : ex.status;
    await tx.exception.update({ where: { id: ex.id }, data: { status, rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, {
      action: "exception.renewal_withdrawn",
      recordType: "Exception",
      recordId: ex.id,
      recordLabel: ex.exceptionNumber,
      previousValues: { status: ex.status, renewalStatus: renewal.status },
      newValues: { status, renewalSequence: renewal.sequence, invalidatedSteps: invalidated.count, workflowVersion: EXCEPTION_WORKFLOW_VERSION },
      rationale: input.reason,
    });
    return { exceptionNumber: ex.exceptionNumber };
  });
}

// ───────────────────────────── Suspension and revocation ─────────────────────────────

export async function suspendException(ctx: RequestContext, exceptionId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(lifecycleReasonSchema, raw);
  return getDb().$transaction(async (tx) => {
    let ex = await lockAndLoad(tx, ctx, exceptionId);
    requireOnException(ctx, "exception.suspend", ex);
    if (ex.rowVersion !== input.rowVersion) throw conflict("This exception changed after you opened it. Reload and try again.");
    ex = await materialize(tx, ctx, ex, now);
    if (!SUSPENDABLE.includes(ex.status)) throw workflow("Only an active exception, or one with a renewal pending, can be suspended.");
    await tx.exception.update({
      where: { id: ex.id },
      data: { status: "SUSPENDED", suspendedAt: now, suspendedById: ctx.userId, suspensionReason: input.reason, rowVersion: { increment: 1 } },
    });
    await recordAudit(tx, ctx, {
      action: "exception.suspended",
      recordType: "Exception",
      recordId: ex.id,
      recordLabel: ex.exceptionNumber,
      previousValues: { status: ex.status },
      newValues: { status: "SUSPENDED", valid: false, currentExpirationDate: isoDay(ex.currentExpirationDate), workflowVersion: EXCEPTION_WORKFLOW_VERSION },
      rationale: input.reason,
    });
    return { exceptionNumber: ex.exceptionNumber };
  });
}

/** Ends a suspension. The authorization resumes until its unchanged expiration date; a suspension never extends it. */
export async function reinstateException(ctx: RequestContext, exceptionId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(lifecycleReasonSchema, raw);
  return getDb().$transaction(async (tx) => {
    let ex = await lockAndLoad(tx, ctx, exceptionId);
    requireOnException(ctx, "exception.suspend", ex);
    if (ex.rowVersion !== input.rowVersion) throw conflict("This exception changed after you opened it. Reload and try again.");
    ex = await materialize(tx, ctx, ex, now);
    if (ex.status === "EXPIRED") throw workflow("The authorization expired while suspended, so it cannot be reinstated.");
    if (ex.status !== "SUSPENDED") throw workflow("Only a suspended exception can be reinstated.");
    const status: ExceptionStatus = openRenewal(ex)?.status === "PENDING" ? "RENEWAL_PENDING" : "ACTIVE";
    await tx.exception.update({
      where: { id: ex.id },
      data: { status, suspendedAt: null, suspendedById: null, suspensionReason: null, rowVersion: { increment: 1 } },
    });
    await recordAudit(tx, ctx, {
      action: "exception.reinstated",
      recordType: "Exception",
      recordId: ex.id,
      recordLabel: ex.exceptionNumber,
      previousValues: { status: ex.status, suspendedAt: ex.suspendedAt?.toISOString() ?? null, suspensionReason: ex.suspensionReason },
      newValues: { status, currentExpirationDate: isoDay(ex.currentExpirationDate), workflowVersion: EXCEPTION_WORKFLOW_VERSION },
      rationale: input.reason,
    });
    return { exceptionNumber: ex.exceptionNumber, status };
  });
}

export async function revokeException(ctx: RequestContext, exceptionId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(lifecycleReasonSchema, raw);
  return getDb().$transaction(async (tx) => {
    let ex = await lockAndLoad(tx, ctx, exceptionId);
    requireOnException(ctx, "exception.revoke", ex);
    if (ex.rowVersion !== input.rowVersion) throw conflict("This exception changed after you opened it. Reload and try again.");
    ex = await materialize(tx, ctx, ex, now);
    if (!REVOCABLE.includes(ex.status)) throw workflow("Only an authorized, suspended or expired exception can be revoked.");
    await revokeWithin(tx, ctx, ex, input.reason, now, "revocation");
    return { exceptionNumber: ex.exceptionNumber };
  });
}

/**
 * Revokes inside the caller's transaction: the authorization ends today, every period still
 * running or yet to start is terminated, open steps are invalidated and an open renewal is cancelled.
 */
async function revokeWithin(tx: Tx, ctx: RequestContext, ex: ExceptionDetail, reason: string, now: Date, basis: string) {
  if (!canTransitionException(ex.status, "REVOKED")) throw workflow("This exception cannot be revoked from its current status.");
  const terminated = await terminatePeriods(tx, ctx, ex, "REVOKED", reason, now);
  const invalidated = await tx.exceptionApprovalStep.updateMany({ where: { exceptionId: ex.id, status: { in: ["WAITING", "PENDING"] } }, data: { status: "INVALIDATED" } });
  const renewal = openRenewal(ex);
  if (renewal) await tx.exceptionRenewal.update({ where: { id: renewal.id }, data: { status: "CANCELLED", decidedAt: now, outcomeNote: reason } });
  await tx.exception.update({
    where: { id: ex.id },
    data: { status: "REVOKED", revokedAt: now, revokedById: ctx.userId, revocationReason: reason, closedAt: now, rowVersion: { increment: 1 } },
  });
  await recordAudit(tx, ctx, {
    action: "exception.revoked",
    recordType: "Exception",
    recordId: ex.id,
    recordLabel: ex.exceptionNumber,
    previousValues: { status: ex.status, currentExpirationDate: isoDay(ex.currentExpirationDate) },
    newValues: {
      status: "REVOKED",
      basis,
      terminatedPeriods: terminated,
      invalidatedSteps: invalidated.count,
      cancelledRenewal: renewal?.sequence ?? null,
      workflowVersion: EXCEPTION_WORKFLOW_VERSION,
    },
    rationale: reason,
  });
}

/** Records the early end of every period not already over or terminated. Periods themselves are append-only. */
async function terminatePeriods(tx: Tx, ctx: RequestContext, ex: ExceptionDetail, reason: "REVOKED" | "CLOSED", note: string, now: Date) {
  const today = todayUtc(now);
  const running = ex.periods.filter((p) => !p.termination && p.expiresOn.getTime() >= today.getTime());
  for (const p of running) {
    await tx.exceptionPeriodTermination.create({
      data: { organizationId: ctx.organizationId, exceptionId: ex.id, periodId: p.id, reason, terminatedOn: today, terminatedAt: now, terminatedById: ctx.userId, note },
    });
  }
  return running.map((p) => ({ periodId: p.id, effectiveFrom: isoDay(p.effectiveFrom), expiresOn: isoDay(p.expiresOn), terminatedOn: isoDay(today) }));
}

// ───────────────────────────── Closure ─────────────────────────────

/** The owner (or the cyber risk team) reports the deviation remediated, with evidence. Closure itself needs independent validation. */
export async function requestExceptionClosure(ctx: RequestContext, exceptionId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(closureRequestSchema, raw);
  return getDb().$transaction(async (tx) => {
    let ex = await lockAndLoad(tx, ctx, exceptionId);
    requireOnException(ctx, "exception.edit", ex);
    if (ex.rowVersion !== input.rowVersion) throw conflict("This exception changed after you opened it. Reload and try again.");
    ex = await materialize(tx, ctx, ex, now);
    if (openRenewal(ex)) throw workflow("Withdraw the open renewal before requesting closure.");
    if (!CLOSURE_REQUESTABLE.includes(ex.status)) throw workflow("Closure can be requested for an active, suspended or expired exception.");
    await tx.exception.update({
      where: { id: ex.id },
      data: {
        status: "PENDING_CLOSURE_VALIDATION",
        statusBeforeClosure: ex.status,
        closureRequestedAt: now,
        closureRequestedById: ctx.userId,
        closureSummary: input.summary,
        closureEvidence: input.evidence,
        rowVersion: { increment: 1 },
      },
    });
    await recordAudit(tx, ctx, {
      action: "exception.closure_requested",
      recordType: "Exception",
      recordId: ex.id,
      recordLabel: ex.exceptionNumber,
      previousValues: { status: ex.status },
      newValues: { status: "PENDING_CLOSURE_VALIDATION", closureEvidence: input.evidence, workflowVersion: EXCEPTION_WORKFLOW_VERSION },
      rationale: input.summary,
    });
    return { exceptionNumber: ex.exceptionNumber };
  });
}

/** Why the caller may not validate this closure, or null. The database enforces the same independence for closing. */
export function closureValidationBlocker(
  ctx: RequestContext,
  ex: { status: ExceptionStatus; closureRequestedById: string | null; requesterId: string; exceptionOwnerId: string | null },
): string | null {
  if (ex.status !== "PENDING_CLOSURE_VALIDATION") return "This exception is not awaiting closure validation.";
  if (ex.closureRequestedById === ctx.userId) return "Segregation of duties: you requested the closure.";
  if (ex.requesterId === ctx.userId) return "Segregation of duties: you requested this exception.";
  if (ex.exceptionOwnerId === ctx.userId) return "Segregation of duties: you own this exception.";
  return null;
}

/**
 * Closes the exception on independent validation, or returns the request to the status it came from.
 * Linked risks are not changed by closure.
 */
export async function validateExceptionClosure(ctx: RequestContext, exceptionId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(closureValidationSchema, raw);
  return getDb().$transaction(async (tx) => {
    const ex = await lockAndLoad(tx, ctx, exceptionId);
    requireOnException(ctx, "exception.validateClosure", ex);
    if (ex.status !== "PENDING_CLOSURE_VALIDATION") throw workflow("This exception is not awaiting closure validation.");
    if (ex.rowVersion !== input.rowVersion) throw conflict("This exception changed after you opened it. Reload and try again.");
    const blocker = closureValidationBlocker(ctx, ex);
    if (blocker) throw forbidden(blocker);
    if (input.decision === "RETURN") {
      const status = statusAfterReturnedClosure(ex.statusBeforeClosure ?? "ACTIVE", ex.currentExpirationDate, todayUtc(now));
      await tx.exception.update({
        where: { id: ex.id },
        data: {
          status,
          statusBeforeClosure: null,
          closureRequestedAt: null,
          closureRequestedById: null,
          closureSummary: null,
          closureEvidence: null,
          rowVersion: { increment: 1 },
        },
      });
      await recordAudit(tx, ctx, {
        action: "exception.closure_returned",
        recordType: "Exception",
        recordId: ex.id,
        recordLabel: ex.exceptionNumber,
        previousValues: { status: ex.status, closureRequestedById: ex.closureRequestedById, closureSummary: ex.closureSummary, closureEvidence: ex.closureEvidence },
        newValues: { status, workflowVersion: EXCEPTION_WORKFLOW_VERSION },
        rationale: input.note,
      });
      return { exceptionNumber: ex.exceptionNumber, status };
    }
    if (ex.steps.some((s) => s.kind === "RETROSPECTIVE_REVIEW" && s.status === "PENDING")) {
      throw workflow("Complete the retrospective review of this emergency exception before closing it.");
    }
    const terminated = await terminatePeriods(tx, ctx, ex, "CLOSED", input.note, now);
    await tx.exception.update({
      where: { id: ex.id },
      data: { status: "CLOSED", closedAt: now, closureValidatedAt: now, closureValidatedById: ctx.userId, closureValidationNote: input.note, rowVersion: { increment: 1 } },
    });
    await recordAudit(tx, ctx, {
      action: "exception.closed",
      recordType: "Exception",
      recordId: ex.id,
      recordLabel: ex.exceptionNumber,
      previousValues: { status: ex.status, statusBeforeClosure: ex.statusBeforeClosure },
      newValues: { status: "CLOSED", closureRequestedById: ex.closureRequestedById, terminatedPeriods: terminated, workflowVersion: EXCEPTION_WORKFLOW_VERSION },
      rationale: input.note,
    });
    return { exceptionNumber: ex.exceptionNumber, status: "CLOSED" as ExceptionStatus };
  });
}

// ───────────────────────────── Periodic review ─────────────────────────────

export async function recordExceptionReview(ctx: RequestContext, exceptionId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(reviewSchema, raw);
  return getDb().$transaction(async (tx) => {
    let ex = await lockAndLoad(tx, ctx, exceptionId);
    requireOnException(ctx, "exception.review", ex);
    if (ex.rowVersion !== input.rowVersion) throw conflict("This exception changed after you opened it. Reload and try again.");
    ex = await materialize(tx, ctx, ex, now);
    if (!REVIEWABLE.includes(ex.status)) throw workflow("Periodic reviews are recorded for active, suspended and renewal-pending exceptions.");
    const today = todayUtc(now);
    const expiry = ex.currentExpirationDate!;
    const next = input.nextReviewDate ? toDate(input.nextReviewDate) : nextReviewDue(today, ex.category.reviewFrequencyDays, expiry);
    if (next.getTime() <= today.getTime() || next.getTime() > expiry.getTime()) {
      throw validation("The next review date must fall after today and on or before the expiration date.", [
        { path: "nextReviewDate", message: `Choose a date after today and on or before ${isoDay(expiry)}.` },
      ]);
    }
    const review = await tx.exceptionReview.create({
      data: {
        organizationId: ctx.organizationId,
        exceptionId: ex.id,
        reviewedById: ctx.userId,
        reviewedAt: now,
        outcome: input.outcome,
        notes: input.notes,
        dueDate: ex.nextReviewDate,
        nextReviewDate: next,
      },
    });
    await tx.exception.update({ where: { id: ex.id }, data: { nextReviewDate: next, rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, {
      action: "exception.reviewed",
      recordType: "Exception",
      recordId: ex.id,
      recordLabel: ex.exceptionNumber,
      previousValues: { nextReviewDate: isoDay(ex.nextReviewDate) || null },
      newValues: { reviewId: review.id, outcome: input.outcome, nextReviewDate: isoDay(next), overdueDays: ex.nextReviewDate ? Math.max(0, daysBetween(ex.nextReviewDate, today)) : null },
      rationale: input.notes,
    });
    return { exceptionNumber: ex.exceptionNumber, nextReviewDate: isoDay(next) };
  });
}

// ───────────────────────────── Risk links ─────────────────────────────

export async function linkExceptionRisk(ctx: RequestContext, exceptionId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(riskLinkSchema, raw);
  const db = getDb();
  return db.$transaction((tx) =>
    linkRiskInTransaction(tx, ctx, exceptionId, () => findVisibleRiskByNumber(tx, ctx, input.riskNumber), input.relationship, input.rationale, now),
  );
}

/**
 * Links a risk proposed from this exception (G11, the E2 remainder). The caller has authorized the
 * proposal and validated the risk; `createRisk` writes it as a Draft in the caller's transaction,
 * after the exception is locked and the caller's authority to link risks to it is checked.
 */
export async function linkProposedRisk(tx: Tx, ctx: RequestContext, exceptionId: string, createRisk: () => Promise<{ id: string; riskNumber: string }>, now: Date = new Date()) {
  return linkRiskInTransaction(tx, ctx, exceptionId, createRisk, "PROPOSED", "Risk proposed from this exception for assessment.", now);
}

async function linkRiskInTransaction(
  tx: Tx,
  ctx: RequestContext,
  exceptionId: string,
  resolveRisk: () => Promise<{ id: string; riskNumber: string }>,
  relationship: ExceptionRiskRelationship,
  rationale: string,
  now: Date,
) {
  let ex = await lockAndLoad(tx, ctx, exceptionId);
  requireOnException(ctx, "exception.edit", ex);
  if (TERMINAL.includes(ex.status)) throw workflow("Risks cannot be linked to a closed, rejected, revoked or withdrawn exception.");
  ex = await materialize(tx, ctx, ex, now);
  const risk = await resolveRisk();
  if (ex.riskLinks.some((l) => l.riskId === risk.id)) throw validation(`Risk ${risk.riskNumber} is already linked to this exception.`);
  await tx.exceptionRiskLink.create({
    data: { organizationId: ctx.organizationId, exceptionId: ex.id, riskId: risk.id, relationship, rationale, createdById: ctx.userId },
  });
  await tx.exception.update({ where: { id: ex.id }, data: { rowVersion: { increment: 1 } } });
  await auditLink(tx, ctx, "linked", ex, risk, relationship, rationale);
  if (isValidAuthorization(ex, todayUtc(now))) {
    const linked = await tx.exceptionRiskLink.findMany({ where: { exceptionId: ex.id, riskId: risk.id }, include: DETAIL_INCLUDE.riskLinks.include });
    await flagReassessment(tx, ctx, { ...ex, riskLinks: linked }, now);
  }
  return { exceptionNumber: ex.exceptionNumber, riskNumber: risk.riskNumber };
}

export async function unlinkExceptionRisk(ctx: RequestContext, exceptionId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(riskUnlinkSchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    let ex = await lockAndLoad(tx, ctx, exceptionId);
    requireOnException(ctx, "exception.edit", ex);
    ex = await materialize(tx, ctx, ex, now);
    const link = ex.riskLinks.find((l) => l.riskId === input.riskId);
    if (!link) throw notFound("Risk link");
    if (link.relationship === "PROPOSED") throw workflow("A risk proposed from this exception stays linked to it.");
    await tx.exceptionRiskLink.delete({ where: { id: link.id } });
    await tx.exception.update({ where: { id: ex.id }, data: { rowVersion: { increment: 1 } } });
    await auditLink(tx, ctx, "unlinked", ex, link.risk, link.relationship, input.rationale);
    return { exceptionNumber: ex.exceptionNumber };
  });
}

// ───────────────────────────── Reads ─────────────────────────────

const LIST_SELECT = {
  id: true,
  exceptionNumber: true,
  title: true,
  status: true,
  classification: true,
  approvedEffectiveDate: true,
  currentExpirationDate: true,
  requestedExpirationDate: true,
  createdAt: true,
  submittedAt: true,
  category: { select: { id: true, name: true } },
  exceptionOwner: { select: { id: true, name: true } },
  riskOwner: { select: { id: true, name: true } },
  requester: { select: { id: true, name: true } },
  businessUnit: { select: { id: true, name: true } },
  region: { select: { id: true, name: true } },
  policyReference: true,
  emergency: true,
  nextReviewDate: true,
  statusBeforeClosure: true,
  assessment: { select: { inherentScore: true, inherentRating: true, residualScore: true, residualRating: true, appetiteStatus: true, assessorId: true } },
  _count: { select: { riskLinks: true } },
} satisfies Prisma.ExceptionSelect;

type ListRow = Prisma.ExceptionGetPayload<{ select: typeof LIST_SELECT }>;

function withValidity<T extends ListRow>(row: T, today: Date) {
  return { ...row, effectiveStatus: effectiveStatus(row, today), valid: isValidAuthorization(row, today), reviewOverdue: isReviewOverdue(row, today) };
}
export type ExceptionListRow = ReturnType<typeof withValidity<ListRow>>;

/** Visibility plus register filters: the single query definition behind the register, exports, the API and the overview's figures. */
export function exceptionScopeWhere(ctx: RequestContext, f: ExceptionFilters, today: Date): Prisma.ExceptionWhereInput {
  const and: Prisma.ExceptionWhereInput[] = [exceptionVisibilityWhere(ctx), exceptionFilterWhere(f, today)];
  if (f.mine) and.push(mineWhere(ctx.userId));
  return { AND: and };
}

function listOrder(sort: string, dir: "asc" | "desc"): Prisma.ExceptionOrderByWithRelationInput[] {
  const primary: Prisma.ExceptionOrderByWithRelationInput =
    sort === "residualScore"
      ? { assessment: { residualScore: { sort: dir, nulls: "last" } } }
      : sort === "currentExpirationDate"
        ? { currentExpirationDate: { sort: dir, nulls: "last" } }
        : ({ [sort]: dir } as Prisma.ExceptionOrderByWithRelationInput);
  return sort === "exceptionNumber" ? [primary] : [primary, { exceptionNumber: "asc" }];
}

export async function listExceptions(ctx: RequestContext, rawQuery: unknown, now: Date = new Date()) {
  requirePermission(ctx, "exception.view");
  const query = parse(exceptionListQuerySchema, rawQuery);
  const today = todayUtc(now);
  const where = exceptionScopeWhere(ctx, query, today);
  const db = getDb();
  const [total, rows] = await Promise.all([
    db.exception.count({ where }),
    db.exception.findMany({ where, select: LIST_SELECT, orderBy: listOrder(query.sort, query.dir), skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
  ]);
  return { rows: rows.map((r) => withValidity(r, today)), total, page: query.page, pageSize: query.pageSize, sort: query.sort, dir: query.dir, query };
}

export async function exportExceptions(ctx: RequestContext, rawFilters: unknown, now: Date = new Date(), limit = 10_000) {
  requirePermission(ctx, "exception.export");
  const filters = parse(exceptionFilterSchema, rawFilters);
  const today = todayUtc(now);
  const db = getDb();
  const rows = await db.exception.findMany({
    where: exceptionScopeWhere(ctx, filters, today),
    select: { ...LIST_SELECT, requestedEffectiveDate: true, originalExpirationDate: true, renewalCount: true },
    orderBy: { exceptionNumber: "asc" },
    take: limit,
  });
  await db.$transaction((tx) =>
    recordAudit(tx, ctx, {
      action: "exception.exported",
      recordType: "ExceptionRegister",
      recordId: ctx.organizationId,
      newValues: { format: "csv", rowCount: rows.length, filters },
    }),
  );
  return rows.map((r) => withValidity(r, today));
}

export async function getExceptionByNumber(ctx: RequestContext, exceptionNumber: string): Promise<ExceptionDetail> {
  const number = exceptionNumberSchema.safeParse(exceptionNumber);
  if (!number.success) throw notFound("Exception");
  const ex = await getDb().exception.findFirst({ where: { organizationId: ctx.organizationId, exceptionNumber: number.data }, include: DETAIL_INCLUDE });
  if (!ex || !canViewException(ctx, ex)) throw notFound("Exception");
  return ex;
}

/** Audit history of one exception. Available to anyone who can view the exception. */
export async function listExceptionActivity(ctx: RequestContext, exceptionId: string, take = 200) {
  const db = getDb();
  const ex = await db.exception.findFirst({ where: { id: exceptionId, organizationId: ctx.organizationId }, select: EXCEPTION_ACCESS_SELECT });
  if (!ex || !canViewException(ctx, ex)) throw notFound("Exception");
  return db.auditEvent.findMany({
    where: { organizationId: ctx.organizationId, recordType: "Exception", recordId: exceptionId },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    take,
  });
}

/** Exceptions linked to a risk the caller can see. Linked exceptions the caller cannot see are counted, not listed. */
export async function listExceptionsForRisk(ctx: RequestContext, riskId: string, now: Date = new Date()) {
  const db = getDb();
  const risk = await loadRiskAccess(db, ctx, riskId);
  if (!canViewRisk(ctx, risk)) throw notFound("Risk");
  const today = todayUtc(now);
  const links = await db.exceptionRiskLink.findMany({
    where: { organizationId: ctx.organizationId, riskId },
    include: { exception: { select: { ...EXCEPTION_ACCESS_SELECT, ...LIST_SELECT } } },
    orderBy: { createdAt: "asc" },
  });
  const visible = links.filter((l) => canViewException(ctx, l.exception));
  return {
    rows: visible.map((l) => ({
      relationship: l.relationship,
      rationale: l.rationale,
      reassessmentRequired: l.reassessmentRequired,
      reassessmentReason: l.reassessmentReason,
      reassessmentFlaggedAt: l.reassessmentFlaggedAt,
      exception: withValidity(l.exception, today),
    })),
    hidden: links.length - visible.length,
  };
}

/**
 * Exceptions whose scope names an asset the caller can see, once per exception. Exceptions the
 * caller cannot see are counted, not listed. An exception that both includes and excludes the
 * asset is shown as covering it.
 */
export async function listExceptionsForAsset(ctx: RequestContext, assetId: string, now: Date = new Date()) {
  const db = getDb();
  await findVisibleAsset(db, ctx, assetId);
  const today = todayUtc(now);
  const items = await db.exceptionScopeItem.findMany({
    where: { assetId, exception: { organizationId: ctx.organizationId } },
    select: { excluded: true, exception: { select: { ...EXCEPTION_ACCESS_SELECT, ...LIST_SELECT } } },
    orderBy: { exception: { exceptionNumber: "asc" } },
  });
  const byException = new Map<string, { excluded: boolean; exception: (typeof items)[number]["exception"] }>();
  for (const item of items) {
    const seen = byException.get(item.exception.id);
    byException.set(item.exception.id, { exception: item.exception, excluded: (seen?.excluded ?? true) && item.excluded });
  }
  const all = [...byException.values()];
  const visible = all.filter((e) => canViewException(ctx, e.exception));
  return {
    rows: visible.map((e) => ({ excluded: e.excluded, exception: withValidity(e.exception, today) })),
    hidden: all.length - visible.length,
  };
}

/**
 * Inventory assets for the wizard's scope step: active assets the caller can see, plus any asset an
 * item already points at that the caller can see (it may be retired). An item pointing at an asset
 * the caller cannot see is shown without naming it.
 */
export function scopeAssetChoices(ctx: RequestContext, ex: ExceptionDetail, active: Awaited<ReturnType<typeof listAssetChoices>>) {
  const choices = new Map(active.map((a) => [a.id, { id: a.id, label: `${a.assetNumber} · ${a.name}` }]));
  for (const item of ex.scopeItems) {
    if (item.asset && !choices.has(item.asset.id) && canViewAsset(ctx, item.asset)) {
      choices.set(item.asset.id, { id: item.asset.id, label: `${item.asset.assetNumber} · ${item.asset.name}${item.asset.status === "RETIRED" ? " (retired)" : ""}` });
    }
  }
  return [...choices.values()];
}

/** How the detail page shows the asset of one scope item: linked when visible, otherwise only that one exists. */
export function scopeItemAsset(ctx: RequestContext, item: ExceptionDetail["scopeItems"][number]): { assetNumber: string; name: string; status: string } | "hidden" | null {
  if (!item.asset) return null;
  return canViewAsset(ctx, item.asset) ? { assetNumber: item.asset.assetNumber, name: item.asset.name, status: item.asset.status } : "hidden";
}

/**
 * Linked exceptions that flagged this risk for reassessment, counted across every link so the
 * risk owner learns of it even when the exception itself is restricted. Gives no exception details.
 */
export async function countRiskReassessmentFlags(ctx: RequestContext, riskId: string): Promise<number> {
  const db = getDb();
  const risk = await loadRiskAccess(db, ctx, riskId);
  if (!canViewRisk(ctx, risk)) throw notFound("Risk");
  return db.exceptionRiskLink.count({ where: { organizationId: ctx.organizationId, riskId, reassessmentRequired: true } });
}

const APPROVAL_QUEUE_SELECT = {
  ...EXCEPTION_ACCESS_SELECT,
  id: true,
  exceptionNumber: true,
  title: true,
  status: true,
  submittedById: true,
  submittedAt: true,
  currentVersionId: true,
  requestedEffectiveDate: true,
  requestedExpirationDate: true,
  currentExpirationDate: true,
  emergency: true,
  renewalCount: true,
  category: { select: { name: true } },
  requester: { select: { name: true } },
  riskOwner: { select: { name: true } },
  assessment: { select: { assessorId: true, residualScore: true, residualRating: true, appetiteStatus: true } },
  steps: {
    select: {
      id: true,
      kind: true,
      status: true,
      sequence: true,
      exceptionVersionId: true,
      eligibleRoles: true,
      namedApproverId: true,
      activatedAt: true,
      slaDueAt: true,
      decision: { select: { decidedById: true } },
    },
  },
} satisfies Prisma.ExceptionSelect;

/** Steps the caller may decide now, across every exception they can see. */
export async function listMyExceptionApprovalSteps(ctx: RequestContext) {
  if (!grantScope(ctx.roles, "exception.accept") && !grantScope(ctx.roles, "exception.securityReview")) return [];
  const db = getDb();
  const candidates = await db.exception.findMany({
    where: {
      AND: [exceptionVisibilityWhere(ctx), { status: { notIn: [...TERMINAL, "DRAFT", "INFORMATION_REQUIRED"] } }, { steps: { some: { status: "PENDING" } } }],
    },
    select: APPROVAL_QUEUE_SELECT,
    orderBy: { submittedAt: "asc" },
    take: 500,
  });
  return candidates.flatMap((ex) =>
    pendingStepsFor(ctx, ex)
      .filter((p) => p.blocker === null)
      .map((p) => ({ exception: ex, step: p.step })),
  );
}

/** Days before a periodic review date that My Work and the reminders treat the review as due soon. */
export const EXCEPTION_REVIEW_SOON_DAYS = 14;
/** How long after expiry an expired exception stays in My Work and the reminders. */
export const EXCEPTION_EXPIRED_LOOKBACK_DAYS = 30;

const DEADLINE_SELECT = {
  ...EXCEPTION_ACCESS_SELECT,
  id: true,
  exceptionNumber: true,
  title: true,
  status: true,
  statusBeforeClosure: true,
  approvedEffectiveDate: true,
  currentExpirationDate: true,
  nextReviewDate: true,
} satisfies Prisma.ExceptionSelect;

/**
 * The caller's own exceptions (requested, owned or assessed) that need attention by date: expiring
 * within the exception policy's window, expired in the last 30 days, and with a periodic review
 * overdue or due within 14 days. Validity is derived from the dates here as everywhere else; no job
 * has to run for an exception to show as expired.
 */
export async function listMyExceptionDeadlines(ctx: RequestContext, now: Date = new Date(), take = 100) {
  if (!can(ctx, "exception.view")) return { windowDays: null, expiring: [], expired: [], reviewDue: [] };
  const db = getDb();
  const today = todayUtc(now);
  const row = await db.exceptionPolicyVersion.findFirst({ where: { organizationId: ctx.organizationId, isActive: true }, select: { policy: true } });
  // Without an active policy no exception can be submitted; the default window still finds old ones.
  const policy = row ? readPolicy(row.policy) : DEFAULT_EXCEPTION_POLICY;
  const base: Prisma.ExceptionWhereInput[] = [exceptionVisibilityWhere(ctx), mineWhere(ctx.userId)];
  const [expiring, expired, reviewDue] = await Promise.all([
    db.exception.findMany({
      where: { AND: [...base, validOnWhere(today), { currentExpirationDate: { lte: addDays(today, policy.expiringWindowDays) } }] },
      select: DEADLINE_SELECT,
      orderBy: [{ currentExpirationDate: "asc" }, { exceptionNumber: "asc" }],
      take,
    }),
    db.exception.findMany({
      where: { AND: [...base, effectiveStatusWhere("EXPIRED", today), { currentExpirationDate: { gte: addDays(today, -EXCEPTION_EXPIRED_LOOKBACK_DAYS) } }] },
      select: DEADLINE_SELECT,
      orderBy: [{ currentExpirationDate: "desc" }, { exceptionNumber: "asc" }],
      take,
    }),
    db.exception.findMany({
      where: {
        AND: [
          ...base,
          { OR: [reviewOverdueWhere(today), { AND: [validOnWhere(today), { nextReviewDate: { gte: today, lte: addDays(today, EXCEPTION_REVIEW_SOON_DAYS) } }] }] },
        ],
      },
      select: DEADLINE_SELECT,
      orderBy: [{ nextReviewDate: "asc" }, { exceptionNumber: "asc" }],
      take,
    }),
  ]);
  const shape = (r: (typeof expiring)[number]) => ({
    id: r.id,
    exceptionNumber: r.exceptionNumber,
    title: r.title,
    effectiveStatus: effectiveStatus(r, today),
    currentExpirationDate: r.currentExpirationDate,
    nextReviewDate: r.nextReviewDate,
  });
  return {
    windowDays: policy.expiringWindowDays,
    expiring: expiring.filter((r) => canViewException(ctx, r)).map(shape),
    expired: expired.filter((r) => canViewException(ctx, r)).map(shape),
    reviewDue: reviewDue.filter((r) => canViewException(ctx, r)).map(shape),
  };
}

export async function countMyExceptionApprovals(ctx: RequestContext): Promise<number> {
  return (await listMyExceptionApprovalSteps(ctx)).length;
}

/** Renewal requests on exceptions the caller can see: open ones first, then the most recent decisions. */
export async function listRenewalRequests(ctx: RequestContext, now: Date = new Date(), take = 200) {
  requirePermission(ctx, "exception.view");
  const today = todayUtc(now);
  const rows = await getDb().exceptionRenewal.findMany({
    where: { organizationId: ctx.organizationId, exception: exceptionVisibilityWhere(ctx) },
    include: {
      requestedBy: PERSON,
      version: { select: { version: true } },
      period: { select: { effectiveFrom: true, expiresOn: true } },
      exception: { select: { ...LIST_SELECT, renewalCount: true, originalExpirationDate: true, firstAuthorizedAt: true, statusBeforeClosure: true } },
    },
    orderBy: [{ requestedAt: "desc" }, { id: "desc" }],
    take,
  });
  const open = (s: string) => s === "DRAFT" || s === "PENDING";
  return rows
    .map((r) => ({ ...r, exception: withValidity(r.exception, today) }))
    .sort((x, y) => Number(open(y.status)) - Number(open(x.status)));
}

export async function listRiskAcceptanceRecords(ctx: RequestContext, take = 200) {
  requirePermission(ctx, "exception.view");
  const db = getDb();
  return db.riskAcceptanceRecord.findMany({
    where: { organizationId: ctx.organizationId, exceptionId: { not: null }, exception: exceptionVisibilityWhere(ctx) },
    include: {
      exception: { select: { id: true, exceptionNumber: true, title: true, status: true, statusBeforeClosure: true, approvedEffectiveDate: true, currentExpirationDate: true } },
      acceptedBy: PERSON,
      policyVersion: { select: { version: true } },
      scoringModelVersion: { select: { version: true, scoringModel: { select: { name: true } } } },
      exceptionVersion: { select: { version: true, contentSha256: true } },
    },
    orderBy: [{ acceptedAt: "desc" }, { id: "desc" }],
    take,
  });
}

/** Lookups for the wizard and the register filters, scoped to the caller's organization. */
export async function getExceptionFormOptions(ctx: RequestContext) {
  requirePermission(ctx, "exception.view");
  const db = getDb();
  const org = { organizationId: ctx.organizationId };
  const [categories, businessUnits, legalEntities, regions, users, controls, definition, policy] = await Promise.all([
    db.exceptionCategory.findMany({ where: { ...org, status: "ACTIVE" }, orderBy: { name: "asc" } }),
    db.businessUnit.findMany({ where: org, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.legalEntity.findMany({ where: org, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.region.findMany({ where: org, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.user.findMany({ where: { ...org, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, title: true, roles: { select: { role: true } } } }),
    db.control.findMany({ where: org, orderBy: { controlCode: "asc" }, select: { id: true, controlCode: true, name: true } }),
    getActiveScoringDefinition(db, ctx.organizationId),
    activePolicy(db, ctx.organizationId),
  ]);
  const people = users.map((u) => ({ id: u.id, name: u.name, title: u.title, roles: u.roles.map((r) => r.role) }));
  return {
    categories: categories.filter((c) => c.parentId === null),
    subcategories: categories.filter((c) => c.parentId !== null),
    businessUnits,
    legalEntities,
    regions,
    people,
    acceptors: people.filter((p) => canAccept(p.roles)),
    controls,
    definition,
    policy: policy.policy,
    policyVersion: policy.row.version,
  };
}

/** Exceptions open to new evidence that the caller may attach documents to, for linking from the evidence library. */
export async function listExceptionsForEvidence(ctx: RequestContext, limit = 300) {
  if (!can(ctx, "exception.view")) return [];
  const rows = await getDb().exception.findMany({
    where: { AND: [exceptionVisibilityWhere(ctx), { status: { notIn: [...EVIDENCE_FROZEN_STATUSES] } }] },
    select: { ...EXCEPTION_ACCESS_SELECT, id: true, exceptionNumber: true, title: true },
    orderBy: { exceptionNumber: "desc" },
    take: limit,
  });
  return rows.filter((ex) => canOnException(ctx, "exception.edit", ex)).map((ex) => ({ id: ex.id, exceptionNumber: ex.exceptionNumber, title: ex.title, classification: ex.classification }));
}

/** Printable exception summary (G32 / E6). Requires exception.export; audited as print. */
export async function getExceptionPrint(ctx: RequestContext, exceptionNumber: string, now: Date = new Date()) {
  requirePermission(ctx, "exception.export");
  const ex = await getExceptionByNumber(ctx, exceptionNumber);
  const today = todayUtc(now);
  const printedEffective = effectiveStatus(ex, today);
  await getDb().$transaction((tx) =>
    recordAudit(tx, ctx, {
      action: "exception.printed",
      recordType: "Exception",
      recordId: ex.id,
      recordLabel: ex.exceptionNumber,
      newValues: {
        format: "print",
        effectiveStatus: printedEffective,
        generatedAt: now.toISOString(),
        filters: { exceptionNumber: ex.exceptionNumber },
      },
    }),
  );
  return { exception: ex, effectiveStatus: printedEffective, printedAt: now.toISOString() };
}
