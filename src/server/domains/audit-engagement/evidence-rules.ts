/** Roles for evidence linked to an audit request (provided-by-client tracker). */
export const AUDIT_REQUEST_EVIDENCE_ROLES = ["PROVIDED_BY_CLIENT", "SUPPORTING", "SUPPLEMENTAL"] as const;

export const MAX_EVIDENCE_PER_AUDIT_REQUEST = 100;

export const AUDIT_REQUEST_EVIDENCE_FROZEN_MESSAGE =
  "This request is waived, accepted by the auditor or the engagement is closed, so evidence can no longer be linked.";