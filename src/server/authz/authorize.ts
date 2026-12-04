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
import { businessUnitScopeWhere, recordInScope, scopeWhere, SCOPE_SELECT, type ScopeDimensions, type UserScope } from "./scope";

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
  /**
   * Set when a scheduled job reads one person's work under that person's access rules (ADR-027).
   * Such a context never changes anything: every audited change refuses it.
   */
  readOnly?: true;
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

// ───────────────────────────── Inventory: assets and business processes ─────────────────────────────

/** The fields of an asset that authorization decisions depend on. */
export interface AssetAccessFields extends ScopeDimensions {
  organizationId: string;
  classification: Classification;
  businessOwnerId: string | null;
  technicalOwnerId: string | null;
  createdById: string;
}

export const ASSET_ACCESS_SELECT = {
  ...SCOPE_SELECT,
  organizationId: true,
  classification: true,
  businessOwnerId: true,
  technicalOwnerId: true,
  createdById: true,
} as const;

/** The fields of a business process that authorization decisions depend on. */
export interface ProcessAccessFields extends ScopeDimensions {
  organizationId: string;
  classification: Classification;
  ownerId: string | null;
  createdById: string;
}

export const PROCESS_ACCESS_SELECT = {
  ...SCOPE_SELECT,
  organizationId: true,
  classification: true,
  ownerId: true,
  createdById: true,
} as const;

export function isAssetParty(ctx: RequestContext, a: AssetAccessFields): boolean {
  return a.businessOwnerId === ctx.userId || a.technicalOwnerId === ctx.userId || a.createdById === ctx.userId;
}

export function isProcessParty(ctx: RequestContext, p: ProcessAccessFields): boolean {
  return p.ownerId === ctx.userId || p.createdById === ctx.userId;
}

function inventoryVisible(ctx: RequestContext, record: ScopeDimensions & { organizationId: string; classification: Classification }, party: boolean): boolean {
  if (record.organizationId !== ctx.organizationId) return false;
  if (!can(ctx, "inventory.view")) return false;
  if (party) return true;
  return visibleClassifications(ctx.roles).includes(record.classification) && recordInScope(ctx.scope, record);
}

function inventoryAllowed(ctx: RequestContext, permission: Permission, party: boolean): boolean {
  const scope = grantScope(ctx.roles, permission);
  return scope === "any" || (scope === "party" && party);
}

/** Same rule as risks: organization, inventory.view, then named party or clearance and scope. */
export function canViewAsset(ctx: RequestContext, a: AssetAccessFields): boolean {
  return inventoryVisible(ctx, a, isAssetParty(ctx, a));
}

export function canOnAsset(ctx: RequestContext, permission: Permission, a: AssetAccessFields): boolean {
  return canViewAsset(ctx, a) && inventoryAllowed(ctx, permission, isAssetParty(ctx, a));
}

/** An asset the caller cannot see is reported as not found. */
export function requireOnAsset<T extends AssetAccessFields>(ctx: RequestContext, permission: Permission, a: T | null): asserts a is T {
  if (!a || !canViewAsset(ctx, a)) throw notFound("Asset");
  if (!canOnAsset(ctx, permission, a)) throw forbidden();
}

/** Prisma filter equivalent of canViewAsset. */
export function assetVisibilityWhere(ctx: RequestContext): Prisma.AssetWhereInput {
  if (!can(ctx, "inventory.view")) return { id: "__none__" };
  const cleared: Prisma.AssetWhereInput = { classification: { in: visibleClassifications(ctx.roles) } };
  return {
    organizationId: ctx.organizationId,
    OR: [
      ctx.scope ? { AND: [cleared, scopeWhere(ctx.scope)] } : cleared,
      { businessOwnerId: ctx.userId },
      { technicalOwnerId: ctx.userId },
      { createdById: ctx.userId },
    ],
  };
}

export function canViewProcess(ctx: RequestContext, p: ProcessAccessFields): boolean {
  return inventoryVisible(ctx, p, isProcessParty(ctx, p));
}

export function canOnProcess(ctx: RequestContext, permission: Permission, p: ProcessAccessFields): boolean {
  return canViewProcess(ctx, p) && inventoryAllowed(ctx, permission, isProcessParty(ctx, p));
}

export function requireOnProcess<T extends ProcessAccessFields>(ctx: RequestContext, permission: Permission, p: T | null): asserts p is T {
  if (!p || !canViewProcess(ctx, p)) throw notFound("Business process");
  if (!canOnProcess(ctx, permission, p)) throw forbidden();
}

