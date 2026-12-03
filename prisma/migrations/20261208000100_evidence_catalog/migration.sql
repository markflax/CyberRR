-- G4 shared evidence library: catalog fields and numbers on evidence, links to library controls and
-- assessed controls, append-only reviews of a version, and the library item behind an assessed
-- control's effectiveness assertion. Additive: existing documents keep their versions, links and
-- files; they gain an EVD number and catalog fields that read as not recorded.
-- Rollback: prisma/rollback/20261208000100_evidence_catalog.sql.

-- AlterTable
ALTER TABLE "AssessmentControl" ADD COLUMN "evidenceId" TEXT;

-- AlterTable
ALTER TABLE "Evidence" ADD COLUMN "evidenceNumber" TEXT,
ADD COLUMN "evidenceType" "EvidenceType",
ADD COLUMN "sourceSystem" TEXT,
ADD COLUMN "collectionMethod" "EvidenceCollectionMethod",
ADD COLUMN "collectedAt" TIMESTAMPTZ(6),
ADD COLUMN "ownerId" TEXT,
ADD COLUMN "reportingPeriodStart" DATE,
ADD COLUMN "reportingPeriodEnd" DATE,
ADD COLUMN "expiresOn" DATE,
ADD COLUMN "reviewStatus" "EvidenceReviewStatus",
ADD COLUMN "reviewedVersion" INTEGER;

-- Number existing documents per organization and UTC year of creation, oldest first, and move the
-- counters past them so new documents continue the sequence.
WITH numbered AS (
  SELECT "id",
         EXTRACT(YEAR FROM ("createdAt" AT TIME ZONE 'UTC'))::int AS "year",
         ROW_NUMBER() OVER (
           PARTITION BY "organizationId", EXTRACT(YEAR FROM ("createdAt" AT TIME ZONE 'UTC'))
           ORDER BY "createdAt", "id") AS "n"
    FROM "Evidence"
)
UPDATE "Evidence" e
   SET "evidenceNumber" = 'EVD-' || numbered."year" || '-' || lpad(numbered."n"::text, 4, '0')
  FROM numbered
 WHERE numbered."id" = e."id";

INSERT INTO "IdCounter" ("organizationId", "kind", "year", "lastValue")
SELECT "organizationId", 'EVIDENCE', EXTRACT(YEAR FROM ("createdAt" AT TIME ZONE 'UTC'))::int, COUNT(*)
  FROM "Evidence"
 GROUP BY "organizationId", EXTRACT(YEAR FROM ("createdAt" AT TIME ZONE 'UTC'))
ON CONFLICT ("organizationId", "kind", "year")
  DO UPDATE SET "lastValue" = GREATEST("IdCounter"."lastValue", EXCLUDED."lastValue");

ALTER TABLE "Evidence" ALTER COLUMN "evidenceNumber" SET NOT NULL;

-- AlterTable
ALTER TABLE "EvidenceLink" ADD COLUMN "controlId" TEXT,
ADD COLUMN "assessmentControlId" TEXT;

-- CreateTable
CREATE TABLE "EvidenceReview" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "evidenceId" TEXT NOT NULL,
    "evidenceVersionId" TEXT NOT NULL,
    "versionUploadedById" TEXT NOT NULL,
    "reviewerId" TEXT NOT NULL,
    "status" "EvidenceReviewStatus" NOT NULL,
    "note" TEXT,
    "reviewedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EvidenceReview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EvidenceReview_evidenceId_idx" ON "EvidenceReview"("evidenceId");

-- CreateIndex
CREATE INDEX "EvidenceReview_evidenceVersionId_idx" ON "EvidenceReview"("evidenceVersionId");

-- CreateIndex
CREATE UNIQUE INDEX "Evidence_organizationId_evidenceNumber_key" ON "Evidence"("organizationId", "evidenceNumber");

-- CreateIndex
CREATE INDEX "EvidenceLink_controlId_idx" ON "EvidenceLink"("controlId");

-- CreateIndex
CREATE INDEX "EvidenceLink_assessmentControlId_idx" ON "EvidenceLink"("assessmentControlId");

-- CreateIndex
CREATE UNIQUE INDEX "EvidenceLink_evidenceId_controlId_key" ON "EvidenceLink"("evidenceId", "controlId");

-- CreateIndex
CREATE UNIQUE INDEX "EvidenceLink_evidenceId_assessmentControlId_key" ON "EvidenceLink"("evidenceId", "assessmentControlId");

