DROP TRIGGER IF EXISTS analytics_alert_source_integrity ON "AnalyticsAlertSource";
DROP FUNCTION IF EXISTS analytics_alert_source_integrity();
DROP TRIGGER IF EXISTS analytics_alert_integrity ON "AnalyticsAlert";
DROP FUNCTION IF EXISTS analytics_alert_integrity();

DELETE FROM "Job" WHERE "key" = 'analytics_alerts';

DROP TABLE IF EXISTS "AnalyticsAlertSource";
DROP TABLE IF EXISTS "AnalyticsAlert";