/** Prisma filter equivalent of canViewProcess. */
export function processVisibilityWhere(ctx: RequestContext): Prisma.BusinessProcessWhereInput {
  if (!can(ctx, "inventory.view")) return { id: "__none__" };
  const cleared: Prisma.BusinessProcessWhereInput = { classification: { in: visibleClassifications(ctx.roles) } };
  return {
    organizationId: ctx.organizationId,
    OR: [ctx.scope ? { AND: [cleared, scopeWhere(ctx.scope)] } : cleared, { ownerId: ctx.userId }, { createdById: ctx.userId }],
  };
}

// ───────────────────────────── Vendors ─────────────────────────────

export interface VendorAccessFields {
  organizationId: string;
  classification: Classification;
  businessOwnerId: string | null;
  relationshipManagerId: string | null;
  procurementOwnerId: string | null;
  securityOwnerId: string | null;
  legalOwnerId: string | null;
  createdById: string;
  businessUnits: {
    businessUnitId: string;
    businessUnit: { id: string; legalEntityId: string | null; regionId: string | null };
  }[];
}

export const VENDOR_ACCESS_SELECT = {
  organizationId: true,
  classification: true,
  businessOwnerId: true,
  relationshipManagerId: true,
  procurementOwnerId: true,
  securityOwnerId: true,
  legalOwnerId: true,
  createdById: true,
  businessUnits: { select: { businessUnitId: true, businessUnit: { select: { id: true, legalEntityId: true, regionId: true } } } },
} as const;

export function isVendorParty(ctx: RequestContext, v: VendorAccessFields): boolean {
  return (
    v.businessOwnerId === ctx.userId ||
    v.relationshipManagerId === ctx.userId ||
    v.procurementOwnerId === ctx.userId ||
    v.securityOwnerId === ctx.userId ||
    v.legalOwnerId === ctx.userId ||
    v.createdById === ctx.userId
  );
}

function vendorInScope(ctx: RequestContext, v: VendorAccessFields): boolean {
  if (!ctx.scope) return true;
  if (v.businessUnits.length === 0) return false;
  return v.businessUnits.some((bu) =>
    recordInScope(ctx.scope, {
      businessUnitId: bu.businessUnitId,
      legalEntityId: bu.businessUnit.legalEntityId,
      regionId: bu.businessUnit.regionId,
    }),
  );
}

function vendorVisible(ctx: RequestContext, v: VendorAccessFields): boolean {
  if (v.organizationId !== ctx.organizationId) return false;
  if (!can(ctx, "vendor.view")) return false;
  if (isVendorParty(ctx, v)) return true;
  return visibleClassifications(ctx.roles).includes(v.classification) && vendorInScope(ctx, v);
}

function vendorAllowed(ctx: RequestContext, permission: Permission, party: boolean): boolean {
  const scope = grantScope(ctx.roles, permission);
  return scope === "any" || (scope === "party" && party);
}

export function canViewVendor(ctx: RequestContext, v: VendorAccessFields): boolean {
  return vendorVisible(ctx, v);
}

export function canOnVendor(ctx: RequestContext, permission: Permission, v: VendorAccessFields): boolean {
  return canViewVendor(ctx, v) && vendorAllowed(ctx, permission, isVendorParty(ctx, v));
}

export function requireOnVendor<T extends VendorAccessFields>(ctx: RequestContext, permission: Permission, v: T | null): asserts v is T {
  if (!v || !canViewVendor(ctx, v)) throw notFound("Vendor");
  if (!canOnVendor(ctx, permission, v)) throw forbidden();
}

export function vendorVisibilityWhere(ctx: RequestContext): Prisma.VendorWhereInput {
  if (!can(ctx, "vendor.view")) return { id: "__none__" };
  const cleared: Prisma.VendorWhereInput = { classification: { in: visibleClassifications(ctx.roles) } };
  const scoped: Prisma.VendorWhereInput = ctx.scope
    ? {
        AND: [
          cleared,
          {
            businessUnits: {
              some: {
                businessUnit: businessUnitScopeWhere(ctx.scope),
              },
            },
          },
        ],
      }
    : cleared;
  return {
    organizationId: ctx.organizationId,
    OR: [
      scoped,
      { businessOwnerId: ctx.userId },
      { relationshipManagerId: ctx.userId },
      { procurementOwnerId: ctx.userId },
      { securityOwnerId: ctx.userId },
      { legalOwnerId: ctx.userId },
      { createdById: ctx.userId },
    ],
  };
}

// ───────────────────────────── Evidence documents ─────────────────────────────

