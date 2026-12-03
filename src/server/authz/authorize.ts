import type { Classification, ExceptionApprovalStepKind, ExceptionStepStatus, RoleKey } from "@/generated/prisma/enums";
import type { Prisma } from "@/generated/prisma/client";
import { forbidden, notFound } from "@/server/errors";
import {
  classificationRank,
  grantScope,
  requiredApproverRoles,
  visibleClassifications,
  type Permission,
} from "./permissions";
import { recordInScope, scopeWhere, SCOPE_SELECT, type ScopeDimensions, type UserScope } from "./scope";

/** The authenticated caller. Built on the server from the session and the database, never from client input. */
export interface RequestContext {
  userId: string;
  organizationId: string;
  roles: readonly RoleKey[];
  /** The business units, legal entities and regions the caller is limited to, or null when organization-wide. */
  scope: UserScope | null;
  name: string;
  email: string;
  correlationId: string;
}

/** The fields of a risk that authorization decisions depend on. */
export interface RiskAccessFields extends ScopeDimensions {
  organizationId: string;
  classification: Classification;
  ownerId: string | null;
  executiveSponsorId: string | null;
  securityRiskManagerId: string | null;
  assessorId: string | null;
  createdById: string;
}

export const RISK_ACCESS_SELECT = {
  ...SCOPE_SELECT,
  organizationId: true,
  classification: true,
  ownerId: true,
  executiveSponsorId: true,
  securityRiskManagerId: true,
  assessorId: true,
  createdById: true,
} as const;

/**
 * For views that are the same for everyone and cannot be filtered per record: the organization-wide
 * audit history and position snapshots. A caller limited to certain business units, legal entities
 * or regions is refused them, because they would show records outside that limit.
 */
export function requireOrganizationWide(ctx: RequestContext): void {
  if (ctx.scope !== null) throw forbidden("This view covers the whole organization and is not available with access limited to business units, legal entities or regions.");
}

export function can(ctx: RequestContext, permission: Permission): boolean {
  return grantScope(ctx.roles, permission) !== null;
}

/** Role-only gate for actions with no record in scope (create, list, configuration). */
export function requirePermission(ctx: RequestContext, permission: Permission): void {
  if (!can(ctx, permission)) throw forbidden();
}

export function isParty(ctx: RequestContext, risk: RiskAccessFields): boolean {
  return (
    risk.ownerId === ctx.userId ||
    risk.executiveSponsorId === ctx.userId ||
    risk.securityRiskManagerId === ctx.userId ||
    risk.assessorId === ctx.userId ||
    risk.createdById === ctx.userId
  );
}

export function canViewRisk(ctx: RequestContext, risk: RiskAccessFields): boolean {
  if (risk.organizationId !== ctx.organizationId) return false;
  if (!can(ctx, "risk.view")) return false;
  if (isParty(ctx, risk)) return true;
  const cleared = visibleClassifications(ctx.roles).map(classificationRank);
  return cleared.includes(classificationRank(risk.classification)) && recordInScope(ctx.scope, risk);
}

export function canOnRisk(ctx: RequestContext, permission: Permission, risk: RiskAccessFields): boolean {
  if (!canViewRisk(ctx, risk)) return false;
  const scope = grantScope(ctx.roles, permission);
  if (scope === null) return false;
  return scope === "any" || isParty(ctx, risk);
}

/**
 * Record-level gate. A risk the caller cannot see is reported as not found, so that
 * identifiers from other organizations or above the caller's clearance are not confirmed.
 */
export function requireOnRisk(ctx: RequestContext, permission: Permission, risk: RiskAccessFields | null): void {
  if (!risk || !canViewRisk(ctx, risk)) throw notFound("Risk");
  if (!canOnRisk(ctx, permission, risk)) throw forbidden();
}

