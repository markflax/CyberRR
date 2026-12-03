-- Rollback for G5, Policy Library (migration 20261209000200_policy_library). Run as crip_migrator,
-- and only after a backup: it deletes every policy document and version, their applicability and
-- control links, every evidence link to a policy version, every exception's link to a library
-- policy version, and every workflow run, approval step, decision and record version of a policy
-- version, which cannot be recovered. Evidence documents and their files are kept; exceptions keep
-- their free-text policy references. Then remove the row from "_prisma_migrations".
--
-- Roll back 20261209000100_workflow_engine afterwards only if the engine is to go as well.
-- 20261209000000_policy_enums is not rolled back: PostgreSQL cannot drop a value from an enum type,
-- and the unused types and the values POLICY and POLICY_VERSION are harmless. "IdCounter" rows of
-- kind POLICY are kept so a later re-apply continues the numbering.

BEGIN;

DROP TRIGGER IF EXISTS exception_deviated_policy_version ON "Exception";
DROP FUNCTION IF EXISTS exception_deviated_policy_version();
DROP TRIGGER IF EXISTS workflow_instance_policy_version ON "WorkflowInstance";
DROP FUNCTION IF EXISTS workflow_instance_policy_version();
DROP TRIGGER IF EXISTS policy_control_same_organization ON "PolicyControl";
DROP FUNCTION IF EXISTS policy_control_same_organization();
DROP TRIGGER IF EXISTS policy_version_business_unit_integrity ON "PolicyVersionBusinessUnit";
DROP TRIGGER IF EXISTS policy_version_region_integrity ON "PolicyVersionRegion";
DROP FUNCTION IF EXISTS policy_version_scope_integrity();
DROP TRIGGER IF EXISTS policy_version_integrity ON "PolicyVersion";
DROP FUNCTION IF EXISTS policy_version_integrity();
DROP TRIGGER IF EXISTS policy_document_integrity ON "PolicyDocument";
DROP FUNCTION IF EXISTS policy_document_integrity();

-- Evidence links: back to the G4 subjects.
DELETE FROM "EvidenceLink" WHERE "subjectType" = 'POLICY_VERSION';

ALTER TABLE "EvidenceLink" DROP CONSTRAINT IF EXISTS "EvidenceLink_subject_matches_type";
ALTER TABLE "EvidenceLink" ADD CONSTRAINT "EvidenceLink_subject_matches_type"
  CHECK (
    ("subjectType" = 'EXCEPTION') = ("exceptionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL') = ("controlId" IS NOT NULL)
    AND ("subjectType" = 'ASSESSMENT_CONTROL') = ("assessmentControlId" IS NOT NULL)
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

DROP INDEX IF EXISTS "EvidenceLink_evidenceId_policyVersionId_key";
DROP INDEX IF EXISTS "EvidenceLink_policyVersionId_idx";
ALTER TABLE "EvidenceLink" DROP CONSTRAINT IF EXISTS "EvidenceLink_policyVersionId_fkey";
ALTER TABLE "EvidenceLink" DROP COLUMN IF EXISTS "policyVersionId";

-- Exceptions: drop the library link.
DROP INDEX IF EXISTS "Exception_deviatedPolicyVersionId_idx";
ALTER TABLE "Exception" DROP CONSTRAINT IF EXISTS "Exception_deviatedPolicyVersionId_fkey";
ALTER TABLE "Exception" DROP COLUMN IF EXISTS "deviatedPolicyVersionId";

-- Engine rows of policy versions: decisions, steps, runs and record versions.
DELETE FROM "ApprovalDecision" WHERE "instanceId" IN (SELECT "id" FROM "WorkflowInstance" WHERE "subjectType" = 'POLICY_VERSION');
DELETE FROM "ApprovalStep" WHERE "instanceId" IN (SELECT "id" FROM "WorkflowInstance" WHERE "subjectType" = 'POLICY_VERSION');
DELETE FROM "WorkflowInstance" WHERE "subjectType" = 'POLICY_VERSION';
ALTER TABLE "PolicyVersion" DROP CONSTRAINT IF EXISTS "PolicyVersion_approvedRecordVersionId_fkey";
DELETE FROM "RecordVersion" WHERE "subjectType" = 'POLICY_VERSION';

DROP INDEX IF EXISTS "WorkflowInstance_one_in_progress_per_policy_version";
DROP INDEX IF EXISTS "WorkflowInstance_policyVersionId_idx";
ALTER TABLE "WorkflowInstance" DROP CONSTRAINT IF EXISTS "WorkflowInstance_subject_matches_type";
ALTER TABLE "WorkflowInstance" DROP CONSTRAINT IF EXISTS "WorkflowInstance_policyVersionId_fkey";
ALTER TABLE "WorkflowInstance" DROP COLUMN IF EXISTS "policyVersionId";

DROP INDEX IF EXISTS "RecordVersion_policyVersionId_version_key";
ALTER TABLE "RecordVersion" DROP CONSTRAINT IF EXISTS "RecordVersion_subject_matches_type";
ALTER TABLE "RecordVersion" DROP CONSTRAINT IF EXISTS "RecordVersion_policyVersionId_fkey";
ALTER TABLE "RecordVersion" DROP COLUMN IF EXISTS "policyVersionId";

CREATE OR REPLACE FUNCTION record_version_same_organization() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A record version is created by a person of its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- The library itself.
DROP TABLE IF EXISTS "PolicyControl";
DROP TABLE IF EXISTS "PolicyVersionRegion";
DROP TABLE IF EXISTS "PolicyVersionBusinessUnit";
DROP TABLE IF EXISTS "PolicyVersion";
DROP TABLE IF EXISTS "PolicyDocument";

COMMIT;
