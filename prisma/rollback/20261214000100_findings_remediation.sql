-- Rollback for G11, findings and remediation actions (migration 20261214000100_findings_remediation).
-- Run as crip_migrator, and only after a backup: it deletes every finding, finding link,
-- remediation action, due date change and dependency, which cannot be recovered except from the
-- audit history. Risks proposed from findings or exceptions are kept as Draft risks, and the
-- exception's link to such a risk is kept. Then remove the row from "_prisma_migrations".
--
-- 20261214000000_findings_remediation_enums is not rolled back: PostgreSQL cannot drop a value from
-- an enum type, and the unused types and the values FINDING, REMEDIATION and PROPOSED are harmless.

BEGIN;

DROP TRIGGER IF EXISTS remediation_dependency_integrity ON "RemediationDependency";
DROP FUNCTION IF EXISTS remediation_dependency_integrity();
DROP TRIGGER IF EXISTS remediation_due_date_change_integrity ON "RemediationDueDateChange";
DROP FUNCTION IF EXISTS remediation_due_date_change_integrity();
DROP TRIGGER IF EXISTS remediation_action_integrity ON "RemediationAction";
DROP FUNCTION IF EXISTS remediation_action_integrity();
DROP TRIGGER IF EXISTS finding_link_integrity ON "FindingLink";
DROP FUNCTION IF EXISTS finding_link_integrity();
DROP TRIGGER IF EXISTS finding_integrity ON "Finding";
DROP FUNCTION IF EXISTS finding_integrity();

DROP TABLE IF EXISTS "RemediationDependency";
DROP TABLE IF EXISTS "RemediationDueDateChange";
DROP TABLE IF EXISTS "RemediationAction";
DROP TABLE IF EXISTS "FindingLink";
DROP TABLE IF EXISTS "Finding";

COMMIT;
