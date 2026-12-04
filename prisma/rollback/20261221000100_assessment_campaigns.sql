-- Rollback G18 assessment campaigns and schedules (tables only; enum types kept).

DROP TRIGGER IF EXISTS assessment_schedule_issuance_integrity ON "AssessmentScheduleIssuance";
DROP FUNCTION IF EXISTS assessment_schedule_issuance_integrity();
DROP TRIGGER IF EXISTS assessment_schedule_target_integrity ON "AssessmentScheduleTarget";
DROP FUNCTION IF EXISTS assessment_schedule_target_integrity();
DROP TRIGGER IF EXISTS assessment_schedule_integrity ON "AssessmentSchedule";
DROP FUNCTION IF EXISTS assessment_schedule_integrity();
DROP TRIGGER IF EXISTS assessment_campaign_issuance_integrity ON "AssessmentCampaignIssuance";
DROP FUNCTION IF EXISTS assessment_campaign_issuance_integrity();
DROP TRIGGER IF EXISTS assessment_campaign_target_integrity ON "AssessmentCampaignTarget";
DROP FUNCTION IF EXISTS assessment_campaign_target_integrity();
DROP TRIGGER IF EXISTS assessment_campaign_integrity ON "AssessmentCampaign";
DROP FUNCTION IF EXISTS assessment_campaign_integrity();

DROP INDEX IF EXISTS "EngagementAssessment_organizationId_nextReassessmentOn_idx";
DROP INDEX IF EXISTS "EngagementAssessment_campaignId_idx";
DROP INDEX IF EXISTS "EngagementAssessment_scheduleId_idx";

ALTER TABLE "EngagementAssessment" DROP CONSTRAINT IF EXISTS "EngagementAssessment_scheduleId_fkey";
ALTER TABLE "EngagementAssessment" DROP CONSTRAINT IF EXISTS "EngagementAssessment_campaignId_fkey";
ALTER TABLE "EngagementAssessment" DROP COLUMN IF EXISTS "scheduleRunOn";
ALTER TABLE "EngagementAssessment" DROP COLUMN IF EXISTS "scheduleId";
ALTER TABLE "EngagementAssessment" DROP COLUMN IF EXISTS "campaignId";
ALTER TABLE "EngagementAssessment" DROP COLUMN IF EXISTS "reassessmentMonths";

DROP TABLE IF EXISTS "AssessmentScheduleIssuance";
DROP TABLE IF EXISTS "AssessmentScheduleTarget";
DROP TABLE IF EXISTS "AssessmentSchedule";
DROP TABLE IF EXISTS "AssessmentCampaignIssuance";
DROP TABLE IF EXISTS "AssessmentCampaignTarget";
DROP TABLE IF EXISTS "AssessmentCampaign";

DELETE FROM "JobRun" WHERE "jobKey" = 'assessment_schedules';
DELETE FROM "Job" WHERE "key" = 'assessment_schedules';