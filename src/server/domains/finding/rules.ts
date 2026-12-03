import type { FindingStatus, RemediationStatus } from "@/generated/prisma/enums";
import { UNFINISHED_REMEDIATION } from "@/server/domains/remediation/rules";

/**
 * Finding lifecycle rules (G11). Pure, so they are unit tested.
 *
 * - A finding starts Open. Adding its first remediation action moves it to In Remediation.
 * - It is closed by a person, with a reason, once every remediation action is validated or
 *   cancelled and, for a control deficiency that requires a retest, once a later reviewed test has
 *   found the control effective (G12). Closing never closes, accepts or changes a linked risk.
 * - A closed finding can be reopened with a reason; it returns to In Remediation when it still has
 *   unfinished actions, otherwise to Open.
 */

export const FINDING_TRANSITIONS: Readonly<Record<FindingStatus, readonly FindingStatus[]>> = {
  PROPOSED: ["OPEN", "DISMISSED"],
  OPEN: ["IN_REMEDIATION", "CLOSED"],
  IN_REMEDIATION: ["OPEN", "CLOSED"],
  CLOSED: ["OPEN", "IN_REMEDIATION"],
  DISMISSED: [],
};

export function findingTransitionAllowed(from: FindingStatus, to: FindingStatus): boolean {
  return FINDING_TRANSITIONS[from].includes(to);
}

/** The status after a remediation action is added, or a reason the action cannot be added. */
export function statusAfterActionAdded(current: FindingStatus): { status: FindingStatus } | { blocker: string } {
  if (current === "CLOSED" || current === "DISMISSED") return { blocker: "The finding is closed; reopen it before adding remediation actions." };
  if (current === "PROPOSED") return { blocker: "Accept the proposed finding before adding remediation actions." };
  return { status: "IN_REMEDIATION" };
}

/** Why the finding cannot be closed now, or null. */
export function findingCloseBlocker(current: FindingStatus, actionStatuses: readonly RemediationStatus[], retestPending = false): string | null {
  if (current === "PROPOSED") return "Accept or dismiss the proposed finding before closing it manually.";
  if (current === "DISMISSED") return "The finding is dismissed.";
  if (current === "CLOSED") return "The finding is already closed.";
  if (retestPending) return "This control deficiency requires a retest. It can be closed once a later reviewed test finds the control effective.";
  const unfinished = actionStatuses.filter((s) => UNFINISHED_REMEDIATION.includes(s)).length;
  if (unfinished > 0) {
    return `${unfinished} remediation action${unfinished === 1 ? " is" : "s are"} not yet validated or cancelled. Finish or cancel ${unfinished === 1 ? "it" : "them"} before closing the finding.`;
  }
  return null;
}

/** The status a reopened finding returns to. */
export function statusOnReopen(actionStatuses: readonly RemediationStatus[]): FindingStatus {
  return actionStatuses.some((s) => UNFINISHED_REMEDIATION.includes(s)) ? "IN_REMEDIATION" : "OPEN";
}

/** Why a target date is refused, or null. */
export function targetDateBlocker(targetDate: Date | null, identifiedOn: Date): string | null {
  return targetDate && targetDate < identifiedOn ? "The target date cannot be before the date the finding was identified." : null;
}

/** Why the identification date is refused, or null. */
export function identifiedOnBlocker(identifiedOn: Date, today: Date): string | null {
  return identifiedOn > today ? "The date identified cannot be in the future." : null;
}

const clip = (value: string | null | undefined, max: number) => (value ? value.slice(0, max) : "");

/**
 * The risk form, prefilled from a finding, for a person to review and complete. The threat or
 * condition and the risk event are left for that person to write: a finding describes what was
 * found, not the risk scenario. The risk starts as a Draft and unassessed.
 */
export function riskPrefillFromFinding(f: {
  findingNumber: string;
  title: string;
  description: string;
  sourceLabel: string;
  rootCause: string | null;
  businessImpact: string | null;
  classification: string;
  identifiedOn: Date;
  businessUnitId: string | null;
  legalEntityId: string | null;
  regionId: string | null;
  affectedAssets: readonly string[];
}) {
  return {
    title: clip(f.title, 200),
    executiveSummary: "",
    description: clip(f.description, 8000),
    threatOrCondition: "",
    riskEvent: "",
    affectedAssetOrProcess: clip(f.affectedAssets.join(", "), 500),
    businessConsequence: clip(f.businessImpact, 500),
    categoryId: "",
    riskSource: clip(`Finding ${f.findingNumber} (${f.sourceLabel})`, 300),
    threatSource: "",
    vulnerability: "",
    rootCause: clip(f.rootCause, 2000),
    dateIdentified: f.identifiedOn.toISOString().slice(0, 10),
    classification: f.classification,
    legalEntityId: f.legalEntityId ?? "",
    regionId: f.regionId ?? "",
    businessUnitId: f.businessUnitId ?? "",
    ownerId: "",
    executiveSponsorId: "",
    securityRiskManagerId: "",
  };
}

/**
 * The risk form, prefilled from an exception (plan section 5.5, the E2 remainder). The deviation
 * and the impact if denied describe the condition; the risk scenario is left for the person.
 */
export function riskPrefillFromException(x: {
  exceptionNumber: string;
  title: string;
  description: string | null;
  actualState: string | null;
  deviationReason: string | null;
  impactIfDenied: string | null;
  classification: string;
  businessUnitId: string | null;
  legalEntityId: string | null;
  regionId: string | null;
  today: Date;
}) {
  return {
    title: clip(x.title, 200),
    executiveSummary: "",
    description: clip(x.description, 8000),
    threatOrCondition: clip(x.actualState, 500),
    riskEvent: "",
    affectedAssetOrProcess: "",
    businessConsequence: clip(x.impactIfDenied, 500),
    categoryId: "",
    riskSource: clip(`Exception ${x.exceptionNumber}`, 300),
    threatSource: "",
    vulnerability: clip(x.deviationReason, 2000),
    rootCause: "",
    dateIdentified: x.today.toISOString().slice(0, 10),
    classification: x.classification,
    legalEntityId: x.legalEntityId ?? "",
    regionId: x.regionId ?? "",
    businessUnitId: x.businessUnitId ?? "",
    ownerId: "",
    executiveSponsorId: "",
    securityRiskManagerId: "",
  };
}
