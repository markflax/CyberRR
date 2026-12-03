-- G10 framework library, mapping and compliance obligations (ADR-031). Additive: eight new tables,
-- a mapping column on the workflow engine's record-version and run tables, their rules, and the
-- default mapping approval definition for every existing organization. No existing row changes.

-- AlterTable
ALTER TABLE "RecordVersion" ADD COLUMN     "mappingId" TEXT;

-- AlterTable
ALTER TABLE "WorkflowInstance" ADD COLUMN     "mappingId" TEXT;

-- CreateTable
CREATE TABLE "Framework" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "FrameworkKind" NOT NULL,
    "publisher" TEXT,
    "description" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Framework_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FrameworkVersion" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "frameworkId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "status" "ChangeStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "licenceType" "FrameworkLicence" NOT NULL,
    "contentScope" "FrameworkContentScope" NOT NULL,
    "attribution" TEXT,
    "sourceName" TEXT,
    "sourceUrl" TEXT,
    "sourceVersion" TEXT,
    "publishedOn" DATE,
    "importFormat" "FrameworkImportFormat" NOT NULL,
    "contentSha256" CHAR(64) NOT NULL,
    "requirementCount" INTEGER NOT NULL,
    "licenceAttestation" TEXT,
    "importedById" TEXT NOT NULL,
    "importedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMPTZ(6),
    "decisionRationale" TEXT,
    "supersededAt" TIMESTAMPTZ(6),

    CONSTRAINT "FrameworkVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FrameworkRequirement" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "frameworkVersionId" TEXT NOT NULL,
    "identifier" TEXT NOT NULL,
    "title" TEXT,
    "description" TEXT,
    "parentId" TEXT,
    "category" TEXT,
    "sourceReference" TEXT,
    "sortOrder" INTEGER NOT NULL,

    CONSTRAINT "FrameworkRequirement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RequirementSuccession" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "fromRequirementId" TEXT NOT NULL,
    "toRequirementId" TEXT,
    "relation" "RequirementSuccessionRelation" NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RequirementSuccession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FrameworkApplicability" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "frameworkId" TEXT NOT NULL,
    "status" "FrameworkApplicabilityStatus" NOT NULL,
    "justification" TEXT NOT NULL,
    "scopeDescription" TEXT,
    "decidedById" TEXT NOT NULL,
    "decidedAt" TIMESTAMPTZ(6) NOT NULL,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "FrameworkApplicability_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ControlRequirementMapping" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "controlId" TEXT NOT NULL,
    "requirementId" TEXT NOT NULL,
    "coverage" "MappingCoverage" NOT NULL DEFAULT 'PENDING_VALIDATION',
    "rationale" TEXT,
    "status" "MappingStatus" NOT NULL DEFAULT 'DRAFT',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastEditedById" TEXT NOT NULL,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMPTZ(6),
    "approvedRecordVersionId" TEXT,
    "retiredById" TEXT,
    "retiredAt" TIMESTAMPTZ(6),
    "retirementReason" TEXT,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "ControlRequirementMapping_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ObligationDetail" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "requirementId" TEXT NOT NULL,
    "regulator" TEXT NOT NULL,
    "jurisdiction" TEXT NOT NULL,
    "obligationType" "ObligationType" NOT NULL,
    "note" TEXT,
    "ownerId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "ObligationDetail_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ObligationDeadline" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "obligationDetailId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "kind" "DeadlineKind" NOT NULL,
    "periodValue" INTEGER,
    "periodUnit" "DeadlinePeriodUnit",
    "trigger" TEXT,
    "recurrenceMonths" INTEGER,
    "nextDueOn" DATE,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retiredAt" TIMESTAMPTZ(6),
    "retiredById" TEXT,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "ObligationDeadline_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Framework_organizationId_key_key" ON "Framework"("organizationId", "key");

-- CreateIndex
CREATE INDEX "FrameworkVersion_organizationId_status_idx" ON "FrameworkVersion"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "FrameworkVersion_frameworkId_label_key" ON "FrameworkVersion"("frameworkId", "label");

-- CreateIndex
CREATE INDEX "FrameworkRequirement_frameworkVersionId_sortOrder_idx" ON "FrameworkRequirement"("frameworkVersionId", "sortOrder");

-- CreateIndex
CREATE INDEX "FrameworkRequirement_organizationId_idx" ON "FrameworkRequirement"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "FrameworkRequirement_frameworkVersionId_identifier_key" ON "FrameworkRequirement"("frameworkVersionId", "identifier");