/** Prisma filter equivalent of canViewRisk, for list, export and aggregate queries. */
export function riskVisibilityWhere(ctx: RequestContext): Prisma.RiskWhereInput {
  if (!can(ctx, "risk.view")) return { id: "__none__" };
  const cleared: Prisma.RiskWhereInput = { classification: { in: visibleClassifications(ctx.roles) } };
  return {
    organizationId: ctx.organizationId,
    OR: [
      ctx.scope ? { AND: [cleared, scopeWhere(ctx.scope)] } : cleared,
      { ownerId: ctx.userId },
      { executiveSponsorId: ctx.userId },
      { securityRiskManagerId: ctx.userId },
      { assessorId: ctx.userId },
      { createdById: ctx.userId },
    ],
  };
}

export interface ApprovalSubject {
  assessorId: string;
  submittedById: string | null;
  riskOwnerId: string | null;
  residualRating: string | null;
  appetiteStatus: string;
}

/**
 * Why the caller may not decide this approval, or null when they may.
 * Segregation of duties: the assessor, the submitter and the accountable risk owner
 * cannot approve their own assessment. The database enforces the first two as well.
 */
export function approvalBlocker(ctx: RequestContext, subject: ApprovalSubject): string | null {
  if (!can(ctx, "risk.approve")) return "Your role does not include approval authority.";
  const required = requiredApproverRoles(subject);
  if (!required.some((r) => ctx.roles.includes(r))) {
    return `This assessment requires approval by: ${required.join(" or ").replaceAll("_", " ")}.`;
  }
  if (subject.assessorId === ctx.userId) return "Segregation of duties: you performed this assessment.";
  if (subject.submittedById === ctx.userId) return "Segregation of duties: you submitted this assessment.";
  if (subject.riskOwnerId === ctx.userId) return "Segregation of duties: you are the accountable owner of this risk.";
  return null;
}

// ───────────────────────────── Exceptions ─────────────────────────────

/** The fields of an exception that authorization decisions depend on. */
export interface ExceptionAccessFields extends ScopeDimensions {
  organizationId: string;
  classification: Classification;
  requesterId: string;
  exceptionOwnerId: string | null;
  businessOwnerId: string | null;
  riskOwnerId: string | null;
  technicalOwnerId: string | null;
  controlOwnerId: string | null;
  assessment: { assessorId: string | null } | null;
}

export const EXCEPTION_ACCESS_SELECT = {
  ...SCOPE_SELECT,
  organizationId: true,
  classification: true,
  requesterId: true,
  exceptionOwnerId: true,
  businessOwnerId: true,
  riskOwnerId: true,
  technicalOwnerId: true,
  controlOwnerId: true,
  assessment: { select: { assessorId: true } },
} as const;

/** Named parties: the requester, the five named owners and the assessor. */
export function isExceptionParty(ctx: RequestContext, x: ExceptionAccessFields): boolean {
  return (
    x.requesterId === ctx.userId ||
    x.exceptionOwnerId === ctx.userId ||
    x.businessOwnerId === ctx.userId ||
    x.riskOwnerId === ctx.userId ||
    x.technicalOwnerId === ctx.userId ||
    x.controlOwnerId === ctx.userId ||
    x.assessment?.assessorId === ctx.userId
  );
}

export function canViewException(ctx: RequestContext, x: ExceptionAccessFields): boolean {
  if (x.organizationId !== ctx.organizationId) return false;
  if (!can(ctx, "exception.view")) return false;
  if (isExceptionParty(ctx, x)) return true;
  const cleared = visibleClassifications(ctx.roles).map(classificationRank);
  return cleared.includes(classificationRank(x.classification)) && recordInScope(ctx.scope, x);
}

export function canOnException(ctx: RequestContext, permission: Permission, x: ExceptionAccessFields): boolean {
  if (!canViewException(ctx, x)) return false;
  const scope = grantScope(ctx.roles, permission);
  if (scope === null) return false;
  return scope === "any" || isExceptionParty(ctx, x);
}

/** Record-level gate. An exception the caller cannot see is reported as not found. */
export function requireOnException(ctx: RequestContext, permission: Permission, x: ExceptionAccessFields | null): void {
  if (!x || !canViewException(ctx, x)) throw notFound("Exception");
  if (!canOnException(ctx, permission, x)) throw forbidden();
}

