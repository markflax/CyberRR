-- G5 Policy Library (ADR-026): governed documents and their versions, the business units and regions
-- a version applies to, links to library controls, the policy-version arc on record versions,
-- workflow runs and evidence links, and the library version an exception deviates from. Additive:
-- existing exceptions keep their free-text policy references; the new link starts empty.
-- Rollback: prisma/rollback/20261209000200_policy_library.sql.

-- AlterTable
ALTER TABLE "RecordVersion" ADD COLUMN "policyVersionId" TEXT;

-- AlterTable
ALTER TABLE "WorkflowInstance" ADD COLUMN "policyVersionId" TEXT;

-- AlterTable
ALTER TABLE "EvidenceLink" ADD COLUMN     "policyVersionId" TEXT;

-- AlterTable
ALTER TABLE "Exception" ADD COLUMN     "deviatedPolicyVersionId" TEXT;

-- CreateTable
CREATE TABLE "PolicyDocument" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "policyNumber" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "documentType" "PolicyDocumentType" NOT NULL,
    "ownerId" TEXT NOT NULL,
    "classification" "Classification" NOT NULL DEFAULT 'INTERNAL',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    "rowVersion" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PolicyDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PolicyVersion" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "policyDocumentId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "status" "PolicyVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "body" TEXT,
    "changeSummary" TEXT,
    "effectiveDate" DATE,
    "reviewDate" DATE,
    "approvalAuthority" "RoleKey",
    "audience" TEXT,
    "approvedRecordVersionId" TEXT,
    "approvedAt" TIMESTAMPTZ(6),
    "publishedAt" TIMESTAMPTZ(6),
    "publishedById" TEXT,
    "supersededAt" TIMESTAMPTZ(6),
    "createdById" TEXT NOT NULL,
    "lastEditedById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    "rowVersion" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PolicyVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PolicyVersionBusinessUnit" (
    "organizationId" TEXT NOT NULL,
    "policyVersionId" TEXT NOT NULL,
    "businessUnitId" TEXT NOT NULL,

    CONSTRAINT "PolicyVersionBusinessUnit_pkey" PRIMARY KEY ("policyVersionId","businessUnitId")
);

-- CreateTable
CREATE TABLE "PolicyVersionRegion" (
    "organizationId" TEXT NOT NULL,
    "policyVersionId" TEXT NOT NULL,
    "regionId" TEXT NOT NULL,

    CONSTRAINT "PolicyVersionRegion_pkey" PRIMARY KEY ("policyVersionId","regionId")
);

-- CreateTable
CREATE TABLE "PolicyControl" (
    "organizationId" TEXT NOT NULL,
    "policyDocumentId" TEXT NOT NULL,
    "controlId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PolicyControl_pkey" PRIMARY KEY ("policyDocumentId","controlId")
);

-- CreateIndex
CREATE UNIQUE INDEX "RecordVersion_policyVersionId_version_key" ON "RecordVersion"("policyVersionId", "version");

-- CreateIndex
CREATE INDEX "WorkflowInstance_policyVersionId_idx" ON "WorkflowInstance"("policyVersionId");

-- CreateIndex
CREATE INDEX "PolicyDocument_organizationId_documentType_idx" ON "PolicyDocument"("organizationId", "documentType");

