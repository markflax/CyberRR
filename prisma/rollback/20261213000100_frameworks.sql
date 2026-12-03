-- Rollback for G10, framework library, mapping and compliance obligations (migration
-- 20261213000100_frameworks). Run as crip_migrator, and only after a backup: it deletes every
-- framework, framework version, requirement, succession, applicability decision, control mapping,
-- obligation and deadline, and every workflow run, approval step, decision, record version and
-- workflow definition of a control mapping, which cannot be recovered except from the audit
-- history. Controls, policies and every other record are kept. Then remove the row from
-- "_prisma_migrations".
--
-- 20261213000000_framework_enums is not rolled back: PostgreSQL cannot drop a value from an enum
-- type, and the unused types and the value CONTROL_MAPPING are harmless. Approval delegations
-- limited to CONTROL_MAPPING are kept; they authorize nothing once mappings are gone.

BEGIN;

DROP TRIGGER IF EXISTS obligation_deadline_integrity ON "ObligationDeadline";
DROP FUNCTION IF EXISTS obligation_deadline_integrity();
DROP TRIGGER IF EXISTS obligation_detail_integrity ON "ObligationDetail";
DROP FUNCTION IF EXISTS obligation_detail_integrity();
DROP TRIGGER IF EXISTS workflow_instance_control_mapping ON "WorkflowInstance";
DROP FUNCTION IF EXISTS workflow_instance_control_mapping();
DROP TRIGGER IF EXISTS control_mapping_integrity ON "ControlRequirementMapping";
DROP FUNCTION IF EXISTS control_mapping_integrity();
DROP TRIGGER IF EXISTS framework_applicability_integrity ON "FrameworkApplicability";
DROP FUNCTION IF EXISTS framework_applicability_integrity();
DROP TRIGGER IF EXISTS requirement_succession_integrity ON "RequirementSuccession";
DROP FUNCTION IF EXISTS requirement_succession_integrity();
DROP TRIGGER IF EXISTS framework_requirement_integrity ON "FrameworkRequirement";
DROP FUNCTION IF EXISTS framework_requirement_integrity();
DROP TRIGGER IF EXISTS framework_version_integrity ON "FrameworkVersion";
DROP FUNCTION IF EXISTS framework_version_integrity();
DROP TRIGGER IF EXISTS framework_integrity ON "Framework";
DROP FUNCTION IF EXISTS framework_integrity();

-- The workflow engine: back to policy versions only.
DELETE FROM "ApprovalDecision" WHERE "instanceId" IN (SELECT "id" FROM "WorkflowInstance" WHERE "subjectType" = 'CONTROL_MAPPING');
DELETE FROM "ApprovalStep" WHERE "instanceId" IN (SELECT "id" FROM "WorkflowInstance" WHERE "subjectType" = 'CONTROL_MAPPING');
DELETE FROM "WorkflowInstance" WHERE "subjectType" = 'CONTROL_MAPPING';
ALTER TABLE "ControlRequirementMapping" DROP CONSTRAINT IF EXISTS "ControlRequirementMapping_approvedRecordVersionId_fkey";
DELETE FROM "RecordVersion" WHERE "subjectType" = 'CONTROL_MAPPING';
DELETE FROM "WorkflowDefinitionVersion" WHERE "recordType" = 'CONTROL_MAPPING';

DROP INDEX IF EXISTS "WorkflowInstance_one_in_progress_per_mapping";
DROP INDEX IF EXISTS "WorkflowInstance_mappingId_idx";
ALTER TABLE "WorkflowInstance" DROP CONSTRAINT IF EXISTS "WorkflowInstance_subject_matches_type";
ALTER TABLE "WorkflowInstance" DROP CONSTRAINT IF EXISTS "WorkflowInstance_mappingId_fkey";
ALTER TABLE "WorkflowInstance" DROP COLUMN IF EXISTS "mappingId";
ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_subject_matches_type"
  CHECK (("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL));

DROP INDEX IF EXISTS "RecordVersion_mappingId_version_key";
ALTER TABLE "RecordVersion" DROP CONSTRAINT IF EXISTS "RecordVersion_subject_matches_type";
ALTER TABLE "RecordVersion" DROP CONSTRAINT IF EXISTS "RecordVersion_mappingId_fkey";
ALTER TABLE "RecordVersion" DROP COLUMN IF EXISTS "mappingId";
ALTER TABLE "RecordVersion" ADD CONSTRAINT "RecordVersion_subject_matches_type"
  CHECK (("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL));

CREATE OR REPLACE FUNCTION record_version_same_organization() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A record version is created by a person of its organization.';
  END IF;
  IF NEW."policyVersionId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "PolicyVersion" WHERE "id" = NEW."policyVersionId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A record version is of a record in its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TABLE IF EXISTS "ObligationDeadline";
DROP TABLE IF EXISTS "ObligationDetail";
DROP TABLE IF EXISTS "ControlRequirementMapping";
DROP TABLE IF EXISTS "FrameworkApplicability";
DROP TABLE IF EXISTS "RequirementSuccession";
DROP TABLE IF EXISTS "FrameworkRequirement";
DROP TABLE IF EXISTS "FrameworkVersion";
DROP TABLE IF EXISTS "Framework";

COMMIT;
