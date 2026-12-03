-- G15 assessment records, responses and workflow (ADR-036). Additive: new tables for assessments,
-- their reviewers, assets, processes, frameworks, assignments, responses and evidence requests, and
-- a fifth subject (the assessment) on record versions, workflow runs, comments and evidence links.
-- Rollback: prisma/rollback/20261218000100_assessments.sql.

-- AlterTable
ALTER TABLE "Comment" ADD COLUMN     "assessmentId" TEXT;

-- AlterTable
ALTER TABLE "EvidenceLink" ADD COLUMN     "assessmentId" TEXT;

-- AlterTable
ALTER TABLE "RecordVersion" ADD COLUMN     "assessmentId" TEXT;

-- AlterTable
ALTER TABLE "WorkflowInstance" ADD COLUMN     "assessmentId" TEXT;

-- CreateTable
CREATE TABLE "Assessment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "assessmentNumber" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "assessmentType" "AssessmentType" NOT NULL,
    "templateVersionId" TEXT NOT NULL,
    "scoringModelVersionId" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "assumptions" TEXT,
    "executiveSummary" TEXT,
    "businessUnitId" TEXT,
    "legalEntityId" TEXT,
    "regionId" TEXT,
    "ownerId" TEXT NOT NULL,
    "assessorId" TEXT,
    "classification" "Classification" NOT NULL DEFAULT 'INTERNAL',
    "crownJewel" BOOLEAN NOT NULL DEFAULT false,
    "startDate" DATE,
    "dueDate" DATE,
    "reassessmentDueOn" DATE,
    "status" "AssessmentRecordStatus" NOT NULL DEFAULT 'DRAFT',
    "launchedAt" TIMESTAMPTZ(6),
    "launchedById" TEXT,
    "submittedAt" TIMESTAMPTZ(6),
    "approvedRecordVersionId" TEXT,
    "contentSha256" CHAR(64),
    "approvedAt" TIMESTAMPTZ(6),
    "approvedById" TEXT,
    "score" DECIMAL(5,1),
    "scoreRule" TEXT,
    "remediationNote" TEXT,
    "remediationRecordedAt" TIMESTAMPTZ(6),
    "remediationRecordedById" TEXT,
    "closureNote" TEXT,
    "closedAt" TIMESTAMPTZ(6),
    "closedById" TEXT,
    "cancelReason" TEXT,
    "cancelledAt" TIMESTAMPTZ(6),
    "cancelledById" TEXT,
    "previousAssessmentId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "Assessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssessmentReviewer" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "AssessmentReviewer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssessmentAsset" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,

    CONSTRAINT "AssessmentAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssessmentProcess" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "businessProcessId" TEXT NOT NULL,

    CONSTRAINT "AssessmentProcess_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssessmentFramework" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "frameworkId" TEXT NOT NULL,

    CONSTRAINT "AssessmentFramework_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssessmentAssignment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "sectionKey" TEXT,
    "questionKey" TEXT,
    "assigneeId" TEXT NOT NULL,
    "status" "AssessmentAssignmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "assignedById" TEXT NOT NULL,
    "assignedAt" TIMESTAMPTZ(6) NOT NULL,
    "delegatedFromId" TEXT,
    "reason" TEXT,
    "endedAt" TIMESTAMPTZ(6),
    "endedById" TEXT,

    CONSTRAINT "AssessmentAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssessmentResponse" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "questionKey" TEXT NOT NULL,
    "value" JSONB,
    "note" TEXT,
    "answeredById" TEXT NOT NULL,
    "answeredAt" TIMESTAMPTZ(6) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "AssessmentResponse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssessmentEvidenceRequest" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "questionKey" TEXT,
    "description" TEXT NOT NULL,
    "dueOn" DATE,
    "status" "AssessmentEvidenceRequestStatus" NOT NULL DEFAULT 'OPEN',
    "requestedById" TEXT NOT NULL,
    "requestedAt" TIMESTAMPTZ(6) NOT NULL,
    "recordVersion" INTEGER,
    "responseNote" TEXT,
    "evidenceId" TEXT,
    "providedAt" TIMESTAMPTZ(6),
    "providedById" TEXT,
    "cancelReason" TEXT,
    "cancelledAt" TIMESTAMPTZ(6),
    "cancelledById" TEXT,

    CONSTRAINT "AssessmentEvidenceRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Assessment_approvedRecordVersionId_key" ON "Assessment"("approvedRecordVersionId");

-- CreateIndex
CREATE INDEX "Assessment_organizationId_status_idx" ON "Assessment"("organizationId", "status");

-- CreateIndex
CREATE INDEX "Assessment_organizationId_assessmentType_idx" ON "Assessment"("organizationId", "assessmentType");

-- CreateIndex
CREATE INDEX "Assessment_templateVersionId_idx" ON "Assessment"("templateVersionId");

-- CreateIndex
CREATE INDEX "Assessment_previousAssessmentId_idx" ON "Assessment"("previousAssessmentId");

-- Global search (ADR-028): identifier and title weigh more than scope and summary.
ALTER TABLE "Assessment" ADD COLUMN "searchVector" tsvector GENERATED ALWAYS AS ("search_document"(coalesce("assessmentNumber", '') || ' ' || coalesce("title", ''), coalesce("scope", '') || ' ' || coalesce("executiveSummary", ''))) STORED;
CREATE INDEX "Assessment_searchVector_idx" ON "Assessment" USING GIN ("searchVector");

-- CreateIndex
CREATE UNIQUE INDEX "Assessment_organizationId_assessmentNumber_key" ON "Assessment"("organizationId", "assessmentNumber");

