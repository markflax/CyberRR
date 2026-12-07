/** Versioned G33 rule set. Bump when rule logic or thresholds change materially. */
export const ALERT_RULE_SET_VERSION = "g33-alerts-v1";

export const ALERT_METHODOLOGY = "rule-based" as const;

export const ALERT_SIGNAL_LABELS = {
  INCREASING_RESIDUAL: "Increasing residual risk",
  DETERIORATING_EFFECTIVENESS: "Deteriorating control effectiveness",
  REPEATED_FAILURES: "Repeated control failures",
  EXPIRING_EXCEPTIONS: "Expiring risk exceptions",
  OVERDUE_REMEDIATION: "Overdue remediation",
  VENDOR_DETERIORATION: "Vendor security deterioration",
  KEV_EXPOSURE: "KEV exposure",
  CONCENTRATION: "Concentration risk",
  EVIDENCE_GAPS: "Evidence gaps",
  REPEATED_FINDINGS: "Repeated findings",
  UPCOMING_OBLIGATIONS: "Upcoming regulatory obligations",
} as const satisfies Record<string, string>;

/** Minimum reviewed failing tests on one control inside the lookback window. */
export const REPEATED_FAILURES_MIN = 2;
export const REPEATED_FAILURES_LOOKBACK_DAYS = 365;

/** Minimum open findings sharing a control or vendor. */
export const REPEATED_FINDINGS_MIN = 2;