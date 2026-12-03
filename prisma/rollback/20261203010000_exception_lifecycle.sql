-- Rollback for exception management phase 2 (migrations 20261203000000_exception_lifecycle_enums
-- and 20261203010000_exception_lifecycle). Run as crip_migrator, and only after a backup: it
-- deletes every renewal, review and period termination, and returns exceptions in phase 2 states
-- (SUSPENDED, REVOKED, PENDING_CLOSURE_VALIDATION, CLOSED) to nothing the previous version can
-- show correctly, so review those rows first. Then remove both rows from "_prisma_migrations".
--
-- The step kinds EMERGENCY_APPROVAL and RETROSPECTIVE_REVIEW are left in place: PostgreSQL cannot
-- drop an enum value. Delete or invalidate steps of those kinds first if the previous application
-- version must run against this database. Policy versions created by the upgrade stay; reactivate
-- the superseded version if required.

BEGIN;
CREATE OR REPLACE FUNCTION exception_original_dates_immutable() RETURNS trigger AS $$
BEGIN
  IF OLD."originalExpirationDate" IS NOT NULL AND NEW."originalExpirationDate" IS DISTINCT FROM OLD."originalExpirationDate" THEN
    RAISE EXCEPTION 'The original expiration date of an exception cannot be changed.';
  END IF;
  IF OLD."firstAuthorizedAt" IS NOT NULL AND NEW."firstAuthorizedAt" IS DISTINCT FROM OLD."firstAuthorizedAt" THEN
    RAISE EXCEPTION 'The first authorization time of an exception cannot be changed.';
  END IF;
  IF NEW."exceptionNumber" IS DISTINCT FROM OLD."exceptionNumber" THEN
    RAISE EXCEPTION 'An exception number cannot be changed.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TABLE IF EXISTS "ExceptionRenewal", "ExceptionPeriodTermination", "ExceptionReview" CASCADE;
ALTER TABLE "ExceptionRiskLink" DROP COLUMN IF EXISTS "reassessmentRequired", DROP COLUMN IF EXISTS "reassessmentReason",
  DROP COLUMN IF EXISTS "reassessmentFlaggedAt";
ALTER TABLE "Exception"
  DROP CONSTRAINT IF EXISTS "Exception_suspension_recorded", DROP CONSTRAINT IF EXISTS "Exception_revocation_recorded",
  DROP CONSTRAINT IF EXISTS "Exception_closure_request_recorded",
  DROP CONSTRAINT IF EXISTS "Exception_closure_validation_segregation_of_duties",
  DROP CONSTRAINT IF EXISTS "Exception_emergency_not_renewed", DROP CONSTRAINT IF EXISTS "Exception_emergency_duration",
  DROP COLUMN IF EXISTS "emergency", DROP COLUMN IF EXISTS "suspendedAt", DROP COLUMN IF EXISTS "suspendedById",
  DROP COLUMN IF EXISTS "suspensionReason", DROP COLUMN IF EXISTS "revokedAt", DROP COLUMN IF EXISTS "revokedById",
  DROP COLUMN IF EXISTS "revocationReason", DROP COLUMN IF EXISTS "closureRequestedAt", DROP COLUMN IF EXISTS "closureRequestedById",
  DROP COLUMN IF EXISTS "closureSummary", DROP COLUMN IF EXISTS "closureEvidence", DROP COLUMN IF EXISTS "statusBeforeClosure",
  DROP COLUMN IF EXISTS "closureValidatedAt", DROP COLUMN IF EXISTS "closureValidatedById", DROP COLUMN IF EXISTS "closureValidationNote";
DROP TYPE IF EXISTS "ExceptionRenewalStatus", "ExceptionReviewOutcome", "ExceptionTerminationReason";
COMMIT;