-- CreateIndex
CREATE INDEX "AssessmentReviewer_organizationId_userId_idx" ON "AssessmentReviewer"("organizationId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "AssessmentReviewer_assessmentId_userId_key" ON "AssessmentReviewer"("assessmentId", "userId");

-- CreateIndex
CREATE INDEX "AssessmentAsset_assetId_idx" ON "AssessmentAsset"("assetId");

-- CreateIndex
CREATE UNIQUE INDEX "AssessmentAsset_assessmentId_assetId_key" ON "AssessmentAsset"("assessmentId", "assetId");

-- CreateIndex
CREATE INDEX "AssessmentProcess_businessProcessId_idx" ON "AssessmentProcess"("businessProcessId");

-- CreateIndex
CREATE UNIQUE INDEX "AssessmentProcess_assessmentId_businessProcessId_key" ON "AssessmentProcess"("assessmentId", "businessProcessId");

-- CreateIndex
CREATE INDEX "AssessmentFramework_frameworkId_idx" ON "AssessmentFramework"("frameworkId");

-- CreateIndex
CREATE UNIQUE INDEX "AssessmentFramework_assessmentId_frameworkId_key" ON "AssessmentFramework"("assessmentId", "frameworkId");

-- CreateIndex
CREATE INDEX "AssessmentAssignment_assessmentId_status_idx" ON "AssessmentAssignment"("assessmentId", "status");

-- CreateIndex
CREATE INDEX "AssessmentAssignment_organizationId_assigneeId_status_idx" ON "AssessmentAssignment"("organizationId", "assigneeId", "status");

-- CreateIndex
CREATE INDEX "AssessmentResponse_organizationId_idx" ON "AssessmentResponse"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "AssessmentResponse_assessmentId_questionKey_key" ON "AssessmentResponse"("assessmentId", "questionKey");

-- CreateIndex
CREATE INDEX "AssessmentEvidenceRequest_assessmentId_status_idx" ON "AssessmentEvidenceRequest"("assessmentId", "status");

-- CreateIndex
CREATE INDEX "AssessmentEvidenceRequest_organizationId_status_idx" ON "AssessmentEvidenceRequest"("organizationId", "status");

-- CreateIndex
CREATE INDEX "Comment_assessmentId_createdAt_idx" ON "Comment"("assessmentId", "createdAt");

-- CreateIndex
CREATE INDEX "EvidenceLink_assessmentId_idx" ON "EvidenceLink"("assessmentId");

-- CreateIndex
CREATE UNIQUE INDEX "EvidenceLink_evidenceId_assessmentId_key" ON "EvidenceLink"("evidenceId", "assessmentId");

-- CreateIndex
CREATE UNIQUE INDEX "RecordVersion_assessmentId_version_key" ON "RecordVersion"("assessmentId", "version");

-- CreateIndex
CREATE INDEX "WorkflowInstance_assessmentId_idx" ON "WorkflowInstance"("assessmentId");

-- AddForeignKey
ALTER TABLE "EvidenceLink" ADD CONSTRAINT "EvidenceLink_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "Assessment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "Assessment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecordVersion" ADD CONSTRAINT "RecordVersion_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "Assessment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "Assessment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assessment" ADD CONSTRAINT "Assessment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assessment" ADD CONSTRAINT "Assessment_templateVersionId_fkey" FOREIGN KEY ("templateVersionId") REFERENCES "TemplateVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assessment" ADD CONSTRAINT "Assessment_scoringModelVersionId_fkey" FOREIGN KEY ("scoringModelVersionId") REFERENCES "ScoringModelVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assessment" ADD CONSTRAINT "Assessment_businessUnitId_fkey" FOREIGN KEY ("businessUnitId") REFERENCES "BusinessUnit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assessment" ADD CONSTRAINT "Assessment_legalEntityId_fkey" FOREIGN KEY ("legalEntityId") REFERENCES "LegalEntity"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assessment" ADD CONSTRAINT "Assessment_regionId_fkey" FOREIGN KEY ("regionId") REFERENCES "Region"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assessment" ADD CONSTRAINT "Assessment_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assessment" ADD CONSTRAINT "Assessment_assessorId_fkey" FOREIGN KEY ("assessorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assessment" ADD CONSTRAINT "Assessment_launchedById_fkey" FOREIGN KEY ("launchedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assessment" ADD CONSTRAINT "Assessment_approvedRecordVersionId_fkey" FOREIGN KEY ("approvedRecordVersionId") REFERENCES "RecordVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assessment" ADD CONSTRAINT "Assessment_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assessment" ADD CONSTRAINT "Assessment_remediationRecordedById_fkey" FOREIGN KEY ("remediationRecordedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assessment" ADD CONSTRAINT "Assessment_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assessment" ADD CONSTRAINT "Assessment_cancelledById_fkey" FOREIGN KEY ("cancelledById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assessment" ADD CONSTRAINT "Assessment_previousAssessmentId_fkey" FOREIGN KEY ("previousAssessmentId") REFERENCES "Assessment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assessment" ADD CONSTRAINT "Assessment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentReviewer" ADD CONSTRAINT "AssessmentReviewer_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentReviewer" ADD CONSTRAINT "AssessmentReviewer_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "Assessment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentReviewer" ADD CONSTRAINT "AssessmentReviewer_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentAsset" ADD CONSTRAINT "AssessmentAsset_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentAsset" ADD CONSTRAINT "AssessmentAsset_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "Assessment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentAsset" ADD CONSTRAINT "AssessmentAsset_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentProcess" ADD CONSTRAINT "AssessmentProcess_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentProcess" ADD CONSTRAINT "AssessmentProcess_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "Assessment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentProcess" ADD CONSTRAINT "AssessmentProcess_businessProcessId_fkey" FOREIGN KEY ("businessProcessId") REFERENCES "BusinessProcess"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentFramework" ADD CONSTRAINT "AssessmentFramework_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentFramework" ADD CONSTRAINT "AssessmentFramework_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "Assessment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentFramework" ADD CONSTRAINT "AssessmentFramework_frameworkId_fkey" FOREIGN KEY ("frameworkId") REFERENCES "Framework"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentAssignment" ADD CONSTRAINT "AssessmentAssignment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentAssignment" ADD CONSTRAINT "AssessmentAssignment_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "Assessment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentAssignment" ADD CONSTRAINT "AssessmentAssignment_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentAssignment" ADD CONSTRAINT "AssessmentAssignment_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentAssignment" ADD CONSTRAINT "AssessmentAssignment_delegatedFromId_fkey" FOREIGN KEY ("delegatedFromId") REFERENCES "AssessmentAssignment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentAssignment" ADD CONSTRAINT "AssessmentAssignment_endedById_fkey" FOREIGN KEY ("endedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentResponse" ADD CONSTRAINT "AssessmentResponse_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentResponse" ADD CONSTRAINT "AssessmentResponse_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "Assessment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentResponse" ADD CONSTRAINT "AssessmentResponse_answeredById_fkey" FOREIGN KEY ("answeredById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentEvidenceRequest" ADD CONSTRAINT "AssessmentEvidenceRequest_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentEvidenceRequest" ADD CONSTRAINT "AssessmentEvidenceRequest_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "Assessment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentEvidenceRequest" ADD CONSTRAINT "AssessmentEvidenceRequest_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentEvidenceRequest" ADD CONSTRAINT "AssessmentEvidenceRequest_evidenceId_fkey" FOREIGN KEY ("evidenceId") REFERENCES "Evidence"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentEvidenceRequest" ADD CONSTRAINT "AssessmentEvidenceRequest_providedById_fkey" FOREIGN KEY ("providedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentEvidenceRequest" ADD CONSTRAINT "AssessmentEvidenceRequest_cancelledById_fkey" FOREIGN KEY ("cancelledById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ─────────────────────────── Assessments ───────────────────────────

ALTER TABLE "Assessment" ADD CONSTRAINT "Assessment_text_valid"
  CHECK (
    "assessmentNumber" ~ '^ASM-[0-9]{4}-[0-9]{4,}$'
    AND length(btrim("title")) BETWEEN 5 AND 200
    AND length(btrim("scope")) BETWEEN 10 AND 4000
    AND ("assumptions" IS NULL OR length("assumptions") <= 4000)
    AND ("executiveSummary" IS NULL OR length("executiveSummary") <= 8000)
    AND ("remediationNote" IS NULL OR length(btrim("remediationNote")) BETWEEN 10 AND 4000)
    AND ("closureNote" IS NULL OR length("closureNote") <= 4000)
    AND ("cancelReason" IS NULL OR length(btrim("cancelReason")) BETWEEN 10 AND 2000)
    AND ("dueDate" IS NULL OR "startDate" IS NULL OR "dueDate" >= "startDate")
    AND ("score" IS NULL OR ("score" >= 0 AND "score" <= 100))
  );

-- An assessment records when it was launched once it leaves draft (unless it was cancelled as a
-- draft), and has a lead assessor from then on.
ALTER TABLE "Assessment" ADD CONSTRAINT "Assessment_launch_valid"
  CHECK (
    ("launchedAt" IS NULL) = ("launchedById" IS NULL)
    AND ("status" <> 'DRAFT' OR "launchedAt" IS NULL)
    AND ("status" IN ('DRAFT', 'CANCELLED') OR ("launchedAt" IS NOT NULL AND "assessorId" IS NOT NULL))
  );

-- An approved assessment (approved, remediation required or closed) records the record version it
-- was approved as, with its hash, time and approver; no other assessment records any of them.
ALTER TABLE "Assessment" ADD CONSTRAINT "Assessment_approval_valid"
  CHECK (
    ("status" IN ('APPROVED', 'REMEDIATION_REQUIRED', 'CLOSED')) = ("approvedRecordVersionId" IS NOT NULL)
    AND ("status" IN ('APPROVED', 'REMEDIATION_REQUIRED', 'CLOSED')) = ("contentSha256" IS NOT NULL)
    AND ("status" IN ('APPROVED', 'REMEDIATION_REQUIRED', 'CLOSED')) = ("approvedAt" IS NOT NULL)
    AND ("status" IN ('APPROVED', 'REMEDIATION_REQUIRED', 'CLOSED')) = ("approvedById" IS NOT NULL)
    AND ("score" IS NULL OR "approvedAt" IS NOT NULL)
    AND (("scoreRule" IS NULL) = ("approvedAt" IS NULL))
  );

-- The outcome: remediation recorded with a note, who and when; closure with who and when;
-- cancellation with a reason, who and when.
ALTER TABLE "Assessment" ADD CONSTRAINT "Assessment_outcome_valid"
  CHECK (
    ("remediationNote" IS NULL) = ("remediationRecordedAt" IS NULL)
    AND ("remediationRecordedAt" IS NULL) = ("remediationRecordedById" IS NULL)
    AND ("status" <> 'REMEDIATION_REQUIRED' OR "remediationRecordedAt" IS NOT NULL)
    AND ("status" = 'CLOSED') = ("closedAt" IS NOT NULL)
    AND ("closedAt" IS NULL) = ("closedById" IS NULL)
    AND ("status" = 'CANCELLED') = ("cancelledAt" IS NOT NULL)
    AND ("cancelledAt" IS NULL) = ("cancelledById" IS NULL)
    AND ("cancelledAt" IS NULL) = ("cancelReason" IS NULL)
  );

-- A closed assessment is reassessed at most once at a time: one successor that is not cancelled.
CREATE UNIQUE INDEX "Assessment_one_reassessment"
  ON "Assessment"("previousAssessmentId") WHERE "previousAssessmentId" IS NOT NULL AND "status" <> 'CANCELLED';

-- An assessment is created as a draft on a published template version and a scoring model version
-- of its organization, with people and scope of its organization. It keeps its organization,
-- number, template version, scoring model version, type, origin and creator. Its status moves only
-- along the lifecycle in src/server/domains/assessmentrecord/rules.ts. Its scope, people and dates
-- change only before submission; approval binds it to an approved record version with the same hash.
CREATE OR REPLACE FUNCTION assessment_integrity() RETURNS trigger AS $$
DECLARE
  editable constant "AssessmentRecordStatus"[] := ARRAY['DRAFT', 'ASSIGNED', 'IN_PROGRESS']::"AssessmentRecordStatus"[];
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'DRAFT' THEN
      RAISE EXCEPTION 'An assessment is created as a draft.';
    END IF;
    IF NOT EXISTS (
         SELECT 1 FROM "TemplateVersion" v JOIN "AssessmentTemplate" t ON t."id" = v."templateId"
          WHERE v."id" = NEW."templateVersionId" AND v."organizationId" = NEW."organizationId"
            AND v."status" = 'PUBLISHED' AND t."status" = 'ACTIVE' AND t."assessmentType" = NEW."assessmentType") THEN
      RAISE EXCEPTION 'An assessment uses the published version of an active template of its organization, and has its type.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "ScoringModelVersion" WHERE "id" = NEW."scoringModelVersionId" AND "organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'An assessment is scored under a scoring model version of its organization.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'An assessment is created by a person of its organization.';
    END IF;
    IF NEW."previousAssessmentId" IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM "Assessment" WHERE "id" = NEW."previousAssessmentId" AND "organizationId" = NEW."organizationId" AND "status" = 'CLOSED') THEN
      RAISE EXCEPTION 'A reassessment follows a closed assessment of its organization.';
    END IF;
  ELSE
    IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
       OR NEW."assessmentNumber" IS DISTINCT FROM OLD."assessmentNumber"
       OR NEW."templateVersionId" IS DISTINCT FROM OLD."templateVersionId"
       OR NEW."scoringModelVersionId" IS DISTINCT FROM OLD."scoringModelVersionId"
       OR NEW."assessmentType" IS DISTINCT FROM OLD."assessmentType"
       OR NEW."previousAssessmentId" IS DISTINCT FROM OLD."previousAssessmentId"
       OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
       OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
      RAISE EXCEPTION 'An assessment keeps its number, template version, scoring model version, origin and creator.';
    END IF;
    IF OLD."status" IN ('CLOSED', 'CANCELLED') THEN
      RAISE EXCEPTION 'A closed or cancelled assessment cannot be changed.';
    END IF;
    IF NOT (OLD."status" = ANY (editable)) AND (
         NEW."title" IS DISTINCT FROM OLD."title"
         OR NEW."scope" IS DISTINCT FROM OLD."scope"
         OR NEW."assumptions" IS DISTINCT FROM OLD."assumptions"
         OR NEW."executiveSummary" IS DISTINCT FROM OLD."executiveSummary"
         OR NEW."businessUnitId" IS DISTINCT FROM OLD."businessUnitId"
         OR NEW."legalEntityId" IS DISTINCT FROM OLD."legalEntityId"
         OR NEW."regionId" IS DISTINCT FROM OLD."regionId"
         OR NEW."ownerId" IS DISTINCT FROM OLD."ownerId"
         OR NEW."assessorId" IS DISTINCT FROM OLD."assessorId"
         OR NEW."classification" IS DISTINCT FROM OLD."classification"
         OR NEW."crownJewel" IS DISTINCT FROM OLD."crownJewel"
         OR NEW."startDate" IS DISTINCT FROM OLD."startDate"
         OR NEW."dueDate" IS DISTINCT FROM OLD."dueDate") THEN
      RAISE EXCEPTION 'An assessment can be edited only before it is submitted.';
    END IF;
    IF NEW."reassessmentDueOn" IS DISTINCT FROM OLD."reassessmentDueOn"
       AND NOT (OLD."status" = ANY (editable))
       AND NOT (NEW."status" = 'CLOSED' AND OLD."status" IN ('APPROVED', 'REMEDIATION_REQUIRED')) THEN
      RAISE EXCEPTION 'The reassessment date is set while the assessment is open or when it is closed.';
    END IF;
    IF NEW."status" IS DISTINCT FROM OLD."status" THEN
      IF NOT (
           (OLD."status" = 'DRAFT' AND NEW."status" IN ('ASSIGNED', 'CANCELLED'))
           OR (OLD."status" = 'ASSIGNED' AND NEW."status" IN ('IN_PROGRESS', 'CANCELLED'))
           OR (OLD."status" = 'IN_PROGRESS' AND NEW."status" IN ('SUBMITTED', 'CANCELLED'))
           OR (OLD."status" = 'SUBMITTED' AND NEW."status" IN ('UNDER_REVIEW', 'IN_PROGRESS'))
           OR (OLD."status" = 'UNDER_REVIEW' AND NEW."status" IN ('APPROVED', 'IN_PROGRESS'))
           OR (OLD."status" = 'APPROVED' AND NEW."status" IN ('REMEDIATION_REQUIRED', 'CLOSED'))
           OR (OLD."status" = 'REMEDIATION_REQUIRED' AND NEW."status" = 'CLOSED')) THEN
        RAISE EXCEPTION 'An assessment cannot move from % to %.', OLD."status", NEW."status";
      END IF;
      IF NEW."status" = 'SUBMITTED' AND NOT EXISTS (
           SELECT 1 FROM "WorkflowInstance" WHERE "assessmentId" = NEW."id" AND "status" = 'IN_PROGRESS') THEN
        RAISE EXCEPTION 'An assessment is submitted only with an approval run in progress.';
      END IF;
      IF NEW."status" = 'APPROVED' THEN
        IF NOT EXISTS (
             SELECT 1 FROM "RecordVersion" rv
              WHERE rv."id" = NEW."approvedRecordVersionId" AND rv."assessmentId" = NEW."id"
                AND rv."organizationId" = NEW."organizationId" AND rv."contentSha256" = NEW."contentSha256") THEN
          RAISE EXCEPTION 'An assessment is approved as one of its record versions, with its hash.';
        END IF;
        IF NOT EXISTS (
             SELECT 1 FROM "WorkflowInstance"
              WHERE "recordVersionId" = NEW."approvedRecordVersionId" AND "assessmentId" = NEW."id" AND "status" = 'APPROVED') THEN
          RAISE EXCEPTION 'Only an approved record version approves an assessment.';
        END IF;
      END IF;
    END IF;
    IF OLD."approvedRecordVersionId" IS NOT NULL AND (
         NEW."approvedRecordVersionId" IS DISTINCT FROM OLD."approvedRecordVersionId"
         OR NEW."contentSha256" IS DISTINCT FROM OLD."contentSha256"
         OR NEW."approvedAt" IS DISTINCT FROM OLD."approvedAt"
         OR NEW."approvedById" IS DISTINCT FROM OLD."approvedById"
         OR NEW."score" IS DISTINCT FROM OLD."score"
         OR NEW."scoreRule" IS DISTINCT FROM OLD."scoreRule") THEN
      RAISE EXCEPTION 'An approved assessment keeps its approval and score.';
    END IF;
    IF OLD."remediationRecordedAt" IS NOT NULL AND (
         NEW."remediationNote" IS DISTINCT FROM OLD."remediationNote"
         OR NEW."remediationRecordedAt" IS DISTINCT FROM OLD."remediationRecordedAt"
         OR NEW."remediationRecordedById" IS DISTINCT FROM OLD."remediationRecordedById") THEN
      RAISE EXCEPTION 'Recorded remediation is kept.';
    END IF;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."ownerId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'An assessment is owned by a person of its organization.';
  END IF;
  IF NEW."assessorId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "User" WHERE "id" = NEW."assessorId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'An assessment is led by a person of its organization.';
  END IF;
  IF NEW."assessorId" IS NOT NULL AND EXISTS (
       SELECT 1 FROM "AssessmentReviewer" WHERE "assessmentId" = NEW."id" AND "userId" = NEW."assessorId") THEN
    RAISE EXCEPTION 'The lead assessor cannot also review the assessment.';
  END IF;
  IF NEW."businessUnitId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "BusinessUnit" WHERE "id" = NEW."businessUnitId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'An assessment is scoped to a business unit of its organization.';
  END IF;
  IF NEW."legalEntityId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "LegalEntity" WHERE "id" = NEW."legalEntityId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'An assessment is scoped to a legal entity of its organization.';
  END IF;
  IF NEW."regionId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Region" WHERE "id" = NEW."regionId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'An assessment is scoped to a region of its organization.';
  END IF;
  IF EXISTS (
       SELECT 1 FROM unnest(ARRAY[NEW."launchedById", NEW."approvedById", NEW."remediationRecordedById", NEW."closedById", NEW."cancelledById"]) AS p("id")
        WHERE p."id" IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM "User" u WHERE u."id" = p."id" AND u."organizationId" = NEW."organizationId")) THEN
    RAISE EXCEPTION 'An assessment''s decisions are recorded by people of its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER assessment_integrity
  BEFORE INSERT OR UPDATE ON "Assessment"
  FOR EACH ROW EXECUTE FUNCTION assessment_integrity();

-- ─────────────────────────── People, assets, processes and frameworks ───────────────────────────

-- Reviewers, assets, processes and frameworks are added and removed only before submission, are of
-- the assessment's organization, and are never edited. A reviewer is never the lead assessor.
CREATE OR REPLACE FUNCTION assessment_scope_link() RETURNS trigger AS $$
DECLARE
  r record;
BEGIN
  IF TG_OP = 'DELETE' THEN r := OLD; ELSE r := NEW; END IF;
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'An assessment link is removed and added, never edited.';
  END IF;
  IF NOT EXISTS (
       SELECT 1 FROM "Assessment" WHERE "id" = r."assessmentId" AND "organizationId" = r."organizationId"
          AND "status" IN ('DRAFT', 'ASSIGNED', 'IN_PROGRESS')) THEN
    RAISE EXCEPTION 'An assessment''s people and scope change only before it is submitted.';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  -- Nested, not joined with AND: PL/pgSQL evaluates every NEW field in an expression, and each
  -- table has its own column.
  IF TG_TABLE_NAME = 'AssessmentReviewer' THEN
    IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."userId" AND "organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'A reviewer is a person of the assessment''s organization.';
    END IF;
    IF EXISTS (SELECT 1 FROM "Assessment" WHERE "id" = NEW."assessmentId" AND "assessorId" = NEW."userId") THEN
      RAISE EXCEPTION 'The lead assessor cannot also review the assessment.';
    END IF;
  ELSIF TG_TABLE_NAME = 'AssessmentAsset' THEN
    IF NOT EXISTS (SELECT 1 FROM "Asset" WHERE "id" = NEW."assetId" AND "organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'An assessment covers assets of its organization.';
    END IF;
  ELSIF TG_TABLE_NAME = 'AssessmentProcess' THEN
    IF NOT EXISTS (SELECT 1 FROM "BusinessProcess" WHERE "id" = NEW."businessProcessId" AND "organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'An assessment covers business processes of its organization.';
    END IF;
  ELSIF TG_TABLE_NAME = 'AssessmentFramework' THEN
    IF NOT EXISTS (
         SELECT 1 FROM "Framework" f JOIN "FrameworkApplicability" a ON a."frameworkId" = f."id"
          WHERE f."id" = NEW."frameworkId" AND f."organizationId" = NEW."organizationId" AND a."status" = 'APPLICABLE') THEN
      RAISE EXCEPTION 'An assessment names frameworks its organization recorded as applicable.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER assessment_reviewer_link
  BEFORE INSERT OR UPDATE OR DELETE ON "AssessmentReviewer"
  FOR EACH ROW EXECUTE FUNCTION assessment_scope_link();
CREATE TRIGGER assessment_asset_link
  BEFORE INSERT OR UPDATE OR DELETE ON "AssessmentAsset"
  FOR EACH ROW EXECUTE FUNCTION assessment_scope_link();
CREATE TRIGGER assessment_process_link
  BEFORE INSERT OR UPDATE OR DELETE ON "AssessmentProcess"
  FOR EACH ROW EXECUTE FUNCTION assessment_scope_link();
CREATE TRIGGER assessment_framework_link
  BEFORE INSERT OR UPDATE OR DELETE ON "AssessmentFramework"
  FOR EACH ROW EXECUTE FUNCTION assessment_scope_link();

-- ─────────────────────────── Assignments ───────────────────────────

ALTER TABLE "AssessmentAssignment" ADD CONSTRAINT "AssessmentAssignment_valid"
  CHECK (
    num_nonnulls("sectionKey", "questionKey") = 1
    AND ("sectionKey" IS NULL OR "sectionKey" ~ '^S[0-9]{1,4}$')
    AND ("questionKey" IS NULL OR "questionKey" ~ '^[A-Z][A-Z0-9]{0,9}$')
    AND ("reason" IS NULL OR length("reason") <= 2000)
    AND ("status" = 'ACTIVE') = ("endedAt" IS NULL)
    AND ("endedAt" IS NULL) = ("endedById" IS NULL)
  );

-- One active assignment per section and per question.
CREATE UNIQUE INDEX "AssessmentAssignment_one_active_per_section"
  ON "AssessmentAssignment"("assessmentId", "sectionKey") WHERE "status" = 'ACTIVE' AND "sectionKey" IS NOT NULL;
CREATE UNIQUE INDEX "AssessmentAssignment_one_active_per_question"
  ON "AssessmentAssignment"("assessmentId", "questionKey") WHERE "status" = 'ACTIVE' AND "questionKey" IS NOT NULL;

-- An assignment is of a section or question of the assessment's template version, to a person of
-- its organization, made before submission. It only ever ends (delegated or revoked), once.
CREATE OR REPLACE FUNCTION assessment_assignment_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (
       SELECT 1 FROM "Assessment" WHERE "id" = NEW."assessmentId" AND "organizationId" = NEW."organizationId"
          AND "status" IN ('DRAFT', 'ASSIGNED', 'IN_PROGRESS')) THEN
    RAISE EXCEPTION 'Assignments change only before the assessment is submitted.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'ACTIVE' THEN
      RAISE EXCEPTION 'An assignment is created active.';
    END IF;
    IF NEW."sectionKey" IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM "TemplateSection" s JOIN "Assessment" a ON a."templateVersionId" = s."versionId"
          WHERE a."id" = NEW."assessmentId" AND s."key" = NEW."sectionKey") THEN
      RAISE EXCEPTION 'An assignment is of a section of the assessment''s template version.';
    END IF;
    IF NEW."questionKey" IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM "Question" q JOIN "Assessment" a ON a."templateVersionId" = q."versionId"
          WHERE a."id" = NEW."assessmentId" AND q."key" = NEW."questionKey") THEN
      RAISE EXCEPTION 'An assignment is of a question of the assessment''s template version.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."assigneeId" AND "organizationId" = NEW."organizationId")
       OR NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."assignedById" AND "organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'An assignment is made by and to people of the assessment''s organization.';
    END IF;
    IF NEW."delegatedFromId" IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM "AssessmentAssignment" WHERE "id" = NEW."delegatedFromId" AND "assessmentId" = NEW."assessmentId") THEN
      RAISE EXCEPTION 'A delegation continues an assignment of the same assessment.';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."assessmentId" IS DISTINCT FROM OLD."assessmentId"
     OR NEW."sectionKey" IS DISTINCT FROM OLD."sectionKey"
     OR NEW."questionKey" IS DISTINCT FROM OLD."questionKey"
     OR NEW."assigneeId" IS DISTINCT FROM OLD."assigneeId"
     OR NEW."assignedById" IS DISTINCT FROM OLD."assignedById"
     OR NEW."assignedAt" IS DISTINCT FROM OLD."assignedAt"
     OR NEW."delegatedFromId" IS DISTINCT FROM OLD."delegatedFromId"
     OR NEW."reason" IS DISTINCT FROM OLD."reason" THEN
    RAISE EXCEPTION 'An assignment is ended and replaced, never edited.';
  END IF;
  IF OLD."status" <> 'ACTIVE' THEN
    RAISE EXCEPTION 'An ended assignment cannot be changed.';
  END IF;
  IF NEW."endedById" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "User" WHERE "id" = NEW."endedById" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'An assignment is ended by a person of the assessment''s organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER assessment_assignment_integrity
  BEFORE INSERT OR UPDATE ON "AssessmentAssignment"
  FOR EACH ROW EXECUTE FUNCTION assessment_assignment_integrity();

-- ─────────────────────────── Responses ───────────────────────────

ALTER TABLE "AssessmentResponse" ADD CONSTRAINT "AssessmentResponse_valid"
  CHECK (
    "questionKey" ~ '^[A-Z][A-Z0-9]{0,9}$'
    AND ("note" IS NULL OR length("note") <= 4000)
    AND "rowVersion" >= 1
  );

-- A response answers a question of the assessment's template version, is saved only while the
-- assessment is assigned or in progress, keeps its question, and moves one row version per save.
CREATE OR REPLACE FUNCTION assessment_response_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (
       SELECT 1 FROM "Assessment" WHERE "id" = NEW."assessmentId" AND "organizationId" = NEW."organizationId"
          AND "status" IN ('ASSIGNED', 'IN_PROGRESS')) THEN
    RAISE EXCEPTION 'Answers are saved only while the assessment is assigned or in progress.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."answeredById" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'An answer is given by a person of the assessment''s organization.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (
         SELECT 1 FROM "Question" q JOIN "Assessment" a ON a."templateVersionId" = q."versionId"
          WHERE a."id" = NEW."assessmentId" AND q."key" = NEW."questionKey") THEN
      RAISE EXCEPTION 'An answer is to a question of the assessment''s template version.';
    END IF;
    IF NEW."rowVersion" <> 1 THEN
      RAISE EXCEPTION 'A new answer starts at row version 1.';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."assessmentId" IS DISTINCT FROM OLD."assessmentId"
     OR NEW."questionKey" IS DISTINCT FROM OLD."questionKey"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'An answer stays with its question.';
  END IF;
  IF NEW."rowVersion" <> OLD."rowVersion" + 1 THEN
    RAISE EXCEPTION 'Each save of an answer moves its row version by one.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER assessment_response_integrity
  BEFORE INSERT OR UPDATE ON "AssessmentResponse"
  FOR EACH ROW EXECUTE FUNCTION assessment_response_integrity();

-- ─────────────────────────── Evidence requests ───────────────────────────

ALTER TABLE "AssessmentEvidenceRequest" ADD CONSTRAINT "AssessmentEvidenceRequest_valid"
  CHECK (
    ("questionKey" IS NULL OR "questionKey" ~ '^[A-Z][A-Z0-9]{0,9}$')
    AND length(btrim("description")) BETWEEN 10 AND 2000
    AND ("responseNote" IS NULL OR length(btrim("responseNote")) BETWEEN 3 AND 4000)
    AND ("status" = 'PROVIDED') = ("providedAt" IS NOT NULL)
    AND ("providedAt" IS NULL) = ("providedById" IS NULL)
    AND ("providedAt" IS NULL) = ("responseNote" IS NULL)
    AND ("evidenceId" IS NULL OR "providedAt" IS NOT NULL)
    AND ("status" = 'CANCELLED') = ("cancelledAt" IS NOT NULL)
    AND ("cancelledAt" IS NULL) = ("cancelledById" IS NULL)
    AND ("cancelledAt" IS NULL) = ("cancelReason" IS NULL)
    AND ("cancelReason" IS NULL OR length(btrim("cancelReason")) BETWEEN 10 AND 2000)
  );

-- A request is made while the assessment is open or in review, on a question of its template
-- version, by a person of its organization. It is answered (only while the assessment is open
-- again, with evidence linked to the assessment) or cancelled, once.
CREATE OR REPLACE FUNCTION assessment_evidence_request_integrity() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (
         SELECT 1 FROM "Assessment" WHERE "id" = NEW."assessmentId" AND "organizationId" = NEW."organizationId"
            AND "status" IN ('ASSIGNED', 'IN_PROGRESS', 'SUBMITTED', 'UNDER_REVIEW')) THEN
      RAISE EXCEPTION 'Evidence is requested while the assessment is open or in review.';
    END IF;
    IF NEW."status" <> 'OPEN' THEN
      RAISE EXCEPTION 'An evidence request is created open.';
    END IF;
    IF NEW."questionKey" IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM "Question" q JOIN "Assessment" a ON a."templateVersionId" = q."versionId"
          WHERE a."id" = NEW."assessmentId" AND q."key" = NEW."questionKey") THEN
      RAISE EXCEPTION 'Evidence is requested on a question of the assessment''s template version.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."requestedById" AND "organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'Evidence is requested by a person of the assessment''s organization.';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."assessmentId" IS DISTINCT FROM OLD."assessmentId"
     OR NEW."questionKey" IS DISTINCT FROM OLD."questionKey"
     OR NEW."description" IS DISTINCT FROM OLD."description"
     OR NEW."dueOn" IS DISTINCT FROM OLD."dueOn"
     OR NEW."requestedById" IS DISTINCT FROM OLD."requestedById"
     OR NEW."requestedAt" IS DISTINCT FROM OLD."requestedAt"
     OR NEW."recordVersion" IS DISTINCT FROM OLD."recordVersion" THEN
    RAISE EXCEPTION 'An evidence request keeps what was asked, by whom and when.';
  END IF;
  IF OLD."status" <> 'OPEN' THEN
    RAISE EXCEPTION 'An answered or cancelled evidence request cannot be changed.';
  END IF;
  IF NEW."status" = 'PROVIDED' THEN
    IF NOT EXISTS (
         SELECT 1 FROM "Assessment" WHERE "id" = NEW."assessmentId" AND "status" IN ('ASSIGNED', 'IN_PROGRESS')) THEN
      RAISE EXCEPTION 'Evidence is provided while the assessment is open.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."providedById" AND "organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'Evidence is provided by a person of the assessment''s organization.';
    END IF;
    IF NEW."evidenceId" IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM "EvidenceLink" WHERE "evidenceId" = NEW."evidenceId" AND "assessmentId" = NEW."assessmentId") THEN
      RAISE EXCEPTION 'The evidence provided is linked to the assessment.';
    END IF;
  END IF;
  IF NEW."cancelledById" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "User" WHERE "id" = NEW."cancelledById" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'An evidence request is cancelled by a person of the assessment''s organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER assessment_evidence_request_integrity
  BEFORE INSERT OR UPDATE ON "AssessmentEvidenceRequest"
  FOR EACH ROW EXECUTE FUNCTION assessment_evidence_request_integrity();

-- ─────────────────────────── Comments: the assessment subject ───────────────────────────

ALTER TABLE "Comment" DROP CONSTRAINT "Comment_exactly_one_subject";
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_exactly_one_subject"
  CHECK (num_nonnulls("exceptionId", "riskId", "assetId", "businessProcessId", "assessmentId") = 1);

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
          AND c."assessmentId" IS NOT DISTINCT FROM NEW."assessmentId") THEN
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
  IF NEW."assessmentId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Assessment" s WHERE s."id" = NEW."assessmentId" AND s."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A comment and its record must belong to the same organization.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ─────────────────────────── Evidence links: the assessment subject ───────────────────────────

-- Replaces the G6 check; existing rows satisfy both.
ALTER TABLE "EvidenceLink" DROP CONSTRAINT "EvidenceLink_subject_matches_type";
ALTER TABLE "EvidenceLink" ADD CONSTRAINT "EvidenceLink_subject_matches_type"
  CHECK (
    ("subjectType" = 'EXCEPTION') = ("exceptionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL') = ("controlId" IS NOT NULL)
    AND ("subjectType" = 'ASSESSMENT_CONTROL') = ("assessmentControlId" IS NOT NULL)
    AND ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND ("subjectType" = 'ASSESSMENT') = ("assessmentId" IS NOT NULL)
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
  IF NEW."assessmentId" IS NOT NULL THEN
    IF NOT EXISTS (
         SELECT 1 FROM "Assessment" WHERE "id" = NEW."assessmentId" AND "organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'Evidence can only be linked to a record in its organization.';
    END IF;
    IF NOT EXISTS (
         SELECT 1 FROM "Assessment" WHERE "id" = NEW."assessmentId" AND "status" IN ('DRAFT', 'ASSIGNED', 'IN_PROGRESS')) THEN
      RAISE EXCEPTION 'Evidence is attached to an assessment only before it is submitted.';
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
     OR NEW."assessmentId" IS DISTINCT FROM OLD."assessmentId"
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

-- ─────────────────────────── Workflow engine: the assessment subject ───────────────────────────

-- Replaces the G14 checks; existing rows satisfy both.
ALTER TABLE "RecordVersion" DROP CONSTRAINT "RecordVersion_subject_matches_type";
ALTER TABLE "RecordVersion" ADD CONSTRAINT "RecordVersion_subject_matches_type"
  CHECK (
    ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL_MAPPING') = ("mappingId" IS NOT NULL)
    AND ("subjectType" = 'STATEMENT_OF_APPLICABILITY') = ("soaId" IS NOT NULL)
    AND ("subjectType" = 'TEMPLATE_VERSION') = ("templateVersionId" IS NOT NULL)
    AND ("subjectType" = 'ASSESSMENT') = ("assessmentId" IS NOT NULL)
  );

ALTER TABLE "WorkflowInstance" DROP CONSTRAINT "WorkflowInstance_subject_matches_type";
ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_subject_matches_type"
  CHECK (
    ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL_MAPPING') = ("mappingId" IS NOT NULL)
    AND ("subjectType" = 'STATEMENT_OF_APPLICABILITY') = ("soaId" IS NOT NULL)
    AND ("subjectType" = 'TEMPLATE_VERSION') = ("templateVersionId" IS NOT NULL)
    AND ("subjectType" = 'ASSESSMENT') = ("assessmentId" IS NOT NULL)
  );

-- One run in progress per assessment.
CREATE UNIQUE INDEX "WorkflowInstance_one_in_progress_per_assessment"
  ON "WorkflowInstance"("assessmentId") WHERE "status" = 'IN_PROGRESS';

-- Extends the G14 rule: a record version is of a policy version, mapping, statement, template
-- version or assessment in its organization.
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
  IF NEW."templateVersionId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "TemplateVersion" WHERE "id" = NEW."templateVersionId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A record version is of a record in its organization.';
  END IF;
  IF NEW."assessmentId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Assessment" WHERE "id" = NEW."assessmentId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A record version is of a record in its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- An assessment's run is for the assessment its record version snapshots, starts while the
-- assessment is in progress, and keeps it.
CREATE OR REPLACE FUNCTION workflow_instance_assessment() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW."assessmentId" IS DISTINCT FROM OLD."assessmentId" THEN
      RAISE EXCEPTION 'A workflow run keeps its record.';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."assessmentId" IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM "RecordVersion" WHERE "id" = NEW."recordVersionId" AND "assessmentId" = NEW."assessmentId") THEN
      RAISE EXCEPTION 'A workflow run is for the record its record version snapshots.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "Assessment" WHERE "id" = NEW."assessmentId" AND "status" = 'IN_PROGRESS') THEN
      RAISE EXCEPTION 'An assessment is submitted for review from in progress.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER workflow_instance_assessment
  BEFORE INSERT OR UPDATE ON "WorkflowInstance"
  FOR EACH ROW EXECUTE FUNCTION workflow_instance_assessment();

-- ─────────────────────────── Privileges ───────────────────────────

-- Assessments, assignments, responses and evidence requests are never deleted by the application
-- role: assessments are cancelled, assignments ended, answers cleared and requests cancelled.
-- Reviewer, asset, process and framework links may be removed before submission (trigger above).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crip_app') THEN
    REVOKE DELETE, TRUNCATE ON "Assessment" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "AssessmentAssignment" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "AssessmentResponse" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "AssessmentEvidenceRequest" FROM crip_app;
    REVOKE TRUNCATE ON "AssessmentReviewer", "AssessmentAsset", "AssessmentProcess", "AssessmentFramework" FROM crip_app;
  END IF;
END
$$;

-- ─────────────────────────── Default approval workflow ───────────────────────────

-- Existing organizations get the default assessment definition (DEFAULT_ASSESSMENT_WORKFLOW in
-- src/server/domains/assessmentrecord/workflow.ts), as canonical JSON with its SHA-256; a unit
-- test keeps the two in step. Idempotent.
INSERT INTO "WorkflowDefinitionVersion"
  ("id", "organizationId", "recordType", "version", "status", "isActive", "definition", "definitionSha256", "changeSummary", "effectiveFrom")
SELECT gen_random_uuid()::text, o."id", 'ASSESSMENT', 1, 'ACTIVE', true,
       '{"requiredFields":{"SUBMIT":["executiveSummary"]},"segregation":{"exclude":["SUBMITTER","AUTHOR","OWNER"]},"stages":[{"escalateTo":[],"key":"review","label":"Assessment review","slaDays":10,"steps":[{"approvers":{"roles":["CYBER_RISK_MANAGER","COMPLIANCE_MANAGER"]},"key":"assessment_review","label":"Assessment review"}]},{"escalateTo":[],"key":"approval","label":"Assessment approval","slaDays":10,"steps":[{"approvers":{"roles":["RISK_APPROVER","CISO"]},"key":"assessment_approval","label":"Assessment approval","when":{"not":{"equals":true,"fact":"crownJewel"}}},{"approvers":{"roles":["CISO"]},"key":"crown_jewel_approval","label":"CISO approval of a crown jewel assessment","when":{"equals":true,"fact":"crownJewel"}}]}]}'::jsonb,
       '8dca551aab04f0bb2a6807346efb088bc81fb4616855bc764004039302cfd2e0',
       'Default assessment approval: a review by a cyber risk manager or compliance manager, then a risk approver or the CISO (the CISO alone for a crown jewel), none of whom submitted it, answered it or owns it.',
       CURRENT_TIMESTAMP
  FROM "Organization" o
 WHERE NOT EXISTS (
   SELECT 1 FROM "WorkflowDefinitionVersion" d WHERE d."organizationId" = o."id" AND d."recordType" = 'ASSESSMENT');
