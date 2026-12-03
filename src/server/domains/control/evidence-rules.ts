/**
 * Pure control-side rules for evidence: the roles a document can play on a library control, and
 * which of them a control needs before its evidence is shown as complete. The required set is a
 * project default (design and operation are assessed separately, so each has its own evidence),
 * not a requirement of any framework.
 */

export const CONTROL_EVIDENCE_ROLES = ["DESIGN_EVIDENCE", "OPERATING_EVIDENCE", "IMPLEMENTATION_EVIDENCE", "OTHER_SUPPORTING"] as const;
export type ControlEvidenceRole = (typeof CONTROL_EVIDENCE_ROLES)[number];

export const CONTROL_REQUIRED_ROLES: readonly ControlEvidenceRole[] = ["DESIGN_EVIDENCE", "OPERATING_EVIDENCE"];

export const MAX_EVIDENCE_PER_CONTROL = 200;

/** The roles a document can play on a control as assessed within one risk assessment. */
export const ASSESSMENT_CONTROL_EVIDENCE_ROLES = ["EFFECTIVENESS_EVIDENCE", "SUPPORTING"] as const;

export const MAX_EVIDENCE_PER_ASSESSMENT_CONTROL = 20;

export const ASSESSMENT_FROZEN_MESSAGE = "This assessment is no longer a draft, so the evidence it relies on can no longer be changed.";
