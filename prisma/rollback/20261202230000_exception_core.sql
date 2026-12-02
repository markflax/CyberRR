-- Rollback for exception management phase 1 (migrations 20261202220000_exception_enums and
-- 20261202230000_exception_core). Run as crip_migrator, and only after a backup: it deletes every
-- exception, decision and acceptance record. Then remove both rows from "_prisma_migrations".
--
-- The enum values CounterKind.EXCEPTION and ImpactDimension.PRIVACY are left in place: PostgreSQL
-- cannot drop an enum value, and an unused value is harmless. Delete any AssessmentImpactRating
-- rows with dimension PRIVACY first if the previous application version must run against this database.

BEGIN;
DROP TRIGGER IF EXISTS exception_original_dates_immutable ON "Exception";
DROP FUNCTION IF EXISTS exception_original_dates_immutable();
DROP TABLE IF EXISTS "ExceptionAuthorizationPeriod", "RiskAcceptanceRecord", "ExceptionApprovalDecision",
  "ExceptionApprovalStep", "ExceptionRiskLink", "ExceptionDocument", "ExceptionControl", "ExceptionScopeItem",
  "ExceptionImpactRating", "ExceptionRiskAssessment" CASCADE;
ALTER TABLE "Exception" DROP CONSTRAINT IF EXISTS "Exception_currentVersionId_fkey", DROP CONSTRAINT IF EXISTS "Exception_approvedVersionId_fkey";
DROP TABLE IF EXISTS "ExceptionVersion", "Exception", "ExceptionPolicyVersion", "ExceptionCategory" CASCADE;
DROP TYPE IF EXISTS "ExceptionStatus", "ExceptionRequestSource", "ExceptionScopeKind", "ExceptionControlStatus",
  "ExceptionDocumentKind", "FundingStatus", "ExceptionRiskRelationship", "ExceptionApprovalStepKind",
  "ExceptionStepStatus", "ExceptionDecision";
DELETE FROM "IdCounter" WHERE "kind" = 'EXCEPTION';
COMMIT;
