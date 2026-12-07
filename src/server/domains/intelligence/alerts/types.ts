import type { AnalyticsAlertSignal, FindingSeverity } from "@/generated/prisma/enums";

export const ALERT_SOURCE_KINDS = [
  "RISK",
  "EXCEPTION",
  "CONTROL",
  "VENDOR",
  "FINDING",
  "REMEDIATION",
  "MONITORING_SIGNAL",
  "OBLIGATION",
  "EVIDENCE",
  "ENGAGEMENT_ASSESSMENT",
] as const;
export type AlertSourceKind = (typeof ALERT_SOURCE_KINDS)[number];

export interface AlertSourceRef {
  kind: AlertSourceKind;
  id: string;
  label: string;
}

export interface AlertCandidate {
  signalKey: AnalyticsAlertSignal;
  fingerprint: string;
  title: string;
  summary: string;
  severity: FindingSeverity;
  sources: AlertSourceRef[];
  citations: Record<string, unknown>;
}