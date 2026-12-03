-- G11 findings and remediation actions (ADR-032). Additive: five new tables and their rules. No
-- existing row changes. Treatments of risks stay in RiskTreatment.

-- CreateTable
CREATE TABLE "Finding" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "findingNumber" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "source" "FindingSource" NOT NULL,
    "sourceReference" TEXT,
    "kind" "FindingKind" NOT NULL DEFAULT 'FINDING',
    "severity" "FindingSeverity" NOT NULL,
    "status" "FindingStatus" NOT NULL DEFAULT 'OPEN',
    "rootCause" TEXT,
    "businessImpact" TEXT,
    "recommendation" TEXT,
    "evidenceReference" TEXT,
    "classification" "Classification" NOT NULL DEFAULT 'INTERNAL',
    "businessUnitId" TEXT,
    "legalEntityId" TEXT,
    "regionId" TEXT,
    "ownerId" TEXT,
    "identifiedOn" DATE NOT NULL,
    "targetDate" DATE,
    "closedAt" TIMESTAMPTZ(6),
    "closedById" TEXT,
    "closureReason" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "Finding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FindingLink" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "findingId" TEXT NOT NULL,
    "targetType" "FindingLinkTarget" NOT NULL,
    "relation" "FindingLinkRelation" NOT NULL DEFAULT 'RELATED',
    "riskId" TEXT,
    "controlId" TEXT,
    "exceptionId" TEXT,
    "assetId" TEXT,
    "rationale" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FindingLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemediationAction" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "actionNumber" TEXT NOT NULL,
    "findingId" TEXT,
    "exceptionId" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "ownerId" TEXT NOT NULL,
    "originalDueDate" DATE NOT NULL,
    "currentDueDate" DATE NOT NULL,
    "status" "RemediationStatus" NOT NULL DEFAULT 'PLANNED',
    "startedAt" TIMESTAMPTZ(6),
    "completedAt" TIMESTAMPTZ(6),
    "completedById" TEXT,
    "completionSummary" TEXT,
    "completionEvidence" TEXT,
    "validatedAt" TIMESTAMPTZ(6),
    "validatedById" TEXT,
    "validationNotes" TEXT,
    "cancellationReason" TEXT,
    "estimatedCost" DECIMAL(14,2),
    "estimatedRiskReduction" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "RemediationAction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemediationDueDateChange" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "actionId" TEXT NOT NULL,
    "previousDueDate" DATE NOT NULL,
    "newDueDate" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "changedById" TEXT NOT NULL,
    "changedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RemediationDueDateChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemediationDependency" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "actionId" TEXT NOT NULL,
    "dependsOnId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RemediationDependency_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Finding_organizationId_status_severity_idx" ON "Finding"("organizationId", "status", "severity");