/** The fields of an evidence document that visibility depends on: the classification of its latest version. Module-neutral. */
export interface EvidenceAccessFields {
  classification: Classification;
  createdById: string;
  ownerId?: string | null;
}

/** The uploader and the named owner of a document are its parties. */
export function isEvidenceParty(ctx: RequestContext, doc: { createdById: string; ownerId?: string | null }): boolean {
  return doc.createdById === ctx.userId || (doc.ownerId != null && doc.ownerId === ctx.userId);
}

/**
 * A document is listed and downloadable on a record's page only to someone who can view that
 * record (checked by the module that owns the record) and either holds clearance for the
 * document's classification or is a party of the document (uploaded it or is its owner). Being a
 * named party of the record does not lift a document's classification.
 */
export function canViewEvidence(ctx: RequestContext, doc: EvidenceAccessFields): boolean {
  if (isEvidenceParty(ctx, doc)) return true;
  return visibleClassifications(ctx.roles).includes(doc.classification);
}

/**
 * Prisma filter equivalent of canViewEvidence. Classification belongs to each version and never
 * falls from one version to the next, so a document is within clearance when none of its
 * versions is above it.
 */
export function evidenceVisibilityWhere(ctx: RequestContext): Prisma.EvidenceWhereInput {
  return {
    OR: [{ versions: { none: { classification: { notIn: visibleClassifications(ctx.roles) } } } }, { createdById: ctx.userId }, evidenceOwnedBy(ctx.userId)],
  };
}

/**
 * The owner clause, written so it is false rather than unknown when there is no owner: callers
 * negate visibility to count hidden documents, and NOT over an unknown would drop the row.
 */
export function evidenceOwnedBy(userId: string): Prisma.EvidenceWhereInput {
  return { AND: [{ ownerId: { not: null } }, { ownerId: userId }] };
}

/**
 * The evidence library (plan section 5.4): a document is listed to a holder of `evidence.view` who
 * is one of its parties, or who is cleared for it and can see at least one record it is linked to.
 * The record check is the scope check: a document reaches the library caller only through a record
 * their business unit, legal entity and region limits allow.
 */
export function canViewLibraryEvidence(ctx: RequestContext, doc: EvidenceAccessFields, linkedRecordVisible: boolean): boolean {
  if (!can(ctx, "evidence.view")) return false;
  if (isEvidenceParty(ctx, doc)) return true;
  return visibleClassifications(ctx.roles).includes(doc.classification) && linkedRecordVisible;
}

/** `evidence.manage` on one document: "any" for any document the caller sees, "party" for documents they uploaded or own. */
export function canManageEvidence(ctx: RequestContext, doc: { createdById: string; ownerId?: string | null }): boolean {
  const scope = grantScope(ctx.roles, "evidence.manage");
  if (scope === null) return false;
  return scope === "any" || isEvidenceParty(ctx, doc);
}

/** Whether a set of roles is cleared for a classification without being a party, for checks on another user (an evidence owner). */
export function rolesCleared(roles: readonly RoleKey[], classification: Classification): boolean {
  return visibleClassifications(roles).includes(classification);
}

// ───────────────────────────── Policy documents ─────────────────────────────

/** The fields of a policy document that authorization decisions depend on. */
export interface PolicyAccessFields {
  organizationId: string;
  classification: Classification;
  ownerId: string;
  createdById: string;
}

export const POLICY_ACCESS_SELECT = { organizationId: true, classification: true, ownerId: true, createdById: true } as const;

/** The owner and the creator of a policy document are its parties. */
export function isPolicyParty(ctx: Pick<RequestContext, "userId">, p: PolicyAccessFields): boolean {
  return p.ownerId === ctx.userId || p.createdById === ctx.userId;
}

/**
 * Organization, `policy.view`, then named party or clearance. Policies are organization-wide
 * documents, like library controls, so business unit, legal entity and region limits do not narrow
 * them (ADR-026).
 */
export function canViewPolicy(ctx: Pick<RequestContext, "userId" | "organizationId" | "roles">, p: PolicyAccessFields): boolean {
  if (p.organizationId !== ctx.organizationId || grantScope(ctx.roles, "policy.view") === null) return false;
  return isPolicyParty(ctx, p) || visibleClassifications(ctx.roles).includes(p.classification);
}

export function canOnPolicy(ctx: RequestContext, permission: Permission, p: PolicyAccessFields): boolean {
  if (!canViewPolicy(ctx, p)) return false;
  const scope = grantScope(ctx.roles, permission);
  return scope === "any" || (scope === "party" && isPolicyParty(ctx, p));
}

