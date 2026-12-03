-- Rollback for G5, workflow and approval engine (migration 20261209000100_workflow_engine). Run as
-- crip_migrator after rolling back 20261209000200_policy_library, and only after a backup: it deletes
-- every workflow definition version (including proposals and their decisions), record version,
-- workflow run, approval step, approval decision and delegation, which cannot be recovered. Audit
-- events that describe them are kept. Then remove the row from "_prisma_migrations".
--
-- 20261209000000_policy_enums is not rolled back: PostgreSQL cannot drop a value from an enum type,
-- and the unused types are harmless. Leave that migration recorded as applied.

BEGIN;

DROP TRIGGER IF EXISTS approval_delegation_integrity ON "ApprovalDelegation";
DROP FUNCTION IF EXISTS approval_delegation_integrity();
DROP TRIGGER IF EXISTS approval_decision_integrity ON "ApprovalDecision";
DROP FUNCTION IF EXISTS approval_decision_integrity();
DROP TRIGGER IF EXISTS approval_step_integrity ON "ApprovalStep";
DROP FUNCTION IF EXISTS approval_step_integrity();
DROP TRIGGER IF EXISTS workflow_instance_integrity ON "WorkflowInstance";
DROP FUNCTION IF EXISTS workflow_instance_integrity();
DROP TRIGGER IF EXISTS record_version_same_organization ON "RecordVersion";
DROP FUNCTION IF EXISTS record_version_same_organization();
DROP TRIGGER IF EXISTS workflow_definition_integrity ON "WorkflowDefinitionVersion";
DROP FUNCTION IF EXISTS workflow_definition_integrity();

DROP TABLE IF EXISTS "ApprovalDelegation";
DROP TABLE IF EXISTS "ApprovalDecision";
DROP TABLE IF EXISTS "ApprovalStep";
DROP TABLE IF EXISTS "WorkflowInstance";
DROP TABLE IF EXISTS "RecordVersion";
DROP TABLE IF EXISTS "WorkflowDefinitionVersion";

COMMIT;
