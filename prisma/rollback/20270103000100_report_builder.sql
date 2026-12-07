-- Rollback G32 report builder tables and job.

DELETE FROM "JobRun" WHERE "jobKey" = 'report_schedules';
DELETE FROM "Job" WHERE "key" = 'report_schedules';

DROP TRIGGER IF EXISTS report_distribution_list_member_same_organization ON "ReportDistributionListMember";
DROP FUNCTION IF EXISTS report_distribution_list_member_same_organization();
DROP TRIGGER IF EXISTS report_distribution_list_same_organization ON "ReportDistributionList";
DROP FUNCTION IF EXISTS report_distribution_list_same_organization();
DROP TRIGGER IF EXISTS report_run_integrity ON "ReportRun";
DROP FUNCTION IF EXISTS report_run_integrity();
DROP TRIGGER IF EXISTS report_schedule_recipient_same_organization ON "ReportScheduleRecipient";
DROP FUNCTION IF EXISTS report_schedule_recipient_same_organization();
DROP TRIGGER IF EXISTS report_schedule_same_organization ON "ReportSchedule";
DROP FUNCTION IF EXISTS report_schedule_same_organization();
DROP TRIGGER IF EXISTS report_template_same_organization ON "ReportTemplate";
DROP FUNCTION IF EXISTS report_template_same_organization();

DROP TABLE IF EXISTS "ReportDistributionListMember";
DROP TABLE IF EXISTS "ReportDistributionList";
DROP TABLE IF EXISTS "ReportRun";
DROP TABLE IF EXISTS "ReportScheduleRecipient";
DROP TABLE IF EXISTS "ReportSchedule";
DROP TABLE IF EXISTS "ReportTemplate";