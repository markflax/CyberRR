-- G14 assessment templates and builder (ADR-035). Additive: new tables for templates, their
-- versions, sections, questions, conditions, scoring rules, finding rules, control mappings and the
-- question library, and a fourth subject (the template version) on record versions and workflow
-- runs. Rollback: prisma/rollback/20261217000100_assessment_templates.sql.

-- AlterTable
ALTER TABLE "RecordVersion" ADD COLUMN     "templateVersionId" TEXT;

-- AlterTable
ALTER TABLE "WorkflowInstance" ADD COLUMN     "templateVersionId" TEXT;

-- CreateTable
CREATE TABLE "AssessmentTemplate" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "templateNumber" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "assessmentType" "AssessmentType" NOT NULL,
    "starterKey" TEXT,
    "clonedFromVersionId" TEXT,
    "status" "TemplateStatus" NOT NULL DEFAULT 'ACTIVE',
    "archivedAt" TIMESTAMPTZ(6),
    "archivedById" TEXT,
    "archiveReason" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "AssessmentTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TemplateVersion" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "TemplateVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "introduction" TEXT,
    "changeSummary" TEXT,
    "basedOnVersionId" TEXT,
    "publishedRecordVersionId" TEXT,
    "contentSha256" CHAR(64),
    "publishedAt" TIMESTAMPTZ(6),
    "publishedById" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "TemplateVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TemplateSection" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "position" INTEGER NOT NULL,

    CONSTRAINT "TemplateSection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Question" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "sectionId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "type" "QuestionType" NOT NULL,
    "prompt" TEXT NOT NULL,
    "helpText" TEXT,
    "mandatory" BOOLEAN NOT NULL DEFAULT false,
    "weight" INTEGER NOT NULL DEFAULT 1,
    "options" JSONB,
    "minValue" DECIMAL(18,4),
    "maxValue" DECIMAL(18,4),
    "evidenceDescription" TEXT,
    "followUpOfId" TEXT,
    "libraryItemId" TEXT,

    CONSTRAINT "Question_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuestionRule" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "kind" "QuestionRuleKind" NOT NULL,
    "condition" JSONB NOT NULL,

    CONSTRAINT "QuestionRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScoringRule" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "config" JSONB NOT NULL,

    CONSTRAINT "ScoringRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FindingRule" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "condition" JSONB NOT NULL,
    "severity" "FindingSeverity" NOT NULL,
    "title" TEXT NOT NULL,
    "recommendation" TEXT,

    CONSTRAINT "FindingRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuestionControlMapping" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "controlId" TEXT NOT NULL,

    CONSTRAINT "QuestionControlMapping_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuestionLibraryItem" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "type" "QuestionType" NOT NULL,
    "prompt" TEXT NOT NULL,
    "helpText" TEXT,
    "options" JSONB,
    "minValue" DECIMAL(18,4),
    "maxValue" DECIMAL(18,4),
    "evidenceDescription" TEXT,
    "scoring" JSONB,
    "retiredAt" TIMESTAMPTZ(6),
    "retiredById" TEXT,
    "retireReason" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "QuestionLibraryItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AssessmentTemplate_organizationId_status_idx" ON "AssessmentTemplate"("organizationId", "status");

-- CreateIndex
CREATE INDEX "AssessmentTemplate_clonedFromVersionId_idx" ON "AssessmentTemplate"("clonedFromVersionId");

-- CreateIndex
CREATE UNIQUE INDEX "AssessmentTemplate_organizationId_templateNumber_key" ON "AssessmentTemplate"("organizationId", "templateNumber");

-- CreateIndex
CREATE UNIQUE INDEX "TemplateVersion_publishedRecordVersionId_key" ON "TemplateVersion"("publishedRecordVersionId");

-- CreateIndex
CREATE INDEX "TemplateVersion_organizationId_status_idx" ON "TemplateVersion"("organizationId", "status");

-- CreateIndex
CREATE INDEX "TemplateVersion_basedOnVersionId_idx" ON "TemplateVersion"("basedOnVersionId");

-- CreateIndex
CREATE UNIQUE INDEX "TemplateVersion_templateId_version_key" ON "TemplateVersion"("templateId", "version");

