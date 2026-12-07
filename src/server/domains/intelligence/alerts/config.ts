/** When true, `analytics_alerts` job re-evaluates alerts for each organization. Off by default. */
export function analyticsAlertsJobEnabled(): boolean {
  return process.env.ANALYTICS_ALERTS_JOB_ENABLED === "true";
}