-- CreateIndex
CREATE INDEX "Finding_organizationId_ownerId_idx" ON "Finding"("organizationId", "ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "Finding_organizationId_findingNumber_key" ON "Finding"("organizationId", "findingNumber");

-- CreateIndex
CREATE INDEX "FindingLink_organizationId_riskId_idx" ON "FindingLink"("organizationId", "riskId");

-- CreateIndex
CREATE INDEX "FindingLink_organizationId_controlId_idx" ON "FindingLink"("organizationId", "controlId");

-- CreateIndex
CREATE INDEX "FindingLink_organizationId_exceptionId_idx" ON "FindingLink"("organizationId", "exceptionId");

-- CreateIndex
CREATE INDEX "FindingLink_organizationId_assetId_idx" ON "FindingLink"("organizationId", "assetId");

-- CreateIndex
CREATE UNIQUE INDEX "FindingLink_findingId_riskId_key" ON "FindingLink"("findingId", "riskId");

-- CreateIndex
CREATE UNIQUE INDEX "FindingLink_findingId_controlId_key" ON "FindingLink"("findingId", "controlId");

-- CreateIndex
CREATE UNIQUE INDEX "FindingLink_findingId_exceptionId_key" ON "FindingLink"("findingId", "exceptionId");

-- CreateIndex
CREATE UNIQUE INDEX "FindingLink_findingId_assetId_key" ON "FindingLink"("findingId", "assetId");

-- CreateIndex
CREATE INDEX "RemediationAction_organizationId_status_currentDueDate_idx" ON "RemediationAction"("organizationId", "status", "currentDueDate");

-- CreateIndex
CREATE INDEX "RemediationAction_organizationId_ownerId_idx" ON "RemediationAction"("organizationId", "ownerId");

-- CreateIndex
CREATE INDEX "RemediationAction_findingId_idx" ON "RemediationAction"("findingId");

-- CreateIndex
CREATE INDEX "RemediationAction_exceptionId_idx" ON "RemediationAction"("exceptionId");

-- CreateIndex
CREATE UNIQUE INDEX "RemediationAction_organizationId_actionNumber_key" ON "RemediationAction"("organizationId", "actionNumber");

-- CreateIndex
CREATE INDEX "RemediationDueDateChange_actionId_idx" ON "RemediationDueDateChange"("actionId");

-- CreateIndex
CREATE INDEX "RemediationDependency_dependsOnId_idx" ON "RemediationDependency"("dependsOnId");

-- CreateIndex
CREATE UNIQUE INDEX "RemediationDependency_actionId_dependsOnId_key" ON "RemediationDependency"("actionId", "dependsOnId");

-- AddForeignKey
ALTER TABLE "Finding" ADD CONSTRAINT "Finding_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Finding" ADD CONSTRAINT "Finding_businessUnitId_fkey" FOREIGN KEY ("businessUnitId") REFERENCES "BusinessUnit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Finding" ADD CONSTRAINT "Finding_legalEntityId_fkey" FOREIGN KEY ("legalEntityId") REFERENCES "LegalEntity"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Finding" ADD CONSTRAINT "Finding_regionId_fkey" FOREIGN KEY ("regionId") REFERENCES "Region"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Finding" ADD CONSTRAINT "Finding_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Finding" ADD CONSTRAINT "Finding_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Finding" ADD CONSTRAINT "Finding_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FindingLink" ADD CONSTRAINT "FindingLink_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FindingLink" ADD CONSTRAINT "FindingLink_findingId_fkey" FOREIGN KEY ("findingId") REFERENCES "Finding"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FindingLink" ADD CONSTRAINT "FindingLink_riskId_fkey" FOREIGN KEY ("riskId") REFERENCES "Risk"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FindingLink" ADD CONSTRAINT "FindingLink_controlId_fkey" FOREIGN KEY ("controlId") REFERENCES "Control"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FindingLink" ADD CONSTRAINT "FindingLink_exceptionId_fkey" FOREIGN KEY ("exceptionId") REFERENCES "Exception"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FindingLink" ADD CONSTRAINT "FindingLink_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FindingLink" ADD CONSTRAINT "FindingLink_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemediationAction" ADD CONSTRAINT "RemediationAction_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemediationAction" ADD CONSTRAINT "RemediationAction_findingId_fkey" FOREIGN KEY ("findingId") REFERENCES "Finding"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemediationAction" ADD CONSTRAINT "RemediationAction_exceptionId_fkey" FOREIGN KEY ("exceptionId") REFERENCES "Exception"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemediationAction" ADD CONSTRAINT "RemediationAction_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemediationAction" ADD CONSTRAINT "RemediationAction_completedById_fkey" FOREIGN KEY ("completedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemediationAction" ADD CONSTRAINT "RemediationAction_validatedById_fkey" FOREIGN KEY ("validatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemediationAction" ADD CONSTRAINT "RemediationAction_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemediationDueDateChange" ADD CONSTRAINT "RemediationDueDateChange_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemediationDueDateChange" ADD CONSTRAINT "RemediationDueDateChange_actionId_fkey" FOREIGN KEY ("actionId") REFERENCES "RemediationAction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemediationDueDateChange" ADD CONSTRAINT "RemediationDueDateChange_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemediationDependency" ADD CONSTRAINT "RemediationDependency_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemediationDependency" ADD CONSTRAINT "RemediationDependency_actionId_fkey" FOREIGN KEY ("actionId") REFERENCES "RemediationAction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemediationDependency" ADD CONSTRAINT "RemediationDependency_dependsOnId_fkey" FOREIGN KEY ("dependsOnId") REFERENCES "RemediationAction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemediationDependency" ADD CONSTRAINT "RemediationDependency_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Governance rules enforced in the database, independent of application code.

ALTER TABLE "Finding" ADD CONSTRAINT "Finding_number_format" CHECK ("findingNumber" ~ '^FND-[0-9]{4}-[0-9]{4,}$');
ALTER TABLE "Finding" ADD CONSTRAINT "Finding_text_valid"
  CHECK (length(btrim("title")) BETWEEN 3 AND 200 AND length(btrim("description")) >= 10);
ALTER TABLE "Finding" ADD CONSTRAINT "Finding_target_not_before_identified"
  CHECK ("targetDate" IS NULL OR "targetDate" >= "identifiedOn");
-- A closed finding records who closed it, when and why; an open one carries no closure.
ALTER TABLE "Finding" ADD CONSTRAINT "Finding_closure_matches_status"
  CHECK (
    ("status" = 'CLOSED') = (
      "closedAt" IS NOT NULL AND "closedById" IS NOT NULL
      AND "closureReason" IS NOT NULL AND length(btrim("closureReason")) > 0
    )
  );

-- Exactly the column named by the target type is set.
ALTER TABLE "FindingLink" ADD CONSTRAINT "FindingLink_target_matches_type"
  CHECK (
    num_nonnulls("riskId", "controlId", "exceptionId", "assetId") = 1
    AND ("targetType" = 'RISK') = ("riskId" IS NOT NULL)
    AND ("targetType" = 'CONTROL') = ("controlId" IS NOT NULL)
    AND ("targetType" = 'EXCEPTION') = ("exceptionId" IS NOT NULL)
    AND ("targetType" = 'ASSET') = ("assetId" IS NOT NULL)
  );
ALTER TABLE "FindingLink" ADD CONSTRAINT "FindingLink_proposal_is_risk"
  CHECK ("relation" <> 'PROPOSED_RISK' OR "targetType" = 'RISK');
-- A risk is proposed from at most one finding.
CREATE UNIQUE INDEX "FindingLink_one_proposal_per_risk" ON "FindingLink"("riskId") WHERE "relation" = 'PROPOSED_RISK';

ALTER TABLE "RemediationAction" ADD CONSTRAINT "RemediationAction_number_format" CHECK ("actionNumber" ~ '^RMD-[0-9]{4}-[0-9]{4,}$');
ALTER TABLE "RemediationAction" ADD CONSTRAINT "RemediationAction_one_parent" CHECK (num_nonnulls("findingId", "exceptionId") = 1);
ALTER TABLE "RemediationAction" ADD CONSTRAINT "RemediationAction_title_valid" CHECK (length(btrim("title")) BETWEEN 3 AND 200);
ALTER TABLE "RemediationAction" ADD CONSTRAINT "RemediationAction_estimates_valid" CHECK ("estimatedCost" IS NULL OR "estimatedCost" >= 0);
-- An action reported complete records who reported it, when, and what was done.
ALTER TABLE "RemediationAction" ADD CONSTRAINT "RemediationAction_completion_recorded"
  CHECK (
    "status" NOT IN ('COMPLETED_SELF_REPORTED', 'VALIDATED')
    OR (
      "completedAt" IS NOT NULL AND "completedById" IS NOT NULL
      AND "completionSummary" IS NOT NULL AND length(btrim("completionSummary")) > 0
      AND "completionEvidence" IS NOT NULL AND length(btrim("completionEvidence")) > 0
    )
  );
-- Validation is independent: not by the action owner and not by whoever reported completion.
ALTER TABLE "RemediationAction" ADD CONSTRAINT "RemediationAction_validation_segregation_of_duties"
  CHECK (
    "status" <> 'VALIDATED'
    OR (
      "validatedAt" IS NOT NULL AND "validatedById" IS NOT NULL
      AND "validatedById" <> "ownerId" AND "validatedById" <> "completedById"
    )
  );
ALTER TABLE "RemediationAction" ADD CONSTRAINT "RemediationAction_cancellation_requires_reason"
  CHECK ("status" <> 'CANCELLED' OR ("cancellationReason" IS NOT NULL AND length(btrim("cancellationReason")) > 0));

ALTER TABLE "RemediationDueDateChange" ADD CONSTRAINT "RemediationDueDateChange_real_change_with_reason"
  CHECK ("newDueDate" <> "previousDueDate" AND length(btrim("reason")) > 0);

ALTER TABLE "RemediationDependency" ADD CONSTRAINT "RemediationDependency_not_self" CHECK ("actionId" <> "dependsOnId");

CREATE OR REPLACE FUNCTION finding_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId")
     OR (NEW."ownerId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."ownerId" AND "organizationId" = NEW."organizationId"))
     OR (NEW."closedById" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."closedById" AND "organizationId" = NEW."organizationId")) THEN
    RAISE EXCEPTION 'A finding names people of its organization.';
  END IF;
  IF (NEW."businessUnitId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "BusinessUnit" WHERE "id" = NEW."businessUnitId" AND "organizationId" = NEW."organizationId"))
     OR (NEW."legalEntityId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "LegalEntity" WHERE "id" = NEW."legalEntityId" AND "organizationId" = NEW."organizationId"))
     OR (NEW."regionId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Region" WHERE "id" = NEW."regionId" AND "organizationId" = NEW."organizationId")) THEN
    RAISE EXCEPTION 'A finding is scoped to its own organization''s structure.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'OPEN' THEN
      RAISE EXCEPTION 'A finding starts open.';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."findingNumber" IS DISTINCT FROM OLD."findingNumber"
     OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'A finding keeps its organization, number and author.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER finding_integrity
  BEFORE INSERT OR UPDATE ON "Finding"
  FOR EACH ROW EXECUTE FUNCTION finding_integrity();

CREATE OR REPLACE FUNCTION finding_link_integrity() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."relation" = 'PROPOSED_RISK' THEN
      RAISE EXCEPTION 'The link to a risk proposed from a finding is kept.';
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'A finding link is never edited; remove it and link again.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "Finding" WHERE "id" = NEW."findingId" AND "organizationId" = NEW."organizationId")
     OR NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId")
     OR (NEW."riskId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Risk" WHERE "id" = NEW."riskId" AND "organizationId" = NEW."organizationId"))
     OR (NEW."controlId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Control" WHERE "id" = NEW."controlId" AND "organizationId" = NEW."organizationId"))
     OR (NEW."exceptionId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Exception" WHERE "id" = NEW."exceptionId" AND "organizationId" = NEW."organizationId"))
     OR (NEW."assetId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Asset" WHERE "id" = NEW."assetId" AND "organizationId" = NEW."organizationId")) THEN
    RAISE EXCEPTION 'A finding link joins records of one organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER finding_link_integrity
  BEFORE INSERT OR UPDATE OR DELETE ON "FindingLink"
  FOR EACH ROW EXECUTE FUNCTION finding_link_integrity();