-- CreateIndex
CREATE INDEX "TemplateSection_organizationId_idx" ON "TemplateSection"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "TemplateSection_versionId_key_key" ON "TemplateSection"("versionId", "key");

-- CreateIndex
CREATE INDEX "Question_sectionId_position_idx" ON "Question"("sectionId", "position");

-- CreateIndex
CREATE INDEX "Question_organizationId_idx" ON "Question"("organizationId");

-- CreateIndex
CREATE INDEX "Question_followUpOfId_idx" ON "Question"("followUpOfId");

-- CreateIndex
CREATE INDEX "Question_libraryItemId_idx" ON "Question"("libraryItemId");

-- CreateIndex
CREATE UNIQUE INDEX "Question_versionId_key_key" ON "Question"("versionId", "key");

-- CreateIndex
CREATE INDEX "QuestionRule_versionId_idx" ON "QuestionRule"("versionId");

-- CreateIndex
CREATE INDEX "QuestionRule_organizationId_idx" ON "QuestionRule"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "QuestionRule_questionId_kind_key" ON "QuestionRule"("questionId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "ScoringRule_questionId_key" ON "ScoringRule"("questionId");

-- CreateIndex
CREATE INDEX "ScoringRule_versionId_idx" ON "ScoringRule"("versionId");

-- CreateIndex
CREATE INDEX "ScoringRule_organizationId_idx" ON "ScoringRule"("organizationId");

-- CreateIndex
CREATE INDEX "FindingRule_questionId_idx" ON "FindingRule"("questionId");

-- CreateIndex
CREATE INDEX "FindingRule_organizationId_idx" ON "FindingRule"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "FindingRule_versionId_key_key" ON "FindingRule"("versionId", "key");

-- CreateIndex
CREATE INDEX "QuestionControlMapping_versionId_idx" ON "QuestionControlMapping"("versionId");

-- CreateIndex
CREATE INDEX "QuestionControlMapping_controlId_idx" ON "QuestionControlMapping"("controlId");

-- CreateIndex
CREATE INDEX "QuestionControlMapping_organizationId_idx" ON "QuestionControlMapping"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "QuestionControlMapping_questionId_controlId_key" ON "QuestionControlMapping"("questionId", "controlId");

-- CreateIndex
CREATE INDEX "QuestionLibraryItem_organizationId_category_idx" ON "QuestionLibraryItem"("organizationId", "category");

-- CreateIndex
CREATE UNIQUE INDEX "RecordVersion_templateVersionId_version_key" ON "RecordVersion"("templateVersionId", "version");

-- CreateIndex
CREATE INDEX "WorkflowInstance_templateVersionId_idx" ON "WorkflowInstance"("templateVersionId");

-- AddForeignKey
ALTER TABLE "RecordVersion" ADD CONSTRAINT "RecordVersion_templateVersionId_fkey" FOREIGN KEY ("templateVersionId") REFERENCES "TemplateVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_templateVersionId_fkey" FOREIGN KEY ("templateVersionId") REFERENCES "TemplateVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentTemplate" ADD CONSTRAINT "AssessmentTemplate_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentTemplate" ADD CONSTRAINT "AssessmentTemplate_clonedFromVersionId_fkey" FOREIGN KEY ("clonedFromVersionId") REFERENCES "TemplateVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentTemplate" ADD CONSTRAINT "AssessmentTemplate_archivedById_fkey" FOREIGN KEY ("archivedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentTemplate" ADD CONSTRAINT "AssessmentTemplate_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TemplateVersion" ADD CONSTRAINT "TemplateVersion_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TemplateVersion" ADD CONSTRAINT "TemplateVersion_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "AssessmentTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TemplateVersion" ADD CONSTRAINT "TemplateVersion_basedOnVersionId_fkey" FOREIGN KEY ("basedOnVersionId") REFERENCES "TemplateVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TemplateVersion" ADD CONSTRAINT "TemplateVersion_publishedRecordVersionId_fkey" FOREIGN KEY ("publishedRecordVersionId") REFERENCES "RecordVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TemplateVersion" ADD CONSTRAINT "TemplateVersion_publishedById_fkey" FOREIGN KEY ("publishedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TemplateVersion" ADD CONSTRAINT "TemplateVersion_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TemplateSection" ADD CONSTRAINT "TemplateSection_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TemplateSection" ADD CONSTRAINT "TemplateSection_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "TemplateVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Question" ADD CONSTRAINT "Question_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Question" ADD CONSTRAINT "Question_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "TemplateVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Question" ADD CONSTRAINT "Question_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "TemplateSection"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Question" ADD CONSTRAINT "Question_followUpOfId_fkey" FOREIGN KEY ("followUpOfId") REFERENCES "Question"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Question" ADD CONSTRAINT "Question_libraryItemId_fkey" FOREIGN KEY ("libraryItemId") REFERENCES "QuestionLibraryItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuestionRule" ADD CONSTRAINT "QuestionRule_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuestionRule" ADD CONSTRAINT "QuestionRule_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "TemplateVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuestionRule" ADD CONSTRAINT "QuestionRule_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScoringRule" ADD CONSTRAINT "ScoringRule_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScoringRule" ADD CONSTRAINT "ScoringRule_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "TemplateVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScoringRule" ADD CONSTRAINT "ScoringRule_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FindingRule" ADD CONSTRAINT "FindingRule_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FindingRule" ADD CONSTRAINT "FindingRule_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "TemplateVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FindingRule" ADD CONSTRAINT "FindingRule_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuestionControlMapping" ADD CONSTRAINT "QuestionControlMapping_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuestionControlMapping" ADD CONSTRAINT "QuestionControlMapping_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "TemplateVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuestionControlMapping" ADD CONSTRAINT "QuestionControlMapping_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuestionControlMapping" ADD CONSTRAINT "QuestionControlMapping_controlId_fkey" FOREIGN KEY ("controlId") REFERENCES "Control"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuestionLibraryItem" ADD CONSTRAINT "QuestionLibraryItem_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuestionLibraryItem" ADD CONSTRAINT "QuestionLibraryItem_retiredById_fkey" FOREIGN KEY ("retiredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuestionLibraryItem" ADD CONSTRAINT "QuestionLibraryItem_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ─────────────────────────── Templates ───────────────────────────

ALTER TABLE "AssessmentTemplate" ADD CONSTRAINT "AssessmentTemplate_text_valid"
  CHECK (
    "templateNumber" ~ '^TPL-[0-9]{4}-[0-9]{4,}$'
    AND length(btrim("name")) BETWEEN 3 AND 200
    AND ("description" IS NULL OR length("description") <= 4000)
    AND ("starterKey" IS NULL OR "starterKey" ~ '^[a-z0-9-]{3,60}$')
  );

-- An archived template records who archived it, when and why; an active one records none of it.
ALTER TABLE "AssessmentTemplate" ADD CONSTRAINT "AssessmentTemplate_archive_valid"
  CHECK (
    ("status" = 'ACTIVE' AND "archivedAt" IS NULL AND "archivedById" IS NULL AND "archiveReason" IS NULL)
    OR ("status" = 'ARCHIVED' AND "archivedAt" IS NOT NULL AND "archivedById" IS NOT NULL
        AND "archiveReason" IS NOT NULL AND length(btrim("archiveReason")) BETWEEN 10 AND 2000)
  );

-- A template keeps its organization, number, creator and origin. Archiving is permanent, is refused
-- while a version is in review, and freezes the template's name, description and type.
CREATE OR REPLACE FUNCTION template_integrity() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'A template is created by a person of its organization.';
    END IF;
    IF NEW."status" <> 'ACTIVE' THEN
      RAISE EXCEPTION 'A template is created active.';
    END IF;
    IF NEW."clonedFromVersionId" IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM "TemplateVersion" WHERE "id" = NEW."clonedFromVersionId" AND "organizationId" = NEW."organizationId"
            AND "status" IN ('PUBLISHED', 'SUPERSEDED')) THEN
      RAISE EXCEPTION 'A template is cloned from a published version of its organization.';
    END IF;
  ELSE
    IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
       OR NEW."templateNumber" IS DISTINCT FROM OLD."templateNumber"
       OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
       OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt"
       OR NEW."starterKey" IS DISTINCT FROM OLD."starterKey"
       OR NEW."clonedFromVersionId" IS DISTINCT FROM OLD."clonedFromVersionId" THEN
      RAISE EXCEPTION 'A template keeps its organization, number, creator and origin.';
    END IF;
    IF OLD."status" = 'ARCHIVED' AND (
         NEW."status" <> 'ARCHIVED'
         OR NEW."name" IS DISTINCT FROM OLD."name"
         OR NEW."description" IS DISTINCT FROM OLD."description"
         OR NEW."assessmentType" IS DISTINCT FROM OLD."assessmentType"
         OR NEW."archivedAt" IS DISTINCT FROM OLD."archivedAt"
         OR NEW."archivedById" IS DISTINCT FROM OLD."archivedById"
         OR NEW."archiveReason" IS DISTINCT FROM OLD."archiveReason") THEN
      RAISE EXCEPTION 'An archived template cannot be changed or restored.';
    END IF;
    IF NEW."status" = 'ARCHIVED' AND OLD."status" = 'ACTIVE' AND EXISTS (
         SELECT 1 FROM "TemplateVersion" WHERE "templateId" = NEW."id" AND "status" = 'IN_REVIEW') THEN
      RAISE EXCEPTION 'A template with a version in review cannot be archived.';
    END IF;
  END IF;
  IF NEW."archivedById" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "User" WHERE "id" = NEW."archivedById" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A template is archived by a person of its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER template_integrity
  BEFORE INSERT OR UPDATE ON "AssessmentTemplate"
  FOR EACH ROW EXECUTE FUNCTION template_integrity();

-- ─────────────────────────── Versions ───────────────────────────

ALTER TABLE "TemplateVersion" ADD CONSTRAINT "TemplateVersion_text_valid"
  CHECK (
    "version" >= 1
    AND ("introduction" IS NULL OR length("introduction") <= 4000)
    AND ("changeSummary" IS NULL OR length("changeSummary") <= 2000)
    AND ("contentSha256" IS NULL OR "contentSha256" ~ '^[0-9a-f]{64}$')
  );

-- A published or superseded version records its approved record version, hash, time and publisher;
-- a draft or a version in review records none of them.
ALTER TABLE "TemplateVersion" ADD CONSTRAINT "TemplateVersion_publication_valid"
  CHECK (
    ("status" IN ('PUBLISHED', 'SUPERSEDED')) = ("publishedRecordVersionId" IS NOT NULL)
    AND ("status" IN ('PUBLISHED', 'SUPERSEDED')) = ("contentSha256" IS NOT NULL)
    AND ("status" IN ('PUBLISHED', 'SUPERSEDED')) = ("publishedAt" IS NOT NULL)
    AND ("status" IN ('PUBLISHED', 'SUPERSEDED')) = ("publishedById" IS NOT NULL)
  );

-- At most one open version (draft or in review) and one published version per template.
CREATE UNIQUE INDEX "TemplateVersion_one_open_per_template"
  ON "TemplateVersion"("templateId") WHERE "status" IN ('DRAFT', 'IN_REVIEW');
CREATE UNIQUE INDEX "TemplateVersion_one_published_per_template"
  ON "TemplateVersion"("templateId") WHERE "status" = 'PUBLISHED';

-- A version is created as a draft of an active template of its organization. Its status moves only
-- along DRAFT → IN_REVIEW → (DRAFT | PUBLISHED) and PUBLISHED → SUPERSEDED. Going into review needs
-- a run in progress; publication needs the approved record version with the same hash. Its
-- introduction and change summary change only while it is a draft, and nothing else ever does.
CREATE OR REPLACE FUNCTION template_version_integrity() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM "AssessmentTemplate" WHERE "id" = NEW."templateId" AND "organizationId" = NEW."organizationId" AND "status" = 'ACTIVE') THEN
      RAISE EXCEPTION 'A version is of an active template of its organization.';
    END IF;
    IF NEW."status" <> 'DRAFT' THEN
      RAISE EXCEPTION 'A template version is created as a draft.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'A template version is created by a person of its organization.';
    END IF;
    IF NEW."basedOnVersionId" IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM "TemplateVersion" WHERE "id" = NEW."basedOnVersionId" AND "organizationId" = NEW."organizationId"
            AND "status" IN ('PUBLISHED', 'SUPERSEDED')) THEN
      RAISE EXCEPTION 'A version is based on a published version of its organization.';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."templateId" IS DISTINCT FROM OLD."templateId"
     OR NEW."version" IS DISTINCT FROM OLD."version"
     OR NEW."basedOnVersionId" IS DISTINCT FROM OLD."basedOnVersionId"
     OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'A template version keeps its template, number, origin and creator.';
  END IF;
  IF OLD."status" <> 'DRAFT' AND (
       NEW."introduction" IS DISTINCT FROM OLD."introduction"
       OR NEW."changeSummary" IS DISTINCT FROM OLD."changeSummary") THEN
    RAISE EXCEPTION 'Only a draft template version can be edited.';
  END IF;

  IF NEW."status" IS DISTINCT FROM OLD."status" THEN
    IF NOT (
         (OLD."status" = 'DRAFT' AND NEW."status" = 'IN_REVIEW')
         OR (OLD."status" = 'IN_REVIEW' AND NEW."status" IN ('DRAFT', 'PUBLISHED'))
         OR (OLD."status" = 'PUBLISHED' AND NEW."status" = 'SUPERSEDED')) THEN
      RAISE EXCEPTION 'A template version cannot move from % to %.', OLD."status", NEW."status";
    END IF;
    IF NEW."status" = 'IN_REVIEW' THEN
      IF NOT EXISTS (SELECT 1 FROM "AssessmentTemplate" WHERE "id" = NEW."templateId" AND "status" = 'ACTIVE') THEN
        RAISE EXCEPTION 'A version of an archived template cannot be submitted.';
      END IF;
      IF NOT EXISTS (SELECT 1 FROM "WorkflowInstance" WHERE "templateVersionId" = NEW."id" AND "status" = 'IN_PROGRESS') THEN
        RAISE EXCEPTION 'A template version goes into review only with an approval run in progress.';
      END IF;
    END IF;
    IF NEW."status" = 'PUBLISHED' THEN
      IF NOT EXISTS (
           SELECT 1 FROM "RecordVersion" rv
            WHERE rv."id" = NEW."publishedRecordVersionId" AND rv."templateVersionId" = NEW."id"
              AND rv."organizationId" = NEW."organizationId" AND rv."contentSha256" = NEW."contentSha256") THEN
        RAISE EXCEPTION 'A version is published as one of its record versions, with its hash.';
      END IF;
      IF NOT EXISTS (
           SELECT 1 FROM "WorkflowInstance"
            WHERE "recordVersionId" = NEW."publishedRecordVersionId" AND "templateVersionId" = NEW."id" AND "status" = 'APPROVED') THEN
        RAISE EXCEPTION 'Only an approved record version is published.';
      END IF;
      IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."publishedById" AND "organizationId" = NEW."organizationId") THEN
        RAISE EXCEPTION 'A version is published by a person of its organization.';
      END IF;
    END IF;
  END IF;
  IF OLD."publishedRecordVersionId" IS NOT NULL AND (
       NEW."publishedRecordVersionId" IS DISTINCT FROM OLD."publishedRecordVersionId"
       OR NEW."contentSha256" IS DISTINCT FROM OLD."contentSha256"
       OR NEW."publishedAt" IS DISTINCT FROM OLD."publishedAt"
       OR NEW."publishedById" IS DISTINCT FROM OLD."publishedById") THEN
    RAISE EXCEPTION 'A published version keeps its publication record.';
  END IF;
  IF OLD."status" <> 'IN_REVIEW' AND OLD."publishedRecordVersionId" IS NULL AND NEW."publishedRecordVersionId" IS NOT NULL THEN
    RAISE EXCEPTION 'A version is published only from review.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER template_version_integrity
  BEFORE INSERT OR UPDATE ON "TemplateVersion"
  FOR EACH ROW EXECUTE FUNCTION template_version_integrity();

