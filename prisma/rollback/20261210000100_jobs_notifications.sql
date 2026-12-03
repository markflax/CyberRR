-- Rollback for G6, jobs and notifications (migration 20261210000100_jobs_notifications). Run as
-- crip_migrator, and only after a backup: it deletes every job run, notification, delivery attempt
-- and notification preference, which cannot be recovered. The system audit events of job runs are
-- kept. Then remove the row from "_prisma_migrations".

BEGIN;

DROP TRIGGER IF EXISTS user_notification_preference_same_organization ON "UserNotificationPreference";
DROP FUNCTION IF EXISTS user_notification_preference_same_organization();
DROP TRIGGER IF EXISTS notification_delivery_same_organization ON "NotificationDelivery";
DROP FUNCTION IF EXISTS notification_delivery_same_organization();
DROP TRIGGER IF EXISTS notification_integrity ON "Notification";
DROP FUNCTION IF EXISTS notification_integrity();
DROP TRIGGER IF EXISTS job_run_integrity ON "JobRun";
DROP FUNCTION IF EXISTS job_run_integrity();

DROP TABLE IF EXISTS "UserNotificationPreference";
DROP TABLE IF EXISTS "NotificationDelivery";
DROP TABLE IF EXISTS "Notification";
DROP TABLE IF EXISTS "JobRun";
DROP TABLE IF EXISTS "Job";

DROP TYPE IF EXISTS "NotificationDeliveryStatus";
DROP TYPE IF EXISTS "NotificationChannel";
DROP TYPE IF EXISTS "JobRunStatus";

COMMIT;