-- CreateIndex
CREATE INDEX "RequirementSuccession_toRequirementId_idx" ON "RequirementSuccession"("toRequirementId");

-- CreateIndex
CREATE INDEX "RequirementSuccession_organizationId_idx" ON "RequirementSuccession"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "RequirementSuccession_fromRequirementId_toRequirementId_key" ON "RequirementSuccession"("fromRequirementId", "toRequirementId");

-- CreateIndex
CREATE UNIQUE INDEX "FrameworkApplicability_frameworkId_key" ON "FrameworkApplicability"("frameworkId");

-- CreateIndex
CREATE INDEX "FrameworkApplicability_organizationId_idx" ON "FrameworkApplicability"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "ControlRequirementMapping_approvedRecordVersionId_key" ON "ControlRequirementMapping"("approvedRecordVersionId");

-- CreateIndex
CREATE INDEX "ControlRequirementMapping_organizationId_status_idx" ON "ControlRequirementMapping"("organizationId", "status");

-- CreateIndex
CREATE INDEX "ControlRequirementMapping_controlId_idx" ON "ControlRequirementMapping"("controlId");

-- CreateIndex
CREATE INDEX "ControlRequirementMapping_requirementId_idx" ON "ControlRequirementMapping"("requirementId");

-- CreateIndex
CREATE UNIQUE INDEX "ObligationDetail_requirementId_key" ON "ObligationDetail"("requirementId");

-- CreateIndex
CREATE INDEX "ObligationDetail_organizationId_idx" ON "ObligationDetail"("organizationId");

-- CreateIndex
CREATE INDEX "ObligationDeadline_obligationDetailId_idx" ON "ObligationDeadline"("obligationDetailId");

-- CreateIndex
CREATE INDEX "ObligationDeadline_organizationId_nextDueOn_idx" ON "ObligationDeadline"("organizationId", "nextDueOn");

-- CreateIndex
CREATE UNIQUE INDEX "RecordVersion_mappingId_version_key" ON "RecordVersion"("mappingId", "version");

-- CreateIndex
CREATE INDEX "WorkflowInstance_mappingId_idx" ON "WorkflowInstance"("mappingId");