/** Prisma filter equivalent of canViewException. */
export function exceptionVisibilityWhere(ctx: RequestContext): Prisma.ExceptionWhereInput {
  if (!can(ctx, "exception.view")) return { id: "__none__" };
  const cleared: Prisma.ExceptionWhereInput = { classification: { in: visibleClassifications(ctx.roles) } };
  return {
    organizationId: ctx.organizationId,
    OR: [
      ctx.scope ? { AND: [cleared, scopeWhere(ctx.scope)] } : cleared,
      { requesterId: ctx.userId },
      { exceptionOwnerId: ctx.userId },
      { businessOwnerId: ctx.userId },
      { riskOwnerId: ctx.userId },
      { technicalOwnerId: ctx.userId },
      { controlOwnerId: ctx.userId },
      { assessment: { assessorId: ctx.userId } },
    ],
  };
}

export interface ExceptionStepSubject {
  kind: ExceptionApprovalStepKind;
  status: ExceptionStepStatus;
  eligibleRoles: readonly RoleKey[];
  namedApproverId: string | null;
  requesterId: string;
  submittedById: string | null;
  assessorId: string | null;
  /** People who have already decided another step of the same version. */
  otherDeciderIds: readonly string[];
}

/**
 * Why the caller may not decide this exception approval step, or null when they may.
 * Segregation of duties: the requester, submitter and assessor never decide, and one person
 * decides at most one step per version, so concurrence and acceptance come from different people.
 * The database enforces the same rules.
 */
export function exceptionApprovalBlocker(ctx: RequestContext, step: ExceptionStepSubject): string | null {
  if (step.status !== "PENDING") return "This step is not awaiting a decision.";
  const permission: Permission =
    step.kind === "SECURITY_CONCURRENCE" || step.kind === "RETROSPECTIVE_REVIEW" ? "exception.securityReview" : "exception.accept";
  if (!can(ctx, permission)) return "Your role does not include authority for this step.";
  if (step.namedApproverId) {
    if (step.namedApproverId !== ctx.userId) return "This step must be decided by the named accountable risk owner.";
  } else if (!step.eligibleRoles.some((r) => ctx.roles.includes(r))) {
    return `This step requires: ${step.eligibleRoles.join(" or ").replaceAll("_", " ")}.`;
  }
  if (step.requesterId === ctx.userId) return "Segregation of duties: you requested this exception.";
  if (step.submittedById === ctx.userId) return "Segregation of duties: you submitted this exception.";
  if (step.assessorId === ctx.userId) return "Segregation of duties: you assessed this exception.";
  if (step.otherDeciderIds.includes(ctx.userId)) return "Segregation of duties: you have already decided another step of this version.";
  return null;
}

// ───────────────────────────── Evidence documents ─────────────────────────────

/** The fields of an evidence document that visibility depends on: the classification of its latest version. Module-neutral. */
export interface EvidenceAccessFields {
  classification: Classification;
  createdById: string;
}

/**
 * A document is listed and downloadable only to someone who can view the record it is attached to
 * (checked by the module that owns the record) and either holds clearance for the document's
 * classification or added the document. Being a named party of the record does not lift a
 * document's classification.
 */
export function canViewEvidence(ctx: RequestContext, doc: EvidenceAccessFields): boolean {
  if (doc.createdById === ctx.userId) return true;
  return visibleClassifications(ctx.roles).includes(doc.classification);
}

/**
 * Prisma filter equivalent of canViewEvidence. Classification belongs to each version and never
 * falls from one version to the next, so a document is within clearance when none of its
 * versions is above it.
 */
export function evidenceVisibilityWhere(ctx: RequestContext): Prisma.EvidenceWhereInput {
  return { OR: [{ versions: { none: { classification: { notIn: visibleClassifications(ctx.roles) } } } }, { createdById: ctx.userId }] };
}