-- ─────────────────────────── Content: sections, questions and rules ───────────────────────────

ALTER TABLE "TemplateSection" ADD CONSTRAINT "TemplateSection_valid"
  CHECK (
    "key" ~ '^S[0-9]{1,4}$' AND "position" >= 1
    AND length(btrim("title")) BETWEEN 2 AND 200
    AND ("description" IS NULL OR length("description") <= 2000)
  );

ALTER TABLE "Question" ADD CONSTRAINT "Question_valid"
  CHECK (
    "key" ~ '^[A-Z][A-Z0-9]{0,9}$' AND "position" >= 1
    AND "weight" BETWEEN 0 AND 100
    AND length(btrim("prompt")) BETWEEN 3 AND 1000
    AND ("helpText" IS NULL OR length("helpText") <= 2000)
    AND ("evidenceDescription" IS NULL OR length("evidenceDescription") <= 2000)
    AND ("options" IS NULL OR jsonb_typeof("options") = 'array')
    AND ("minValue" IS NULL OR "maxValue" IS NULL OR "minValue" <= "maxValue")
  );

ALTER TABLE "QuestionRule" ADD CONSTRAINT "QuestionRule_condition_object"
  CHECK (jsonb_typeof("condition") = 'object');

ALTER TABLE "ScoringRule" ADD CONSTRAINT "ScoringRule_config_object"
  CHECK (jsonb_typeof("config") = 'object' AND "config" ? 'kind');

