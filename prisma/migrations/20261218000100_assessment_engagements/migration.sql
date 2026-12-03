-- G15 Engagement assessments (ADR-036). Rollback: prisma/rollback/20261218000100_assessment_engagements.sql

ALTER TABLE "RecordVersion" ADD COLUMN "engagementAssessmentId" TEXT;
ALTER TABLE "WorkflowInstance" ADD COLUMN "engagementAssessmentId" TEXT;
ALTER TABLE "EvidenceLink" ADD COLUMN "engagementAssessmentId" TEXT;
ALTER TABLE "Comment" ADD COLUMN "engagementAssessmentId" TEXT;

CREATE TABLE "EngagementAssessment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "assessmentNumber" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "assessmentType" "AssessmentType" NOT NULL,
    "status" "EngagementAssessmentStatus" NOT NULL DEFAULT 'DRAFT',
    "templateId" TEXT NOT NULL,
    "templatePublicationId" TEXT,
    "templatePublicationVersion" INTEGER,
    "scoringModelVersionId" TEXT NOT NULL,
    "scopeStatement" TEXT NOT NULL DEFAULT '',
    "businessObjective" TEXT,
    "businessUnitId" TEXT,
    "legalEntityId" TEXT,
    "regionId" TEXT,
    "ownerId" TEXT,
    "businessOwnerId" TEXT,
    "technicalOwnerId" TEXT,
    "assessorId" TEXT,
    "dataClassification" "Classification",
    "crownJewel" BOOLEAN NOT NULL DEFAULT false,
    "assumptions" TEXT,
    "limitations" TEXT,
    "executiveSummary" TEXT,
    "startedOn" DATE,
    "dueOn" DATE,
    "completedOn" DATE,
    "nextReassessmentOn" DATE,
    "submittedRecordVersionId" TEXT,
    "approvedRecordVersionId" TEXT,
    "returnReason" TEXT,
    "evidenceRequestNote" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "EngagementAssessment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EngagementAssessmentAssignment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "sectionKey" TEXT,
    "questionKey" TEXT,
    "assigneeId" TEXT NOT NULL,
    "assignedById" TEXT NOT NULL,
    "delegatedFromId" TEXT,
    "assignedAt" TIMESTAMPTZ(6) NOT NULL,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "EngagementAssessmentAssignment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EngagementAssessmentResponse" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "questionKey" TEXT NOT NULL,
    "value" JSONB NOT NULL DEFAULT '{}',
    "updatedById" TEXT NOT NULL,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "EngagementAssessmentResponse_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EngagementAssessmentReviewer" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EngagementAssessmentReviewer_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EngagementAssessmentAsset" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EngagementAssessmentAsset_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EngagementAssessmentProcess" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "processId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EngagementAssessmentProcess_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EngagementAssessment_organizationId_assessmentNumber_key" ON "EngagementAssessment"("organizationId", "assessmentNumber");
CREATE INDEX "EngagementAssessment_organizationId_status_idx" ON "EngagementAssessment"("organizationId", "status");
CREATE INDEX "EngagementAssessment_templateId_idx" ON "EngagementAssessment"("templateId");
CREATE INDEX "EngagementAssessment_templatePublicationId_idx" ON "EngagementAssessment"("templatePublicationId");
CREATE INDEX "EngagementAssessment_scoringModelVersionId_idx" ON "EngagementAssessment"("scoringModelVersionId");
CREATE INDEX "EngagementAssessment_assessorId_idx" ON "EngagementAssessment"("assessorId");

CREATE INDEX "EngagementAssessmentAssignment_assessmentId_idx" ON "EngagementAssessmentAssignment"("assessmentId");
CREATE INDEX "EngagementAssessmentAssignment_assigneeId_idx" ON "EngagementAssessmentAssignment"("assigneeId");
CREATE INDEX "EngagementAssessmentAssignment_organizationId_idx" ON "EngagementAssessmentAssignment"("organizationId");
CREATE UNIQUE INDEX "EngagementAssessmentAssignment_scope_unique"
  ON "EngagementAssessmentAssignment"("assessmentId", "assigneeId", COALESCE("sectionKey", ''), COALESCE("questionKey", ''));

CREATE UNIQUE INDEX "EngagementAssessmentResponse_assessmentId_questionKey_key" ON "EngagementAssessmentResponse"("assessmentId", "questionKey");
CREATE INDEX "EngagementAssessmentResponse_organizationId_idx" ON "EngagementAssessmentResponse"("organizationId");

