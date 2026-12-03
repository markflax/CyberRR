-- Rollback for G15, assessment records (migration 20261218000100_assessments).
-- Run as crip_migrator, and only after a backup: it deletes every assessment, reviewer, asset,
-- process and framework link, assignment, response and evidence request, every comment on an
-- assessment and every evidence link to one, and every workflow run, approval step, decision,
-- record version and workflow definition of an assessment, which cannot be recovered except from
-- the audit history. Evidence documents themselves, templates and every other record are kept.
-- Then remove the row from "_prisma_migrations".
--
-- 20261218000000_assessment_enums is not rolled back: PostgreSQL cannot drop a value from an enum
-- type, and the unused types and the ASSESSMENT values are harmless. Approval delegations limited
-- to ASSESSMENT are kept; they authorize nothing once assessments are gone. Identifier counters of
-- kind ASSESSMENT are kept, so numbers are never reused.

BEGIN;

DROP TRIGGER IF EXISTS workflow_instance_assessment ON "WorkflowInstance";
DROP FUNCTION IF EXISTS workflow_instance_assessment();
DROP TRIGGER IF EXISTS assessment_evidence_request_integrity ON "AssessmentEvidenceRequest";
DROP FUNCTION IF EXISTS assessment_evidence_request_integrity();
DROP TRIGGER IF EXISTS assessment_response_integrity ON "AssessmentResponse";
DROP FUNCTION IF EXISTS assessment_response_integrity();
DROP TRIGGER IF EXISTS assessment_assignment_integrity ON "AssessmentAssignment";
DROP FUNCTION IF EXISTS assessment_assignment_integrity();
DROP TRIGGER IF EXISTS assessment_framework_link ON "AssessmentFramework";
DROP TRIGGER IF EXISTS assessment_process_link ON "AssessmentProcess";
DROP TRIGGER IF EXISTS assessment_asset_link ON "AssessmentAsset";
DROP TRIGGER IF EXISTS assessment_reviewer_link ON "AssessmentReviewer";
DROP FUNCTION IF EXISTS assessment_scope_link();
DROP TRIGGER IF EXISTS assessment_integrity ON "Assessment";
DROP FUNCTION IF EXISTS assessment_integrity();

DROP TABLE IF EXISTS "AssessmentEvidenceRequest";
DROP TABLE IF EXISTS "AssessmentResponse";
DROP TABLE IF EXISTS "AssessmentAssignment";
DROP TABLE IF EXISTS "AssessmentFramework";
DROP TABLE IF EXISTS "AssessmentProcess";
DROP TABLE IF EXISTS "AssessmentAsset";
DROP TABLE IF EXISTS "AssessmentReviewer";

-- Comments: back to exceptions, risks, assets and processes.
DELETE FROM "Comment" WHERE "correctsId" IN (SELECT "id" FROM "Comment" WHERE "assessmentId" IS NOT NULL);
DELETE FROM "Comment" WHERE "assessmentId" IS NOT NULL;
DROP INDEX IF EXISTS "Comment_assessmentId_createdAt_idx";
ALTER TABLE "Comment" DROP CONSTRAINT IF EXISTS "Comment_exactly_one_subject";
ALTER TABLE "Comment" DROP CONSTRAINT IF EXISTS "Comment_assessmentId_fkey";
ALTER TABLE "Comment" DROP COLUMN IF EXISTS "assessmentId";
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_exactly_one_subject"
  CHECK (num_nonnulls("exceptionId", "riskId", "assetId", "businessProcessId") = 1);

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

-- Evidence links: back to exceptions, controls, assessed controls and policy versions.
DELETE FROM "EvidenceLink" WHERE "subjectType" = 'ASSESSMENT';
DROP INDEX IF EXISTS "EvidenceLink_evidenceId_assessmentId_key";
DROP INDEX IF EXISTS "EvidenceLink_assessmentId_idx";
ALTER TABLE "EvidenceLink" DROP CONSTRAINT IF EXISTS "EvidenceLink_subject_matches_type";
ALTER TABLE "EvidenceLink" DROP CONSTRAINT IF EXISTS "EvidenceLink_assessmentId_fkey";
ALTER TABLE "EvidenceLink" DROP COLUMN IF EXISTS "assessmentId";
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

-- The workflow engine: back to policy versions, mappings, statements and template versions.
DELETE FROM "ApprovalDecision" WHERE "instanceId" IN (SELECT "id" FROM "WorkflowInstance" WHERE "subjectType" = 'ASSESSMENT');
DELETE FROM "ApprovalStep" WHERE "instanceId" IN (SELECT "id" FROM "WorkflowInstance" WHERE "subjectType" = 'ASSESSMENT');
DELETE FROM "WorkflowInstance" WHERE "subjectType" = 'ASSESSMENT';
ALTER TABLE "Assessment" DROP CONSTRAINT IF EXISTS "Assessment_approvedRecordVersionId_fkey";
DELETE FROM "RecordVersion" WHERE "subjectType" = 'ASSESSMENT';
DELETE FROM "WorkflowDefinitionVersion" WHERE "recordType" = 'ASSESSMENT';

DROP INDEX IF EXISTS "WorkflowInstance_one_in_progress_per_assessment";
DROP INDEX IF EXISTS "WorkflowInstance_assessmentId_idx";
ALTER TABLE "WorkflowInstance" DROP CONSTRAINT IF EXISTS "WorkflowInstance_subject_matches_type";
ALTER TABLE "WorkflowInstance" DROP CONSTRAINT IF EXISTS "WorkflowInstance_assessmentId_fkey";
ALTER TABLE "WorkflowInstance" DROP COLUMN IF EXISTS "assessmentId";
ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_subject_matches_type"
  CHECK (
    ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL_MAPPING') = ("mappingId" IS NOT NULL)
    AND ("subjectType" = 'STATEMENT_OF_APPLICABILITY') = ("soaId" IS NOT NULL)
    AND ("subjectType" = 'TEMPLATE_VERSION') = ("templateVersionId" IS NOT NULL)
  );

DROP INDEX IF EXISTS "RecordVersion_assessmentId_version_key";
ALTER TABLE "RecordVersion" DROP CONSTRAINT IF EXISTS "RecordVersion_subject_matches_type";
ALTER TABLE "RecordVersion" DROP CONSTRAINT IF EXISTS "RecordVersion_assessmentId_fkey";
ALTER TABLE "RecordVersion" DROP COLUMN IF EXISTS "assessmentId";
ALTER TABLE "RecordVersion" ADD CONSTRAINT "RecordVersion_subject_matches_type"
  CHECK (
    ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL_MAPPING') = ("mappingId" IS NOT NULL)
    AND ("subjectType" = 'STATEMENT_OF_APPLICABILITY') = ("soaId" IS NOT NULL)
    AND ("subjectType" = 'TEMPLATE_VERSION') = ("templateVersionId" IS NOT NULL)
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
  IF NEW."templateVersionId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "TemplateVersion" WHERE "id" = NEW."templateVersionId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A record version is of a record in its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TABLE IF EXISTS "Assessment";

COMMIT;
