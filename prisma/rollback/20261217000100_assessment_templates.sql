-- Rollback for G14 assessment templates (migration 20261217000100_assessment_templates).

BEGIN;

DROP TRIGGER IF EXISTS workflow_instance_template ON "WorkflowInstance";
DROP FUNCTION IF EXISTS workflow_instance_template();
DROP TRIGGER IF EXISTS template_publication_integrity ON "TemplatePublication";
DROP FUNCTION IF EXISTS template_publication_integrity();
DROP TRIGGER IF EXISTS template_mapping_integrity ON "TemplateQuestionControlMapping";
DROP TRIGGER IF EXISTS template_finding_rule_integrity ON "TemplateFindingRule";
DROP TRIGGER IF EXISTS template_scoring_rule_integrity ON "TemplateScoringRule";
DROP TRIGGER IF EXISTS template_question_rule_integrity ON "TemplateQuestionRule";
DROP TRIGGER IF EXISTS template_question_integrity ON "TemplateQuestion";
DROP TRIGGER IF EXISTS template_section_integrity ON "TemplateSection";
DROP FUNCTION IF EXISTS template_child_edit_integrity();
DROP TRIGGER IF EXISTS assessment_template_integrity ON "AssessmentTemplate";
DROP FUNCTION IF EXISTS assessment_template_integrity();

DROP TABLE IF EXISTS "TemplatePublication";
DROP TABLE IF EXISTS "TemplateQuestionControlMapping";
DROP TABLE IF EXISTS "TemplateFindingRule";
DROP TABLE IF EXISTS "TemplateScoringRule";
DROP TABLE IF EXISTS "TemplateQuestionRule";
DROP TABLE IF EXISTS "TemplateQuestion";
DROP TABLE IF EXISTS "TemplateSection";
DROP TABLE IF EXISTS "QuestionLibraryItem";

DELETE FROM "ApprovalDecision" WHERE "instanceId" IN (SELECT "id" FROM "WorkflowInstance" WHERE "subjectType" = 'ASSESSMENT_TEMPLATE');
DELETE FROM "ApprovalStep" WHERE "instanceId" IN (SELECT "id" FROM "WorkflowInstance" WHERE "subjectType" = 'ASSESSMENT_TEMPLATE');
DELETE FROM "WorkflowInstance" WHERE "subjectType" = 'ASSESSMENT_TEMPLATE';
DELETE FROM "RecordVersion" WHERE "subjectType" = 'ASSESSMENT_TEMPLATE';
DELETE FROM "WorkflowDefinitionVersion" WHERE "recordType" = 'ASSESSMENT_TEMPLATE';

DROP INDEX IF EXISTS "WorkflowInstance_one_in_progress_per_template";
DROP INDEX IF EXISTS "WorkflowInstance_assessmentTemplateId_idx";
ALTER TABLE "WorkflowInstance" DROP CONSTRAINT IF EXISTS "WorkflowInstance_subject_matches_type";
ALTER TABLE "WorkflowInstance" DROP CONSTRAINT IF EXISTS "WorkflowInstance_assessmentTemplateId_fkey";
ALTER TABLE "WorkflowInstance" DROP COLUMN IF EXISTS "assessmentTemplateId";
ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_subject_matches_type"
  CHECK (
    ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL_MAPPING') = ("mappingId" IS NOT NULL)
    AND ("subjectType" = 'STATEMENT_OF_APPLICABILITY') = ("soaId" IS NOT NULL)
  );

DROP INDEX IF EXISTS "RecordVersion_assessmentTemplateId_version_key";
ALTER TABLE "RecordVersion" DROP CONSTRAINT IF EXISTS "RecordVersion_subject_matches_type";
ALTER TABLE "RecordVersion" DROP CONSTRAINT IF EXISTS "RecordVersion_assessmentTemplateId_fkey";
ALTER TABLE "RecordVersion" DROP COLUMN IF EXISTS "assessmentTemplateId";
ALTER TABLE "RecordVersion" ADD CONSTRAINT "RecordVersion_subject_matches_type"
  CHECK (
    ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL_MAPPING') = ("mappingId" IS NOT NULL)
    AND ("subjectType" = 'STATEMENT_OF_APPLICABILITY') = ("soaId" IS NOT NULL)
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
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TABLE IF EXISTS "AssessmentTemplate";

COMMIT;