-- CreateIndex
CREATE INDEX "PolicyDocument_organizationId_ownerId_idx" ON "PolicyDocument"("organizationId", "ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "PolicyDocument_organizationId_policyNumber_key" ON "PolicyDocument"("organizationId", "policyNumber");

-- CreateIndex
CREATE UNIQUE INDEX "PolicyVersion_approvedRecordVersionId_key" ON "PolicyVersion"("approvedRecordVersionId");

-- CreateIndex
CREATE INDEX "PolicyVersion_organizationId_status_idx" ON "PolicyVersion"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PolicyVersion_policyDocumentId_versionNumber_key" ON "PolicyVersion"("policyDocumentId", "versionNumber");

-- CreateIndex
CREATE INDEX "PolicyVersionBusinessUnit_businessUnitId_idx" ON "PolicyVersionBusinessUnit"("businessUnitId");

-- CreateIndex
CREATE INDEX "PolicyVersionRegion_regionId_idx" ON "PolicyVersionRegion"("regionId");

-- CreateIndex
CREATE INDEX "PolicyControl_controlId_idx" ON "PolicyControl"("controlId");

-- CreateIndex
CREATE INDEX "EvidenceLink_policyVersionId_idx" ON "EvidenceLink"("policyVersionId");

-- CreateIndex
CREATE UNIQUE INDEX "EvidenceLink_evidenceId_policyVersionId_key" ON "EvidenceLink"("evidenceId", "policyVersionId");

-- CreateIndex
CREATE INDEX "Exception_deviatedPolicyVersionId_idx" ON "Exception"("deviatedPolicyVersionId");

-- AddForeignKey
ALTER TABLE "Exception" ADD CONSTRAINT "Exception_deviatedPolicyVersionId_fkey" FOREIGN KEY ("deviatedPolicyVersionId") REFERENCES "PolicyVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceLink" ADD CONSTRAINT "EvidenceLink_policyVersionId_fkey" FOREIGN KEY ("policyVersionId") REFERENCES "PolicyVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecordVersion" ADD CONSTRAINT "RecordVersion_policyVersionId_fkey" FOREIGN KEY ("policyVersionId") REFERENCES "PolicyVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_policyVersionId_fkey" FOREIGN KEY ("policyVersionId") REFERENCES "PolicyVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyDocument" ADD CONSTRAINT "PolicyDocument_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyDocument" ADD CONSTRAINT "PolicyDocument_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyDocument" ADD CONSTRAINT "PolicyDocument_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyVersion" ADD CONSTRAINT "PolicyVersion_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyVersion" ADD CONSTRAINT "PolicyVersion_policyDocumentId_fkey" FOREIGN KEY ("policyDocumentId") REFERENCES "PolicyDocument"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyVersion" ADD CONSTRAINT "PolicyVersion_approvedRecordVersionId_fkey" FOREIGN KEY ("approvedRecordVersionId") REFERENCES "RecordVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyVersion" ADD CONSTRAINT "PolicyVersion_publishedById_fkey" FOREIGN KEY ("publishedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyVersion" ADD CONSTRAINT "PolicyVersion_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyVersion" ADD CONSTRAINT "PolicyVersion_lastEditedById_fkey" FOREIGN KEY ("lastEditedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyVersionBusinessUnit" ADD CONSTRAINT "PolicyVersionBusinessUnit_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyVersionBusinessUnit" ADD CONSTRAINT "PolicyVersionBusinessUnit_policyVersionId_fkey" FOREIGN KEY ("policyVersionId") REFERENCES "PolicyVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyVersionBusinessUnit" ADD CONSTRAINT "PolicyVersionBusinessUnit_businessUnitId_fkey" FOREIGN KEY ("businessUnitId") REFERENCES "BusinessUnit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyVersionRegion" ADD CONSTRAINT "PolicyVersionRegion_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyVersionRegion" ADD CONSTRAINT "PolicyVersionRegion_policyVersionId_fkey" FOREIGN KEY ("policyVersionId") REFERENCES "PolicyVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyVersionRegion" ADD CONSTRAINT "PolicyVersionRegion_regionId_fkey" FOREIGN KEY ("regionId") REFERENCES "Region"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyControl" ADD CONSTRAINT "PolicyControl_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyControl" ADD CONSTRAINT "PolicyControl_policyDocumentId_fkey" FOREIGN KEY ("policyDocumentId") REFERENCES "PolicyDocument"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyControl" ADD CONSTRAINT "PolicyControl_controlId_fkey" FOREIGN KEY ("controlId") REFERENCES "Control"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyControl" ADD CONSTRAINT "PolicyControl_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ─────────────────────────── Integrity rules (hand-written) ───────────────────────────

-- Documents: a number in the POL format and a title.
ALTER TABLE "PolicyDocument" ADD CONSTRAINT "PolicyDocument_number_format"
  CHECK ("policyNumber" ~ '^POL-[0-9]{4}-[0-9]{4,}$');

ALTER TABLE "PolicyDocument" ADD CONSTRAINT "PolicyDocument_title_valid"
  CHECK (length(btrim("title")) BETWEEN 3 AND 200);

-- A document's owner and creator are people of its organization; its number and creator never
-- change; and what approval binds to (title, type, classification, owner) cannot change while a
-- version is in review or approved and not yet published.
CREATE OR REPLACE FUNCTION policy_document_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."ownerId" AND "organizationId" = NEW."organizationId")
     OR NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A policy document''s owner and creator belong to its organization.';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
       OR NEW."policyNumber" IS DISTINCT FROM OLD."policyNumber"
       OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
       OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
      RAISE EXCEPTION 'The number and creator of a policy document cannot be changed.';
    END IF;
    IF (NEW."title" IS DISTINCT FROM OLD."title"
        OR NEW."documentType" IS DISTINCT FROM OLD."documentType"
        OR NEW."classification" IS DISTINCT FROM OLD."classification"
        OR NEW."ownerId" IS DISTINCT FROM OLD."ownerId")
       AND EXISTS (SELECT 1 FROM "PolicyVersion" WHERE "policyDocumentId" = NEW."id" AND "status" IN ('IN_REVIEW', 'APPROVED')) THEN
      RAISE EXCEPTION 'A policy document cannot be changed while a version is in review or approved.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER policy_document_integrity
  BEFORE INSERT OR UPDATE ON "PolicyDocument"
  FOR EACH ROW EXECUTE FUNCTION policy_document_integrity();

