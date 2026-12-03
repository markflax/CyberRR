-- Rollback for G6, delegated approval decisions (migration 20261210000300_approval_delegation_use).
-- Run as crip_migrator, after a backup. Decisions are kept; the columns naming the delegator and the
-- delegation are dropped, so a decision taken under a delegation then shows only its decider. The
-- audit event of each such decision still names the delegator and the delegation. Then remove the
-- row from "_prisma_migrations".

BEGIN;

CREATE OR REPLACE FUNCTION approval_decision_integrity() RETURNS trigger AS $$
DECLARE
  s RECORD;
BEGIN
  SELECT st."status" AS step_status, st."instanceId", st."recordVersionId", st."contentSha256", st."eligibleRoles",
         i."organizationId", i."status" AS run_status, i."submittedById", i."excludedPartyIds",
         rv."contentSha256" AS version_sha
    INTO s
    FROM "ApprovalStep" st
    JOIN "WorkflowInstance" i ON i."id" = st."instanceId"
    JOIN "RecordVersion" rv ON rv."id" = st."recordVersionId"
   WHERE st."id" = NEW."stepId";
  IF NOT FOUND OR s."organizationId" <> NEW."organizationId" OR s."instanceId" <> NEW."instanceId" THEN
    RAISE EXCEPTION 'A decision is for a step of its run.';
  END IF;
  IF s.step_status <> 'PENDING' OR s.run_status <> 'IN_PROGRESS' THEN
    RAISE EXCEPTION 'Only a pending step of a run in progress can be decided.';
  END IF;
  IF s."recordVersionId" <> NEW."recordVersionId" OR s."contentSha256" <> NEW."contentSha256"
     OR s.version_sha <> NEW."contentSha256" THEN
    RAISE EXCEPTION 'A decision is bound to the record version and content hash the step was routed with.';
  END IF;
  IF s."submittedById" <> NEW."submittedById" OR s."excludedPartyIds" IS DISTINCT FROM NEW."excludedPartyIds" THEN
    RAISE EXCEPTION 'A decision records the run''s submitter and excluded parties.';
  END IF;
  IF NOT EXISTS (
       SELECT 1 FROM "User" u JOIN "RoleAssignment" ra ON ra."userId" = u."id"
        WHERE u."id" = NEW."decidedById" AND u."organizationId" = NEW."organizationId" AND u."isActive"
          AND ra."organizationId" = NEW."organizationId" AND ra."role" = ANY (s."eligibleRoles")) THEN
    RAISE EXCEPTION 'The decider must hold a role this step names.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP INDEX IF EXISTS "ApprovalDecision_one_per_authority_per_run";
ALTER TABLE "ApprovalDecision" DROP CONSTRAINT IF EXISTS "ApprovalDecision_delegation_segregation_of_duties";
ALTER TABLE "ApprovalDecision" DROP CONSTRAINT IF EXISTS "ApprovalDecision_delegationId_fkey";
ALTER TABLE "ApprovalDecision" DROP CONSTRAINT IF EXISTS "ApprovalDecision_onBehalfOfId_fkey";
ALTER TABLE "ApprovalDecision" DROP COLUMN IF EXISTS "delegationId", DROP COLUMN IF EXISTS "onBehalfOfId";

COMMIT;
