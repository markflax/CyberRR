-- Rollback for G4, shared evidence library (migration 20261208000100_evidence_catalog). Run as
-- crip_migrator, and only after a backup: it deletes every evidence review, every evidence link to a
-- control or an assessed control, and every catalog value (numbers, types, owners, periods, expiry
-- dates), which cannot be recovered. Evidence documents, their versions and files, and their links to
-- exceptions are kept unchanged; a document whose only links were to controls is kept without a link
-- and, as in E3, is then reachable only through the database. Then remove the row from
-- "_prisma_migrations".
--
-- 20261208000000_evidence_subject_enums is not rolled back: PostgreSQL cannot drop a value from an
-- enum type, and the unused types and the values EVIDENCE, CONTROL and ASSESSMENT_CONTROL are
-- harmless. Leave that migration recorded as applied. "IdCounter" rows of kind EVIDENCE are kept so
-- a later re-apply continues the numbering.

BEGIN;

DROP TRIGGER IF EXISTS assessment_control_evidence_same_organization ON "AssessmentControl";
DROP FUNCTION IF EXISTS assessment_control_evidence_same_organization();
DROP TRIGGER IF EXISTS evidence_version_resets_review ON "EvidenceVersion";
DROP FUNCTION IF EXISTS evidence_version_resets_review();
DROP TRIGGER IF EXISTS evidence_review_applied ON "EvidenceReview";
DROP FUNCTION IF EXISTS evidence_review_applied();
DROP TRIGGER IF EXISTS evidence_review_integrity ON "EvidenceReview";
DROP FUNCTION IF EXISTS evidence_review_integrity();
DROP TRIGGER IF EXISTS evidence_catalog_integrity ON "Evidence";
DROP FUNCTION IF EXISTS evidence_catalog_integrity();
DROP TRIGGER IF EXISTS evidence_link_same_organization ON "EvidenceLink";
DROP FUNCTION IF EXISTS evidence_link_same_organization();

DROP TABLE IF EXISTS "EvidenceReview";

ALTER TABLE "AssessmentControl" DROP CONSTRAINT IF EXISTS "AssessmentControl_evidenceId_fkey";
ALTER TABLE "AssessmentControl" DROP COLUMN IF EXISTS "evidenceId";

DELETE FROM "EvidenceLink" WHERE "subjectType" IN ('CONTROL', 'ASSESSMENT_CONTROL');

ALTER TABLE "EvidenceLink" DROP CONSTRAINT IF EXISTS "EvidenceLink_subject_matches_type";
ALTER TABLE "EvidenceLink" ADD CONSTRAINT "EvidenceLink_subject_matches_type"
  CHECK (("subjectType" = 'EXCEPTION') = ("exceptionId" IS NOT NULL) AND length(btrim("role")) > 0);

CREATE OR REPLACE FUNCTION evidence_link_integrity() RETURNS trigger AS $$
BEGIN
  IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."evidenceId" IS DISTINCT FROM OLD."evidenceId"
     OR NEW."subjectType" IS DISTINCT FROM OLD."subjectType"
     OR NEW."exceptionId" IS DISTINCT FROM OLD."exceptionId"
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

DROP INDEX IF EXISTS "EvidenceLink_evidenceId_controlId_key";
DROP INDEX IF EXISTS "EvidenceLink_evidenceId_assessmentControlId_key";
DROP INDEX IF EXISTS "EvidenceLink_controlId_idx";
DROP INDEX IF EXISTS "EvidenceLink_assessmentControlId_idx";
ALTER TABLE "EvidenceLink" DROP CONSTRAINT IF EXISTS "EvidenceLink_controlId_fkey";
ALTER TABLE "EvidenceLink" DROP CONSTRAINT IF EXISTS "EvidenceLink_assessmentControlId_fkey";
ALTER TABLE "EvidenceLink" DROP COLUMN IF EXISTS "controlId";
ALTER TABLE "EvidenceLink" DROP COLUMN IF EXISTS "assessmentControlId";

ALTER TABLE "Evidence" DROP CONSTRAINT IF EXISTS "Evidence_number_format";
ALTER TABLE "Evidence" DROP CONSTRAINT IF EXISTS "Evidence_reporting_period_valid";
ALTER TABLE "Evidence" DROP CONSTRAINT IF EXISTS "Evidence_source_system_not_blank";
ALTER TABLE "Evidence" DROP CONSTRAINT IF EXISTS "Evidence_review_state_consistent";
ALTER TABLE "Evidence" DROP CONSTRAINT IF EXISTS "Evidence_ownerId_fkey";
DROP INDEX IF EXISTS "Evidence_organizationId_evidenceNumber_key";
ALTER TABLE "Evidence"
  DROP COLUMN IF EXISTS "evidenceNumber",
  DROP COLUMN IF EXISTS "evidenceType",
  DROP COLUMN IF EXISTS "sourceSystem",
  DROP COLUMN IF EXISTS "collectionMethod",
  DROP COLUMN IF EXISTS "collectedAt",
  DROP COLUMN IF EXISTS "ownerId",
  DROP COLUMN IF EXISTS "reportingPeriodStart",
  DROP COLUMN IF EXISTS "reportingPeriodEnd",
  DROP COLUMN IF EXISTS "expiresOn",
  DROP COLUMN IF EXISTS "reviewStatus",
  DROP COLUMN IF EXISTS "reviewedVersion";

COMMIT;
