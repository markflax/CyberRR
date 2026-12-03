-- G6: a decision may be taken under an approval delegation. The decision names the delegator whose
-- authority was used and the delegation; the delegator, like the decider, must not be excluded from
-- the run, and one person's authority decides at most one step of a run.

-- AlterTable
ALTER TABLE "ApprovalDecision" ADD COLUMN     "delegationId" TEXT,
ADD COLUMN     "onBehalfOfId" TEXT;

-- AddForeignKey
ALTER TABLE "ApprovalDecision" ADD CONSTRAINT "ApprovalDecision_onBehalfOfId_fkey" FOREIGN KEY ("onBehalfOfId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalDecision" ADD CONSTRAINT "ApprovalDecision_delegationId_fkey" FOREIGN KEY ("delegationId") REFERENCES "ApprovalDelegation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ApprovalDecision" ADD CONSTRAINT "ApprovalDecision_delegation_segregation_of_duties"
  CHECK (
    (("onBehalfOfId" IS NULL) = ("delegationId" IS NULL))
    AND ("onBehalfOfId" IS NULL OR (
      "onBehalfOfId" <> "decidedById"
      AND "onBehalfOfId" <> "submittedById"
      AND NOT ("onBehalfOfId" = ANY ("excludedPartyIds"))
    ))
  );

CREATE UNIQUE INDEX "ApprovalDecision_one_per_authority_per_run"
  ON "ApprovalDecision" ("instanceId", "onBehalfOfId") WHERE "onBehalfOfId" IS NOT NULL;

-- As in 20261209000100_workflow_engine, plus delegation: the role is held by the person whose
-- authority is used (the delegator when delegated), the delegation is in force at the decision time
-- and names the decider, and nobody's authority decides two steps of one run.
CREATE OR REPLACE FUNCTION approval_decision_integrity() RETURNS trigger AS $$
DECLARE
  s RECORD;
  authority TEXT := coalesce(NEW."onBehalfOfId", NEW."decidedById");
BEGIN
  SELECT st."status" AS step_status, st."instanceId", st."recordVersionId", st."contentSha256", st."eligibleRoles",
         i."organizationId", i."status" AS run_status, i."submittedById", i."excludedPartyIds", i."subjectType",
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
       SELECT 1 FROM "User" u
        WHERE u."id" = NEW."decidedById" AND u."organizationId" = NEW."organizationId" AND u."isActive") THEN
    RAISE EXCEPTION 'The decider must be an active person of the organization.';
  END IF;
  IF NOT EXISTS (
       SELECT 1 FROM "User" u JOIN "RoleAssignment" ra ON ra."userId" = u."id"
        WHERE u."id" = authority AND u."organizationId" = NEW."organizationId" AND u."isActive"
          AND ra."organizationId" = NEW."organizationId" AND ra."role" = ANY (s."eligibleRoles")) THEN
    RAISE EXCEPTION 'The decider must hold a role this step names.';
  END IF;
  IF NEW."delegationId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "ApprovalDelegation" d
        WHERE d."id" = NEW."delegationId" AND d."organizationId" = NEW."organizationId"
          AND d."delegatorId" = NEW."onBehalfOfId" AND d."delegateId" = NEW."decidedById"
          AND d."revokedAt" IS NULL AND d."startsAt" <= NEW."decidedAt" AND d."endsAt" > NEW."decidedAt"
          AND (d."recordType" IS NULL OR d."recordType" = s."subjectType")) THEN
    RAISE EXCEPTION 'The delegation must be in force and name the decider.';
  END IF;
  IF EXISTS (
       SELECT 1 FROM "ApprovalDecision" o
        WHERE o."instanceId" = NEW."instanceId"
          AND (o."decidedById" IN (authority, NEW."decidedById") OR o."onBehalfOfId" IN (authority, NEW."decidedById"))) THEN
    RAISE EXCEPTION 'One person''s authority decides at most one step of a run.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