CREATE UNIQUE INDEX "EngagementAssessmentReviewer_assessmentId_userId_key" ON "EngagementAssessmentReviewer"("assessmentId", "userId");
CREATE INDEX "EngagementAssessmentReviewer_organizationId_idx" ON "EngagementAssessmentReviewer"("organizationId");

CREATE UNIQUE INDEX "EngagementAssessmentAsset_assessmentId_assetId_key" ON "EngagementAssessmentAsset"("assessmentId", "assetId");
CREATE INDEX "EngagementAssessmentAsset_organizationId_assetId_idx" ON "EngagementAssessmentAsset"("organizationId", "assetId");

CREATE UNIQUE INDEX "EngagementAssessmentProcess_assessmentId_processId_key" ON "EngagementAssessmentProcess"("assessmentId", "processId");
CREATE INDEX "EngagementAssessmentProcess_organizationId_processId_idx" ON "EngagementAssessmentProcess"("organizationId", "processId");

CREATE UNIQUE INDEX "RecordVersion_engagementAssessmentId_version_key" ON "RecordVersion"("engagementAssessmentId", "version");
CREATE INDEX "WorkflowInstance_engagementAssessmentId_idx" ON "WorkflowInstance"("engagementAssessmentId");

CREATE UNIQUE INDEX "EngagementAssessment_submittedRecordVersionId_key" ON "EngagementAssessment"("submittedRecordVersionId");
CREATE UNIQUE INDEX "EngagementAssessment_approvedRecordVersionId_key" ON "EngagementAssessment"("approvedRecordVersionId");

CREATE INDEX "EvidenceLink_engagementAssessmentId_idx" ON "EvidenceLink"("engagementAssessmentId");
CREATE UNIQUE INDEX "EvidenceLink_evidenceId_engagementAssessmentId_key" ON "EvidenceLink"("evidenceId", "engagementAssessmentId");

CREATE INDEX "Comment_engagementAssessmentId_createdAt_idx" ON "Comment"("engagementAssessmentId", "createdAt");

