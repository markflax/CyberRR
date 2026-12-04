import type { FindingSeverity, MonitoringSignalType, ThreatVerificationStatus } from "@/generated/prisma/enums";

export interface SignalReviewInput {
  signalType: MonitoringSignalType;
  severity: FindingSeverity;
  verificationStatus: ThreatVerificationStatus;
}

/** Whether a verified monitoring signal should open a review finding (G25). */
export function signalRequiresReviewTask(input: SignalReviewInput): boolean {
  if (input.verificationStatus !== "VERIFIED") return false;
  if (input.signalType === "BREACH_REPORT" || input.signalType === "RANSOMWARE_INCIDENT") return true;
  if (input.signalType === "KEV_EXPOSURE" && (input.severity === "HIGH" || input.severity === "CRITICAL")) return true;
  if (input.signalType === "RATING_DETERIORATION" && (input.severity === "HIGH" || input.severity === "CRITICAL")) return true;
  if (input.signalType === "SUBPROCESSOR_CHANGE") return true;
  if (input.severity === "CRITICAL") return true;
  return false;
}

export function reviewRuleKeyForSignal(signalId: string): string {
  return `monitoring.signal.${signalId}`;
}

export function reviewRuleKeyForConcentration(providerKey: string): string {
  return `concentration.${providerKey}`;
}

export function reviewRuleKeyForDateThreshold(kind: string, subjectId: string): string {
  return `monitoring.date.${kind}.${subjectId}`;
}