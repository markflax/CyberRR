import type {
  Classification,
  EffectivenessState,
  ExceptionControlStatus,
  ExceptionDocumentKind,
  ExceptionScopeKind,
  ImpactDimension,
  RiskRating,
} from "@/generated/prisma/enums";
import type { FieldIssue } from "@/server/errors";
import { addDays, daysBetween } from "./lifecycle";
import type { ExceptionPolicy } from "./policy";
import { requirementLabel } from "./taxonomy";

/**
 * Submission rules for an exception. Pure, so they are unit-tested and shown in the wizard using
 * exactly the logic the server enforces at submission. Each issue names the wizard step
 * (`step1` to `step6`) that resolves it.
 */

export interface ExceptionFacts {
  description: string | null;
  categoryRequirements: string[];
  categoryMaxDurationDays: number | null;
  businessPurpose: string | null;
  alternativesConsidered: string | null;
  impactIfDenied: string | null;

  policyReference: string | null;
  requirement: string | null;
  expectedState: string | null;
  actualState: string | null;
  deviationReason: string | null;
  obligations: string | null;
  exceptionOwnerId: string | null;
  riskOwnerId: string | null;
  /** The accountable risk owner holds a role that can accept exception risk. */
  riskOwnerCanAccept: boolean;
  scopeItems: { kind: ExceptionScopeKind; excluded: boolean }[];
  dataClassifications: Classification[];
  privacyImpact: boolean;
  soxRelevant: boolean;

  /** The submitter may change the risk assessment. */
  canAssess: boolean;
  threatScenario: string | null;
  inherentLikelihood: number | null;
  impactDimensions: ImpactDimension[];
  inherentRationale: string | null;
  inherentScore: number | null;
  residualLikelihood: number | null;
  residualImpact: number | null;
  residualScore: number | null;
  residualRating: RiskRating | null;
  residualRationale: string | null;
  overrideRationale: string | null;
  projectedLikelihood: number | null;
  projectedImpact: number | null;
  projectedScore: number | null;
  projectedRationale: string | null;
  targetLikelihood: number | null;
  targetImpact: number | null;
  targetScore: number | null;
  targetRationale: string | null;
  confidence: string | null;

  controls: {
    controlCode: string;
    status: ExceptionControlStatus;
    designEffectiveness: EffectivenessState;
    operatingEffectiveness: EffectivenessState;
    evidenceReference: string | null;
  }[];
  monitoringApproach: string | null;

  exitStrategy: string | null;
  remediationTargetDate: Date | null;
  requestedEffectiveDate: Date | null;
  requestedExpirationDate: Date | null;

  documentKinds: ExceptionDocumentKind[];
}

const POSITIVE: EffectivenessState[] = ["EFFECTIVE", "PARTIALLY_EFFECTIVE"];
const filled = (s: string | null, min = 1) => !!s && s.trim().length >= min;

/**
 * Current residual may be rated below inherent only on the strength of controls that are in place
 * and at least partially effective in both design and operation. Planned controls never count.
 */
export function hasRiskReducingControl(controls: ExceptionFacts["controls"]): boolean {
  return controls.some(
    (c) => c.status === "IN_PLACE" && POSITIVE.includes(c.designEffectiveness) && POSITIVE.includes(c.operatingEffectiveness),
  );
}

/** Longest authorization allowed for the residual rating, shortened by the category's limit. Null while unrated. */
export function maxDurationDays(policy: ExceptionPolicy, rating: RiskRating | null, categoryMax: number | null): number | null {
  if (!rating) return null;
  const byRating = policy.maxDurationDays[rating];
  return categoryMax == null ? byRating : Math.min(byRating, categoryMax);
}

/** Latest expiration date allowed for an authorization starting on `effective`. */
export function latestExpiry(effective: Date, maxDays: number): Date {
  return addDays(effective, maxDays);
}

