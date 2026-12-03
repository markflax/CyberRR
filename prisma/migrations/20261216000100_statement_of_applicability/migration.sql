-- G13 Statement of Applicability (ADR-034). Additive: new tables for statements, entries, their risk
-- and evidence links and publications, and a third subject (the statement) on record versions and
-- workflow runs. Rollback: prisma/rollback/20261216000100_statement_of_applicability.sql.

-- AlterTable
ALTER TABLE "RecordVersion" ADD COLUMN     "soaId" TEXT;

-- AlterTable
ALTER TABLE "WorkflowInstance" ADD COLUMN     "soaId" TEXT;

-- CreateTable
CREATE TABLE "StatementOfApplicability" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "frameworkVersionId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "scopeStatement" TEXT NOT NULL,
    "status" "SoaStatus" NOT NULL DEFAULT 'DRAFT',
    "licenceAttestation" TEXT,
    "licenceAttestedById" TEXT,
    "licenceAttestedAt" TIMESTAMPTZ(6),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "StatementOfApplicability_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SoaEntry" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "soaId" TEXT NOT NULL,
    "requirementId" TEXT,
    "controlId" TEXT,
    "reference" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "description" TEXT,
    "applicability" "SoaApplicability",
    "inclusionJustification" TEXT,
    "exclusionJustification" TEXT,
    "implementationStatus" "SoaImplementationStatus",
    "ownerId" TEXT,
    "reviewDueOn" DATE,
    "removedAt" TIMESTAMPTZ(6),
    "removedById" TEXT,
    "removalReason" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "SoaEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SoaEntryRisk" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "riskId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMPTZ(6),
    "removedById" TEXT,

    CONSTRAINT "SoaEntryRisk_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SoaEntryEvidence" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "evidenceId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMPTZ(6),
    "removedById" TEXT,

    CONSTRAINT "SoaEntryEvidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SoaPublication" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "soaId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "recordVersionId" TEXT NOT NULL,
    "contentSha256" CHAR(64) NOT NULL,
    "publishedById" TEXT NOT NULL,
    "publishedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "SoaPublication_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StatementOfApplicability_organizationId_idx" ON "StatementOfApplicability"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "StatementOfApplicability_organizationId_frameworkVersionId_key" ON "StatementOfApplicability"("organizationId", "frameworkVersionId");

-- CreateIndex
CREATE INDEX "SoaEntry_organizationId_idx" ON "SoaEntry"("organizationId");