-- Versions: dates in order, bounded text, and approval and publication recorded where the status
-- says they happened.
ALTER TABLE "PolicyVersion" ADD CONSTRAINT "PolicyVersion_number_positive"
  CHECK ("versionNumber" >= 1);

ALTER TABLE "PolicyVersion" ADD CONSTRAINT "PolicyVersion_review_after_effective"
  CHECK ("effectiveDate" IS NULL OR "reviewDate" IS NULL OR "reviewDate" > "effectiveDate");

ALTER TABLE "PolicyVersion" ADD CONSTRAINT "PolicyVersion_text_bounded"
  CHECK (
    ("body" IS NULL OR length("body") <= 100000)
    AND ("changeSummary" IS NULL OR length("changeSummary") <= 2000)
    AND ("audience" IS NULL OR length("audience") <= 500)
  );

ALTER TABLE "PolicyVersion" ADD CONSTRAINT "PolicyVersion_lifecycle_recorded"
  CHECK (
    ("status" IN ('DRAFT', 'IN_REVIEW') OR ("approvedRecordVersionId" IS NOT NULL AND "approvedAt" IS NOT NULL))
    AND ("status" NOT IN ('DRAFT', 'IN_REVIEW') OR ("approvedRecordVersionId" IS NULL AND "approvedAt" IS NULL))
    AND ("status" NOT IN ('PUBLISHED', 'SUPERSEDED') OR ("publishedAt" IS NOT NULL AND "publishedById" IS NOT NULL))
    AND (("status" = 'SUPERSEDED') = ("supersededAt" IS NOT NULL))
  );

-- One open version (draft, in review or approved) and one published version per document.
CREATE UNIQUE INDEX "PolicyVersion_one_open_per_document"
  ON "PolicyVersion"("policyDocumentId") WHERE "status" IN ('DRAFT', 'IN_REVIEW', 'APPROVED');

CREATE UNIQUE INDEX "PolicyVersion_one_published_per_document"
  ON "PolicyVersion"("policyDocumentId") WHERE "status" = 'PUBLISHED';