export function submissionIssues(f: ExceptionFacts, policy: ExceptionPolicy, today: Date): FieldIssue[] {
  const issues: FieldIssue[] = [];
  const add = (step: number, message: string) => issues.push({ path: `step${step}`, message });
  const requires = (key: string) => f.categoryRequirements.includes(key);

  // 1. Identification and justification
  if (!filled(f.description, 20)) add(1, "Describe the exception (at least 20 characters).");
  if (!filled(f.businessPurpose, 20)) add(1, "State the business purpose (at least 20 characters).");
  if (!filled(f.alternativesConsidered)) add(1, "Describe the alternatives considered and why they were rejected.");
  if (!filled(f.impactIfDenied)) add(1, "Describe the business impact if the exception is denied.");

  // 2. Policy deviation, scope and ownership
  if (!filled(f.policyReference)) add(2, "Identify the policy or standard the exception deviates from.");
  if (!filled(f.requirement)) add(2, "State the requirement that is not met.");
  if (!filled(f.expectedState)) add(2, "Describe the expected compliant state.");
  if (!filled(f.actualState)) add(2, "Describe the actual noncompliant state.");
  if (!filled(f.deviationReason)) add(2, "Explain the reason for the deviation.");
  if (!f.exceptionOwnerId) add(2, "Name the exception owner.");
  if (!f.riskOwnerId) add(2, "Name the accountable risk owner, who accepts the risk on behalf of the business.");
  else if (!f.riskOwnerCanAccept) {
    add(2, "The accountable risk owner must hold the Business Risk Owner, Risk Approver or CISO role to accept risk.");
  }
  if (!f.scopeItems.some((s) => !s.excluded)) add(2, "Add at least one asset, application, service or other item in scope.");
  if ((requires("obligations") || f.soxRelevant) && !filled(f.obligations)) {
    add(2, f.soxRelevant ? "SOX-relevant exceptions must state the applicable obligations." : `This category requires ${requirementLabel("obligations")}.`);
  }
  if (requires("dataClassifications") && f.dataClassifications.length === 0) {
    add(2, `This category requires ${requirementLabel("dataClassifications")}.`);
  }
  for (const key of f.categoryRequirements.filter((k) => k.startsWith("scope:"))) {
    const kind = key.slice("scope:".length);
    if (!f.scopeItems.some((s) => !s.excluded && s.kind === kind)) add(2, `This category requires ${requirementLabel(key)}.`);
  }

  // 3. Risk assessment
  const who = f.canAssess ? "" : " A risk assessor or the cyber risk team completes this step.";
  if (!filled(f.threatScenario, 20)) add(3, `Describe the threat scenario (at least 20 characters).${who}`);
  if (f.inherentLikelihood == null) add(3, `Select an inherent likelihood.${who}`);
  if (f.impactDimensions.length === 0) add(3, `Rate at least one impact dimension.${who}`);
  if (f.privacyImpact && !f.impactDimensions.includes("PRIVACY")) add(3, "The exception has privacy implications: rate the privacy impact dimension.");
  if (!filled(f.inherentRationale)) add(3, "Document the rationale for the inherent assessment.");
  if (f.residualLikelihood == null || f.residualImpact == null) add(3, "Select the current residual likelihood and impact.");
  if (!filled(f.residualRationale)) add(3, "Document the rationale for the current residual assessment.");
  if (f.residualScore != null && f.inherentScore != null) {
    if (f.residualScore > f.inherentScore) add(3, "Current residual risk cannot exceed inherent risk.");
    if (f.residualScore < f.inherentScore && !hasRiskReducingControl(f.controls) && !filled(f.overrideRationale)) {
      add(
        3,
        "Current residual risk is rated below inherent risk, but no compensating control is in place and assessed as effective or partially effective in both design and operation. Provide an override rationale or revise the assessment.",
      );
    }
  }
  if (f.projectedLikelihood == null || f.projectedImpact == null) add(3, "Estimate the projected residual likelihood and impact once planned controls are in place.");
  if (!filled(f.projectedRationale)) add(3, "Document the basis for the projected residual estimate.");
  if (f.projectedScore != null && f.residualScore != null && f.projectedScore > f.residualScore) {
    add(3, "Projected residual risk cannot exceed current residual risk.");
  }
  if (f.targetLikelihood == null || f.targetImpact == null) add(3, "Estimate the target likelihood and impact after remediation.");
  if (!filled(f.targetRationale)) add(3, "Document the basis for the target estimate.");
  if (f.targetScore != null && f.residualScore != null && f.targetScore > f.residualScore) {
    add(3, "Target risk cannot exceed current residual risk.");
  }
  if (!f.confidence) add(3, "State your confidence in this assessment.");

  // 4. Compensating controls
  if (f.controls.length === 0) add(4, "Record at least one compensating control, planned or in place.");
  for (const c of f.controls) {
    const asserted = POSITIVE.includes(c.designEffectiveness) || POSITIVE.includes(c.operatingEffectiveness);
    if (asserted && !filled(c.evidenceReference)) {
      add(4, `Control ${c.controlCode} is asserted as effective or partially effective; identify the supporting evidence.`);
    }
    if (c.status === "PLANNED" && asserted) add(4, `Control ${c.controlCode} is planned, so its effectiveness cannot yet be asserted.`);
  }
  if (!filled(f.monitoringApproach)) add(4, "Describe how the compensating controls and the exception will be monitored.");

  // 5. Remediation, exit strategy and requested period
  if (!filled(f.exitStrategy, 20)) add(5, "Describe the exit strategy that will end the exception (at least 20 characters).");
  if (!f.requestedEffectiveDate) add(5, "Set the requested effective date.");
  else if (f.requestedEffectiveDate.getTime() < today.getTime()) add(5, "The requested effective date cannot be in the past.");
  if (!f.requestedExpirationDate) add(5, "Set the requested expiration date.");
  if (f.requestedEffectiveDate && f.requestedExpirationDate) {
    if (f.requestedExpirationDate.getTime() < f.requestedEffectiveDate.getTime()) {
      add(5, "The requested expiration date must be on or after the effective date.");
    } else {
      const max = maxDurationDays(policy, f.residualRating, f.categoryMaxDurationDays);
      const requested = daysBetween(f.requestedEffectiveDate, f.requestedExpirationDate);
      if (max != null && requested > max) {
        add(5, `The requested period is ${requested} days; the maximum for this exception is ${max} days.`);
      }
    }
  }
  if (!f.remediationTargetDate) add(5, "Set the remediation target date.");
  else if (f.requestedExpirationDate && f.remediationTargetDate.getTime() > f.requestedExpirationDate.getTime()) {
    add(5, "The remediation target date must fall on or before the requested expiration date.");
  }

  // 6. Supporting documentation
  for (const key of f.categoryRequirements.filter((k) => k.startsWith("doc:"))) {
    const kind = key.slice("doc:".length);
    if (!f.documentKinds.some((d) => d === kind)) add(6, `This category requires ${requirementLabel(key)}.`);
  }

  return issues;
}

/**
 * Deterministic JSON: object keys sorted at every level, so equal content always yields the same
 * text and therefore the same SHA-256. Dates are written as ISO strings.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  if (typeof value === "bigint") return JSON.stringify(value.toString());
  return JSON.stringify(value);
}