CREATE OR REPLACE FUNCTION remediation_action_integrity() RETURNS trigger AS $$
BEGIN
  IF (NEW."findingId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Finding" WHERE "id" = NEW."findingId" AND "organizationId" = NEW."organizationId"))
     OR (NEW."exceptionId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Exception" WHERE "id" = NEW."exceptionId" AND "organizationId" = NEW."organizationId")) THEN
    RAISE EXCEPTION 'A remediation action belongs to a finding or exception of its organization.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."ownerId" AND "organizationId" = NEW."organizationId")
     OR NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId")
     OR (NEW."completedById" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."completedById" AND "organizationId" = NEW."organizationId"))
     OR (NEW."validatedById" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."validatedById" AND "organizationId" = NEW."organizationId")) THEN
    RAISE EXCEPTION 'A remediation action names people of its organization.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'PLANNED' OR NEW."currentDueDate" <> NEW."originalDueDate" THEN
      RAISE EXCEPTION 'A remediation action starts planned, due on its original due date.';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."originalDueDate" IS DISTINCT FROM OLD."originalDueDate" THEN
    RAISE EXCEPTION 'The original due date of a remediation action never changes.';
  END IF;
  IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."actionNumber" IS DISTINCT FROM OLD."actionNumber"
     OR NEW."findingId" IS DISTINCT FROM OLD."findingId"
     OR NEW."exceptionId" IS DISTINCT FROM OLD."exceptionId"
     OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'A remediation action keeps its organization, number, parent and author.';
  END IF;
  IF OLD."status" IN ('VALIDATED', 'CANCELLED') THEN
    RAISE EXCEPTION 'A validated or cancelled remediation action cannot change.';
  END IF;
  IF NEW."status" IS DISTINCT FROM OLD."status" AND NOT (
       (OLD."status" = 'PLANNED' AND NEW."status" IN ('IN_PROGRESS', 'COMPLETED_SELF_REPORTED', 'CANCELLED'))
    OR (OLD."status" = 'IN_PROGRESS' AND NEW."status" IN ('COMPLETED_SELF_REPORTED', 'CANCELLED'))
    OR (OLD."status" = 'COMPLETED_SELF_REPORTED' AND NEW."status" IN ('VALIDATED', 'IN_PROGRESS'))) THEN
    RAISE EXCEPTION 'That remediation status change is not allowed.';
  END IF;
  IF NEW."currentDueDate" IS DISTINCT FROM OLD."currentDueDate" AND NOT EXISTS (
       SELECT 1 FROM "RemediationDueDateChange"
        WHERE "actionId" = NEW."id" AND "previousDueDate" = OLD."currentDueDate" AND "newDueDate" = NEW."currentDueDate") THEN
    RAISE EXCEPTION 'A due date changes only with a recorded change and reason.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER remediation_action_integrity
  BEFORE INSERT OR UPDATE ON "RemediationAction"
  FOR EACH ROW EXECUTE FUNCTION remediation_action_integrity();