-- A version starts as the next draft of its document. Its content changes only as a draft (or as
-- it is pulled back from review to draft). It enters review only with a run in progress, is approved
-- only by an approved run on the recorded record version, and moves only along its lifecycle.
CREATE OR REPLACE FUNCTION policy_version_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."lastEditedById" AND "organizationId" = NEW."organizationId")
     OR NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId")
     OR (NEW."publishedById" IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM "User" WHERE "id" = NEW."publishedById" AND "organizationId" = NEW."organizationId")) THEN
    RAISE EXCEPTION 'A policy version is written and published by people of its organization.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM "PolicyDocument" WHERE "id" = NEW."policyDocumentId" AND "organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'A policy version belongs to a document of its organization.';
    END IF;
    IF NEW."status" <> 'DRAFT' THEN
      RAISE EXCEPTION 'A policy version starts as a draft.';
    END IF;
    IF NEW."versionNumber" <> (SELECT coalesce(max("versionNumber"), 0) + 1 FROM "PolicyVersion" WHERE "policyDocumentId" = NEW."policyDocumentId") THEN
      RAISE EXCEPTION 'Policy versions are numbered in sequence.';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."policyDocumentId" IS DISTINCT FROM OLD."policyDocumentId"
     OR NEW."versionNumber" IS DISTINCT FROM OLD."versionNumber"
     OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'A policy version keeps its document, number and creator.';
  END IF;
  IF (NEW."body" IS DISTINCT FROM OLD."body"
      OR NEW."changeSummary" IS DISTINCT FROM OLD."changeSummary"
      OR NEW."effectiveDate" IS DISTINCT FROM OLD."effectiveDate"
      OR NEW."reviewDate" IS DISTINCT FROM OLD."reviewDate"
      OR NEW."approvalAuthority" IS DISTINCT FROM OLD."approvalAuthority"
      OR NEW."audience" IS DISTINCT FROM OLD."audience"
      OR NEW."lastEditedById" IS DISTINCT FROM OLD."lastEditedById")
     AND NOT (OLD."status" = 'DRAFT' OR (OLD."status" = 'IN_REVIEW' AND NEW."status" = 'DRAFT')) THEN
    RAISE EXCEPTION 'The content of a policy version can only be changed while it is a draft.';
  END IF;
  IF NEW."status" IS DISTINCT FROM OLD."status" THEN
    IF NOT ((OLD."status" = 'DRAFT' AND NEW."status" = 'IN_REVIEW')
            OR (OLD."status" = 'IN_REVIEW' AND NEW."status" IN ('DRAFT', 'APPROVED'))
            OR (OLD."status" = 'APPROVED' AND NEW."status" IN ('DRAFT', 'PUBLISHED'))
            OR (OLD."status" = 'PUBLISHED' AND NEW."status" = 'SUPERSEDED')) THEN
      RAISE EXCEPTION 'A policy version cannot move from % to %.', OLD."status", NEW."status";
    END IF;
    IF NEW."status" = 'IN_REVIEW' AND NOT EXISTS (
         SELECT 1 FROM "WorkflowInstance" WHERE "policyVersionId" = NEW."id" AND "status" = 'IN_PROGRESS') THEN
      RAISE EXCEPTION 'A policy version enters review only with an approval run in progress.';
    END IF;
    IF NEW."status" = 'DRAFT' AND EXISTS (
         SELECT 1 FROM "WorkflowInstance" WHERE "policyVersionId" = NEW."id" AND "status" = 'IN_PROGRESS') THEN
      RAISE EXCEPTION 'End the approval run before returning a policy version to draft.';
    END IF;
    IF NEW."status" = 'APPROVED' AND NOT EXISTS (
         SELECT 1 FROM "WorkflowInstance"
          WHERE "policyVersionId" = NEW."id" AND "status" = 'APPROVED' AND "recordVersionId" = NEW."approvedRecordVersionId") THEN
      RAISE EXCEPTION 'A policy version is approved only by an approved run on the recorded version.';
    END IF;
  END IF;
  IF OLD."status" IN ('APPROVED', 'PUBLISHED', 'SUPERSEDED') AND NEW."status" <> 'DRAFT'
     AND (NEW."approvedRecordVersionId" IS DISTINCT FROM OLD."approvedRecordVersionId"
          OR NEW."approvedAt" IS DISTINCT FROM OLD."approvedAt") THEN
    RAISE EXCEPTION 'The approval of a policy version cannot be changed.';
  END IF;
  IF OLD."status" IN ('PUBLISHED', 'SUPERSEDED')
     AND (NEW."publishedAt" IS DISTINCT FROM OLD."publishedAt" OR NEW."publishedById" IS DISTINCT FROM OLD."publishedById") THEN
    RAISE EXCEPTION 'The publication of a policy version cannot be changed.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER policy_version_integrity
  BEFORE INSERT OR UPDATE ON "PolicyVersion"
  FOR EACH ROW EXECUTE FUNCTION policy_version_integrity();

