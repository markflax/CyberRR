-- G6: who performed an audited action. A person (USER, with actorId) or a named service (SYSTEM for
-- the scheduler, INTEGRATION for a future connector), which has a service identity and no person.
-- AI never acts. Existing rows are all USER events.

-- CreateEnum
CREATE TYPE "ActorType" AS ENUM ('USER', 'SYSTEM', 'INTEGRATION');

-- AlterTable
ALTER TABLE "AuditEvent" ADD COLUMN     "actorType" "ActorType" NOT NULL DEFAULT 'USER',
ADD COLUMN     "serviceIdentity" TEXT;

-- A person's event names no service; a service's event names no person and has a short identity.
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_actor_consistent"
  CHECK (
    ("actorType" = 'USER' AND "serviceIdentity" IS NULL)
    OR ("actorType" <> 'USER' AND "actorId" IS NULL AND "serviceIdentity" ~ '^[a-z][a-z0-9-]{1,39}$')
  );