ALTER TABLE "RecordVersion" ADD CONSTRAINT "RecordVersion_engagementAssessmentId_fkey" FOREIGN KEY ("engagementAssessmentId") REFERENCES "EngagementAssessment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_engagementAssessmentId_fkey" FOREIGN KEY ("engagementAssessmentId") REFERENCES "EngagementAssessment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "EngagementAssessment" ADD CONSTRAINT "EngagementAssessment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EngagementAssessment" ADD CONSTRAINT "EngagementAssessment_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "AssessmentTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EngagementAssessment" ADD CONSTRAINT "EngagementAssessment_templatePublicationId_fkey" FOREIGN KEY ("templatePublicationId") REFERENCES "TemplatePublication"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EngagementAssessment" ADD CONSTRAINT "EngagementAssessment_scoringModelVersionId_fkey" FOREIGN KEY ("scoringModelVersionId") REFERENCES "ScoringModelVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EngagementAssessment" ADD CONSTRAINT "EngagementAssessment_businessUnitId_fkey" FOREIGN KEY ("businessUnitId") REFERENCES "BusinessUnit"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EngagementAssessment" ADD CONSTRAINT "EngagementAssessment_legalEntityId_fkey" FOREIGN KEY ("legalEntityId") REFERENCES "LegalEntity"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EngagementAssessment" ADD CONSTRAINT "EngagementAssessment_regionId_fkey" FOREIGN KEY ("regionId") REFERENCES "Region"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EngagementAssessment" ADD CONSTRAINT "EngagementAssessment_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EngagementAssessment" ADD CONSTRAINT "EngagementAssessment_businessOwnerId_fkey" FOREIGN KEY ("businessOwnerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EngagementAssessment" ADD CONSTRAINT "EngagementAssessment_technicalOwnerId_fkey" FOREIGN KEY ("technicalOwnerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EngagementAssessment" ADD CONSTRAINT "EngagementAssessment_assessorId_fkey" FOREIGN KEY ("assessorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EngagementAssessment" ADD CONSTRAINT "EngagementAssessment_submittedRecordVersionId_fkey" FOREIGN KEY ("submittedRecordVersionId") REFERENCES "RecordVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EngagementAssessment" ADD CONSTRAINT "EngagementAssessment_approvedRecordVersionId_fkey" FOREIGN KEY ("approvedRecordVersionId") REFERENCES "RecordVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EngagementAssessment" ADD CONSTRAINT "EngagementAssessment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "EngagementAssessmentAssignment" ADD CONSTRAINT "EngagementAssessmentAssignment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EngagementAssessmentAssignment" ADD CONSTRAINT "EngagementAssessmentAssignment_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "EngagementAssessment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EngagementAssessmentAssignment" ADD CONSTRAINT "EngagementAssessmentAssignment_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EngagementAssessmentAssignment" ADD CONSTRAINT "EngagementAssessmentAssignment_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EngagementAssessmentAssignment" ADD CONSTRAINT "EngagementAssessmentAssignment_delegatedFromId_fkey" FOREIGN KEY ("delegatedFromId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "EngagementAssessmentResponse" ADD CONSTRAINT "EngagementAssessmentResponse_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EngagementAssessmentResponse" ADD CONSTRAINT "EngagementAssessmentResponse_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "EngagementAssessment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EngagementAssessmentResponse" ADD CONSTRAINT "EngagementAssessmentResponse_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "EngagementAssessmentReviewer" ADD CONSTRAINT "EngagementAssessmentReviewer_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EngagementAssessmentReviewer" ADD CONSTRAINT "EngagementAssessmentReviewer_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "EngagementAssessment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EngagementAssessmentReviewer" ADD CONSTRAINT "EngagementAssessmentReviewer_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "EngagementAssessmentAsset" ADD CONSTRAINT "EngagementAssessmentAsset_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EngagementAssessmentAsset" ADD CONSTRAINT "EngagementAssessmentAsset_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "EngagementAssessment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EngagementAssessmentAsset" ADD CONSTRAINT "EngagementAssessmentAsset_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EngagementAssessmentAsset" ADD CONSTRAINT "EngagementAssessmentAsset_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "EngagementAssessmentProcess" ADD CONSTRAINT "EngagementAssessmentProcess_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EngagementAssessmentProcess" ADD CONSTRAINT "EngagementAssessmentProcess_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "EngagementAssessment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EngagementAssessmentProcess" ADD CONSTRAINT "EngagementAssessmentProcess_processId_fkey" FOREIGN KEY ("processId") REFERENCES "BusinessProcess"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EngagementAssessmentProcess" ADD CONSTRAINT "EngagementAssessmentProcess_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "EvidenceLink" ADD CONSTRAINT "EvidenceLink_engagementAssessmentId_fkey" FOREIGN KEY ("engagementAssessmentId") REFERENCES "EngagementAssessment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Comment" ADD CONSTRAINT "Comment_engagementAssessmentId_fkey" FOREIGN KEY ("engagementAssessmentId") REFERENCES "EngagementAssessment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "EngagementAssessment" ADD CONSTRAINT "EngagementAssessment_number_format"
  CHECK ("assessmentNumber" ~ '^ASM-[0-9]{4}-[0-9]{4,}$');

ALTER TABLE "EngagementAssessment" ADD CONSTRAINT "EngagementAssessment_text_valid"
  CHECK (
    length(btrim("title")) BETWEEN 3 AND 200
    AND length("description") <= 4000
    AND length("scopeStatement") <= 4000
    AND ("businessObjective" IS NULL OR length("businessObjective") <= 2000)
    AND ("assumptions" IS NULL OR length("assumptions") <= 4000)
    AND ("limitations" IS NULL OR length("limitations") <= 4000)
    AND ("executiveSummary" IS NULL OR length("executiveSummary") <= 8000)
    AND ("returnReason" IS NULL OR length(btrim("returnReason")) BETWEEN 10 AND 2000)
    AND ("evidenceRequestNote" IS NULL OR length(btrim("evidenceRequestNote")) BETWEEN 10 AND 2000)
  );

ALTER TABLE "EngagementAssessment" ADD CONSTRAINT "EngagementAssessment_template_publication_consistent"
  CHECK (
  ("templatePublicationId" IS NULL AND "templatePublicationVersion" IS NULL)
    OR ("templatePublicationId" IS NOT NULL AND "templatePublicationVersion" IS NOT NULL AND "templatePublicationVersion" >= 1)
  );

ALTER TABLE "EngagementAssessment" ADD CONSTRAINT "EngagementAssessment_dates_valid"
  CHECK (
    ("completedOn" IS NULL OR "startedOn" IS NULL OR "completedOn" >= "startedOn")
    AND ("dueOn" IS NULL OR "startedOn" IS NULL OR "dueOn" >= "startedOn")
  );

ALTER TABLE "EngagementAssessment" ADD CONSTRAINT "EngagementAssessment_approved_version_matches_status"
  CHECK (
    ("status" IN ('APPROVED', 'CLOSED') AND "approvedRecordVersionId" IS NOT NULL)
    OR ("status" NOT IN ('APPROVED', 'CLOSED') AND "approvedRecordVersionId" IS NULL)
  );

ALTER TABLE "EngagementAssessmentAssignment" ADD CONSTRAINT "EngagementAssessmentAssignment_scope_valid"
  CHECK (NOT ("sectionKey" IS NOT NULL AND "questionKey" IS NOT NULL));

CREATE OR REPLACE FUNCTION engagement_assessment_integrity() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'An engagement assessment is created by a person of its organization.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "AssessmentTemplate" WHERE "id" = NEW."templateId" AND "organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'An engagement assessment uses a template of its organization.';
    END IF;
    IF NOT EXISTS (
         SELECT 1 FROM "ScoringModelVersion"
          WHERE "id" = NEW."scoringModelVersionId" AND "organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'An engagement assessment uses a scoring model version of its organization.';
    END IF;
    IF NEW."status" <> 'DRAFT' THEN
      RAISE EXCEPTION 'An engagement assessment is created in draft.';
    END IF;
  ELSE
    IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
       OR NEW."assessmentNumber" IS DISTINCT FROM OLD."assessmentNumber"
       OR NEW."templateId" IS DISTINCT FROM OLD."templateId"
       OR NEW."scoringModelVersionId" IS DISTINCT FROM OLD."scoringModelVersionId"
       OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
       OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
      RAISE EXCEPTION 'An engagement assessment keeps its organization, number, template, methodology and creator.';
    END IF;
    IF NEW."status" = 'UNDER_REVIEW' AND OLD."status" <> 'UNDER_REVIEW' AND NOT EXISTS (
         SELECT 1 FROM "WorkflowInstance" WHERE "engagementAssessmentId" = NEW."id" AND "status" = 'IN_PROGRESS') THEN
      RAISE EXCEPTION 'An engagement assessment goes under review only with an approval run in progress.';
    END IF;
    IF OLD."status" = 'UNDER_REVIEW' AND (
         NEW."title" IS DISTINCT FROM OLD."title"
         OR NEW."description" IS DISTINCT FROM OLD."description"
         OR NEW."scopeStatement" IS DISTINCT FROM OLD."scopeStatement"
         OR NEW."assumptions" IS DISTINCT FROM OLD."assumptions"
         OR NEW."limitations" IS DISTINCT FROM OLD."limitations"
         OR NEW."executiveSummary" IS DISTINCT FROM OLD."executiveSummary"
         OR NEW."templatePublicationId" IS DISTINCT FROM OLD."templatePublicationId"
         OR NEW."templatePublicationVersion" IS DISTINCT FROM OLD."templatePublicationVersion") THEN
      RAISE EXCEPTION 'An engagement assessment under review cannot be edited.';
    END IF;
  END IF;
  IF NEW."templatePublicationId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "TemplatePublication" tp
        WHERE tp."id" = NEW."templatePublicationId" AND tp."templateId" = NEW."templateId" AND tp."organizationId" = NEW."organizationId"
          AND tp."version" = NEW."templatePublicationVersion") THEN
    RAISE EXCEPTION 'An engagement assessment pins a publication of its template.';
  END IF;
  IF NEW."assessorId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "User" WHERE "id" = NEW."assessorId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'An engagement assessment names people of its organization.';
  END IF;
  IF NEW."ownerId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "User" WHERE "id" = NEW."ownerId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'An engagement assessment names people of its organization.';
  END IF;
  IF NEW."businessOwnerId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "User" WHERE "id" = NEW."businessOwnerId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'An engagement assessment names people of its organization.';
  END IF;
  IF NEW."technicalOwnerId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "User" WHERE "id" = NEW."technicalOwnerId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'An engagement assessment names people of its organization.';
  END IF;
  IF NEW."businessUnitId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "BusinessUnit" WHERE "id" = NEW."businessUnitId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'An engagement assessment scope belongs to its organization.';
  END IF;
  IF NEW."legalEntityId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "LegalEntity" WHERE "id" = NEW."legalEntityId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'An engagement assessment scope belongs to its organization.';
  END IF;
  IF NEW."regionId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Region" WHERE "id" = NEW."regionId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'An engagement assessment scope belongs to its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER engagement_assessment_integrity
  BEFORE INSERT OR UPDATE ON "EngagementAssessment"
  FOR EACH ROW EXECUTE FUNCTION engagement_assessment_integrity();

CREATE OR REPLACE FUNCTION engagement_assessment_assignment_integrity() RETURNS trigger AS $$
DECLARE
  st "EngagementAssessmentStatus";
BEGIN
  SELECT "status" INTO st FROM "EngagementAssessment" WHERE "id" = NEW."assessmentId";
  IF NOT FOUND OR NOT EXISTS (
       SELECT 1 FROM "EngagementAssessment" WHERE "id" = NEW."assessmentId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'An assignment belongs to an engagement assessment of its organization.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."assigneeId" AND "organizationId" = NEW."organizationId")
     OR NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."assignedById" AND "organizationId" = NEW."organizationId")
     OR (NEW."delegatedFromId" IS NOT NULL AND NOT EXISTS (
           SELECT 1 FROM "User" WHERE "id" = NEW."delegatedFromId" AND "organizationId" = NEW."organizationId")) THEN
    RAISE EXCEPTION 'An assignment names people of its organization.';
  END IF;
  IF st IN ('UNDER_REVIEW', 'APPROVED', 'CLOSED') THEN
    RAISE EXCEPTION 'An assignment cannot change while the assessment is under review or closed.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER engagement_assessment_assignment_integrity
  BEFORE INSERT OR UPDATE ON "EngagementAssessmentAssignment"
  FOR EACH ROW EXECUTE FUNCTION engagement_assessment_assignment_integrity();

CREATE OR REPLACE FUNCTION engagement_assessment_response_integrity() RETURNS trigger AS $$
DECLARE
  st "EngagementAssessmentStatus";
BEGIN
  SELECT "status" INTO st FROM "EngagementAssessment" WHERE "id" = NEW."assessmentId";
  IF NOT FOUND OR NOT EXISTS (
       SELECT 1 FROM "EngagementAssessment" WHERE "id" = NEW."assessmentId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A response belongs to an engagement assessment of its organization.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."updatedById" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A response is saved by a person of its organization.';
  END IF;
  IF st IN ('UNDER_REVIEW', 'APPROVED', 'CLOSED') THEN
    RAISE EXCEPTION 'A response cannot change while the assessment is under review or closed.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER engagement_assessment_response_integrity
  BEFORE INSERT OR UPDATE ON "EngagementAssessmentResponse"
  FOR EACH ROW EXECUTE FUNCTION engagement_assessment_response_integrity();

CREATE OR REPLACE FUNCTION engagement_assessment_reviewer_integrity() RETURNS trigger AS $$
DECLARE
  assessor TEXT;
BEGIN
  SELECT "assessorId" INTO assessor FROM "EngagementAssessment" WHERE "id" = NEW."assessmentId";
  IF NOT FOUND OR NOT EXISTS (
       SELECT 1 FROM "EngagementAssessment" WHERE "id" = NEW."assessmentId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A reviewer belongs to an engagement assessment of its organization.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."userId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A reviewer is a person of its organization.';
  END IF;
  IF assessor IS NOT NULL AND NEW."userId" = assessor THEN
    RAISE EXCEPTION 'The assessor cannot be a reviewer of the same engagement assessment.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER engagement_assessment_reviewer_integrity
  BEFORE INSERT ON "EngagementAssessmentReviewer"
  FOR EACH ROW EXECUTE FUNCTION engagement_assessment_reviewer_integrity();

CREATE OR REPLACE FUNCTION engagement_assessment_asset_same_organization() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (
       SELECT 1 FROM "EngagementAssessment" ea
        WHERE ea."id" = NEW."assessmentId" AND ea."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'An asset link belongs to an engagement assessment of its organization.';
  END IF;
  IF NOT EXISTS (
       SELECT 1 FROM "Asset" a WHERE a."id" = NEW."assetId" AND a."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'An asset link is to an asset of its organization.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'An asset link is created by a person of its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER engagement_assessment_asset_same_organization
  BEFORE INSERT OR UPDATE ON "EngagementAssessmentAsset"
  FOR EACH ROW EXECUTE FUNCTION engagement_assessment_asset_same_organization();

CREATE OR REPLACE FUNCTION engagement_assessment_process_same_organization() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (
       SELECT 1 FROM "EngagementAssessment" ea
        WHERE ea."id" = NEW."assessmentId" AND ea."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A process link belongs to an engagement assessment of its organization.';
  END IF;
  IF NOT EXISTS (
       SELECT 1 FROM "BusinessProcess" p WHERE p."id" = NEW."processId" AND p."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A process link is to a process of its organization.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A process link is created by a person of its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER engagement_assessment_process_same_organization
  BEFORE INSERT OR UPDATE ON "EngagementAssessmentProcess"
  FOR EACH ROW EXECUTE FUNCTION engagement_assessment_process_same_organization();

ALTER TABLE "RecordVersion" DROP CONSTRAINT "RecordVersion_subject_matches_type";
ALTER TABLE "RecordVersion" ADD CONSTRAINT "RecordVersion_subject_matches_type"
  CHECK (
    ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL_MAPPING') = ("mappingId" IS NOT NULL)
    AND ("subjectType" = 'STATEMENT_OF_APPLICABILITY') = ("soaId" IS NOT NULL)
    AND ("subjectType" = 'ASSESSMENT_TEMPLATE') = ("assessmentTemplateId" IS NOT NULL)
    AND ("subjectType" = 'ENGAGEMENT_ASSESSMENT') = ("engagementAssessmentId" IS NOT NULL)
  );

ALTER TABLE "WorkflowInstance" DROP CONSTRAINT "WorkflowInstance_subject_matches_type";
ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_subject_matches_type"
  CHECK (
    ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL_MAPPING') = ("mappingId" IS NOT NULL)
    AND ("subjectType" = 'STATEMENT_OF_APPLICABILITY') = ("soaId" IS NOT NULL)
    AND ("subjectType" = 'ASSESSMENT_TEMPLATE') = ("assessmentTemplateId" IS NOT NULL)
    AND ("subjectType" = 'ENGAGEMENT_ASSESSMENT') = ("engagementAssessmentId" IS NOT NULL)
  );

CREATE UNIQUE INDEX "WorkflowInstance_one_in_progress_per_engagement_assessment"
  ON "WorkflowInstance"("engagementAssessmentId") WHERE "status" = 'IN_PROGRESS';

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
  IF NEW."assessmentTemplateId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "AssessmentTemplate" WHERE "id" = NEW."assessmentTemplateId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A record version is of a record in its organization.';
  END IF;
  IF NEW."engagementAssessmentId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "EngagementAssessment" WHERE "id" = NEW."engagementAssessmentId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A record version is of a record in its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION workflow_instance_engagement_assessment() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW."engagementAssessmentId" IS DISTINCT FROM OLD."engagementAssessmentId" THEN
      RAISE EXCEPTION 'A workflow run keeps its record.';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."engagementAssessmentId" IS NOT NULL THEN
    IF NOT EXISTS (
         SELECT 1 FROM "RecordVersion" WHERE "id" = NEW."recordVersionId" AND "engagementAssessmentId" = NEW."engagementAssessmentId") THEN
      RAISE EXCEPTION 'A workflow run is for the record its record version snapshots.';
    END IF;
    IF NOT EXISTS (
         SELECT 1 FROM "EngagementAssessment" WHERE "id" = NEW."engagementAssessmentId" AND "status" = 'SUBMITTED') THEN
      RAISE EXCEPTION 'An engagement assessment is submitted for approval from submitted.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER workflow_instance_engagement_assessment
  BEFORE INSERT OR UPDATE ON "WorkflowInstance"
  FOR EACH ROW EXECUTE FUNCTION workflow_instance_engagement_assessment();

ALTER TABLE "EvidenceLink" DROP CONSTRAINT "EvidenceLink_subject_matches_type";
ALTER TABLE "EvidenceLink" ADD CONSTRAINT "EvidenceLink_subject_matches_type"
  CHECK (
    ("subjectType" = 'EXCEPTION') = ("exceptionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL') = ("controlId" IS NOT NULL)
    AND ("subjectType" = 'ASSESSMENT_CONTROL') = ("assessmentControlId" IS NOT NULL)
    AND ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND ("subjectType" = 'ENGAGEMENT_ASSESSMENT') = ("engagementAssessmentId" IS NOT NULL)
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
  IF NEW."engagementAssessmentId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "EngagementAssessment" WHERE "id" = NEW."engagementAssessmentId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Evidence can only be linked to a record in its organization.';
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
     OR NEW."engagementAssessmentId" IS DISTINCT FROM OLD."engagementAssessmentId"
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

ALTER TABLE "Comment" DROP CONSTRAINT "Comment_exactly_one_subject";
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_exactly_one_subject"
  CHECK (num_nonnulls("exceptionId", "riskId", "assetId", "businessProcessId", "engagementAssessmentId") = 1) NOT VALID;
ALTER TABLE "Comment" VALIDATE CONSTRAINT "Comment_exactly_one_subject";

CREATE OR REPLACE FUNCTION comment_corrects_same_subject() RETURNS trigger AS $$
BEGIN
  IF NEW."correctsId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Comment" c
        WHERE c."id" = NEW."correctsId"
          AND c."organizationId" = NEW."organizationId"
          AND c."exceptionId" IS NOT DISTINCT FROM NEW."exceptionId"
          AND c."riskId" IS NOT DISTINCT FROM NEW."riskId"
          AND c."assetId" IS NOT DISTINCT FROM NEW."assetId"
          AND c."businessProcessId" IS NOT DISTINCT FROM NEW."businessProcessId"
          AND c."engagementAssessmentId" IS NOT DISTINCT FROM NEW."engagementAssessmentId") THEN
    RAISE EXCEPTION 'A comment can only correct a comment on the same record.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION comment_subject_same_organization() RETURNS trigger AS $$
BEGIN
  IF NEW."riskId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Risk" r WHERE r."id" = NEW."riskId" AND r."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A comment and its record must belong to the same organization.' USING ERRCODE = '23514';
  END IF;
  IF NEW."exceptionId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Exception" e WHERE e."id" = NEW."exceptionId" AND e."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A comment and its record must belong to the same organization.' USING ERRCODE = '23514';
  END IF;
  IF NEW."assetId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Asset" a WHERE a."id" = NEW."assetId" AND a."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A comment and its record must belong to the same organization.' USING ERRCODE = '23514';
  END IF;
  IF NEW."businessProcessId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "BusinessProcess" p WHERE p."id" = NEW."businessProcessId" AND p."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A comment and its record must belong to the same organization.' USING ERRCODE = '23514';
  END IF;
  IF NEW."engagementAssessmentId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "EngagementAssessment" ea WHERE ea."id" = NEW."engagementAssessmentId" AND ea."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A comment and its record must belong to the same organization.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crip_app') THEN
    REVOKE DELETE, TRUNCATE ON "EngagementAssessment" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "EngagementAssessmentReviewer" FROM crip_app;
  END IF;
END
$$;

INSERT INTO "WorkflowDefinitionVersion"
  ("id", "organizationId", "recordType", "version", "status", "isActive", "definition", "definitionSha256", "changeSummary", "effectiveFrom")
SELECT gen_random_uuid()::text, o."id", 'ENGAGEMENT_ASSESSMENT', 1, 'ACTIVE', true,
       '{"requiredFields":{"SUBMIT":["scopeStatement","executiveSummary"]},"segregation":{"exclude":["SUBMITTER","ASSESSOR"]},"stages":[{"escalateTo":[],"key":"approval","label":"Engagement assessment approval","slaDays":10,"steps":[{"approvers":{"roles":["CISO"]},"key":"assessment_approval","label":"Engagement assessment approval"}]}]}'::jsonb,
       'c3267a710e01097d99f655d401a9d42f4bf435d133dfc9db377b81cbef38a617',
       'Default engagement assessment approval: one approval by the CISO, who did not submit or assess it.',
       CURRENT_TIMESTAMP
  FROM "Organization" o
 WHERE NOT EXISTS (
   SELECT 1 FROM "WorkflowDefinitionVersion" d WHERE d."organizationId" = o."id" AND d."recordType" = 'ENGAGEMENT_ASSESSMENT');