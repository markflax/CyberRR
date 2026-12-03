-- G15 Engagement assessments (ADR-036): enum types and counters. Separate from tables; not rolled back.

CREATE TYPE "EngagementAssessmentStatus" AS ENUM (
  'DRAFT',
  'ASSIGNED',
  'IN_PROGRESS',
  'SUBMITTED',
  'UNDER_REVIEW',
  'APPROVED',
  'REMEDIATION_REQUIRED',
  'CLOSED',
  'REASSESSMENT_DUE'
);

ALTER TYPE "CounterKind" ADD VALUE 'ENGAGEMENT_ASSESSMENT';

ALTER TYPE "WorkflowRecordType" ADD VALUE 'ENGAGEMENT_ASSESSMENT';

ALTER TYPE "EvidenceSubjectType" ADD VALUE 'ENGAGEMENT_ASSESSMENT';