ALTER TABLE "FindingRule" ADD CONSTRAINT "FindingRule_valid"
  CHECK (
    "key" ~ '^F[0-9]{1,4}$'
    AND jsonb_typeof("condition") = 'object'
    AND length(btrim("title")) BETWEEN 5 AND 200
    AND ("recommendation" IS NULL OR length("recommendation") <= 2000)
  );

-- The content of a version (sections, questions, conditions, scoring, finding rules and control
-- mappings) is added, changed and removed only while the version is a draft of an active template.
-- Each row stays in its version and organization, and points only at rows of the same version (or,
-- for library items and controls, of the same organization).
CREATE OR REPLACE FUNCTION template_content_draft_only() RETURNS trigger AS $$
DECLARE
  r record;
BEGIN
  IF TG_OP = 'DELETE' THEN r := OLD; ELSE r := NEW; END IF;
  IF NOT EXISTS (
       SELECT 1 FROM "TemplateVersion" v JOIN "AssessmentTemplate" t ON t."id" = v."templateId"
        WHERE v."id" = r."versionId" AND v."organizationId" = r."organizationId"
          AND v."status" = 'DRAFT' AND t."status" = 'ACTIVE') THEN
    RAISE EXCEPTION 'Only a draft template version can be edited.';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW."versionId" IS DISTINCT FROM OLD."versionId" OR NEW."organizationId" IS DISTINCT FROM OLD."organizationId") THEN
    RAISE EXCEPTION 'Template content stays in its version.';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  IF TG_TABLE_NAME = 'Question' THEN
    IF NOT EXISTS (SELECT 1 FROM "TemplateSection" WHERE "id" = NEW."sectionId" AND "versionId" = NEW."versionId") THEN
      RAISE EXCEPTION 'A question is in a section of its version.';
    END IF;
    IF NEW."followUpOfId" IS NOT NULL AND (NEW."followUpOfId" = NEW."id" OR NOT EXISTS (
         SELECT 1 FROM "Question" WHERE "id" = NEW."followUpOfId" AND "versionId" = NEW."versionId")) THEN
      RAISE EXCEPTION 'A follow-up is of another question of its version.';
    END IF;
    IF NEW."libraryItemId" IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM "QuestionLibraryItem" WHERE "id" = NEW."libraryItemId" AND "organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'A question is copied from its organization''s library.';
    END IF;
  ELSIF TG_TABLE_NAME IN ('QuestionRule', 'ScoringRule', 'FindingRule', 'QuestionControlMapping') THEN
    IF NOT EXISTS (SELECT 1 FROM "Question" WHERE "id" = NEW."questionId" AND "versionId" = NEW."versionId") THEN
      RAISE EXCEPTION 'A rule is of a question of its version.';
    END IF;
    IF TG_OP = 'UPDATE' AND NEW."questionId" IS DISTINCT FROM OLD."questionId" THEN
      RAISE EXCEPTION 'A rule stays with its question.';
    END IF;
    -- Nested, not joined with AND: PL/pgSQL evaluates every NEW field in an expression, and only
    -- the mapping table has "controlId".
    IF TG_TABLE_NAME = 'QuestionControlMapping' THEN
      IF NOT EXISTS (SELECT 1 FROM "Control" WHERE "id" = NEW."controlId" AND "organizationId" = NEW."organizationId") THEN
        RAISE EXCEPTION 'A question is mapped to a control of its organization.';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER template_section_content
  BEFORE INSERT OR UPDATE OR DELETE ON "TemplateSection"
  FOR EACH ROW EXECUTE FUNCTION template_content_draft_only();
