-- Rollback G31 board records. Enum values BOARD_RECORD are left in place (PostgreSQL limitation).

DROP TRIGGER IF EXISTS workflow_instance_board_record ON "WorkflowInstance";
DROP TRIGGER IF EXISTS board_record_immutable_when_published ON "BoardRecord";
DROP TRIGGER IF EXISTS board_record_publication_integrity ON "BoardRecordPublication";
DROP TRIGGER IF EXISTS board_record_same_organization ON "BoardRecord";
DROP FUNCTION IF EXISTS workflow_instance_board_record();
DROP FUNCTION IF EXISTS board_record_immutable_when_published();
DROP FUNCTION IF EXISTS board_record_publication_integrity();
DROP FUNCTION IF EXISTS board_record_same_organization();

DELETE FROM "ApprovalDecision" WHERE "instanceId" IN (SELECT "id" FROM "WorkflowInstance" WHERE "boardRecordId" IS NOT NULL);
DELETE FROM "ApprovalStep" WHERE "instanceId" IN (SELECT "id" FROM "WorkflowInstance" WHERE "boardRecordId" IS NOT NULL);
DELETE FROM "WorkflowInstance" WHERE "boardRecordId" IS NOT NULL;
DELETE FROM "BoardRecordPublication";
DELETE FROM "RecordVersion" WHERE "boardRecordId" IS NOT NULL;
DELETE FROM "BoardRecord";

ALTER TABLE "WorkflowInstance" DROP CONSTRAINT IF EXISTS "WorkflowInstance_subject_matches_type";
ALTER TABLE "WorkflowInstance" DROP CONSTRAINT IF EXISTS "WorkflowInstance_boardRecordId_fkey";
DROP INDEX IF EXISTS "WorkflowInstance_boardRecordId_idx";
ALTER TABLE "WorkflowInstance" DROP COLUMN IF EXISTS "boardRecordId";

ALTER TABLE "RecordVersion" DROP CONSTRAINT IF EXISTS "RecordVersion_subject_matches_type";
ALTER TABLE "RecordVersion" DROP CONSTRAINT IF EXISTS "RecordVersion_boardRecordId_fkey";
DROP INDEX IF EXISTS "RecordVersion_boardRecordId_version_key";
ALTER TABLE "RecordVersion" DROP COLUMN IF EXISTS "boardRecordId";

DROP TABLE IF EXISTS "BoardRecordPublication";
DROP TABLE IF EXISTS "BoardRecord";

DELETE FROM "WorkflowDefinitionVersion" WHERE "recordType" = 'BOARD_RECORD';

ALTER TABLE "RecordVersion" ADD CONSTRAINT "RecordVersion_subject_matches_type"
  CHECK (
    ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL_MAPPING') = ("mappingId" IS NOT NULL)
    AND ("subjectType" = 'STATEMENT_OF_APPLICABILITY') = ("soaId" IS NOT NULL)
    AND ("subjectType" = 'ASSESSMENT_TEMPLATE') = ("assessmentTemplateId" IS NOT NULL)
    AND ("subjectType" = 'ENGAGEMENT_ASSESSMENT') = ("engagementAssessmentId" IS NOT NULL)
    AND ("subjectType" = 'VENDOR') = ("vendorId" IS NOT NULL)
  );

ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_subject_matches_type"
  CHECK (
    ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL_MAPPING') = ("mappingId" IS NOT NULL)
    AND ("subjectType" = 'STATEMENT_OF_APPLICABILITY') = ("soaId" IS NOT NULL)
    AND ("subjectType" = 'ASSESSMENT_TEMPLATE') = ("assessmentTemplateId" IS NOT NULL)
    AND ("subjectType" = 'ENGAGEMENT_ASSESSMENT') = ("engagementAssessmentId" IS NOT NULL)
    AND ("subjectType" = 'VENDOR') = ("vendorId" IS NOT NULL)
  );