/** Scheduled reporting snapshot capture is off unless explicitly enabled (G27, ADR-049). */
export function reportSnapshotScheduleEnabled(): boolean {
  return process.env.REPORT_SNAPSHOT_SCHEDULE_ENABLED?.toLowerCase() === "true";
}