-- CreateIndex
CREATE INDEX "SoaEntry_soaId_sortOrder_idx" ON "SoaEntry"("soaId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "SoaEntry_soaId_requirementId_key" ON "SoaEntry"("soaId", "requirementId");

-- CreateIndex
CREATE INDEX "SoaEntry_controlId_idx" ON "SoaEntry"("controlId");

-- CreateIndex
CREATE INDEX "SoaEntryRisk_entryId_idx" ON "SoaEntryRisk"("entryId");

-- CreateIndex
CREATE INDEX "SoaEntryRisk_riskId_idx" ON "SoaEntryRisk"("riskId");

-- CreateIndex
CREATE INDEX "SoaEntryRisk_organizationId_idx" ON "SoaEntryRisk"("organizationId");

-- CreateIndex
CREATE INDEX "SoaEntryEvidence_entryId_idx" ON "SoaEntryEvidence"("entryId");

-- CreateIndex
CREATE INDEX "SoaEntryEvidence_evidenceId_idx" ON "SoaEntryEvidence"("evidenceId");

-- CreateIndex
CREATE INDEX "SoaEntryEvidence_organizationId_idx" ON "SoaEntryEvidence"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "SoaPublication_recordVersionId_key" ON "SoaPublication"("recordVersionId");

-- CreateIndex
CREATE INDEX "SoaPublication_organizationId_idx" ON "SoaPublication"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "SoaPublication_soaId_version_key" ON "SoaPublication"("soaId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "RecordVersion_soaId_version_key" ON "RecordVersion"("soaId", "version");

-- CreateIndex
CREATE INDEX "WorkflowInstance_soaId_idx" ON "WorkflowInstance"("soaId");

-- AddForeignKey
ALTER TABLE "RecordVersion" ADD CONSTRAINT "RecordVersion_soaId_fkey" FOREIGN KEY ("soaId") REFERENCES "StatementOfApplicability"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_soaId_fkey" FOREIGN KEY ("soaId") REFERENCES "StatementOfApplicability"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StatementOfApplicability" ADD CONSTRAINT "StatementOfApplicability_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StatementOfApplicability" ADD CONSTRAINT "StatementOfApplicability_frameworkVersionId_fkey" FOREIGN KEY ("frameworkVersionId") REFERENCES "FrameworkVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StatementOfApplicability" ADD CONSTRAINT "StatementOfApplicability_licenceAttestedById_fkey" FOREIGN KEY ("licenceAttestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StatementOfApplicability" ADD CONSTRAINT "StatementOfApplicability_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoaEntry" ADD CONSTRAINT "SoaEntry_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoaEntry" ADD CONSTRAINT "SoaEntry_soaId_fkey" FOREIGN KEY ("soaId") REFERENCES "StatementOfApplicability"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoaEntry" ADD CONSTRAINT "SoaEntry_requirementId_fkey" FOREIGN KEY ("requirementId") REFERENCES "FrameworkRequirement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoaEntry" ADD CONSTRAINT "SoaEntry_controlId_fkey" FOREIGN KEY ("controlId") REFERENCES "Control"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoaEntry" ADD CONSTRAINT "SoaEntry_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoaEntry" ADD CONSTRAINT "SoaEntry_removedById_fkey" FOREIGN KEY ("removedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoaEntry" ADD CONSTRAINT "SoaEntry_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoaEntry" ADD CONSTRAINT "SoaEntry_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoaEntryRisk" ADD CONSTRAINT "SoaEntryRisk_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoaEntryRisk" ADD CONSTRAINT "SoaEntryRisk_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "SoaEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoaEntryRisk" ADD CONSTRAINT "SoaEntryRisk_riskId_fkey" FOREIGN KEY ("riskId") REFERENCES "Risk"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoaEntryRisk" ADD CONSTRAINT "SoaEntryRisk_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoaEntryRisk" ADD CONSTRAINT "SoaEntryRisk_removedById_fkey" FOREIGN KEY ("removedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoaEntryEvidence" ADD CONSTRAINT "SoaEntryEvidence_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoaEntryEvidence" ADD CONSTRAINT "SoaEntryEvidence_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "SoaEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoaEntryEvidence" ADD CONSTRAINT "SoaEntryEvidence_evidenceId_fkey" FOREIGN KEY ("evidenceId") REFERENCES "Evidence"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoaEntryEvidence" ADD CONSTRAINT "SoaEntryEvidence_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoaEntryEvidence" ADD CONSTRAINT "SoaEntryEvidence_removedById_fkey" FOREIGN KEY ("removedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoaPublication" ADD CONSTRAINT "SoaPublication_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoaPublication" ADD CONSTRAINT "SoaPublication_soaId_fkey" FOREIGN KEY ("soaId") REFERENCES "StatementOfApplicability"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoaPublication" ADD CONSTRAINT "SoaPublication_recordVersionId_fkey" FOREIGN KEY ("recordVersionId") REFERENCES "RecordVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoaPublication" ADD CONSTRAINT "SoaPublication_publishedById_fkey" FOREIGN KEY ("publishedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ─────────────────────────── Statements ───────────────────────────

ALTER TABLE "StatementOfApplicability" ADD CONSTRAINT "StatementOfApplicability_text_valid"
  CHECK (
    length(btrim("title")) BETWEEN 3 AND 200
    AND length(btrim("scopeStatement")) BETWEEN 10 AND 4000
  );

-- A licence attestation says what licence the organization holds, in at least 20 characters, and
-- records who made it and when.
ALTER TABLE "StatementOfApplicability" ADD CONSTRAINT "StatementOfApplicability_attestation_valid"
  CHECK (
    ("licenceAttestation" IS NULL AND "licenceAttestedById" IS NULL AND "licenceAttestedAt" IS NULL)
    OR ("licenceAttestation" IS NOT NULL AND length(btrim("licenceAttestation")) BETWEEN 20 AND 2000
        AND "licenceAttestedById" IS NOT NULL AND "licenceAttestedAt" IS NOT NULL)
  );

-- A statement is of a framework version of its organization and keeps it. An attestation, once
-- made, is never changed or removed. A statement goes into review only with a run in progress, and
-- is created in draft.
CREATE OR REPLACE FUNCTION soa_integrity() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM "FrameworkVersion" WHERE "id" = NEW."frameworkVersionId" AND "organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'A Statement of Applicability is of a framework version of its organization.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'A Statement of Applicability is created by a person of its organization.';
    END IF;
    IF NEW."status" <> 'DRAFT' THEN
      RAISE EXCEPTION 'A Statement of Applicability is created in draft.';
    END IF;
  ELSE
    IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
       OR NEW."frameworkVersionId" IS DISTINCT FROM OLD."frameworkVersionId"
       OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
       OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
      RAISE EXCEPTION 'A Statement of Applicability keeps its organization, framework version and creator.';
    END IF;
    IF OLD."licenceAttestation" IS NOT NULL AND (
         NEW."licenceAttestation" IS DISTINCT FROM OLD."licenceAttestation"
         OR NEW."licenceAttestedById" IS DISTINCT FROM OLD."licenceAttestedById"
         OR NEW."licenceAttestedAt" IS DISTINCT FROM OLD."licenceAttestedAt") THEN
      RAISE EXCEPTION 'A licence attestation cannot be changed or removed.';
    END IF;
    IF NEW."status" = 'IN_REVIEW' AND OLD."status" <> 'IN_REVIEW' AND NOT EXISTS (
         SELECT 1 FROM "WorkflowInstance" WHERE "soaId" = NEW."id" AND "status" = 'IN_PROGRESS') THEN
      RAISE EXCEPTION 'A Statement of Applicability goes into review only with an approval run in progress.';
    END IF;
    IF OLD."status" = 'IN_REVIEW' AND (
         NEW."title" IS DISTINCT FROM OLD."title"
         OR NEW."scopeStatement" IS DISTINCT FROM OLD."scopeStatement"
         OR NEW."licenceAttestation" IS DISTINCT FROM OLD."licenceAttestation") THEN
      RAISE EXCEPTION 'A Statement of Applicability in review cannot be edited.';
    END IF;
  END IF;
  IF NEW."licenceAttestedById" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "User" WHERE "id" = NEW."licenceAttestedById" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A licence is attested by a person of the organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER soa_integrity
  BEFORE INSERT OR UPDATE ON "StatementOfApplicability"
  FOR EACH ROW EXECUTE FUNCTION soa_integrity();

-- ─────────────────────────── Entries ───────────────────────────

-- An entry is for one framework requirement or one organization control, never both.
ALTER TABLE "SoaEntry" ADD CONSTRAINT "SoaEntry_one_source"
  CHECK (("requirementId" IS NULL) <> ("controlId" IS NULL));

ALTER TABLE "SoaEntry" ADD CONSTRAINT "SoaEntry_text_valid"
  CHECK (
    length(btrim("reference")) BETWEEN 1 AND 64
    AND ("description" IS NULL OR length("description") <= 4000)
    AND ("inclusionJustification" IS NULL OR length(btrim("inclusionJustification")) BETWEEN 10 AND 2000)
    AND ("exclusionJustification" IS NULL OR length(btrim("exclusionJustification")) BETWEEN 10 AND 2000)
  );

-- A justification matches the decision: an applicable entry has no exclusion justification and a
-- not-applicable entry has no inclusion justification or implementation status.
ALTER TABLE "SoaEntry" ADD CONSTRAINT "SoaEntry_justification_matches_decision"
  CHECK (
    ("applicability" IS DISTINCT FROM 'APPLICABLE' OR "exclusionJustification" IS NULL)
    AND ("applicability" IS DISTINCT FROM 'NOT_APPLICABLE' OR ("inclusionJustification" IS NULL AND "implementationStatus" IS NULL))
  );

-- Only an organization control is removed, by a named person, with a reason. Framework
-- requirements stay in the statement and are marked not applicable instead.
ALTER TABLE "SoaEntry" ADD CONSTRAINT "SoaEntry_removal_valid"
  CHECK (
    ("removedAt" IS NULL AND "removedById" IS NULL AND "removalReason" IS NULL)
    OR ("removedAt" IS NOT NULL AND "removedById" IS NOT NULL AND "controlId" IS NOT NULL
        AND length(btrim("removalReason")) BETWEEN 10 AND 2000)
  );

-- An entry belongs to a statement of its organization; a requirement entry is for a requirement of
-- the statement's framework version; controls and people are of the same organization. An entry
-- keeps its statement, source and reference, cannot change while the statement is in review, and a
-- removed entry cannot change.
CREATE OR REPLACE FUNCTION soa_entry_integrity() RETURNS trigger AS $$
DECLARE
  s RECORD;
BEGIN
  SELECT "organizationId", "frameworkVersionId", "status" INTO s FROM "StatementOfApplicability" WHERE "id" = NEW."soaId";
  IF NOT FOUND OR s."organizationId" <> NEW."organizationId" THEN
    RAISE EXCEPTION 'An entry belongs to a Statement of Applicability of its organization.';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
       OR NEW."soaId" IS DISTINCT FROM OLD."soaId"
       OR NEW."requirementId" IS DISTINCT FROM OLD."requirementId"
       OR NEW."controlId" IS DISTINCT FROM OLD."controlId"
       OR NEW."reference" IS DISTINCT FROM OLD."reference"
       OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
       OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
      RAISE EXCEPTION 'An entry keeps its statement, source and reference.';
    END IF;
    IF OLD."removedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'A removed entry cannot change.';
    END IF;
  END IF;
  IF s."status" = 'IN_REVIEW' THEN
    RAISE EXCEPTION 'A Statement of Applicability in review cannot be edited.';
  END IF;
  IF NEW."requirementId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "FrameworkRequirement" WHERE "id" = NEW."requirementId" AND "frameworkVersionId" = s."frameworkVersionId") THEN
    RAISE EXCEPTION 'An entry is for a requirement of the statement''s framework version.';
  END IF;
  IF NEW."controlId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Control" WHERE "id" = NEW."controlId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'An entry is for a control of its organization.';
  END IF;
  IF EXISTS (
       SELECT 1 FROM unnest(ARRAY[NEW."ownerId", NEW."createdById", NEW."updatedById", NEW."removedById"]) AS p(id)
        WHERE p.id IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM "User" u WHERE u."id" = p.id AND u."organizationId" = NEW."organizationId")) THEN
    RAISE EXCEPTION 'An entry names people of its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER soa_entry_integrity
  BEFORE INSERT OR UPDATE ON "SoaEntry"
  FOR EACH ROW EXECUTE FUNCTION soa_entry_integrity();

-- One active entry per organization control; a removed control can be added again.
CREATE UNIQUE INDEX "SoaEntry_one_active_per_control"
  ON "SoaEntry"("soaId", "controlId") WHERE "controlId" IS NOT NULL AND "removedAt" IS NULL;

-- ─────────────────────────── Risk and evidence links ───────────────────────────

ALTER TABLE "SoaEntryRisk" ADD CONSTRAINT "SoaEntryRisk_removal_valid"
  CHECK (("removedAt" IS NULL) = ("removedById" IS NULL));

ALTER TABLE "SoaEntryEvidence" ADD CONSTRAINT "SoaEntryEvidence_removal_valid"
  CHECK (("removedAt" IS NULL) = ("removedById" IS NULL));

-- One active link per entry and risk, and per entry and evidence item.
CREATE UNIQUE INDEX "SoaEntryRisk_one_active"
  ON "SoaEntryRisk"("entryId", "riskId") WHERE "removedAt" IS NULL;

CREATE UNIQUE INDEX "SoaEntryEvidence_one_active"
  ON "SoaEntryEvidence"("entryId", "evidenceId") WHERE "removedAt" IS NULL;

-- A link joins an active entry and a record of the same organization while the statement is not in
-- review. It keeps both ends and is removed once, never restored.
CREATE OR REPLACE FUNCTION soa_entry_risk_integrity() RETURNS trigger AS $$
DECLARE
  e RECORD;
BEGIN
  SELECT en."organizationId", en."removedAt", st."status" INTO e
    FROM "SoaEntry" en JOIN "StatementOfApplicability" st ON st."id" = en."soaId"
   WHERE en."id" = NEW."entryId";
  IF NOT FOUND OR e."organizationId" <> NEW."organizationId" THEN
    RAISE EXCEPTION 'A link is to an entry of its organization.';
  END IF;
  IF e."status" = 'IN_REVIEW' THEN
    RAISE EXCEPTION 'A Statement of Applicability in review cannot be edited.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "Risk" WHERE "id" = NEW."riskId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A link is to a risk of its organization.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF e."removedAt" IS NOT NULL OR NEW."removedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'A link is made to an active entry, and is made active.';
    END IF;
  ELSE
    IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
       OR NEW."entryId" IS DISTINCT FROM OLD."entryId"
       OR NEW."riskId" IS DISTINCT FROM OLD."riskId"
       OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
       OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
      RAISE EXCEPTION 'A link keeps its entry and record.';
    END IF;
    IF OLD."removedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'A removed link cannot change.';
    END IF;
  END IF;
  IF EXISTS (
       SELECT 1 FROM unnest(ARRAY[NEW."createdById", NEW."removedById"]) AS p(id)
        WHERE p.id IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM "User" u WHERE u."id" = p.id AND u."organizationId" = NEW."organizationId")) THEN
    RAISE EXCEPTION 'A link names people of its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER soa_entry_risk_integrity
  BEFORE INSERT OR UPDATE ON "SoaEntryRisk"
  FOR EACH ROW EXECUTE FUNCTION soa_entry_risk_integrity();

CREATE OR REPLACE FUNCTION soa_entry_evidence_integrity() RETURNS trigger AS $$
DECLARE
  e RECORD;
BEGIN
  SELECT en."organizationId", en."removedAt", st."status" INTO e
    FROM "SoaEntry" en JOIN "StatementOfApplicability" st ON st."id" = en."soaId"
   WHERE en."id" = NEW."entryId";
  IF NOT FOUND OR e."organizationId" <> NEW."organizationId" THEN
    RAISE EXCEPTION 'A link is to an entry of its organization.';
  END IF;
  IF e."status" = 'IN_REVIEW' THEN
    RAISE EXCEPTION 'A Statement of Applicability in review cannot be edited.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "Evidence" WHERE "id" = NEW."evidenceId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A link is to evidence of its organization.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF e."removedAt" IS NOT NULL OR NEW."removedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'A link is made to an active entry, and is made active.';
    END IF;
  ELSE
    IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
       OR NEW."entryId" IS DISTINCT FROM OLD."entryId"
       OR NEW."evidenceId" IS DISTINCT FROM OLD."evidenceId"
       OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
       OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
      RAISE EXCEPTION 'A link keeps its entry and record.';
    END IF;
    IF OLD."removedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'A removed link cannot change.';
    END IF;
  END IF;
  IF EXISTS (
       SELECT 1 FROM unnest(ARRAY[NEW."createdById", NEW."removedById"]) AS p(id)
        WHERE p.id IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM "User" u WHERE u."id" = p.id AND u."organizationId" = NEW."organizationId")) THEN
    RAISE EXCEPTION 'A link names people of its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER soa_entry_evidence_integrity
  BEFORE INSERT OR UPDATE ON "SoaEntryEvidence"
  FOR EACH ROW EXECUTE FUNCTION soa_entry_evidence_integrity();

-- ─────────────────────────── Publications ───────────────────────────

ALTER TABLE "SoaPublication" ADD CONSTRAINT "SoaPublication_version_positive"
  CHECK ("version" >= 1 AND "contentSha256" ~ '^[0-9a-f]{64}$');

-- A publication is the approved record version of its statement, with the same hash, numbered one
-- after the last. Publications are never updated or deleted (privileges below).
CREATE OR REPLACE FUNCTION soa_publication_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (
       SELECT 1 FROM "RecordVersion" rv
        WHERE rv."id" = NEW."recordVersionId" AND rv."soaId" = NEW."soaId"
          AND rv."organizationId" = NEW."organizationId" AND rv."contentSha256" = NEW."contentSha256") THEN
    RAISE EXCEPTION 'A publication is a record version of its Statement of Applicability, with its hash.';
  END IF;
  IF NOT EXISTS (
       SELECT 1 FROM "WorkflowInstance"
        WHERE "recordVersionId" = NEW."recordVersionId" AND "soaId" = NEW."soaId" AND "status" = 'APPROVED') THEN
    RAISE EXCEPTION 'Only an approved record version is published.';
  END IF;
  IF NEW."version" <> COALESCE((SELECT max("version") FROM "SoaPublication" WHERE "soaId" = NEW."soaId"), 0) + 1 THEN
    RAISE EXCEPTION 'Publications are numbered in order.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."publishedById" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A publication is recorded by a person of its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER soa_publication_integrity
  BEFORE INSERT ON "SoaPublication"
  FOR EACH ROW EXECUTE FUNCTION soa_publication_integrity();

-- ─────────────────────────── Workflow engine: the statement subject ───────────────────────────

-- Record versions and runs point at exactly the record their type names. Replaces the G10 checks;
-- existing rows (policy versions and mappings) satisfy both.
ALTER TABLE "RecordVersion" DROP CONSTRAINT "RecordVersion_subject_matches_type";
ALTER TABLE "RecordVersion" ADD CONSTRAINT "RecordVersion_subject_matches_type"
  CHECK (
    ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL_MAPPING') = ("mappingId" IS NOT NULL)
    AND ("subjectType" = 'STATEMENT_OF_APPLICABILITY') = ("soaId" IS NOT NULL)
  );

ALTER TABLE "WorkflowInstance" DROP CONSTRAINT "WorkflowInstance_subject_matches_type";
ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_subject_matches_type"
  CHECK (
    ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL_MAPPING') = ("mappingId" IS NOT NULL)
    AND ("subjectType" = 'STATEMENT_OF_APPLICABILITY') = ("soaId" IS NOT NULL)
  );

-- One run in progress per statement.
CREATE UNIQUE INDEX "WorkflowInstance_one_in_progress_per_soa"
  ON "WorkflowInstance"("soaId") WHERE "status" = 'IN_PROGRESS';

-- Extends the G10 rule: a record version is of a policy version, mapping or statement in its
-- organization.
CREATE OR REPLACE FUNCTION record_version_same_organization() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A record version is created by a person of its organization.';
  END IF;
  IF NEW."policyVersionId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "PolicyVersion" WHERE "id" = NEW."policyVersionId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A record version is of a record in its organization.';
  END IF;
  IF NEW."mappingId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "ControlRequirementMapping" WHERE "id" = NEW."mappingId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A record version is of a record in its organization.';
  END IF;
  IF NEW."soaId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "StatementOfApplicability" WHERE "id" = NEW."soaId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A record version is of a record in its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- A statement's run is for the statement its record version snapshots, starts while the statement
-- is a draft, and keeps it.
CREATE OR REPLACE FUNCTION workflow_instance_soa() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW."soaId" IS DISTINCT FROM OLD."soaId" THEN
      RAISE EXCEPTION 'A workflow run keeps its record.';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."soaId" IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM "RecordVersion" WHERE "id" = NEW."recordVersionId" AND "soaId" = NEW."soaId") THEN
      RAISE EXCEPTION 'A workflow run is for the record its record version snapshots.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "StatementOfApplicability" WHERE "id" = NEW."soaId" AND "status" = 'DRAFT') THEN
      RAISE EXCEPTION 'A Statement of Applicability is submitted for approval from draft.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER workflow_instance_soa
  BEFORE INSERT OR UPDATE ON "WorkflowInstance"
  FOR EACH ROW EXECUTE FUNCTION workflow_instance_soa();

-- ─────────────────────────── Privileges ───────────────────────────

-- Publications are append-only for the application role. Statements, entries and links are never
-- deleted by it: entries and links are removed by marking them.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crip_app') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON "SoaPublication" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "StatementOfApplicability" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "SoaEntry" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "SoaEntryRisk" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "SoaEntryEvidence" FROM crip_app;
  END IF;
END
$$;

-- ─────────────────────────── Default approval workflow ───────────────────────────

-- Existing organizations get the default Statement of Applicability definition (DEFAULT_SOA_WORKFLOW
-- in src/server/domains/soa/workflow.ts), as canonical JSON with its SHA-256; a unit test keeps the
-- two in step. Idempotent.
INSERT INTO "WorkflowDefinitionVersion"
  ("id", "organizationId", "recordType", "version", "status", "isActive", "definition", "definitionSha256", "changeSummary", "effectiveFrom")
SELECT gen_random_uuid()::text, o."id", 'STATEMENT_OF_APPLICABILITY', 1, 'ACTIVE', true,
       '{"requiredFields":{"SUBMIT":["scopeStatement"]},"segregation":{"exclude":["SUBMITTER","AUTHOR"]},"stages":[{"escalateTo":[],"key":"approval","label":"Statement of Applicability approval","slaDays":10,"steps":[{"approvers":{"roles":["CISO"]},"key":"soa_approval","label":"Statement of Applicability approval"}]}]}'::jsonb,
       'ee12a7cb4dc6febaf1793abc42df9081d861eb382f47e4f102943ba8207535e4',
       'Default Statement of Applicability approval: one approval by the CISO, who did not submit or edit it.',
       CURRENT_TIMESTAMP
  FROM "Organization" o
 WHERE NOT EXISTS (
   SELECT 1 FROM "WorkflowDefinitionVersion" d WHERE d."organizationId" = o."id" AND d."recordType" = 'STATEMENT_OF_APPLICABILITY');