CREATE TRIGGER question_content
  BEFORE INSERT OR UPDATE OR DELETE ON "Question"
  FOR EACH ROW EXECUTE FUNCTION template_content_draft_only();
CREATE TRIGGER question_rule_content
  BEFORE INSERT OR UPDATE OR DELETE ON "QuestionRule"
  FOR EACH ROW EXECUTE FUNCTION template_content_draft_only();
CREATE TRIGGER scoring_rule_content
  BEFORE INSERT OR UPDATE OR DELETE ON "ScoringRule"
  FOR EACH ROW EXECUTE FUNCTION template_content_draft_only();
CREATE TRIGGER finding_rule_content
  BEFORE INSERT OR UPDATE OR DELETE ON "FindingRule"
  FOR EACH ROW EXECUTE FUNCTION template_content_draft_only();
CREATE TRIGGER question_control_mapping_content
  BEFORE INSERT OR UPDATE OR DELETE ON "QuestionControlMapping"
  FOR EACH ROW EXECUTE FUNCTION template_content_draft_only();

-- ─────────────────────────── Question library ───────────────────────────

ALTER TABLE "QuestionLibraryItem" ADD CONSTRAINT "QuestionLibraryItem_valid"
  CHECK (
    length(btrim("category")) BETWEEN 2 AND 80
    AND length(btrim("prompt")) BETWEEN 3 AND 1000
    AND ("helpText" IS NULL OR length("helpText") <= 2000)
    AND ("evidenceDescription" IS NULL OR length("evidenceDescription") <= 2000)
    AND ("options" IS NULL OR jsonb_typeof("options") = 'array')
    AND ("scoring" IS NULL OR (jsonb_typeof("scoring") = 'object' AND "scoring" ? 'kind'))
    AND ("minValue" IS NULL OR "maxValue" IS NULL OR "minValue" <= "maxValue")
  );