-- Applicability: units and regions of the version's organization, added or removed only while it
-- is a draft, never edited.
CREATE OR REPLACE FUNCTION policy_version_scope_integrity() RETURNS trigger AS $$
DECLARE
  row_ RECORD;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Policy applicability is added or removed, not changed.';
  END IF;
  IF TG_OP = 'DELETE' THEN row_ := OLD; ELSE row_ := NEW; END IF;
  IF NOT EXISTS (
       SELECT 1 FROM "PolicyVersion"
        WHERE "id" = row_."policyVersionId" AND "organizationId" = row_."organizationId" AND "status" = 'DRAFT') THEN
    RAISE EXCEPTION 'Policy applicability changes only while the version is a draft of its organization.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF TG_TABLE_NAME = 'PolicyVersionBusinessUnit' THEN
      IF NOT EXISTS (SELECT 1 FROM "BusinessUnit" WHERE "id" = NEW."businessUnitId" AND "organizationId" = NEW."organizationId") THEN
        RAISE EXCEPTION 'A policy applies only to business units of its organization.';
      END IF;
    ELSIF NOT EXISTS (SELECT 1 FROM "Region" WHERE "id" = NEW."regionId" AND "organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'A policy applies only to regions of its organization.';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER policy_version_business_unit_integrity
  BEFORE INSERT OR UPDATE OR DELETE ON "PolicyVersionBusinessUnit"
  FOR EACH ROW EXECUTE FUNCTION policy_version_scope_integrity();

CREATE TRIGGER policy_version_region_integrity
  BEFORE INSERT OR UPDATE OR DELETE ON "PolicyVersionRegion"
  FOR EACH ROW EXECUTE FUNCTION policy_version_scope_integrity();

-- A control link joins a document and a control of one organization, by a person of it.
CREATE OR REPLACE FUNCTION policy_control_same_organization() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "PolicyDocument" WHERE "id" = NEW."policyDocumentId" AND "organizationId" = NEW."organizationId")
     OR NOT EXISTS (SELECT 1 FROM "Control" WHERE "id" = NEW."controlId" AND "organizationId" = NEW."organizationId")
     OR NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A policy is linked only to controls of its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER policy_control_same_organization
  BEFORE INSERT OR UPDATE ON "PolicyControl"
  FOR EACH ROW EXECUTE FUNCTION policy_control_same_organization();

