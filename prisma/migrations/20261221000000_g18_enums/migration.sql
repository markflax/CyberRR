-- G18: assessment campaigns and schedules (ADR-038). Enum values only.

CREATE TYPE "AssessmentCampaignTargetKind" AS ENUM ('BUSINESS_UNIT', 'ASSET', 'BUSINESS_PROCESS');

CREATE TYPE "AssessmentScheduleFrequency" AS ENUM ('MONTHLY', 'QUARTERLY', 'SEMI_ANNUALLY', 'ANNUALLY');

ALTER TYPE "CounterKind" ADD VALUE 'ASSESSMENT_CAMPAIGN';
ALTER TYPE "CounterKind" ADD VALUE 'ASSESSMENT_SCHEDULE';