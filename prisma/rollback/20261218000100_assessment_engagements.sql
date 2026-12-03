-- Rollback for G15 engagement assessments (migration 20261218000100_assessment_engagements).

BEGIN;

DROP TRIGGER IF EXISTS workflow_instance_engagement_assessment ON "WorkflowInstance";
DROP FUNCTION IF EXISTS workflow_instance_engagement_assessment();
DROP TRIGGER IF EXISTS engagement_assessment_process_same_organization ON "EngagementAssessmentProcess";
DROP FUNCTION IF EXISTS engagement_assessment_process_same_organization();
DROP TRIGGER IF EXISTS engagement_assessment_asset_same_organization ON "EngagementAssessmentAsset";
DROP FUNCTION IF EXISTS engagement_assessment_asset_same_organization();
DROP TRIGGER IF EXISTS engagement_assessment_reviewer_integrity ON "EngagementAssessmentReviewer";
DROP FUNCTION IF EXISTS engagement_assessment_reviewer_integrity();
DROP TRIGGER IF EXISTS engagement_assessment_response_integrity ON "EngagementAssessmentResponse";
DROP FUNCTION IF EXISTS engagement_assessment_response_integrity();
DROP TRIGGER IF EXISTS engagement_assessment_assignment_integrity ON "EngagementAssessmentAssignment";
DROP FUNCTION IF EXISTS engagement_assessment_assignment_integrity();
DROP TRIGGER IF EXISTS engagement_assessment_integrity ON "EngagementAssessment";
DROP FUNCTION IF EXISTS engagement_assessment_integrity();

UPDATE "EngagementAssessment"
SET "submittedRecordVersionId" = NULL, "approvedRecordVersionId" = NULL, "status" = 'IN_PROGRESS';

DELETE FROM "ApprovalDecision" WHERE "instanceId" IN (SELECT "id" FROM "WorkflowInstance" WHERE "subjectType" = 'ENGAGEMENT_ASSESSMENT');
DELETE FROM "ApprovalStep" WHERE "instanceId" IN (SELECT "id" FROM "WorkflowInstance" WHERE "subjectType" = 'ENGAGEMENT_ASSESSMENT');
DELETE FROM "WorkflowInstance" WHERE "subjectType" = 'ENGAGEMENT_ASSESSMENT';
DELETE FROM "RecordVersion" WHERE "subjectType" = 'ENGAGEMENT_ASSESSMENT' OR "engagementAssessmentId" IS NOT NULL;

DELETE FROM "EngagementAssessmentProcess";
DELETE FROM "EngagementAssessmentAsset";
DELETE FROM "EngagementAssessmentReviewer";
DELETE FROM "EngagementAssessmentResponse";
DELETE FROM "EngagementAssessmentAssignment";
DELETE FROM "Comment" WHERE "engagementAssessmentId" IS NOT NULL;
DELETE FROM "EvidenceLink" WHERE "engagementAssessmentId" IS NOT NULL;
DELETE FROM "EngagementAssessment";

DROP TABLE IF EXISTS "EngagementAssessmentProcess";
DROP TABLE IF EXISTS "EngagementAssessmentAsset";
DROP TABLE IF EXISTS "EngagementAssessmentReviewer";
DROP TABLE IF EXISTS "EngagementAssessmentResponse";
DROP TABLE IF EXISTS "EngagementAssessmentAssignment";

DELETE FROM "WorkflowDefinitionVersion" WHERE "recordType" = 'ENGAGEMENT_ASSESSMENT';

DROP INDEX IF EXISTS "Comment_engagementAssessmentId_createdAt_idx";
ALTER TABLE "Comment" DROP CONSTRAINT IF EXISTS "Comment_engagementAssessmentId_fkey";
ALTER TABLE "Comment" DROP COLUMN IF EXISTS "engagementAssessmentId";