ALTER TABLE "QuestionLibraryItem" ADD CONSTRAINT "QuestionLibraryItem_retirement_valid"
  CHECK (
    ("retiredAt" IS NULL AND "retiredById" IS NULL AND "retireReason" IS NULL)
    OR ("retiredAt" IS NOT NULL AND "retiredById" IS NOT NULL
        AND "retireReason" IS NOT NULL AND length(btrim("retireReason")) BETWEEN 10 AND 2000)
  );

-- A library item keeps its organization and creator; a retired item never changes again.
CREATE OR REPLACE FUNCTION question_library_item_integrity() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'A library question is created by a person of its organization.';
    END IF;
    IF NEW."retiredAt" IS NOT NULL THEN
      RAISE EXCEPTION 'A library question is created in use.';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'A library question keeps its organization and creator.';
  END IF;
  IF OLD."retiredAt" IS NOT NULL THEN
    RAISE EXCEPTION 'A retired library question cannot be changed.';
  END IF;
  IF NEW."retiredById" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "User" WHERE "id" = NEW."retiredById" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A library question is retired by a person of its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER question_library_item_integrity
  BEFORE INSERT OR UPDATE ON "QuestionLibraryItem"
  FOR EACH ROW EXECUTE FUNCTION question_library_item_integrity();

