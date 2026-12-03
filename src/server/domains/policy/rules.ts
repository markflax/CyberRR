import type { Classification, PolicyDocumentType, PolicyVersionStatus, RoleKey } from "@/generated/prisma/enums";
import type { FieldIssue } from "@/server/errors";
import { missingRequiredFields, type Facts, type WorkflowDefinition } from "@/server/platform/workflow/definition";
import { POLICY_APPROVER_ROLES, type POLICY_SUBMIT_FIELDS } from "./workflow";

/**
 * Pure Policy Library rules: what approval binds to, the facts routing sees, what submission
 * requires, and when a version's evidence is closed. The submission rules shown on the page and
 * enforced by the service are this one function.
 */

export const POLICY_EVIDENCE_ROLES = ["SUPPORTING_DOCUMENT", "CONSULTATION_RECORD", "APPROVAL_RECORD", "OTHER_SUPPORTING"] as const;
export const MAX_EVIDENCE_PER_POLICY_VERSION = 50;

/** Evidence can be attached to a version until it is approved; from then on it is part of what was approved. */
export const POLICY_EVIDENCE_OPEN_STATUSES: readonly PolicyVersionStatus[] = ["DRAFT", "IN_REVIEW"];
export const POLICY_EVIDENCE_FROZEN_STATUSES: readonly PolicyVersionStatus[] = ["APPROVED", "PUBLISHED", "SUPERSEDED"];
export const POLICY_FROZEN_MESSAGE = "This version has been approved, so its evidence can no longer be changed. Start a new version to change it.";

export function policyEvidenceFrozen(status: PolicyVersionStatus): boolean {
  return !POLICY_EVIDENCE_OPEN_STATUSES.includes(status);
}

/** Versions whose content can be edited: drafts, and versions in review (editing one ends its approval run). */
export function contentEditable(status: PolicyVersionStatus): boolean {
  return status === "DRAFT" || status === "IN_REVIEW";
}

export interface PolicyContentSource {
  document: { policyNumber: string; title: string; documentType: PolicyDocumentType; classification: Classification; ownerId: string };
  version: {
    versionNumber: number;
    body: string | null;
    changeSummary: string | null;
    effectiveDate: Date | null;
    reviewDate: Date | null;
    approvalAuthority: RoleKey | null;
    audience: string | null;
    businessUnitIds: readonly string[];
    regionIds: readonly string[];
  };
}

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/**
 * The material content of a policy version: everything an approver approves. Its canonical JSON
 * hash is what a decision binds to, so any change to it is a new record version.
 */
export function policyMaterialContent(src: PolicyContentSource): Record<string, unknown> {
  return {
    document: {
      policyNumber: src.document.policyNumber,
      title: src.document.title,
      documentType: src.document.documentType,
      classification: src.document.classification,
      ownerId: src.document.ownerId,
    },
    version: {
      versionNumber: src.version.versionNumber,
      body: src.version.body,
      changeSummary: src.version.changeSummary,
      effectiveDate: day(src.version.effectiveDate),
      reviewDate: day(src.version.reviewDate),
      approvalAuthority: src.version.approvalAuthority,
      audience: src.version.audience,
      businessUnitIds: [...src.version.businessUnitIds].sort(),
      regionIds: [...src.version.regionIds].sort(),
    },
  };
}

/** What routing may test about a policy version. */
export function policyFacts(src: PolicyContentSource): Facts {
  return {
    documentType: src.document.documentType,
    classification: src.document.classification,
    approvalAuthority: src.version.approvalAuthority,
    firstVersion: src.version.versionNumber === 1,
  };
}

type SubmitField = (typeof POLICY_SUBMIT_FIELDS)[number];

const FIELD_LABEL: Record<SubmitField, string> = {
  body: "The policy text",
  changeSummary: "A summary of what changed",
  effectiveDate: "An effective date",
  reviewDate: "A review date",
  approvalAuthority: "An approval authority",
  audience: "The audience",
  businessUnits: "At least one business unit",
  regions: "At least one region",
};

const has = (s: string | null) => s !== null && s.trim().length > 0;

/**
 * Why a version cannot be submitted, as field issues; empty when it can. Required fields come from
 * the active workflow definition; the date order, a change summary on later versions and a valid
 * approval authority are rules of the library itself.
 */
export function submissionProblems(definition: WorkflowDefinition, src: PolicyContentSource, today: Date): FieldIssue[] {
  const v = src.version;
  const present: Record<SubmitField, boolean> = {
    body: has(v.body),
    changeSummary: has(v.changeSummary),
    effectiveDate: v.effectiveDate !== null,
    reviewDate: v.reviewDate !== null,
    approvalAuthority: v.approvalAuthority !== null,
    audience: has(v.audience),
    businessUnits: v.businessUnitIds.length > 0,
    regions: v.regionIds.length > 0,
  };
  const issues: FieldIssue[] = missingRequiredFields(definition, "SUBMIT", present).map((f) => ({
    path: f,
    message: `${FIELD_LABEL[f as SubmitField] ?? f} is required before submitting.`,
  }));
  if (v.versionNumber > 1 && !present.changeSummary && !issues.some((i) => i.path === "changeSummary")) {
    issues.push({ path: "changeSummary", message: "Describe what changed from the previous version." });
  }
  if (v.effectiveDate && v.effectiveDate < today) {
    issues.push({ path: "effectiveDate", message: "The effective date cannot be in the past." });
  }
  if (v.effectiveDate && v.reviewDate && v.reviewDate <= v.effectiveDate) {
    issues.push({ path: "reviewDate", message: "The review date must be after the effective date." });
  } else if (v.reviewDate && v.reviewDate <= today) {
    issues.push({ path: "reviewDate", message: "The review date must be in the future." });
  }
  if (v.approvalAuthority && !(POLICY_APPROVER_ROLES as readonly string[]).includes(v.approvalAuthority)) {
    issues.push({ path: "approvalAuthority", message: "Choose a role that may approve policies." });
  }
  return issues;
}

/** A published version whose review date has passed. A missing review date is not overdue; it is unknown. */
export function reviewOverdue(reviewDate: Date | null, today: Date): boolean {
  return reviewDate !== null && reviewDate < today;
}

/** Furthest due date an acknowledgement campaign may set, in days from today. */
export const CAMPAIGN_MAX_DAYS = 365;

/** Why a campaign due date is refused, or null. It is after today and within a year. */
export function campaignDueProblem(dueOn: Date, today: Date): string | null {
  const days = Math.round((dueOn.getTime() - today.getTime()) / 86_400_000);
  if (days < 1) return "The due date must be after today.";
  if (days > CAMPAIGN_MAX_DAYS) return `The due date must be within ${CAMPAIGN_MAX_DAYS} days.`;
  return null;
}

/** Whether a person with these roles is in a campaign's audience. No audience roles means everyone. */
export function inAudience(roles: readonly string[], audienceRoles: readonly string[]): boolean {
  return audienceRoles.length === 0 || roles.some((r) => audienceRoles.includes(r));
}

/** Days before the next review date that the owner is reminded and My Work lists the document. */
export const POLICY_REVIEW_SOON_DAYS = 30;