-- Record versions and runs point at exactly the record their type names.
ALTER TABLE "RecordVersion" ADD CONSTRAINT "RecordVersion_subject_matches_type"
  CHECK (("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL));

ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_subject_matches_type"
  CHECK (("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL));

-- One run in progress per policy version.
CREATE UNIQUE INDEX "WorkflowInstance_one_in_progress_per_policy_version"
  ON "WorkflowInstance"("policyVersionId") WHERE "status" = 'IN_PROGRESS';

-- Extends the engine rule: a record version is of a policy version in its organization.
CREATE OR REPLACE FUNCTION record_version_same_organization() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A record version is created by a person of its organization.';
  END IF;
  IF NEW."policyVersionId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "PolicyVersion" WHERE "id" = NEW."policyVersionId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A record version is of a record in its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- A run is for the same policy version as its record version, starts while that version is a
-- draft, and keeps it.
CREATE OR REPLACE FUNCTION workflow_instance_policy_version() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW."policyVersionId" IS DISTINCT FROM OLD."policyVersionId" THEN
      RAISE EXCEPTION 'A workflow run keeps its record.';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."policyVersionId" IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM "RecordVersion" WHERE "id" = NEW."recordVersionId" AND "policyVersionId" = NEW."policyVersionId") THEN
      RAISE EXCEPTION 'A workflow run is for the record its record version snapshots.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "PolicyVersion" WHERE "id" = NEW."policyVersionId" AND "status" = 'DRAFT') THEN
      RAISE EXCEPTION 'A policy version is submitted for approval from draft.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER workflow_instance_policy_version
  BEFORE INSERT OR UPDATE ON "WorkflowInstance"
  FOR EACH ROW EXECUTE FUNCTION workflow_instance_policy_version();

-- An exception deviates from a published policy version of its organization.
CREATE OR REPLACE FUNCTION exception_deviated_policy_version() RETURNS trigger AS $$
BEGIN
  IF NEW."deviatedPolicyVersionId" IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW."deviatedPolicyVersionId" IS DISTINCT FROM OLD."deviatedPolicyVersionId")
     AND NOT EXISTS (
       SELECT 1 FROM "PolicyVersion"
        WHERE "id" = NEW."deviatedPolicyVersionId" AND "organizationId" = NEW."organizationId" AND "status" = 'PUBLISHED') THEN
    RAISE EXCEPTION 'An exception can deviate only from a published policy version of its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER exception_deviated_policy_version
  BEFORE INSERT OR UPDATE OF "deviatedPolicyVersionId" ON "Exception"
  FOR EACH ROW EXECUTE FUNCTION exception_deviated_policy_version();

-- Evidence links gain the policy-version subject. Replaces the G4 check; existing rows satisfy both.
ALTER TABLE "EvidenceLink" DROP CONSTRAINT "EvidenceLink_subject_matches_type";
ALTER TABLE "EvidenceLink" ADD CONSTRAINT "EvidenceLink_subject_matches_type"
  CHECK (
    ("subjectType" = 'EXCEPTION') = ("exceptionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL') = ("controlId" IS NOT NULL)
    AND ("subjectType" = 'ASSESSMENT_CONTROL') = ("assessmentControlId" IS NOT NULL)
    AND ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND length(btrim("role")) > 0
  );

CREATE OR REPLACE FUNCTION evidence_link_same_organization() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Evidence" WHERE "id" = NEW."evidenceId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Evidence can only be linked within its organization.';
  END IF;
  IF NEW."exceptionId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Exception" WHERE "id" = NEW."exceptionId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Evidence can only be linked to a record in its organization.';
  END IF;
  IF NEW."controlId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Control" WHERE "id" = NEW."controlId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Evidence can only be linked to a record in its organization.';
  END IF;
  IF NEW."assessmentControlId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "AssessmentControl" ac
         JOIN "RiskAssessment" a ON a."id" = ac."assessmentId"
        WHERE ac."id" = NEW."assessmentControlId" AND a."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Evidence can only be linked to a record in its organization.';
  END IF;
  IF NEW."policyVersionId" IS NOT NULL THEN
    IF NOT EXISTS (
         SELECT 1 FROM "PolicyVersion" WHERE "id" = NEW."policyVersionId" AND "organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'Evidence can only be linked to a record in its organization.';
    END IF;
    IF NOT EXISTS (
         SELECT 1 FROM "PolicyVersion" WHERE "id" = NEW."policyVersionId" AND "status" IN ('DRAFT', 'IN_REVIEW')) THEN
      RAISE EXCEPTION 'Evidence is attached to a policy version only before it is approved.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION evidence_link_integrity() RETURNS trigger AS $$
BEGIN
  IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."evidenceId" IS DISTINCT FROM OLD."evidenceId"
     OR NEW."subjectType" IS DISTINCT FROM OLD."subjectType"
     OR NEW."exceptionId" IS DISTINCT FROM OLD."exceptionId"
     OR NEW."controlId" IS DISTINCT FROM OLD."controlId"
     OR NEW."assessmentControlId" IS DISTINCT FROM OLD."assessmentControlId"
     OR NEW."policyVersionId" IS DISTINCT FROM OLD."policyVersionId"
     OR NEW."role" IS DISTINCT FROM OLD."role"
     OR NEW."subjectVersion" IS DISTINCT FROM OLD."subjectVersion"
     OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'An evidence link cannot be changed except for its required flag.';
  END IF;
  IF NEW."required" AND NOT OLD."required"
     AND EXISTS (SELECT 1 FROM "Evidence" WHERE "id" = NEW."evidenceId" AND "supersededAt" IS NOT NULL) THEN
    RAISE EXCEPTION 'Superseded evidence cannot be marked as required.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Documents and versions are never deleted by the runtime role. No trigger is used, so the migration
-- role can still remove demo data.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crip_app') THEN
    REVOKE DELETE, TRUNCATE ON "PolicyDocument" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "PolicyVersion" FROM crip_app;
  END IF;
END
$$;
