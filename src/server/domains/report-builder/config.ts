/** Scheduled report generation by the job runner is off unless explicitly enabled (G32, ADR-054). */
export function reportScheduleJobEnabled(): boolean {
  return process.env.REPORT_SCHEDULE_ENABLED?.toLowerCase() === "true";
}

/** Outbound report email stays off until M10 approval. Stub only; never called when false. */
export function reportEmailDeliveryEnabled(): boolean {
  return process.env.REPORT_EMAIL_ENABLED?.toLowerCase() === "true";
}