-- AddForeignKey
ALTER TABLE "RecordVersion" ADD CONSTRAINT "RecordVersion_mappingId_fkey" FOREIGN KEY ("mappingId") REFERENCES "ControlRequirementMapping"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_mappingId_fkey" FOREIGN KEY ("mappingId") REFERENCES "ControlRequirementMapping"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Framework" ADD CONSTRAINT "Framework_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Framework" ADD CONSTRAINT "Framework_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FrameworkVersion" ADD CONSTRAINT "FrameworkVersion_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FrameworkVersion" ADD CONSTRAINT "FrameworkVersion_frameworkId_fkey" FOREIGN KEY ("frameworkId") REFERENCES "Framework"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FrameworkVersion" ADD CONSTRAINT "FrameworkVersion_importedById_fkey" FOREIGN KEY ("importedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FrameworkVersion" ADD CONSTRAINT "FrameworkVersion_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FrameworkRequirement" ADD CONSTRAINT "FrameworkRequirement_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FrameworkRequirement" ADD CONSTRAINT "FrameworkRequirement_frameworkVersionId_fkey" FOREIGN KEY ("frameworkVersionId") REFERENCES "FrameworkVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FrameworkRequirement" ADD CONSTRAINT "FrameworkRequirement_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "FrameworkRequirement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequirementSuccession" ADD CONSTRAINT "RequirementSuccession_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequirementSuccession" ADD CONSTRAINT "RequirementSuccession_fromRequirementId_fkey" FOREIGN KEY ("fromRequirementId") REFERENCES "FrameworkRequirement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequirementSuccession" ADD CONSTRAINT "RequirementSuccession_toRequirementId_fkey" FOREIGN KEY ("toRequirementId") REFERENCES "FrameworkRequirement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FrameworkApplicability" ADD CONSTRAINT "FrameworkApplicability_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FrameworkApplicability" ADD CONSTRAINT "FrameworkApplicability_frameworkId_fkey" FOREIGN KEY ("frameworkId") REFERENCES "Framework"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FrameworkApplicability" ADD CONSTRAINT "FrameworkApplicability_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlRequirementMapping" ADD CONSTRAINT "ControlRequirementMapping_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlRequirementMapping" ADD CONSTRAINT "ControlRequirementMapping_controlId_fkey" FOREIGN KEY ("controlId") REFERENCES "Control"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlRequirementMapping" ADD CONSTRAINT "ControlRequirementMapping_requirementId_fkey" FOREIGN KEY ("requirementId") REFERENCES "FrameworkRequirement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlRequirementMapping" ADD CONSTRAINT "ControlRequirementMapping_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlRequirementMapping" ADD CONSTRAINT "ControlRequirementMapping_lastEditedById_fkey" FOREIGN KEY ("lastEditedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlRequirementMapping" ADD CONSTRAINT "ControlRequirementMapping_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlRequirementMapping" ADD CONSTRAINT "ControlRequirementMapping_approvedRecordVersionId_fkey" FOREIGN KEY ("approvedRecordVersionId") REFERENCES "RecordVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlRequirementMapping" ADD CONSTRAINT "ControlRequirementMapping_retiredById_fkey" FOREIGN KEY ("retiredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ObligationDetail" ADD CONSTRAINT "ObligationDetail_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ObligationDetail" ADD CONSTRAINT "ObligationDetail_requirementId_fkey" FOREIGN KEY ("requirementId") REFERENCES "FrameworkRequirement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ObligationDetail" ADD CONSTRAINT "ObligationDetail_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ObligationDetail" ADD CONSTRAINT "ObligationDetail_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ObligationDeadline" ADD CONSTRAINT "ObligationDeadline_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ObligationDeadline" ADD CONSTRAINT "ObligationDeadline_obligationDetailId_fkey" FOREIGN KEY ("obligationDetailId") REFERENCES "ObligationDetail"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ObligationDeadline" ADD CONSTRAINT "ObligationDeadline_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ObligationDeadline" ADD CONSTRAINT "ObligationDeadline_retiredById_fkey" FOREIGN KEY ("retiredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ─────────────────────────── Frameworks and versions ───────────────────────────

-- A framework keeps its organization, key, kind and creator; the creator is a person of its organization.
CREATE OR REPLACE FUNCTION framework_integrity() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (
       NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
    OR NEW."key" IS DISTINCT FROM OLD."key"
    OR NEW."kind" IS DISTINCT FROM OLD."kind"
    OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
    OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt") THEN
    RAISE EXCEPTION 'A framework keeps its organization, key, kind and creator.';
  END IF;
  IF TG_OP = 'INSERT' AND NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A framework is created by a person of its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER framework_integrity
  BEFORE INSERT OR UPDATE ON "Framework"
  FOR EACH ROW EXECUTE FUNCTION framework_integrity();

ALTER TABLE "Framework" ADD CONSTRAINT "Framework_key_format"
  CHECK ("key" ~ '^[a-z][a-z0-9-]{1,47}$' AND char_length(btrim("name")) BETWEEN 2 AND 200);

ALTER TABLE "FrameworkVersion" ADD CONSTRAINT "FrameworkVersion_status_valid"
  CHECK ("status" IN ('PENDING_APPROVAL', 'ACTIVE', 'SUPERSEDED', 'REJECTED') AND "isActive" = ("status" = 'ACTIVE'));

ALTER TABLE "FrameworkVersion" ADD CONSTRAINT "FrameworkVersion_sha256_format"
  CHECK ("contentSha256" ~ '^[0-9a-f]{64}$' AND "requirementCount" BETWEEN 1 AND 5000);

-- Section 10: identifiers-only content holds identifiers only, and customer-licensed content is
-- imported only with the importer's attestation that the organization holds a licence.
ALTER TABLE "FrameworkVersion" ADD CONSTRAINT "FrameworkVersion_licence_content"
  CHECK (
    ("licenceType" <> 'IDENTIFIERS_ONLY' OR "contentScope" = 'IDENTIFIERS_ONLY')
    AND ("licenceType" <> 'OPEN_WITH_ATTRIBUTION' OR char_length(btrim(coalesce("attribution", ''))) >= 3)
    AND ("licenceType" <> 'CUSTOMER_LICENSED' OR char_length(btrim(coalesce("licenceAttestation", ''))) >= 20)
  );

-- ADR-015: the person who imported a version never activates or rejects it.
ALTER TABLE "FrameworkVersion" ADD CONSTRAINT "FrameworkVersion_decider_not_importer"
  CHECK ("decidedById" IS NULL OR "decidedById" <> "importedById");

ALTER TABLE "FrameworkVersion" ADD CONSTRAINT "FrameworkVersion_decision_matches_status"
  CHECK (
    ("status" = 'PENDING_APPROVAL') = ("decidedById" IS NULL AND "decidedAt" IS NULL)
    AND ("status" = 'SUPERSEDED') = ("supersededAt" IS NOT NULL)
  );

CREATE UNIQUE INDEX "FrameworkVersion_one_active_per_framework"
  ON "FrameworkVersion"("frameworkId") WHERE "isActive";

-- A version's content and provenance never change; its status moves pending -> active or
-- rejected, and active -> superseded. Importer and decider are people of its organization.
CREATE OR REPLACE FUNCTION framework_version_integrity() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'PENDING_APPROVAL' THEN
      RAISE EXCEPTION 'A framework version is imported awaiting activation.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "Framework" WHERE "id" = NEW."frameworkId" AND "organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'A framework version belongs to a framework of its organization.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."importedById" AND "organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'A framework version is imported by a person of its organization.';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."frameworkId" IS DISTINCT FROM OLD."frameworkId"
     OR NEW."label" IS DISTINCT FROM OLD."label"
     OR NEW."licenceType" IS DISTINCT FROM OLD."licenceType"
     OR NEW."contentScope" IS DISTINCT FROM OLD."contentScope"
     OR NEW."attribution" IS DISTINCT FROM OLD."attribution"
     OR NEW."sourceName" IS DISTINCT FROM OLD."sourceName"
     OR NEW."sourceUrl" IS DISTINCT FROM OLD."sourceUrl"
     OR NEW."sourceVersion" IS DISTINCT FROM OLD."sourceVersion"
     OR NEW."publishedOn" IS DISTINCT FROM OLD."publishedOn"
     OR NEW."importFormat" IS DISTINCT FROM OLD."importFormat"
     OR NEW."contentSha256" IS DISTINCT FROM OLD."contentSha256"
     OR NEW."requirementCount" IS DISTINCT FROM OLD."requirementCount"
     OR NEW."licenceAttestation" IS DISTINCT FROM OLD."licenceAttestation"
     OR NEW."importedById" IS DISTINCT FROM OLD."importedById"
     OR NEW."importedAt" IS DISTINCT FROM OLD."importedAt" THEN
    RAISE EXCEPTION 'A framework version keeps its content, licence and provenance.';
  END IF;
  IF NEW."status" IS DISTINCT FROM OLD."status" AND NOT (
       (OLD."status" = 'PENDING_APPROVAL' AND NEW."status" IN ('ACTIVE', 'REJECTED'))
    OR (OLD."status" = 'ACTIVE' AND NEW."status" = 'SUPERSEDED')) THEN
    RAISE EXCEPTION 'A framework version moves from awaiting activation to active or rejected, and from active to superseded.';
  END IF;
  IF OLD."status" <> 'PENDING_APPROVAL' AND (
       NEW."decidedById" IS DISTINCT FROM OLD."decidedById"
    OR NEW."decidedAt" IS DISTINCT FROM OLD."decidedAt"
    OR NEW."decisionRationale" IS DISTINCT FROM OLD."decisionRationale") THEN
    RAISE EXCEPTION 'A framework version keeps its decision.';
  END IF;
  IF NEW."decidedById" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "User" WHERE "id" = NEW."decidedById" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A framework version is decided by a person of its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER framework_version_integrity
  BEFORE INSERT OR UPDATE ON "FrameworkVersion"
  FOR EACH ROW EXECUTE FUNCTION framework_version_integrity();

-- ─────────────────────────── Requirements and succession ───────────────────────────

ALTER TABLE "FrameworkRequirement" ADD CONSTRAINT "FrameworkRequirement_identifier_valid"
  CHECK (char_length(btrim("identifier")) BETWEEN 1 AND 64 AND "parentId" IS DISTINCT FROM "id");

-- Requirements are added only while their version awaits activation, within its organization, under
-- a parent of the same version, and never hold more than the version's content scope allows. They
-- never change afterwards (the runtime role has no UPDATE or DELETE on them either).
CREATE OR REPLACE FUNCTION framework_requirement_integrity() RETURNS trigger AS $$
DECLARE
  v RECORD;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'A framework requirement never changes once imported.';
  END IF;
  SELECT "organizationId", "status", "contentScope" INTO v FROM "FrameworkVersion" WHERE "id" = NEW."frameworkVersionId";
  IF v IS NULL OR v."organizationId" <> NEW."organizationId" THEN
    RAISE EXCEPTION 'A requirement belongs to a framework version of its organization.';
  END IF;
  IF v."status" <> 'PENDING_APPROVAL' THEN
    RAISE EXCEPTION 'Requirements are added only to a version awaiting activation.';
  END IF;
  IF v."contentScope" = 'IDENTIFIERS_ONLY' AND (NEW."title" IS NOT NULL OR NEW."description" IS NOT NULL) THEN
    RAISE EXCEPTION 'An identifiers-only version holds no titles or text.';
  END IF;
  IF v."contentScope" = 'TITLES_ONLY' AND NEW."description" IS NOT NULL THEN
    RAISE EXCEPTION 'A titles-only version holds no requirement text.';
  END IF;
  IF NEW."parentId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "FrameworkRequirement" WHERE "id" = NEW."parentId" AND "frameworkVersionId" = NEW."frameworkVersionId") THEN
    RAISE EXCEPTION 'A requirement''s parent is in the same framework version.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER framework_requirement_integrity
  BEFORE INSERT OR UPDATE ON "FrameworkRequirement"
  FOR EACH ROW EXECUTE FUNCTION framework_requirement_integrity();

ALTER TABLE "RequirementSuccession" ADD CONSTRAINT "RequirementSuccession_target_matches_relation"
  CHECK (("relation" = 'WITHDRAWN') = ("toRequirementId" IS NULL));

CREATE UNIQUE INDEX "RequirementSuccession_one_withdrawal"
  ON "RequirementSuccession"("fromRequirementId") WHERE "toRequirementId" IS NULL;

-- A succession leads from a requirement of one version to a requirement of a different version of
-- the same framework, in its organization, and never changes.
CREATE OR REPLACE FUNCTION requirement_succession_integrity() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'A requirement succession never changes.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "FrameworkRequirement" WHERE "id" = NEW."fromRequirementId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A succession is between requirements of its organization.';
  END IF;
  IF NEW."toRequirementId" IS NOT NULL AND NOT EXISTS (
       SELECT 1
         FROM "FrameworkRequirement" f
         JOIN "FrameworkVersion" fv ON fv."id" = f."frameworkVersionId"
         JOIN "FrameworkRequirement" t ON t."id" = NEW."toRequirementId"
         JOIN "FrameworkVersion" tv ON tv."id" = t."frameworkVersionId"
        WHERE f."id" = NEW."fromRequirementId"
          AND t."organizationId" = NEW."organizationId"
          AND tv."frameworkId" = fv."frameworkId"
          AND tv."id" <> fv."id") THEN
    RAISE EXCEPTION 'A succession leads to a requirement of another version of the same framework.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER requirement_succession_integrity
  BEFORE INSERT OR UPDATE ON "RequirementSuccession"
  FOR EACH ROW EXECUTE FUNCTION requirement_succession_integrity();

-- ─────────────────────────── Applicability ───────────────────────────

ALTER TABLE "FrameworkApplicability" ADD CONSTRAINT "FrameworkApplicability_justification_valid"
  CHECK (char_length(btrim("justification")) BETWEEN 10 AND 4000);

CREATE OR REPLACE FUNCTION framework_applicability_integrity() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW."organizationId" IS DISTINCT FROM OLD."organizationId" OR NEW."frameworkId" IS DISTINCT FROM OLD."frameworkId") THEN
    RAISE EXCEPTION 'An applicability decision keeps its framework.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "Framework" WHERE "id" = NEW."frameworkId" AND "organizationId" = NEW."organizationId")
     OR NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."decidedById" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'An applicability decision is about a framework of its organization, by a person of it.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER framework_applicability_integrity
  BEFORE INSERT OR UPDATE ON "FrameworkApplicability"
  FOR EACH ROW EXECUTE FUNCTION framework_applicability_integrity();

-- ─────────────────────────── Control mappings ───────────────────────────

ALTER TABLE "ControlRequirementMapping" ADD CONSTRAINT "ControlRequirementMapping_rationale_valid"
  CHECK ("rationale" IS NULL OR char_length(btrim("rationale")) BETWEEN 10 AND 4000);

-- A mapping goes to review and is approved only with a judged coverage and a rationale.
ALTER TABLE "ControlRequirementMapping" ADD CONSTRAINT "ControlRequirementMapping_submitted_complete"
  CHECK ("status" NOT IN ('IN_REVIEW', 'APPROVED') OR ("coverage" <> 'PENDING_VALIDATION' AND "rationale" IS NOT NULL));

ALTER TABLE "ControlRequirementMapping" ADD CONSTRAINT "ControlRequirementMapping_approval_matches_status"
  CHECK (
    ("status" <> 'APPROVED' OR ("approvedById" IS NOT NULL AND "approvedAt" IS NOT NULL AND "approvedRecordVersionId" IS NOT NULL))
    AND ("status" NOT IN ('DRAFT', 'IN_REVIEW') OR ("approvedById" IS NULL AND "approvedAt" IS NULL AND "approvedRecordVersionId" IS NULL))
  );

ALTER TABLE "ControlRequirementMapping" ADD CONSTRAINT "ControlRequirementMapping_retirement_matches_status"
  CHECK (
    ("status" = 'RETIRED') = ("retiredAt" IS NOT NULL AND "retiredById" IS NOT NULL)
    AND ("status" <> 'RETIRED' OR char_length(btrim(coalesce("retirementReason", ''))) >= 10)
  );

-- Segregation of duties: whoever approved a mapping did not write it.
ALTER TABLE "ControlRequirementMapping" ADD CONSTRAINT "ControlRequirementMapping_approver_independent"
  CHECK ("approvedById" IS NULL OR ("approvedById" <> "createdById" AND "approvedById" <> "lastEditedById"));

CREATE UNIQUE INDEX "ControlRequirementMapping_one_open_per_pair"
  ON "ControlRequirementMapping"("controlId", "requirementId") WHERE "status" <> 'RETIRED';

-- A mapping links a control and a requirement of its organization (a new one, of an active
-- version), keeps them, changes its coverage and rationale only as a draft, and is approved only
-- by an approved run on the record version it names.
CREATE OR REPLACE FUNCTION control_mapping_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Control" WHERE "id" = NEW."controlId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A mapping is of a control of its organization.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."lastEditedById" AND "organizationId" = NEW."organizationId")
     OR (NEW."approvedById" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."approvedById" AND "organizationId" = NEW."organizationId"))
     OR (NEW."retiredById" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."retiredById" AND "organizationId" = NEW."organizationId")) THEN
    RAISE EXCEPTION 'A mapping is changed by people of its organization.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'DRAFT' THEN
      RAISE EXCEPTION 'A mapping starts as a draft.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'A mapping is created by a person of its organization.';
    END IF;
    IF NOT EXISTS (
         SELECT 1 FROM "FrameworkRequirement" r JOIN "FrameworkVersion" v ON v."id" = r."frameworkVersionId"
          WHERE r."id" = NEW."requirementId" AND r."organizationId" = NEW."organizationId" AND v."status" = 'ACTIVE') THEN
      RAISE EXCEPTION 'A new mapping is to a requirement of an active framework version of its organization.';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."controlId" IS DISTINCT FROM OLD."controlId"
     OR NEW."requirementId" IS DISTINCT FROM OLD."requirementId"
     OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'A mapping keeps its control, requirement and author.';
  END IF;
  IF OLD."status" = 'RETIRED' THEN
    RAISE EXCEPTION 'A retired mapping cannot change.';
  END IF;
  IF (NEW."coverage" IS DISTINCT FROM OLD."coverage" OR NEW."rationale" IS DISTINCT FROM OLD."rationale")
     AND NOT (OLD."status" = 'DRAFT' AND NEW."status" = 'DRAFT') THEN
    RAISE EXCEPTION 'A mapping''s coverage and rationale change only while it is a draft.';
  END IF;
  IF NEW."status" IS DISTINCT FROM OLD."status" AND NOT (
       (OLD."status" = 'DRAFT' AND NEW."status" IN ('IN_REVIEW', 'RETIRED'))
    OR (OLD."status" = 'IN_REVIEW' AND NEW."status" IN ('DRAFT', 'APPROVED', 'RETIRED'))
    OR (OLD."status" = 'APPROVED' AND NEW."status" IN ('DRAFT', 'RETIRED'))) THEN
    RAISE EXCEPTION 'That mapping status change is not allowed.';
  END IF;
  IF NEW."status" = 'IN_REVIEW' AND OLD."status" = 'DRAFT' AND NOT EXISTS (
       SELECT 1 FROM "WorkflowInstance" WHERE "mappingId" = NEW."id" AND "status" = 'IN_PROGRESS') THEN
    RAISE EXCEPTION 'A mapping goes to review only with an approval run in progress.';
  END IF;
  IF NEW."status" = 'APPROVED' AND OLD."status" = 'IN_REVIEW' AND NOT EXISTS (
       SELECT 1 FROM "WorkflowInstance"
        WHERE "mappingId" = NEW."id" AND "status" = 'APPROVED' AND "recordVersionId" = NEW."approvedRecordVersionId") THEN
    RAISE EXCEPTION 'A mapping is approved only by an approved run on the version it names.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER control_mapping_integrity
  BEFORE INSERT OR UPDATE ON "ControlRequirementMapping"
  FOR EACH ROW EXECUTE FUNCTION control_mapping_integrity();

