DROP TRIGGER IF EXISTS vendor_intake_same_organization ON "VendorIntake";
DROP FUNCTION IF EXISTS vendor_intake_same_organization();

DELETE FROM "VendorIntake";
DELETE FROM "ApprovalDecision" WHERE "instanceId" IN (SELECT "id" FROM "WorkflowInstance" WHERE "subjectType" = 'VENDOR');
DELETE FROM "ApprovalStep" WHERE "instanceId" IN (SELECT "id" FROM "WorkflowInstance" WHERE "subjectType" = 'VENDOR');
DELETE FROM "WorkflowInstance" WHERE "subjectType" = 'VENDOR';
DELETE FROM "RecordVersion" WHERE "subjectType" = 'VENDOR';

DROP TABLE IF EXISTS "VendorIntake";

ALTER TABLE "WorkflowInstance" DROP CONSTRAINT IF EXISTS "WorkflowInstance_vendorId_fkey";
DROP INDEX IF EXISTS "WorkflowInstance_vendorId_idx";
ALTER TABLE "WorkflowInstance" DROP COLUMN IF EXISTS "vendorId";

ALTER TABLE "RecordVersion" DROP CONSTRAINT IF EXISTS "RecordVersion_vendorId_fkey";
DROP INDEX IF EXISTS "RecordVersion_vendorId_version_key";
ALTER TABLE "RecordVersion" DROP COLUMN IF EXISTS "vendorId";

ALTER TABLE "EngagementAssessment" DROP CONSTRAINT IF EXISTS "EngagementAssessment_vendorId_fkey";
DROP INDEX IF EXISTS "EngagementAssessment_vendorId_idx";
ALTER TABLE "EngagementAssessment" DROP COLUMN IF EXISTS "vendorId";

ALTER TABLE "WorkflowInstance" DROP CONSTRAINT IF EXISTS "WorkflowInstance_subject_matches_type";
ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_subject_matches_type"
  CHECK (
    ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL_MAPPING') = ("mappingId" IS NOT NULL)
    AND ("subjectType" = 'STATEMENT_OF_APPLICABILITY') = ("soaId" IS NOT NULL)
    AND ("subjectType" = 'ASSESSMENT_TEMPLATE') = ("assessmentTemplateId" IS NOT NULL)
    AND ("subjectType" = 'ENGAGEMENT_ASSESSMENT') = ("engagementAssessmentId" IS NOT NULL)
  );

ALTER TABLE "RecordVersion" DROP CONSTRAINT IF EXISTS "RecordVersion_subject_matches_type";
ALTER TABLE "RecordVersion" ADD CONSTRAINT "RecordVersion_subject_matches_type"
  CHECK (
    ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL_MAPPING') = ("mappingId" IS NOT NULL)
    AND ("subjectType" = 'STATEMENT_OF_APPLICABILITY') = ("soaId" IS NOT NULL)
    AND ("subjectType" = 'ASSESSMENT_TEMPLATE') = ("assessmentTemplateId" IS NOT NULL)
    AND ("subjectType" = 'ENGAGEMENT_ASSESSMENT') = ("engagementAssessmentId" IS NOT NULL)
  );