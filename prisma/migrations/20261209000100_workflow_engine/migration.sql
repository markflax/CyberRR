-- G5 workflow and approval engine (ADR-026): versioned approval definitions, immutable record
-- versions, workflow runs, approval steps, append-only decisions bound to a record version and its
-- hash, and approval delegations (recorded now, used from G6). Additive: no existing table changes.
-- Every organization receives the default policy approval definition.
-- Rollback: prisma/rollback/20261209000100_workflow_engine.sql.

-- CreateTable
CREATE TABLE "WorkflowDefinitionVersion" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "recordType" "WorkflowRecordType" NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "ChangeStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "definition" JSONB NOT NULL,
    "definitionSha256" CHAR(64) NOT NULL,
    "changeSummary" TEXT NOT NULL,
    "effectiveFrom" TIMESTAMPTZ(6),
    "createdById" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMPTZ(6),
    "rejectedById" TEXT,
    "rejectedAt" TIMESTAMPTZ(6),
    "decisionRationale" TEXT,

    CONSTRAINT "WorkflowDefinitionVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecordVersion" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "subjectType" "WorkflowRecordType" NOT NULL,
    "version" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "contentSha256" CHAR(64) NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecordVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkflowInstance" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "subjectType" "WorkflowRecordType" NOT NULL,
    "definitionVersionId" TEXT NOT NULL,
    "recordVersionId" TEXT NOT NULL,
    "status" "WorkflowInstanceStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "currentStage" INTEGER NOT NULL DEFAULT 0,
    "facts" JSONB NOT NULL,
    "excludedPartyIds" TEXT[],
    "submittedById" TEXT NOT NULL,
    "submittedAt" TIMESTAMPTZ(6) NOT NULL,
    "completedAt" TIMESTAMPTZ(6),
    "rowVersion" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "WorkflowInstance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApprovalStep" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "instanceId" TEXT NOT NULL,
    "recordVersionId" TEXT NOT NULL,
    "contentSha256" CHAR(64) NOT NULL,
    "stage" INTEGER NOT NULL,
    "stageLabel" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "eligibleRoles" "RoleKey"[],
    "escalationRoles" "RoleKey"[],
    "slaDays" INTEGER,
    "status" "ApprovalStepStatus" NOT NULL DEFAULT 'WAITING',
    "activatedAt" TIMESTAMPTZ(6),
    "slaDueAt" TIMESTAMPTZ(6),
    "decidedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ApprovalStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApprovalDecision" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "stepId" TEXT NOT NULL,
    "instanceId" TEXT NOT NULL,
    "recordVersionId" TEXT NOT NULL,
    "contentSha256" CHAR(64) NOT NULL,
    "decision" "ApprovalDecisionKind" NOT NULL,
    "rationale" TEXT NOT NULL,
    "decidedById" TEXT NOT NULL,
    "submittedById" TEXT NOT NULL,
    "excludedPartyIds" TEXT[],
    "decidedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ApprovalDecision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApprovalDelegation" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "delegatorId" TEXT NOT NULL,
    "delegateId" TEXT NOT NULL,
    "recordType" "WorkflowRecordType",
    "startsAt" TIMESTAMPTZ(6) NOT NULL,
    "endsAt" TIMESTAMPTZ(6) NOT NULL,
    "reason" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMPTZ(6),
    "revokedById" TEXT,
    "revocationReason" TEXT,

    CONSTRAINT "ApprovalDelegation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WorkflowDefinitionVersion_organizationId_recordType_version_key" ON "WorkflowDefinitionVersion"("organizationId", "recordType", "version");

-- CreateIndex
CREATE INDEX "RecordVersion_organizationId_idx" ON "RecordVersion"("organizationId");

-- CreateIndex
CREATE INDEX "WorkflowInstance_organizationId_status_idx" ON "WorkflowInstance"("organizationId", "status");

-- CreateIndex
CREATE INDEX "ApprovalStep_organizationId_status_idx" ON "ApprovalStep"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ApprovalStep_instanceId_key_key" ON "ApprovalStep"("instanceId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "ApprovalDecision_stepId_key" ON "ApprovalDecision"("stepId");

-- CreateIndex
CREATE UNIQUE INDEX "ApprovalDecision_instanceId_decidedById_key" ON "ApprovalDecision"("instanceId", "decidedById");

