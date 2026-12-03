-- Rollback for G6, audit actor type (migration 20261210000000_audit_actor_type). Run as
-- crip_migrator, after a backup. Audit events are kept (they cannot be changed or deleted); the
-- actor type and service identity columns are dropped. Events written by the scheduler keep their
-- actor label, "System (scheduler)", and have no actor id. Then remove the row from
-- "_prisma_migrations".

BEGIN;

ALTER TABLE "AuditEvent" DROP CONSTRAINT IF EXISTS "AuditEvent_actor_consistent";
ALTER TABLE "AuditEvent" DROP COLUMN IF EXISTS "serviceIdentity", DROP COLUMN IF EXISTS "actorType";
DROP TYPE IF EXISTS "ActorType";

COMMIT;
