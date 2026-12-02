import type { Classification, RoleKey } from "@/generated/prisma/enums";
import type { Prisma } from "@/generated/prisma/client";
import { forbidden, notFound } from "@/server/errors";
import {
  classificationRank,
  grantScope,
  requiredApproverRoles,
  visibleClassifications,
  type Permission,
} from "./permissions";

/** The authenticated caller. Built on the server from the session and the database, never from client input. */
export interface RequestContext {
  userId: string;
  organizationId: string;
  roles: readonly RoleKey[];
  name: string;
  email: string;
  correlationId: string;
}

/** The fields of a risk that authorization decisions depend on. */
export interface RiskAccessFields {
  organizationId: string;
  classification: Classification;
  ownerId: string | null;
  executiveSponsorId: string | null;
  securityRiskManagerId: string | null;
  assessorId: string | null;
  createdById: string;
}

export const RISK_ACCESS_SELECT = {
  organizationId: true,
  classification: true,
  ownerId: true,
  executiveSponsorId: true,
  securityRiskManagerId: true,
  assessorId: true,
  createdById: true,
} as const;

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
  return cleared.includes(classificationRank(risk.classification));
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
  return {
    organizationId: ctx.organizationId,
    OR: [
      { classification: { in: visibleClassifications(ctx.roles) } },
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