-- CreateIndex
CREATE INDEX "ApprovalDelegation_organizationId_delegateId_idx" ON "ApprovalDelegation"("organizationId", "delegateId");

-- AddForeignKey
ALTER TABLE "WorkflowDefinitionVersion" ADD CONSTRAINT "WorkflowDefinitionVersion_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowDefinitionVersion" ADD CONSTRAINT "WorkflowDefinitionVersion_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowDefinitionVersion" ADD CONSTRAINT "WorkflowDefinitionVersion_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowDefinitionVersion" ADD CONSTRAINT "WorkflowDefinitionVersion_rejectedById_fkey" FOREIGN KEY ("rejectedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecordVersion" ADD CONSTRAINT "RecordVersion_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecordVersion" ADD CONSTRAINT "RecordVersion_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_definitionVersionId_fkey" FOREIGN KEY ("definitionVersionId") REFERENCES "WorkflowDefinitionVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_recordVersionId_fkey" FOREIGN KEY ("recordVersionId") REFERENCES "RecordVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_submittedById_fkey" FOREIGN KEY ("submittedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalStep" ADD CONSTRAINT "ApprovalStep_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalStep" ADD CONSTRAINT "ApprovalStep_instanceId_fkey" FOREIGN KEY ("instanceId") REFERENCES "WorkflowInstance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalStep" ADD CONSTRAINT "ApprovalStep_recordVersionId_fkey" FOREIGN KEY ("recordVersionId") REFERENCES "RecordVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalDecision" ADD CONSTRAINT "ApprovalDecision_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalDecision" ADD CONSTRAINT "ApprovalDecision_stepId_fkey" FOREIGN KEY ("stepId") REFERENCES "ApprovalStep"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalDecision" ADD CONSTRAINT "ApprovalDecision_instanceId_fkey" FOREIGN KEY ("instanceId") REFERENCES "WorkflowInstance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalDecision" ADD CONSTRAINT "ApprovalDecision_recordVersionId_fkey" FOREIGN KEY ("recordVersionId") REFERENCES "RecordVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalDecision" ADD CONSTRAINT "ApprovalDecision_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalDelegation" ADD CONSTRAINT "ApprovalDelegation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalDelegation" ADD CONSTRAINT "ApprovalDelegation_delegatorId_fkey" FOREIGN KEY ("delegatorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalDelegation" ADD CONSTRAINT "ApprovalDelegation_delegateId_fkey" FOREIGN KEY ("delegateId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalDelegation" ADD CONSTRAINT "ApprovalDelegation_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ─────────────────────────── Integrity rules (hand-written) ───────────────────────────

-- Definitions: one active and at most one pending per record type; a proposal is decided by
-- someone other than its proposer; a rejection says why.
ALTER TABLE "WorkflowDefinitionVersion" ADD CONSTRAINT "WorkflowDefinitionVersion_active_matches_status"
  CHECK ("isActive" = ("status" = 'ACTIVE'));

ALTER TABLE "WorkflowDefinitionVersion" ADD CONSTRAINT "WorkflowDefinitionVersion_sha256_format"
  CHECK ("definitionSha256" ~ '^[0-9a-f]{64}$');

ALTER TABLE "WorkflowDefinitionVersion" ADD CONSTRAINT "WorkflowDefinitionVersion_version_positive"
  CHECK ("version" >= 1);

ALTER TABLE "WorkflowDefinitionVersion" ADD CONSTRAINT "WorkflowDefinitionVersion_summary_not_blank"
  CHECK (length(btrim("changeSummary")) BETWEEN 10 AND 2000);

ALTER TABLE "WorkflowDefinitionVersion" ADD CONSTRAINT "WorkflowDefinitionVersion_decider_not_proposer"
  CHECK (
    "createdById" IS NULL
    OR (("approvedById" IS NULL OR "approvedById" <> "createdById")
        AND ("rejectedById" IS NULL OR "rejectedById" <> "createdById"))
  );

ALTER TABLE "WorkflowDefinitionVersion" ADD CONSTRAINT "WorkflowDefinitionVersion_decision_recorded"
  CHECK (
    ("status" NOT IN ('ACTIVE', 'SUPERSEDED') OR "createdById" IS NULL OR ("approvedById" IS NOT NULL AND "approvedAt" IS NOT NULL))
    AND ("status" <> 'REJECTED' OR ("rejectedById" IS NOT NULL AND "rejectedAt" IS NOT NULL
                                    AND length(btrim(coalesce("decisionRationale", ''))) >= 10))
  );

CREATE UNIQUE INDEX "WorkflowDefinitionVersion_one_active"
  ON "WorkflowDefinitionVersion"("organizationId", "recordType") WHERE "isActive";

CREATE UNIQUE INDEX "WorkflowDefinitionVersion_one_pending"
  ON "WorkflowDefinitionVersion"("organizationId", "recordType") WHERE "status" = 'PENDING_APPROVAL';

-- A definition never changes; only its status moves forward. Only the seeded default (no proposer)
-- starts active; every other version starts as a proposal.
CREATE OR REPLACE FUNCTION workflow_definition_integrity() RETURNS trigger AS $$
BEGIN
  IF (NEW."createdById" IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId"))
     OR (NEW."approvedById" IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM "User" WHERE "id" = NEW."approvedById" AND "organizationId" = NEW."organizationId"))
     OR (NEW."rejectedById" IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM "User" WHERE "id" = NEW."rejectedById" AND "organizationId" = NEW."organizationId")) THEN
    RAISE EXCEPTION 'A workflow definition is proposed and decided within its organization.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT (NEW."status" = 'PENDING_APPROVAL' OR (NEW."status" = 'ACTIVE' AND NEW."createdById" IS NULL)) THEN
      RAISE EXCEPTION 'A workflow definition starts as a proposal awaiting approval.';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."recordType" IS DISTINCT FROM OLD."recordType"
     OR NEW."version" IS DISTINCT FROM OLD."version"
     OR NEW."definition" IS DISTINCT FROM OLD."definition"
     OR NEW."definitionSha256" IS DISTINCT FROM OLD."definitionSha256"
     OR NEW."changeSummary" IS DISTINCT FROM OLD."changeSummary"
     OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'A workflow definition cannot be changed; propose a new version.';
  END IF;
  IF NEW."status" IS DISTINCT FROM OLD."status" THEN
    IF NOT ((OLD."status" = 'PENDING_APPROVAL' AND NEW."status" IN ('ACTIVE', 'REJECTED'))
            OR (OLD."status" = 'ACTIVE' AND NEW."status" = 'SUPERSEDED')) THEN
      RAISE EXCEPTION 'A workflow definition cannot move from % to %.', OLD."status", NEW."status";
    END IF;
  ELSIF NEW."approvedById" IS DISTINCT FROM OLD."approvedById"
     OR NEW."approvedAt" IS DISTINCT FROM OLD."approvedAt"
     OR NEW."rejectedById" IS DISTINCT FROM OLD."rejectedById"
     OR NEW."rejectedAt" IS DISTINCT FROM OLD."rejectedAt"
     OR NEW."decisionRationale" IS DISTINCT FROM OLD."decisionRationale"
     OR NEW."effectiveFrom" IS DISTINCT FROM OLD."effectiveFrom" THEN
    RAISE EXCEPTION 'The decision on a workflow definition is recorded with its status change.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER workflow_definition_integrity
  BEFORE INSERT OR UPDATE ON "WorkflowDefinitionVersion"
  FOR EACH ROW EXECUTE FUNCTION workflow_definition_integrity();

-- Record versions: a hash in SHA-256 format, a known reason, numbered from 1, by a person of the organization.
ALTER TABLE "RecordVersion" ADD CONSTRAINT "RecordVersion_sha256_format"
  CHECK ("contentSha256" ~ '^[0-9a-f]{64}$');

ALTER TABLE "RecordVersion" ADD CONSTRAINT "RecordVersion_reason_known"
  CHECK ("reason" IN ('SUBMISSION', 'RESUBMISSION'));

ALTER TABLE "RecordVersion" ADD CONSTRAINT "RecordVersion_version_positive"
  CHECK ("version" >= 1);

CREATE OR REPLACE FUNCTION record_version_same_organization() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A record version is created by a person of its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER record_version_same_organization
  BEFORE INSERT ON "RecordVersion"
  FOR EACH ROW EXECUTE FUNCTION record_version_same_organization();

-- Runs: the submitter is always excluded from deciding; a run ends exactly once.
ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_submitter_excluded"
  CHECK ("submittedById" = ANY ("excludedPartyIds"));

ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_completion_matches_status"
  CHECK (("status" = 'IN_PROGRESS') = ("completedAt" IS NULL) AND "currentStage" >= 0);

-- A run starts on the active definition for its record type and on a version of its record, and
-- keeps them. It ends approved only when every step is approved, returned only when a step was
-- returned.
CREATE OR REPLACE FUNCTION workflow_instance_integrity() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (
         SELECT 1 FROM "WorkflowDefinitionVersion"
          WHERE "id" = NEW."definitionVersionId" AND "organizationId" = NEW."organizationId"
            AND "recordType" = NEW."subjectType" AND "isActive") THEN
      RAISE EXCEPTION 'A workflow run starts on the active definition for its record type.';
    END IF;
    IF NOT EXISTS (
         SELECT 1 FROM "RecordVersion"
          WHERE "id" = NEW."recordVersionId" AND "organizationId" = NEW."organizationId"
            AND "subjectType" = NEW."subjectType") THEN
      RAISE EXCEPTION 'A workflow run is for a version of a record in its organization.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."submittedById" AND "organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'A workflow run is submitted by a person of its organization.';
    END IF;
    IF NEW."status" <> 'IN_PROGRESS' OR NEW."currentStage" <> 0 THEN
      RAISE EXCEPTION 'A workflow run starts in progress at its first stage.';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."subjectType" IS DISTINCT FROM OLD."subjectType"
     OR NEW."definitionVersionId" IS DISTINCT FROM OLD."definitionVersionId"
     OR NEW."recordVersionId" IS DISTINCT FROM OLD."recordVersionId"
     OR NEW."facts" IS DISTINCT FROM OLD."facts"
     OR NEW."excludedPartyIds" IS DISTINCT FROM OLD."excludedPartyIds"
     OR NEW."submittedById" IS DISTINCT FROM OLD."submittedById"
     OR NEW."submittedAt" IS DISTINCT FROM OLD."submittedAt" THEN
    RAISE EXCEPTION 'A workflow run keeps its definition, record version, facts and parties.';
  END IF;
  IF OLD."status" <> 'IN_PROGRESS' THEN
    RAISE EXCEPTION 'A workflow run that has ended cannot change.';
  END IF;
  IF NEW."status" = 'APPROVED' AND EXISTS (
       SELECT 1 FROM "ApprovalStep" WHERE "instanceId" = NEW."id" AND "status" <> 'APPROVED') THEN
    RAISE EXCEPTION 'A workflow run is approved only when every step is approved.';
  END IF;
  IF NEW."status" = 'RETURNED' AND NOT EXISTS (
       SELECT 1 FROM "ApprovalStep" WHERE "instanceId" = NEW."id" AND "status" = 'RETURNED') THEN
    RAISE EXCEPTION 'A workflow run is returned only by a returned step.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER workflow_instance_integrity
  BEFORE INSERT OR UPDATE ON "WorkflowInstance"
  FOR EACH ROW EXECUTE FUNCTION workflow_instance_integrity();

-- Steps: an approver role, a sensible SLA, and timestamps that match the status.
ALTER TABLE "ApprovalStep" ADD CONSTRAINT "ApprovalStep_has_approver"
  CHECK (cardinality("eligibleRoles") > 0);

ALTER TABLE "ApprovalStep" ADD CONSTRAINT "ApprovalStep_sla_valid"
  CHECK (("slaDays" IS NULL OR "slaDays" BETWEEN 1 AND 365) AND "stage" >= 0);

ALTER TABLE "ApprovalStep" ADD CONSTRAINT "ApprovalStep_sha256_format"
  CHECK ("contentSha256" ~ '^[0-9a-f]{64}$');

ALTER TABLE "ApprovalStep" ADD CONSTRAINT "ApprovalStep_times_match_status"
  CHECK (
    ("status" = 'WAITING' OR "status" = 'INVALIDATED' OR "activatedAt" IS NOT NULL)
    AND (("status" IN ('APPROVED', 'RETURNED')) = ("decidedAt" IS NOT NULL))
  );

-- A step belongs to its run's record version and hash, keeps them, and moves only forward. It is
-- approved or returned only by a decision of the same kind.
CREATE OR REPLACE FUNCTION approval_step_integrity() RETURNS trigger AS $$
DECLARE
  r RECORD;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT i."organizationId", i."recordVersionId", i."status", rv."contentSha256"
      INTO r
      FROM "WorkflowInstance" i JOIN "RecordVersion" rv ON rv."id" = i."recordVersionId"
     WHERE i."id" = NEW."instanceId";
    IF NOT FOUND OR r."organizationId" <> NEW."organizationId" OR r."recordVersionId" <> NEW."recordVersionId"
       OR r."contentSha256" <> NEW."contentSha256" THEN
      RAISE EXCEPTION 'An approval step belongs to its run''s record version and content hash.';
    END IF;
    IF r."status" <> 'IN_PROGRESS' OR NEW."status" NOT IN ('WAITING', 'PENDING') THEN
      RAISE EXCEPTION 'An approval step is added waiting or pending, to a run in progress.';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."instanceId" IS DISTINCT FROM OLD."instanceId"
     OR NEW."recordVersionId" IS DISTINCT FROM OLD."recordVersionId"
     OR NEW."contentSha256" IS DISTINCT FROM OLD."contentSha256"
     OR NEW."stage" IS DISTINCT FROM OLD."stage"
     OR NEW."stageLabel" IS DISTINCT FROM OLD."stageLabel"
     OR NEW."key" IS DISTINCT FROM OLD."key"
     OR NEW."label" IS DISTINCT FROM OLD."label"
     OR NEW."eligibleRoles" IS DISTINCT FROM OLD."eligibleRoles"
     OR NEW."escalationRoles" IS DISTINCT FROM OLD."escalationRoles"
     OR NEW."slaDays" IS DISTINCT FROM OLD."slaDays" THEN
    RAISE EXCEPTION 'An approval step keeps its record version, hash, approvers and SLA.';
  END IF;
  IF NEW."status" IS DISTINCT FROM OLD."status" THEN
    IF NOT ((OLD."status" = 'WAITING' AND NEW."status" IN ('PENDING', 'INVALIDATED'))
            OR (OLD."status" = 'PENDING' AND NEW."status" IN ('APPROVED', 'RETURNED', 'INVALIDATED'))) THEN
      RAISE EXCEPTION 'An approval step cannot move from % to %.', OLD."status", NEW."status";
    END IF;
    IF NEW."status" IN ('APPROVED', 'RETURNED') AND NOT EXISTS (
         SELECT 1 FROM "ApprovalDecision"
          WHERE "stepId" = NEW."id"
            AND "decision" = (CASE WHEN NEW."status" = 'APPROVED' THEN 'APPROVE' ELSE 'RETURN' END)::"ApprovalDecisionKind") THEN
      RAISE EXCEPTION 'An approval step is decided only by a recorded decision.';
    END IF;
  ELSIF NEW."activatedAt" IS DISTINCT FROM OLD."activatedAt"
     OR NEW."slaDueAt" IS DISTINCT FROM OLD."slaDueAt"
     OR NEW."decidedAt" IS DISTINCT FROM OLD."decidedAt" THEN
    RAISE EXCEPTION 'The times of an approval step change only with its status.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER approval_step_integrity
  BEFORE INSERT OR UPDATE ON "ApprovalStep"
  FOR EACH ROW EXECUTE FUNCTION approval_step_integrity();

-- Decisions: nobody decides a run they submitted or are excluded from; the excluded parties always
-- include the submitter; a decision says why.
ALTER TABLE "ApprovalDecision" ADD CONSTRAINT "ApprovalDecision_segregation_of_duties"
  CHECK (
    "decidedById" <> "submittedById"
    AND NOT ("decidedById" = ANY ("excludedPartyIds"))
    AND "submittedById" = ANY ("excludedPartyIds")
  );

ALTER TABLE "ApprovalDecision" ADD CONSTRAINT "ApprovalDecision_rationale_required"
  CHECK (length(btrim("rationale")) BETWEEN 10 AND 4000);

ALTER TABLE "ApprovalDecision" ADD CONSTRAINT "ApprovalDecision_sha256_format"
  CHECK ("contentSha256" ~ '^[0-9a-f]{64}$');

-- A decision is for a pending step of a run in progress, on the exact record version and hash the
-- step was routed with; it copies the run's submitter and excluded parties; and the decider holds a
-- role the step names, in the same organization.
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

CREATE TRIGGER approval_decision_integrity
  BEFORE INSERT ON "ApprovalDecision"
  FOR EACH ROW EXECUTE FUNCTION approval_decision_integrity();

-- Delegations: to someone else, for a period that ends after it starts, with a reason, within the
-- organization. Only revocation can change one, once.
ALTER TABLE "ApprovalDelegation" ADD CONSTRAINT "ApprovalDelegation_valid"
  CHECK (
    "delegateId" <> "delegatorId"
    AND "endsAt" > "startsAt"
    AND length(btrim("reason")) BETWEEN 10 AND 2000
    AND (("revokedAt" IS NULL) = ("revokedById" IS NULL))
    AND ("revokedAt" IS NULL OR length(btrim(coalesce("revocationReason", ''))) >= 10)
  );

CREATE OR REPLACE FUNCTION approval_delegation_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."delegatorId" AND "organizationId" = NEW."organizationId")
     OR NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."delegateId" AND "organizationId" = NEW."organizationId")
     OR NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId")
     OR (NEW."revokedById" IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM "User" WHERE "id" = NEW."revokedById" AND "organizationId" = NEW."organizationId")) THEN
    RAISE EXCEPTION 'A delegation is between people of one organization.';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD."revokedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'A revoked delegation cannot change.';
    END IF;
    IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
       OR NEW."delegatorId" IS DISTINCT FROM OLD."delegatorId"
       OR NEW."delegateId" IS DISTINCT FROM OLD."delegateId"
       OR NEW."recordType" IS DISTINCT FROM OLD."recordType"
       OR NEW."startsAt" IS DISTINCT FROM OLD."startsAt"
       OR NEW."endsAt" IS DISTINCT FROM OLD."endsAt"
       OR NEW."reason" IS DISTINCT FROM OLD."reason"
       OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
       OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
      RAISE EXCEPTION 'A delegation can only be revoked, not changed.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER approval_delegation_integrity
  BEFORE INSERT OR UPDATE ON "ApprovalDelegation"
  FOR EACH ROW EXECUTE FUNCTION approval_delegation_integrity();