-- ─────────────────────────── Workflow engine: the template version subject ───────────────────────────

-- Record versions and runs point at exactly the record their type names. Replaces the G13 checks;
-- existing rows satisfy both.
ALTER TABLE "RecordVersion" DROP CONSTRAINT "RecordVersion_subject_matches_type";
ALTER TABLE "RecordVersion" ADD CONSTRAINT "RecordVersion_subject_matches_type"
  CHECK (
    ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL_MAPPING') = ("mappingId" IS NOT NULL)
    AND ("subjectType" = 'STATEMENT_OF_APPLICABILITY') = ("soaId" IS NOT NULL)
    AND ("subjectType" = 'TEMPLATE_VERSION') = ("templateVersionId" IS NOT NULL)
  );

ALTER TABLE "WorkflowInstance" DROP CONSTRAINT "WorkflowInstance_subject_matches_type";
ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_subject_matches_type"
  CHECK (
    ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL_MAPPING') = ("mappingId" IS NOT NULL)
    AND ("subjectType" = 'STATEMENT_OF_APPLICABILITY') = ("soaId" IS NOT NULL)
    AND ("subjectType" = 'TEMPLATE_VERSION') = ("templateVersionId" IS NOT NULL)
  );

-- One run in progress per template version.
CREATE UNIQUE INDEX "WorkflowInstance_one_in_progress_per_template_version"
  ON "WorkflowInstance"("templateVersionId") WHERE "status" = 'IN_PROGRESS';