-- ─────────────────────────── Workflow engine: the mapping subject ───────────────────────────

-- Record versions and runs point at exactly the record their type names. Replaces the G5 checks;
-- existing rows (all policy versions) satisfy both.
ALTER TABLE "RecordVersion" DROP CONSTRAINT "RecordVersion_subject_matches_type";
ALTER TABLE "RecordVersion" ADD CONSTRAINT "RecordVersion_subject_matches_type"
  CHECK (
    ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL_MAPPING') = ("mappingId" IS NOT NULL)
  );

ALTER TABLE "WorkflowInstance" DROP CONSTRAINT "WorkflowInstance_subject_matches_type";
ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_subject_matches_type"
  CHECK (
    ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL_MAPPING') = ("mappingId" IS NOT NULL)
  );

-- One run in progress per mapping.
CREATE UNIQUE INDEX "WorkflowInstance_one_in_progress_per_mapping"
  ON "WorkflowInstance"("mappingId") WHERE "status" = 'IN_PROGRESS';

-- Extends the G5 rule: a record version is of a policy version or mapping in its organization.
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
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- A mapping's run is for the mapping its record version snapshots, starts while the mapping is a
-- draft, and keeps it.
CREATE OR REPLACE FUNCTION workflow_instance_control_mapping() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW."mappingId" IS DISTINCT FROM OLD."mappingId" THEN
      RAISE EXCEPTION 'A workflow run keeps its record.';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."mappingId" IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM "RecordVersion" WHERE "id" = NEW."recordVersionId" AND "mappingId" = NEW."mappingId") THEN
      RAISE EXCEPTION 'A workflow run is for the record its record version snapshots.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "ControlRequirementMapping" WHERE "id" = NEW."mappingId" AND "status" = 'DRAFT') THEN
      RAISE EXCEPTION 'A mapping is submitted for approval from draft.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER workflow_instance_control_mapping
  BEFORE INSERT OR UPDATE ON "WorkflowInstance"
  FOR EACH ROW EXECUTE FUNCTION workflow_instance_control_mapping();