-- Record versions and decisions are append-only for the runtime role; definitions, runs, steps and
-- delegations are never deleted by it. No trigger is used, so the migration role can still remove
-- demo data.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crip_app') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON "RecordVersion" FROM crip_app;
    REVOKE UPDATE, DELETE, TRUNCATE ON "ApprovalDecision" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "WorkflowDefinitionVersion" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "WorkflowInstance" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "ApprovalStep" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "ApprovalDelegation" FROM crip_app;
  END IF;
END
$$;

-- ─────────────────────────── Backfill for existing organizations ───────────────────────────
-- The same default as bootstrapOrganization (DEFAULT_POLICY_WORKFLOW in
-- src/server/domains/policy/workflow.ts), as canonical JSON with its SHA-256. Idempotent.
INSERT INTO "WorkflowDefinitionVersion"
  ("id", "organizationId", "recordType", "version", "status", "isActive", "definition", "definitionSha256", "changeSummary", "effectiveFrom")
SELECT gen_random_uuid()::text, o."id", 'POLICY_VERSION', 1, 'ACTIVE', true,
       '{"requiredFields":{"SUBMIT":["body","effectiveDate","reviewDate","approvalAuthority","audience"]},"segregation":{"exclude":["SUBMITTER","AUTHOR","OWNER"]},"stages":[{"escalateTo":["CISO"],"key":"review","label":"Compliance review","slaDays":10,"steps":[{"approvers":{"roles":["COMPLIANCE_MANAGER","CYBER_RISK_MANAGER"]},"key":"compliance_review","label":"Compliance review"}]},{"escalateTo":["CISO"],"key":"approval","label":"Approval","slaDays":10,"steps":[{"approvers":{"roleFromFact":"approvalAuthority"},"key":"authority_approval","label":"Approval by the approval authority"},{"approvers":{"roles":["CISO"]},"key":"ciso_approval","label":"CISO approval","when":{"all":[{"fact":"documentType","in":["POLICY"]},{"fact":"approvalAuthority","notIn":["CISO"]}]}}]}]}'::jsonb,
       '83d432ab9c96bb42dee39cb09d4a739f5d3af5bc5bfaac10887f54bf203648e0',
       'Default policy approval: compliance review, then the approval authority (and the CISO for policies).',
       CURRENT_TIMESTAMP
  FROM "Organization" o
 WHERE NOT EXISTS (
   SELECT 1 FROM "WorkflowDefinitionVersion" d WHERE d."organizationId" = o."id" AND d."recordType" = 'POLICY_VERSION');