CREATE OR REPLACE FUNCTION remediation_due_date_change_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "RemediationAction" WHERE "id" = NEW."actionId" AND "organizationId" = NEW."organizationId")
     OR NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."changedById" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A due date change is of an action of its organization, by a person of that organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER remediation_due_date_change_integrity
  BEFORE INSERT ON "RemediationDueDateChange"
  FOR EACH ROW EXECUTE FUNCTION remediation_due_date_change_integrity();

-- A dependency joins two actions of one organization and never closes a cycle. The service checks
-- the same rule with the pure function and holds an organization lock while it adds one.
CREATE OR REPLACE FUNCTION remediation_dependency_integrity() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'A remediation dependency is never edited; remove it and add another.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "RemediationAction" WHERE "id" = NEW."actionId" AND "organizationId" = NEW."organizationId")
     OR NOT EXISTS (SELECT 1 FROM "RemediationAction" WHERE "id" = NEW."dependsOnId" AND "organizationId" = NEW."organizationId")
     OR NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A remediation dependency joins actions of one organization.';
  END IF;
  IF EXISTS (
    WITH RECURSIVE prerequisites("id") AS (
      SELECT "dependsOnId" FROM "RemediationDependency" WHERE "actionId" = NEW."dependsOnId"
      UNION
      SELECT d."dependsOnId" FROM "RemediationDependency" d JOIN prerequisites p ON d."actionId" = p."id"
    )
    SELECT 1 FROM prerequisites WHERE "id" = NEW."actionId"
  ) THEN
    RAISE EXCEPTION 'That dependency would form a cycle.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER remediation_dependency_integrity
  BEFORE INSERT OR UPDATE ON "RemediationDependency"
  FOR EACH ROW EXECUTE FUNCTION remediation_dependency_integrity();

-- Due date changes are append-only for the runtime role, and findings and actions are never deleted.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crip_app') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON "RemediationDueDateChange" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "Finding" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "RemediationAction" FROM crip_app;
    REVOKE UPDATE, TRUNCATE ON "FindingLink" FROM crip_app;
    REVOKE UPDATE, TRUNCATE ON "RemediationDependency" FROM crip_app;
  END IF;
END
$$;