DROP INDEX IF EXISTS "EvidenceLink_evidenceId_engagementAssessmentId_key";
DROP INDEX IF EXISTS "EvidenceLink_engagementAssessmentId_idx";
ALTER TABLE "EvidenceLink" DROP CONSTRAINT IF EXISTS "EvidenceLink_engagementAssessmentId_fkey";
ALTER TABLE "EvidenceLink" DROP COLUMN IF EXISTS "engagementAssessmentId";

DROP INDEX IF EXISTS "WorkflowInstance_one_in_progress_per_engagement_assessment";
DROP INDEX IF EXISTS "WorkflowInstance_engagementAssessmentId_idx";
ALTER TABLE "WorkflowInstance" DROP CONSTRAINT IF EXISTS "WorkflowInstance_subject_matches_type";
ALTER TABLE "WorkflowInstance" DROP CONSTRAINT IF EXISTS "WorkflowInstance_engagementAssessmentId_fkey";
ALTER TABLE "WorkflowInstance" DROP COLUMN IF EXISTS "engagementAssessmentId";
ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_subject_matches_type"
  CHECK (
    ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL_MAPPING') = ("mappingId" IS NOT NULL)
    AND ("subjectType" = 'STATEMENT_OF_APPLICABILITY') = ("soaId" IS NOT NULL)
    AND ("subjectType" = 'ASSESSMENT_TEMPLATE') = ("assessmentTemplateId" IS NOT NULL)
  );

DROP INDEX IF EXISTS "RecordVersion_engagementAssessmentId_version_key";
ALTER TABLE "RecordVersion" DROP CONSTRAINT IF EXISTS "RecordVersion_subject_matches_type";
ALTER TABLE "RecordVersion" DROP CONSTRAINT IF EXISTS "RecordVersion_engagementAssessmentId_fkey";
ALTER TABLE "RecordVersion" DROP COLUMN IF EXISTS "engagementAssessmentId";
ALTER TABLE "RecordVersion" ADD CONSTRAINT "RecordVersion_subject_matches_type"
  CHECK (
    ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL_MAPPING') = ("mappingId" IS NOT NULL)
    AND ("subjectType" = 'STATEMENT_OF_APPLICABILITY') = ("soaId" IS NOT NULL)
    AND ("subjectType" = 'ASSESSMENT_TEMPLATE') = ("assessmentTemplateId" IS NOT NULL)
  );

CREATE OR REPLACE FUNCTION record_version_same_organization() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A record version is created by a person of its organization.';
  END IF;
  IF NEW."policyVersionId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "PolicyVersion" WHERE "id" = NEW."policyVersionId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A record version is of a record in its organization.';
  END IF;
  IF NEW."mappingId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "ControlRequirementMapping" WHERE "id" = NEW."mappingId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A record version is of a record in its organization.';
  END IF;
  IF NEW."soaId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "StatementOfApplicability" WHERE "id" = NEW."soaId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A record version is of a record in its organization.';
  END IF;
  IF NEW."assessmentTemplateId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "AssessmentTemplate" WHERE "id" = NEW."assessmentTemplateId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A record version is of a record in its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