-- AddForeignKey
ALTER TABLE "AssessmentControl" ADD CONSTRAINT "AssessmentControl_evidenceId_fkey" FOREIGN KEY ("evidenceId") REFERENCES "Evidence"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Evidence" ADD CONSTRAINT "Evidence_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceReview" ADD CONSTRAINT "EvidenceReview_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceReview" ADD CONSTRAINT "EvidenceReview_evidenceId_fkey" FOREIGN KEY ("evidenceId") REFERENCES "Evidence"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceReview" ADD CONSTRAINT "EvidenceReview_evidenceVersionId_fkey" FOREIGN KEY ("evidenceVersionId") REFERENCES "EvidenceVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceReview" ADD CONSTRAINT "EvidenceReview_versionUploadedById_fkey" FOREIGN KEY ("versionUploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceReview" ADD CONSTRAINT "EvidenceReview_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceLink" ADD CONSTRAINT "EvidenceLink_controlId_fkey" FOREIGN KEY ("controlId") REFERENCES "Control"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceLink" ADD CONSTRAINT "EvidenceLink_assessmentControlId_fkey" FOREIGN KEY ("assessmentControlId") REFERENCES "AssessmentControl"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Catalog values: a number in the EVD format, a reporting period that ends after it starts, no blank
-- source system, and a review state that names the version it applies to.
ALTER TABLE "Evidence" ADD CONSTRAINT "Evidence_number_format"
  CHECK ("evidenceNumber" ~ '^EVD-[0-9]{4}-[0-9]{4,}$');

ALTER TABLE "Evidence" ADD CONSTRAINT "Evidence_reporting_period_valid"
  CHECK ("reportingPeriodStart" IS NULL OR "reportingPeriodEnd" IS NULL OR "reportingPeriodEnd" >= "reportingPeriodStart");

ALTER TABLE "Evidence" ADD CONSTRAINT "Evidence_source_system_not_blank"
  CHECK ("sourceSystem" IS NULL OR length(btrim("sourceSystem")) BETWEEN 1 AND 200);

ALTER TABLE "Evidence" ADD CONSTRAINT "Evidence_review_state_consistent"
  CHECK (("reviewStatus" IS NULL) = ("reviewedVersion" IS NULL));

-- A link points at exactly the record its type names, and has a role. Replaces the E3 check, which
-- knew only exceptions; existing rows satisfy both.
ALTER TABLE "EvidenceLink" DROP CONSTRAINT "EvidenceLink_subject_matches_type";
ALTER TABLE "EvidenceLink" ADD CONSTRAINT "EvidenceLink_subject_matches_type"
  CHECK (
    ("subjectType" = 'EXCEPTION') = ("exceptionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL') = ("controlId" IS NOT NULL)
    AND ("subjectType" = 'ASSESSMENT_CONTROL') = ("assessmentControlId" IS NOT NULL)
    AND length(btrim("role")) > 0
  );

-- The reviewer is never the person who uploaded the version; a rejection says why.
ALTER TABLE "EvidenceReview" ADD CONSTRAINT "EvidenceReview_reviewer_not_uploader"
  CHECK ("reviewerId" <> "versionUploadedById");

ALTER TABLE "EvidenceReview" ADD CONSTRAINT "EvidenceReview_rejection_explained"
  CHECK ("status" <> 'REJECTED' OR length(btrim(coalesce("note", ''))) >= 10);

ALTER TABLE "EvidenceReview" ADD CONSTRAINT "EvidenceReview_note_length"
  CHECK ("note" IS NULL OR length("note") <= 2000);

-- A link, its document and its record belong to one organization.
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
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER evidence_link_same_organization
  BEFORE INSERT ON "EvidenceLink"
  FOR EACH ROW EXECUTE FUNCTION evidence_link_same_organization();

-- A link keeps its document, record and role; only the required flag can change, and it cannot be
-- set on superseded evidence. Extends the E3 function to the new subject columns.
CREATE OR REPLACE FUNCTION evidence_link_integrity() RETURNS trigger AS $$
BEGIN
  IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."evidenceId" IS DISTINCT FROM OLD."evidenceId"
     OR NEW."subjectType" IS DISTINCT FROM OLD."subjectType"
     OR NEW."exceptionId" IS DISTINCT FROM OLD."exceptionId"
     OR NEW."controlId" IS DISTINCT FROM OLD."controlId"
     OR NEW."assessmentControlId" IS DISTINCT FROM OLD."assessmentControlId"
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

-- Catalog integrity: the number never changes, the owner is in the organization, and the review
-- state is written only by the review and version triggers below (trigger depth > 1), never directly.
CREATE OR REPLACE FUNCTION evidence_catalog_integrity() RETURNS trigger AS $$
BEGIN
  IF NEW."ownerId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "User" WHERE "id" = NEW."ownerId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'The evidence owner must belong to the organization.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."reviewStatus" IS NOT NULL OR NEW."reviewedVersion" IS NOT NULL THEN
      RAISE EXCEPTION 'Evidence is recorded unreviewed; record a review instead.';
    END IF;
  ELSE
    IF NEW."evidenceNumber" IS DISTINCT FROM OLD."evidenceNumber" THEN
      RAISE EXCEPTION 'The number of an evidence document cannot be changed.';
    END IF;
    IF (NEW."reviewStatus" IS DISTINCT FROM OLD."reviewStatus"
        OR NEW."reviewedVersion" IS DISTINCT FROM OLD."reviewedVersion")
       AND pg_trigger_depth() < 2 THEN
      RAISE EXCEPTION 'The review state of evidence changes only by recording a review or a version.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER evidence_catalog_integrity
  BEFORE INSERT OR UPDATE ON "Evidence"
  FOR EACH ROW EXECUTE FUNCTION evidence_catalog_integrity();

-- A review names the latest version of its document, copies that version's uploader, and is by a
-- person in the same organization.
CREATE OR REPLACE FUNCTION evidence_review_integrity() RETURNS trigger AS $$
DECLARE
  v RECORD;
BEGIN
  SELECT ver."evidenceId", ver."version", ver."createdById", e."organizationId"
    INTO v
    FROM "EvidenceVersion" ver JOIN "Evidence" e ON e."id" = ver."evidenceId"
   WHERE ver."id" = NEW."evidenceVersionId";
  IF NOT FOUND OR v."evidenceId" <> NEW."evidenceId" OR v."organizationId" <> NEW."organizationId" THEN
    RAISE EXCEPTION 'A review must name a version of its evidence document.';
  END IF;
  IF v."createdById" <> NEW."versionUploadedById" THEN
    RAISE EXCEPTION 'A review must record who uploaded the version.';
  END IF;
  IF EXISTS (SELECT 1 FROM "EvidenceVersion" WHERE "evidenceId" = NEW."evidenceId" AND "version" > v."version") THEN
    RAISE EXCEPTION 'Only the latest version of evidence can be reviewed.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."reviewerId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'The reviewer must belong to the organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER evidence_review_integrity
  BEFORE INSERT ON "EvidenceReview"
  FOR EACH ROW EXECUTE FUNCTION evidence_review_integrity();

-- The document's review state follows its latest review ...
CREATE OR REPLACE FUNCTION evidence_review_applied() RETURNS trigger AS $$
BEGIN
  UPDATE "Evidence"
     SET "reviewStatus" = NEW."status",
         "reviewedVersion" = (SELECT "version" FROM "EvidenceVersion" WHERE "id" = NEW."evidenceVersionId")
   WHERE "id" = NEW."evidenceId";
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER evidence_review_applied
  AFTER INSERT ON "EvidenceReview"
  FOR EACH ROW EXECUTE FUNCTION evidence_review_applied();

-- ... and a new version starts unreviewed.
CREATE OR REPLACE FUNCTION evidence_version_resets_review() RETURNS trigger AS $$
BEGIN
  UPDATE "Evidence"
     SET "reviewStatus" = NULL, "reviewedVersion" = NULL
   WHERE "id" = NEW."evidenceId" AND "reviewStatus" IS NOT NULL;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER evidence_version_resets_review
  AFTER INSERT ON "EvidenceVersion"
  FOR EACH ROW EXECUTE FUNCTION evidence_version_resets_review();

-- The library item behind an assessed control belongs to the assessment's organization.
CREATE OR REPLACE FUNCTION assessment_control_evidence_same_organization() RETURNS trigger AS $$
BEGIN
  IF NEW."evidenceId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Evidence" e JOIN "RiskAssessment" a ON a."organizationId" = e."organizationId"
        WHERE e."id" = NEW."evidenceId" AND a."id" = NEW."assessmentId") THEN
    RAISE EXCEPTION 'An assessed control can only rely on evidence in its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER assessment_control_evidence_same_organization
  BEFORE INSERT OR UPDATE OF "evidenceId", "assessmentId" ON "AssessmentControl"
  FOR EACH ROW EXECUTE FUNCTION assessment_control_evidence_same_organization();

-- Reviews are append-only for the runtime role.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crip_app') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON "EvidenceReview" FROM crip_app;
  END IF;
END
$$;