/** A policy the caller cannot see is reported as not found. */
export function requireOnPolicy<T extends PolicyAccessFields>(ctx: RequestContext, permission: Permission, p: T | null): asserts p is T {
  if (!p || !canViewPolicy(ctx, p)) throw notFound("Policy");
  if (!canOnPolicy(ctx, permission, p)) throw forbidden();
}

/** Prisma filter equivalent of canViewPolicy. */
export function policyVisibilityWhere(ctx: RequestContext): Prisma.PolicyDocumentWhereInput {
  if (!can(ctx, "policy.view")) return { id: "__none__" };
  return {
    organizationId: ctx.organizationId,
    OR: [{ classification: { in: visibleClassifications(ctx.roles) } }, { ownerId: ctx.userId }, { createdById: ctx.userId }],
  };
}

// ───────────────────────────── Findings ─────────────────────────────

/** The fields of a finding that authorization decisions depend on. */
export interface FindingAccessFields extends ScopeDimensions {
  organizationId: string;
  classification: Classification;
  ownerId: string | null;
  createdById: string;
}

export const FINDING_ACCESS_SELECT = {
  ...SCOPE_SELECT,
  organizationId: true,
  classification: true,
  ownerId: true,
  createdById: true,
} as const;

/** The owner and the creator of a finding are its parties. */
export function isFindingParty(ctx: Pick<RequestContext, "userId">, f: Pick<FindingAccessFields, "ownerId" | "createdById">): boolean {
  return f.ownerId === ctx.userId || f.createdById === ctx.userId;
}

/** Same rule as risks: organization, `finding.view`, then named party or clearance and scope. */
export function canViewFinding(ctx: RequestContext, f: FindingAccessFields): boolean {
  if (f.organizationId !== ctx.organizationId) return false;
  if (!can(ctx, "finding.view")) return false;
  if (isFindingParty(ctx, f)) return true;
  return visibleClassifications(ctx.roles).includes(f.classification) && recordInScope(ctx.scope, f);
}

export function canOnFinding(ctx: RequestContext, permission: Permission, f: FindingAccessFields): boolean {
  if (!canViewFinding(ctx, f)) return false;
  const scope = grantScope(ctx.roles, permission);
  return scope === "any" || (scope === "party" && isFindingParty(ctx, f));
}

/** A finding the caller cannot see is reported as not found. */
export function requireOnFinding<T extends FindingAccessFields>(ctx: RequestContext, permission: Permission, f: T | null): asserts f is T {
  if (!f || !canViewFinding(ctx, f)) throw notFound("Finding");
  if (!canOnFinding(ctx, permission, f)) throw forbidden();
}

/** Prisma filter equivalent of canViewFinding. */
export function findingVisibilityWhere(ctx: RequestContext): Prisma.FindingWhereInput {
  if (!can(ctx, "finding.view")) return { id: "__none__" };
  const cleared: Prisma.FindingWhereInput = { classification: { in: visibleClassifications(ctx.roles) } };
  return {
    organizationId: ctx.organizationId,
    OR: [ctx.scope ? { AND: [cleared, scopeWhere(ctx.scope)] } : cleared, { ownerId: ctx.userId }, { createdById: ctx.userId }],
  };
}

// ───────────────────────────── Engagement assessments ─────────────────────────────

export interface EngagementAccessFields extends ScopeDimensions {
  organizationId: string;
  dataClassification: Classification | null;
  ownerId: string | null;
  businessOwnerId: string | null;
  technicalOwnerId: string | null;
  assessorId: string | null;
  createdById: string;
}

export const ENGAGEMENT_ACCESS_SELECT = {
  ...SCOPE_SELECT,
  organizationId: true,
  dataClassification: true,
  ownerId: true,
  businessOwnerId: true,
  technicalOwnerId: true,
  assessorId: true,
  createdById: true,
} as const;

export function isEngagementParty(ctx: Pick<RequestContext, "userId">, e: Pick<EngagementAccessFields, "ownerId" | "businessOwnerId" | "technicalOwnerId" | "assessorId" | "createdById">): boolean {
  return (
    e.ownerId === ctx.userId ||
    e.businessOwnerId === ctx.userId ||
    e.technicalOwnerId === ctx.userId ||
    e.assessorId === ctx.userId ||
    e.createdById === ctx.userId
  );
}

export function canViewEngagement(ctx: RequestContext, e: EngagementAccessFields): boolean {
  if (e.organizationId !== ctx.organizationId) return false;
  if (!can(ctx, "engagement.view")) return false;
  if (isEngagementParty(ctx, e)) return true;
  const classification = e.dataClassification ?? "INTERNAL";
  return visibleClassifications(ctx.roles).includes(classification) && recordInScope(ctx.scope, e);
}