ALTER TABLE "EvidenceLink" DROP CONSTRAINT IF EXISTS "EvidenceLink_subject_matches_type";
ALTER TABLE "EvidenceLink" ADD CONSTRAINT "EvidenceLink_subject_matches_type"
  CHECK (
    ("subjectType" = 'EXCEPTION') = ("exceptionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL') = ("controlId" IS NOT NULL)
    AND ("subjectType" = 'ASSESSMENT_CONTROL') = ("assessmentControlId" IS NOT NULL)
    AND ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND length(btrim("role")) > 0
  );

CREATE OR REPLACE FUNCTION evidence_link_same_organization() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Evidence" WHERE "id" = NEW."evidenceId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Evidence can only be linked within its organization.';
  END IF;
  IF NEW."exceptionId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Exception" WHERE "id" = NEW."exceptionId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Evidence can only be linked to a record in its organization.';
  END IF;
  IF NEW."controlId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Control" WHERE "id" = NEW."controlId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Evidence can only be linked to a record in its organization.';
  END IF;
  IF NEW."assessmentControlId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "AssessmentControl" ac
         JOIN "RiskAssessment" a ON a."id" = ac."assessmentId"
        WHERE ac."id" = NEW."assessmentControlId" AND a."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Evidence can only be linked to a record in its organization.';
  END IF;
  IF NEW."policyVersionId" IS NOT NULL THEN
    IF NOT EXISTS (
         SELECT 1 FROM "PolicyVersion" WHERE "id" = NEW."policyVersionId" AND "organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'Evidence can only be linked to a record in its organization.';
    END IF;
    IF NOT EXISTS (
         SELECT 1 FROM "PolicyVersion" WHERE "id" = NEW."policyVersionId" AND "status" IN ('DRAFT', 'IN_REVIEW')) THEN
      RAISE EXCEPTION 'Evidence is attached to a policy version only before it is approved.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION evidence_link_integrity() RETURNS trigger AS $$
BEGIN
  IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."evidenceId" IS DISTINCT FROM OLD."evidenceId"
     OR NEW."subjectType" IS DISTINCT FROM OLD."subjectType"
     OR NEW."exceptionId" IS DISTINCT FROM OLD."exceptionId"
     OR NEW."controlId" IS DISTINCT FROM OLD."controlId"
     OR NEW."assessmentControlId" IS DISTINCT FROM OLD."assessmentControlId"
     OR NEW."policyVersionId" IS DISTINCT FROM OLD."policyVersionId"
     OR NEW."role" IS DISTINCT FROM OLD."role"
     OR NEW."subjectVersion" IS DISTINCT FROM OLD."subjectVersion"
     OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'An evidence link cannot be changed except for its required flag.';
  END IF;
  IF NEW."required" AND NOT OLD."required"
     AND EXISTS (SELECT 1 FROM "Evidence" WHERE "id" = NEW."evidenceId" AND "supersededAt" IS NOT NULL) THEN
    RAISE EXCEPTION 'Superseded evidence cannot be marked as required.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

ALTER TABLE "Comment" DROP CONSTRAINT IF EXISTS "Comment_exactly_one_subject";
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_exactly_one_subject"
  CHECK (num_nonnulls("exceptionId", "riskId", "assetId", "businessProcessId") = 1) NOT VALID;
ALTER TABLE "Comment" VALIDATE CONSTRAINT "Comment_exactly_one_subject";

CREATE OR REPLACE FUNCTION comment_corrects_same_subject() RETURNS trigger AS $$
BEGIN
  IF NEW."correctsId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Comment" c
        WHERE c."id" = NEW."correctsId"
          AND c."organizationId" = NEW."organizationId"
          AND c."exceptionId" IS NOT DISTINCT FROM NEW."exceptionId"
          AND c."riskId" IS NOT DISTINCT FROM NEW."riskId"
          AND c."assetId" IS NOT DISTINCT FROM NEW."assetId"
          AND c."businessProcessId" IS NOT DISTINCT FROM NEW."businessProcessId") THEN
    RAISE EXCEPTION 'A comment can only correct a comment on the same record.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION comment_subject_same_organization() RETURNS trigger AS $$
BEGIN
  IF NEW."riskId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Risk" r WHERE r."id" = NEW."riskId" AND r."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A comment and its record must belong to the same organization.' USING ERRCODE = '23514';
  END IF;
  IF NEW."exceptionId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Exception" e WHERE e."id" = NEW."exceptionId" AND e."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A comment and its record must belong to the same organization.' USING ERRCODE = '23514';
  END IF;
  IF NEW."assetId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Asset" a WHERE a."id" = NEW."assetId" AND a."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A comment and its record must belong to the same organization.' USING ERRCODE = '23514';
  END IF;
  IF NEW."businessProcessId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "BusinessProcess" p WHERE p."id" = NEW."businessProcessId" AND p."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A comment and its record must belong to the same organization.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TABLE IF EXISTS "EngagementAssessment" CASCADE;

COMMIT;