-- ─────────────────────────── Obligations ───────────────────────────

-- Obligation details belong to requirements of regulations, in their organization.
CREATE OR REPLACE FUNCTION obligation_detail_integrity() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (
       NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
    OR NEW."requirementId" IS DISTINCT FROM OLD."requirementId"
    OR NEW."createdById" IS DISTINCT FROM OLD."createdById") THEN
    RAISE EXCEPTION 'An obligation keeps its requirement and creator.';
  END IF;
  IF NOT EXISTS (
       SELECT 1 FROM "FrameworkRequirement" r
         JOIN "FrameworkVersion" v ON v."id" = r."frameworkVersionId"
         JOIN "Framework" f ON f."id" = v."frameworkId"
        WHERE r."id" = NEW."requirementId" AND r."organizationId" = NEW."organizationId" AND f."kind" = 'REGULATION') THEN
    RAISE EXCEPTION 'An obligation is a requirement of a regulation of its organization.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId")
     OR (NEW."ownerId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."ownerId" AND "organizationId" = NEW."organizationId")) THEN
    RAISE EXCEPTION 'An obligation''s people are of its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER obligation_detail_integrity
  BEFORE INSERT OR UPDATE ON "ObligationDetail"
  FOR EACH ROW EXECUTE FUNCTION obligation_detail_integrity();

ALTER TABLE "ObligationDetail" ADD CONSTRAINT "ObligationDetail_text_valid"
  CHECK (char_length(btrim("regulator")) BETWEEN 2 AND 200 AND char_length(btrim("jurisdiction")) BETWEEN 2 AND 120);

-- A deadline has the fields its kind needs and no others.
ALTER TABLE "ObligationDeadline" ADD CONSTRAINT "ObligationDeadline_shape"
  CHECK (
    char_length(btrim("label")) BETWEEN 3 AND 200
    AND ("periodValue" IS NULL) = ("periodUnit" IS NULL)
    AND ("periodValue" IS NULL OR "periodValue" BETWEEN 1 AND 1000)
    AND ("recurrenceMonths" IS NULL OR "recurrenceMonths" BETWEEN 1 AND 120)
    AND ("retiredAt" IS NULL) = ("retiredById" IS NULL)
    AND CASE "kind"
      WHEN 'EVENT_DRIVEN' THEN "recurrenceMonths" IS NULL AND "nextDueOn" IS NULL
      WHEN 'RECURRING' THEN "recurrenceMonths" IS NOT NULL AND "periodValue" IS NULL
      WHEN 'FIXED_DATE' THEN "nextDueOn" IS NOT NULL AND "recurrenceMonths" IS NULL AND "periodValue" IS NULL
      WHEN 'RETENTION' THEN "periodValue" IS NOT NULL AND "recurrenceMonths" IS NULL AND "nextDueOn" IS NULL
    END
  );

CREATE OR REPLACE FUNCTION obligation_deadline_integrity() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (
       NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
    OR NEW."obligationDetailId" IS DISTINCT FROM OLD."obligationDetailId"
    OR NEW."kind" IS DISTINCT FROM OLD."kind"
    OR NEW."createdById" IS DISTINCT FROM OLD."createdById") THEN
    RAISE EXCEPTION 'A deadline keeps its obligation, kind and creator.';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD."retiredAt" IS NOT NULL THEN
    RAISE EXCEPTION 'A retired deadline cannot change.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "ObligationDetail" WHERE "id" = NEW."obligationDetailId" AND "organizationId" = NEW."organizationId")
     OR NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A deadline belongs to an obligation of its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER obligation_deadline_integrity
  BEFORE INSERT OR UPDATE ON "ObligationDeadline"
  FOR EACH ROW EXECUTE FUNCTION obligation_deadline_integrity();

-- Requirements and successions are append-only for the runtime role; the other new tables are
-- never deleted by it (retirement and supersession keep history).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crip_app') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON "FrameworkRequirement" FROM crip_app;
    REVOKE UPDATE, DELETE, TRUNCATE ON "RequirementSuccession" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "Framework" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "FrameworkVersion" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "FrameworkApplicability" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "ControlRequirementMapping" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "ObligationDetail" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "ObligationDeadline" FROM crip_app;
  END IF;
END
$$;

-- ─────────────────────────── Backfill for existing organizations ───────────────────────────
-- The same default as bootstrapOrganization (DEFAULT_MAPPING_WORKFLOW in
-- src/server/domains/framework/workflow.ts), as canonical JSON with its SHA-256; a unit test keeps
-- the two in step. Idempotent.
INSERT INTO "WorkflowDefinitionVersion"
  ("id", "organizationId", "recordType", "version", "status", "isActive", "definition", "definitionSha256", "changeSummary", "effectiveFrom")
SELECT gen_random_uuid()::text, o."id", 'CONTROL_MAPPING', 1, 'ACTIVE', true,
       '{"requiredFields":{"SUBMIT":["rationale"]},"segregation":{"exclude":["SUBMITTER","AUTHOR","OWNER"]},"stages":[{"escalateTo":["CISO"],"key":"review","label":"Mapping review","slaDays":10,"steps":[{"approvers":{"roles":["COMPLIANCE_MANAGER","CYBER_RISK_MANAGER","CISO"]},"key":"mapping_review","label":"Mapping review"}]}]}'::jsonb,
       '6b5ed79b7cca47b187a3bf6f5b78263b8b9375478eaeef61d88fb6fc5fd20336',
       'Default mapping approval: one review by someone who did not write or submit the mapping and does not own the control.',
       CURRENT_TIMESTAMP
  FROM "Organization" o
 WHERE NOT EXISTS (
   SELECT 1 FROM "WorkflowDefinitionVersion" d WHERE d."organizationId" = o."id" AND d."recordType" = 'CONTROL_MAPPING');
