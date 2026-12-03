-- Rollback for G14, assessment templates (migration 20261217000100_assessment_templates).
-- Run as crip_migrator, and only after a backup: it deletes every assessment template, version,
-- section, question, condition, scoring rule, finding rule, control mapping and library question,
-- and every workflow run, approval step, decision, record version and workflow definition of a
-- template version, which cannot be recovered except from the audit history. Controls and every
-- other record are kept. Then remove the row from "_prisma_migrations".
--
-- 20261217000000_assessment_template_enums is not rolled back: PostgreSQL cannot drop a value from
-- an enum type, and the unused types and the values TEMPLATE and TEMPLATE_VERSION are harmless.
-- Approval delegations limited to TEMPLATE_VERSION are kept; they authorize nothing once templates
-- are gone. Identifier counters of kind TEMPLATE are kept, so numbers are never reused.

BEGIN;

DROP TRIGGER IF EXISTS workflow_instance_template_version ON "WorkflowInstance";
DROP FUNCTION IF EXISTS workflow_instance_template_version();
DROP TRIGGER IF EXISTS question_library_item_integrity ON "QuestionLibraryItem";
DROP FUNCTION IF EXISTS question_library_item_integrity();
DROP TRIGGER IF EXISTS question_control_mapping_content ON "QuestionControlMapping";
DROP TRIGGER IF EXISTS finding_rule_content ON "FindingRule";
DROP TRIGGER IF EXISTS scoring_rule_content ON "ScoringRule";
DROP TRIGGER IF EXISTS question_rule_content ON "QuestionRule";
DROP TRIGGER IF EXISTS question_content ON "Question";
DROP TRIGGER IF EXISTS template_section_content ON "TemplateSection";
DROP FUNCTION IF EXISTS template_content_draft_only();
DROP TRIGGER IF EXISTS template_version_integrity ON "TemplateVersion";
DROP FUNCTION IF EXISTS template_version_integrity();
DROP TRIGGER IF EXISTS template_integrity ON "AssessmentTemplate";
DROP FUNCTION IF EXISTS template_integrity();

DROP TABLE IF EXISTS "QuestionControlMapping";
DROP TABLE IF EXISTS "FindingRule";
DROP TABLE IF EXISTS "ScoringRule";
DROP TABLE IF EXISTS "QuestionRule";
DROP TABLE IF EXISTS "Question";
DROP TABLE IF EXISTS "QuestionLibraryItem";
DROP TABLE IF EXISTS "TemplateSection";

-- The workflow engine: back to policy versions, mappings and statements.
DELETE FROM "ApprovalDecision" WHERE "instanceId" IN (SELECT "id" FROM "WorkflowInstance" WHERE "subjectType" = 'TEMPLATE_VERSION');
DELETE FROM "ApprovalStep" WHERE "instanceId" IN (SELECT "id" FROM "WorkflowInstance" WHERE "subjectType" = 'TEMPLATE_VERSION');
DELETE FROM "WorkflowInstance" WHERE "subjectType" = 'TEMPLATE_VERSION';
ALTER TABLE "TemplateVersion" DROP CONSTRAINT IF EXISTS "TemplateVersion_publishedRecordVersionId_fkey";
DELETE FROM "RecordVersion" WHERE "subjectType" = 'TEMPLATE_VERSION';
DELETE FROM "WorkflowDefinitionVersion" WHERE "recordType" = 'TEMPLATE_VERSION';

DROP INDEX IF EXISTS "WorkflowInstance_one_in_progress_per_template_version";
DROP INDEX IF EXISTS "WorkflowInstance_templateVersionId_idx";
ALTER TABLE "WorkflowInstance" DROP CONSTRAINT IF EXISTS "WorkflowInstance_subject_matches_type";
ALTER TABLE "WorkflowInstance" DROP CONSTRAINT IF EXISTS "WorkflowInstance_templateVersionId_fkey";
ALTER TABLE "WorkflowInstance" DROP COLUMN IF EXISTS "templateVersionId";
ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_subject_matches_type"
  CHECK (
    ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL_MAPPING') = ("mappingId" IS NOT NULL)
    AND ("subjectType" = 'STATEMENT_OF_APPLICABILITY') = ("soaId" IS NOT NULL)
  );

DROP INDEX IF EXISTS "RecordVersion_templateVersionId_version_key";
ALTER TABLE "RecordVersion" DROP CONSTRAINT IF EXISTS "RecordVersion_subject_matches_type";
ALTER TABLE "RecordVersion" DROP CONSTRAINT IF EXISTS "RecordVersion_templateVersionId_fkey";
ALTER TABLE "RecordVersion" DROP COLUMN IF EXISTS "templateVersionId";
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

-- Templates and their versions reference each other (clones and bases), so they go together.
ALTER TABLE "AssessmentTemplate" DROP CONSTRAINT IF EXISTS "AssessmentTemplate_clonedFromVersionId_fkey";
DROP TABLE IF EXISTS "TemplateVersion";
DROP TABLE IF EXISTS "AssessmentTemplate";

COMMIT;
