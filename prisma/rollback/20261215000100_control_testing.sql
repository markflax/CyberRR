-- Rollback for G12, control testing and deficiencies (migration 20261215000100_control_testing).
-- Run as crip_migrator, and only after a backup: it deletes every test plan, test, test result and
-- control deficiency detail, which cannot be recovered except from the audit history. Deficiency
-- findings and their remediation actions are kept as G11 findings of kind Deficiency, without the
-- classification, retest and snapshot detail. The failed-test flag on exception controls and the
-- assessment test-override rationale are dropped; the exception's reassessment flags on its risk
-- links are kept. Then remove the row from "_prisma_migrations".
--
-- 20261215000000_control_testing_enums is not rolled back: PostgreSQL cannot drop a value from an
-- enum type, and the unused types and the value CONTROL_TEST are harmless. "IdCounter" rows of kind
-- CONTROL_TEST are kept so that a test number is never reused if the migration is applied again.

BEGIN;

DROP TRIGGER IF EXISTS finding_link_deficiency_control ON "FindingLink";
DROP FUNCTION IF EXISTS finding_link_deficiency_control();
DROP TRIGGER IF EXISTS finding_deficiency_kept ON "Finding";
DROP FUNCTION IF EXISTS finding_deficiency_kept();
DROP TRIGGER IF EXISTS exception_control_failed_test ON "ExceptionControl";
DROP FUNCTION IF EXISTS exception_control_failed_test();
DROP TRIGGER IF EXISTS control_deficiency_integrity ON "ControlDeficiencyDetail";
DROP FUNCTION IF EXISTS control_deficiency_integrity();
DROP TRIGGER IF EXISTS control_test_result_integrity ON "ControlTestResult";
DROP FUNCTION IF EXISTS control_test_result_integrity();
DROP TRIGGER IF EXISTS control_test_integrity ON "ControlTest";
DROP FUNCTION IF EXISTS control_test_integrity();
DROP TRIGGER IF EXISTS control_test_plan_integrity ON "ControlTestPlan";
DROP FUNCTION IF EXISTS control_test_plan_integrity();

ALTER TABLE "ExceptionControl" DROP COLUMN IF EXISTS "failedTestId";
ALTER TABLE "ExceptionControl" DROP COLUMN IF EXISTS "testFailureFlaggedAt";
ALTER TABLE "AssessmentControl" DROP COLUMN IF EXISTS "testOverrideRationale";
ALTER TABLE "RiskAssessment" DROP COLUMN IF EXISTS "controlTestCheck";

DROP TABLE IF EXISTS "ControlDeficiencyDetail";
DROP TABLE IF EXISTS "ControlTestResult";
DROP TABLE IF EXISTS "ControlTest";
DROP TABLE IF EXISTS "ControlTestPlan";

COMMIT;