export function canOnEngagement(ctx: RequestContext, permission: Permission, e: EngagementAccessFields): boolean {
  if (!canViewEngagement(ctx, e)) return false;
  const scope = grantScope(ctx.roles, permission);
  if (scope === null) return false;
  return scope === "any" || isEngagementParty(ctx, e);
}

export function requireOnEngagement<T extends EngagementAccessFields>(ctx: RequestContext, permission: Permission, e: T | null): asserts e is T {
  if (!e || !canViewEngagement(ctx, e)) throw notFound("Assessment");
  if (!canOnEngagement(ctx, permission, e)) throw forbidden();
}

export function engagementVisibilityWhere(ctx: RequestContext): Prisma.EngagementAssessmentWhereInput {
  if (!can(ctx, "engagement.view")) return { id: "__none__" };
  const cleared: Prisma.EngagementAssessmentWhereInput = {
    OR: [
      { dataClassification: null },
      { dataClassification: { in: visibleClassifications(ctx.roles) } },
    ],
  };
  return {
    organizationId: ctx.organizationId,
    OR: [
      ctx.scope ? { AND: [cleared, scopeWhere(ctx.scope)] } : cleared,
      { ownerId: ctx.userId },
      { businessOwnerId: ctx.userId },
      { technicalOwnerId: ctx.userId },
      { assessorId: ctx.userId },
      { createdById: ctx.userId },
      { assignments: { some: { assigneeId: ctx.userId } } },
    ],
  };
}

// ───────────────────────────── Quantitative analysis ─────────────────────────────

export interface QuantAccessFields {
  organizationId: string;
  classification: Classification;
  createdById: string;
  submittedById: string | null;
  risk: RiskAccessFields | null;
}

export const QUANT_ACCESS_SELECT = {
  organizationId: true,
  classification: true,
  createdById: true,
  submittedById: true,
  risk: { select: RISK_ACCESS_SELECT },
} as const;

export function canViewQuant(ctx: RequestContext, q: QuantAccessFields): boolean {
  if (q.organizationId !== ctx.organizationId) return false;
  if (!can(ctx, "quant.view")) return false;
  if (q.createdById === ctx.userId || q.submittedById === ctx.userId) return true;
  if (q.risk) return canViewRisk(ctx, q.risk);
  return visibleClassifications(ctx.roles).includes(q.classification);
}

export function canOnQuant(ctx: RequestContext, permission: Permission, q: QuantAccessFields): boolean {
  if (!canViewQuant(ctx, q)) return false;
  const scope = grantScope(ctx.roles, permission);
  if (scope === null) return false;
  if (scope === "any") return true;
  return q.createdById === ctx.userId;
}

export function requireOnQuant<T extends QuantAccessFields>(ctx: RequestContext, permission: Permission, q: T | null): asserts q is T {
  if (!q || !canViewQuant(ctx, q)) throw notFound("Quantitative analysis");
  if (!canOnQuant(ctx, permission, q)) throw forbidden();
}

export function quantVisibilityWhere(ctx: RequestContext): Prisma.QuantAnalysisWhereInput {
  if (!can(ctx, "quant.view")) return { id: "__none__" };
  const cleared: Prisma.QuantAnalysisWhereInput = { classification: { in: visibleClassifications(ctx.roles) } };
  return {
    organizationId: ctx.organizationId,
    OR: [
      { createdById: ctx.userId },
      { submittedById: ctx.userId },
      { risk: riskVisibilityWhere(ctx) },
      { riskId: null, ...cleared },
    ],
  };
}

// ───────────────────────────── Remediation actions ─────────────────────────────

/**
 * A remediation action is visible to a holder of `finding.view` who can see its parent finding or
 * exception, and always to its owner, who must be able to report progress on their own work.
 */
export function canViewRemediation(ctx: RequestContext, action: { organizationId: string; ownerId: string }, parentVisible: boolean): boolean {
  if (action.organizationId !== ctx.organizationId || !can(ctx, "finding.view")) return false;
  return parentVisible || action.ownerId === ctx.userId;
}

/** Prisma filter equivalent of canViewRemediation. */
export function remediationVisibilityWhere(ctx: RequestContext): Prisma.RemediationActionWhereInput {
  if (!can(ctx, "finding.view")) return { id: "__none__" };
  return {
    organizationId: ctx.organizationId,
    OR: [{ ownerId: ctx.userId }, { finding: findingVisibilityWhere(ctx) }, { exception: exceptionVisibilityWhere(ctx) }],
  };
}