-- Extends the G13 rule: a record version is of a policy version, mapping, statement or template
-- version in its organization.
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
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- A template version's run is for the version its record version snapshots, starts while the
-- version is a draft, and keeps it.
CREATE OR REPLACE FUNCTION workflow_instance_template_version() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW."templateVersionId" IS DISTINCT FROM OLD."templateVersionId" THEN
      RAISE EXCEPTION 'A workflow run keeps its record.';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."templateVersionId" IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM "RecordVersion" WHERE "id" = NEW."recordVersionId" AND "templateVersionId" = NEW."templateVersionId") THEN
      RAISE EXCEPTION 'A workflow run is for the record its record version snapshots.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "TemplateVersion" WHERE "id" = NEW."templateVersionId" AND "status" = 'DRAFT') THEN
      RAISE EXCEPTION 'A template version is submitted for publication from draft.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER workflow_instance_template_version
  BEFORE INSERT OR UPDATE ON "WorkflowInstance"
  FOR EACH ROW EXECUTE FUNCTION workflow_instance_template_version();

-- ─────────────────────────── Privileges ───────────────────────────

-- Templates, versions and library items are never deleted by the application role: templates are
-- archived and library items retired. Draft content rows may be deleted; the trigger above refuses
-- it once the version leaves draft.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crip_app') THEN
    REVOKE DELETE, TRUNCATE ON "AssessmentTemplate" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "TemplateVersion" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "QuestionLibraryItem" FROM crip_app;
    REVOKE TRUNCATE ON "TemplateSection", "Question", "QuestionRule", "ScoringRule", "FindingRule", "QuestionControlMapping" FROM crip_app;
  END IF;
END
$$;

-- ─────────────────────────── Default approval workflow ───────────────────────────

-- Existing organizations get the default template publication definition (DEFAULT_TEMPLATE_WORKFLOW
-- in src/server/domains/assessmenttemplate/workflow.ts), as canonical JSON with its SHA-256; a unit
-- test keeps the two in step. Idempotent.
INSERT INTO "WorkflowDefinitionVersion"
  ("id", "organizationId", "recordType", "version", "status", "isActive", "definition", "definitionSha256", "changeSummary", "effectiveFrom")
SELECT gen_random_uuid()::text, o."id", 'TEMPLATE_VERSION', 1, 'ACTIVE', true,
       '{"requiredFields":{"SUBMIT":["changeSummary"]},"segregation":{"exclude":["SUBMITTER","AUTHOR"]},"stages":[{"escalateTo":[],"key":"approval","label":"Template publication approval","slaDays":10,"steps":[{"approvers":{"roles":["CISO","CYBER_RISK_MANAGER"]},"key":"template_approval","label":"Template publication approval"}]}]}'::jsonb,
       '5459d2f2c961e6998dfb4f0db33877d7ece01ab6b8391f72e4cb05f2510d2f93',
       'Default template publication: one approval by a CISO or cyber risk manager who did not submit or edit the version.',
       CURRENT_TIMESTAMP
  FROM "Organization" o
 WHERE NOT EXISTS (
   SELECT 1 FROM "WorkflowDefinitionVersion" d WHERE d."organizationId" = o."id" AND d."recordType" = 'TEMPLATE_VERSION');
