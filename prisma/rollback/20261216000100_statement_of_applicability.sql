-- Rollback for G13, Statement of Applicability (migration 20261216000100_statement_of_applicability).
-- Run as crip_migrator, and only after a backup: it deletes every Statement of Applicability, entry,
-- risk and evidence link and publication, and every workflow run, approval step, decision, record
-- version and workflow definition of a Statement of Applicability, which cannot be recovered except
-- from the audit history. Frameworks, controls, risks, evidence and every other record are kept.
-- Then remove the row from "_prisma_migrations".
--
-- 20261216000000_soa_enums is not rolled back: PostgreSQL cannot drop a value from an enum type,
-- and the unused types and the value STATEMENT_OF_APPLICABILITY are harmless. Approval delegations
-- limited to STATEMENT_OF_APPLICABILITY are kept; they authorize nothing once statements are gone.

BEGIN;

DROP TRIGGER IF EXISTS workflow_instance_soa ON "WorkflowInstance";
DROP FUNCTION IF EXISTS workflow_instance_soa();
DROP TRIGGER IF EXISTS soa_publication_integrity ON "SoaPublication";
DROP FUNCTION IF EXISTS soa_publication_integrity();
DROP TRIGGER IF EXISTS soa_entry_evidence_integrity ON "SoaEntryEvidence";
DROP FUNCTION IF EXISTS soa_entry_evidence_integrity();
DROP TRIGGER IF EXISTS soa_entry_risk_integrity ON "SoaEntryRisk";
DROP FUNCTION IF EXISTS soa_entry_risk_integrity();
DROP TRIGGER IF EXISTS soa_entry_integrity ON "SoaEntry";
DROP FUNCTION IF EXISTS soa_entry_integrity();
DROP TRIGGER IF EXISTS soa_integrity ON "StatementOfApplicability";
DROP FUNCTION IF EXISTS soa_integrity();

DROP TABLE IF EXISTS "SoaPublication";
DROP TABLE IF EXISTS "SoaEntryEvidence";
DROP TABLE IF EXISTS "SoaEntryRisk";
DROP TABLE IF EXISTS "SoaEntry";

-- The workflow engine: back to policy versions and mappings.
DELETE FROM "ApprovalDecision" WHERE "instanceId" IN (SELECT "id" FROM "WorkflowInstance" WHERE "subjectType" = 'STATEMENT_OF_APPLICABILITY');
DELETE FROM "ApprovalStep" WHERE "instanceId" IN (SELECT "id" FROM "WorkflowInstance" WHERE "subjectType" = 'STATEMENT_OF_APPLICABILITY');
DELETE FROM "WorkflowInstance" WHERE "subjectType" = 'STATEMENT_OF_APPLICABILITY';
DELETE FROM "RecordVersion" WHERE "subjectType" = 'STATEMENT_OF_APPLICABILITY';
DELETE FROM "WorkflowDefinitionVersion" WHERE "recordType" = 'STATEMENT_OF_APPLICABILITY';

DROP INDEX IF EXISTS "WorkflowInstance_one_in_progress_per_soa";
DROP INDEX IF EXISTS "WorkflowInstance_soaId_idx";
ALTER TABLE "WorkflowInstance" DROP CONSTRAINT IF EXISTS "WorkflowInstance_subject_matches_type";
ALTER TABLE "WorkflowInstance" DROP CONSTRAINT IF EXISTS "WorkflowInstance_soaId_fkey";
ALTER TABLE "WorkflowInstance" DROP COLUMN IF EXISTS "soaId";
ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_subject_matches_type"
  CHECK (
    ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL_MAPPING') = ("mappingId" IS NOT NULL)
  );

DROP INDEX IF EXISTS "RecordVersion_soaId_version_key";
ALTER TABLE "RecordVersion" DROP CONSTRAINT IF EXISTS "RecordVersion_subject_matches_type";
ALTER TABLE "RecordVersion" DROP CONSTRAINT IF EXISTS "RecordVersion_soaId_fkey";
ALTER TABLE "RecordVersion" DROP COLUMN IF EXISTS "soaId";
ALTER TABLE "RecordVersion" ADD CONSTRAINT "RecordVersion_subject_matches_type"
  CHECK (
    ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL_MAPPING') = ("mappingId" IS NOT NULL)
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
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TABLE IF EXISTS "StatementOfApplicability";

COMMIT;
