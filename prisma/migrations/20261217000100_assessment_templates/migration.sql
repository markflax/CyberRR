-- G14 Assessment templates (ADR-035). Rollback: prisma/rollback/20261217000100_assessment_templates.sql

ALTER TABLE "RecordVersion" ADD COLUMN "assessmentTemplateId" TEXT;
ALTER TABLE "WorkflowInstance" ADD COLUMN "assessmentTemplateId" TEXT;

CREATE TABLE "AssessmentTemplate" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "templateNumber" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "assessmentType" "AssessmentType" NOT NULL,
    "status" "TemplateStatus" NOT NULL DEFAULT 'DRAFT',
    "isStarter" BOOLEAN NOT NULL DEFAULT false,
    "clonedFromTemplateId" TEXT,
    "clonedFromPublicationVersion" INTEGER,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "AssessmentTemplate_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "TemplateSection" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "sortOrder" INTEGER NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "TemplateSection_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "QuestionLibraryItem" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "prompt" TEXT NOT NULL,
    "helpText" TEXT NOT NULL DEFAULT '',
    "questionType" "TemplateQuestionType" NOT NULL,
    "config" JSONB NOT NULL DEFAULT '{}',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "QuestionLibraryItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "TemplateQuestion" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "sectionId" TEXT NOT NULL,
    "libraryItemId" TEXT,
    "questionKey" TEXT NOT NULL,
    "prompt" TEXT NOT NULL,
    "helpText" TEXT NOT NULL DEFAULT '',
    "questionType" "TemplateQuestionType" NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "isMandatory" BOOLEAN NOT NULL DEFAULT false,
    "weight" INTEGER,
    "config" JSONB NOT NULL DEFAULT '{}',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "TemplateQuestion_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "TemplateQuestionRule" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "kind" "TemplateQuestionRuleKind" NOT NULL,
    "targetQuestionId" TEXT NOT NULL,
    "followUpQuestionId" TEXT,
    "condition" JSONB NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "TemplateQuestionRule_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "TemplateScoringRule" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "condition" JSONB NOT NULL,
    "scoreDelta" INTEGER NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "TemplateScoringRule_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "TemplateFindingRule" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "condition" JSONB NOT NULL,
    "findingTitle" TEXT NOT NULL,
    "findingText" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "TemplateFindingRule_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "TemplateQuestionControlMapping" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "controlId" TEXT NOT NULL,
    "rationale" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "TemplateQuestionControlMapping_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "TemplatePublication" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "recordVersionId" TEXT NOT NULL,
    "contentSha256" CHAR(64) NOT NULL,
    "publishedById" TEXT NOT NULL,
    "publishedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "TemplatePublication_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AssessmentTemplate_organizationId_templateNumber_key" ON "AssessmentTemplate"("organizationId", "templateNumber");
CREATE INDEX "AssessmentTemplate_organizationId_status_idx" ON "AssessmentTemplate"("organizationId", "status");
CREATE INDEX "TemplateSection_templateId_sortOrder_idx" ON "TemplateSection"("templateId", "sortOrder");
CREATE INDEX "TemplateSection_organizationId_idx" ON "TemplateSection"("organizationId");
CREATE UNIQUE INDEX "TemplateQuestion_templateId_questionKey_key" ON "TemplateQuestion"("templateId", "questionKey");
CREATE INDEX "TemplateQuestion_sectionId_sortOrder_idx" ON "TemplateQuestion"("sectionId", "sortOrder");
CREATE INDEX "TemplateQuestion_organizationId_idx" ON "TemplateQuestion"("organizationId");
CREATE INDEX "QuestionLibraryItem_organizationId_idx" ON "QuestionLibraryItem"("organizationId");
CREATE INDEX "TemplateQuestionRule_templateId_idx" ON "TemplateQuestionRule"("templateId");
CREATE INDEX "TemplateQuestionRule_organizationId_idx" ON "TemplateQuestionRule"("organizationId");
CREATE INDEX "TemplateScoringRule_templateId_idx" ON "TemplateScoringRule"("templateId");
CREATE INDEX "TemplateScoringRule_organizationId_idx" ON "TemplateScoringRule"("organizationId");
CREATE INDEX "TemplateFindingRule_templateId_idx" ON "TemplateFindingRule"("templateId");
CREATE INDEX "TemplateFindingRule_organizationId_idx" ON "TemplateFindingRule"("organizationId");
CREATE UNIQUE INDEX "TemplateQuestionControlMapping_questionId_controlId_key" ON "TemplateQuestionControlMapping"("questionId", "controlId");
CREATE INDEX "TemplateQuestionControlMapping_templateId_idx" ON "TemplateQuestionControlMapping"("templateId");
CREATE INDEX "TemplateQuestionControlMapping_organizationId_idx" ON "TemplateQuestionControlMapping"("organizationId");
CREATE UNIQUE INDEX "TemplatePublication_recordVersionId_key" ON "TemplatePublication"("recordVersionId");
CREATE UNIQUE INDEX "TemplatePublication_templateId_version_key" ON "TemplatePublication"("templateId", "version");
CREATE INDEX "TemplatePublication_organizationId_idx" ON "TemplatePublication"("organizationId");
CREATE UNIQUE INDEX "RecordVersion_assessmentTemplateId_version_key" ON "RecordVersion"("assessmentTemplateId", "version");
CREATE INDEX "WorkflowInstance_assessmentTemplateId_idx" ON "WorkflowInstance"("assessmentTemplateId");

ALTER TABLE "RecordVersion" ADD CONSTRAINT "RecordVersion_assessmentTemplateId_fkey" FOREIGN KEY ("assessmentTemplateId") REFERENCES "AssessmentTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_assessmentTemplateId_fkey" FOREIGN KEY ("assessmentTemplateId") REFERENCES "AssessmentTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "AssessmentTemplate" ADD CONSTRAINT "AssessmentTemplate_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AssessmentTemplate" ADD CONSTRAINT "AssessmentTemplate_clonedFromTemplateId_fkey" FOREIGN KEY ("clonedFromTemplateId") REFERENCES "AssessmentTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AssessmentTemplate" ADD CONSTRAINT "AssessmentTemplate_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "TemplateSection" ADD CONSTRAINT "TemplateSection_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TemplateSection" ADD CONSTRAINT "TemplateSection_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "AssessmentTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TemplateSection" ADD CONSTRAINT "TemplateSection_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "QuestionLibraryItem" ADD CONSTRAINT "QuestionLibraryItem_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "QuestionLibraryItem" ADD CONSTRAINT "QuestionLibraryItem_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "TemplateQuestion" ADD CONSTRAINT "TemplateQuestion_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TemplateQuestion" ADD CONSTRAINT "TemplateQuestion_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "AssessmentTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TemplateQuestion" ADD CONSTRAINT "TemplateQuestion_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "TemplateSection"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TemplateQuestion" ADD CONSTRAINT "TemplateQuestion_libraryItemId_fkey" FOREIGN KEY ("libraryItemId") REFERENCES "QuestionLibraryItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "TemplateQuestion" ADD CONSTRAINT "TemplateQuestion_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "TemplateQuestionRule" ADD CONSTRAINT "TemplateQuestionRule_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TemplateQuestionRule" ADD CONSTRAINT "TemplateQuestionRule_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "AssessmentTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TemplateQuestionRule" ADD CONSTRAINT "TemplateQuestionRule_targetQuestionId_fkey" FOREIGN KEY ("targetQuestionId") REFERENCES "TemplateQuestion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TemplateQuestionRule" ADD CONSTRAINT "TemplateQuestionRule_followUpQuestionId_fkey" FOREIGN KEY ("followUpQuestionId") REFERENCES "TemplateQuestion"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "TemplateQuestionRule" ADD CONSTRAINT "TemplateQuestionRule_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "TemplateScoringRule" ADD CONSTRAINT "TemplateScoringRule_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TemplateScoringRule" ADD CONSTRAINT "TemplateScoringRule_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "AssessmentTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TemplateScoringRule" ADD CONSTRAINT "TemplateScoringRule_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "TemplateFindingRule" ADD CONSTRAINT "TemplateFindingRule_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TemplateFindingRule" ADD CONSTRAINT "TemplateFindingRule_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "AssessmentTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TemplateFindingRule" ADD CONSTRAINT "TemplateFindingRule_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "TemplateQuestionControlMapping" ADD CONSTRAINT "TemplateQuestionControlMapping_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TemplateQuestionControlMapping" ADD CONSTRAINT "TemplateQuestionControlMapping_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "AssessmentTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TemplateQuestionControlMapping" ADD CONSTRAINT "TemplateQuestionControlMapping_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "TemplateQuestion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TemplateQuestionControlMapping" ADD CONSTRAINT "TemplateQuestionControlMapping_controlId_fkey" FOREIGN KEY ("controlId") REFERENCES "Control"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TemplateQuestionControlMapping" ADD CONSTRAINT "TemplateQuestionControlMapping_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "TemplatePublication" ADD CONSTRAINT "TemplatePublication_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TemplatePublication" ADD CONSTRAINT "TemplatePublication_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "AssessmentTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TemplatePublication" ADD CONSTRAINT "TemplatePublication_recordVersionId_fkey" FOREIGN KEY ("recordVersionId") REFERENCES "RecordVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TemplatePublication" ADD CONSTRAINT "TemplatePublication_publishedById_fkey" FOREIGN KEY ("publishedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "AssessmentTemplate" ADD CONSTRAINT "AssessmentTemplate_text_valid"
  CHECK (length(btrim("name")) BETWEEN 3 AND 200 AND length(btrim("templateNumber")) BETWEEN 8 AND 32 AND length("description") <= 4000);

ALTER TABLE "TemplatePublication" ADD CONSTRAINT "TemplatePublication_version_positive"
  CHECK ("version" >= 1 AND "contentSha256" ~ '^[0-9a-f]{64}$');

CREATE OR REPLACE FUNCTION assessment_template_integrity() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'An assessment template is created by a person of its organization.';
    END IF;
    IF NEW."status" <> 'DRAFT' THEN
      RAISE EXCEPTION 'An assessment template is created in draft.';
    END IF;
  ELSE
    IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
       OR NEW."templateNumber" IS DISTINCT FROM OLD."templateNumber"
       OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
       OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
      RAISE EXCEPTION 'An assessment template keeps its organization, number and creator.';
    END IF;
    IF NEW."status" = 'IN_REVIEW' AND OLD."status" <> 'IN_REVIEW' AND NOT EXISTS (
         SELECT 1 FROM "WorkflowInstance" WHERE "assessmentTemplateId" = NEW."id" AND "status" = 'IN_PROGRESS') THEN
      RAISE EXCEPTION 'A template goes into review only with an approval run in progress.';
    END IF;
    IF OLD."status" = 'IN_REVIEW' AND (
         NEW."name" IS DISTINCT FROM OLD."name"
         OR NEW."description" IS DISTINCT FROM OLD."description"
         OR NEW."assessmentType" IS DISTINCT FROM OLD."assessmentType") THEN
      RAISE EXCEPTION 'A template in review cannot be edited.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER assessment_template_integrity
  BEFORE INSERT OR UPDATE ON "AssessmentTemplate"
  FOR EACH ROW EXECUTE FUNCTION assessment_template_integrity();

CREATE OR REPLACE FUNCTION template_child_edit_integrity() RETURNS trigger AS $$
DECLARE t RECORD;
BEGIN
  SELECT "status" INTO t FROM "AssessmentTemplate" WHERE "id" = NEW."templateId";
  IF NOT FOUND THEN RAISE EXCEPTION 'A template child belongs to a template.'; END IF;
  IF t."status" = 'IN_REVIEW' THEN RAISE EXCEPTION 'A template in review cannot be edited.'; END IF;
  IF t."status" = 'ARCHIVED' THEN RAISE EXCEPTION 'An archived template cannot be edited.'; END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER template_section_integrity BEFORE INSERT OR UPDATE ON "TemplateSection" FOR EACH ROW EXECUTE FUNCTION template_child_edit_integrity();
CREATE TRIGGER template_question_integrity BEFORE INSERT OR UPDATE ON "TemplateQuestion" FOR EACH ROW EXECUTE FUNCTION template_child_edit_integrity();
CREATE TRIGGER template_question_rule_integrity BEFORE INSERT OR UPDATE ON "TemplateQuestionRule" FOR EACH ROW EXECUTE FUNCTION template_child_edit_integrity();
CREATE TRIGGER template_scoring_rule_integrity BEFORE INSERT OR UPDATE ON "TemplateScoringRule" FOR EACH ROW EXECUTE FUNCTION template_child_edit_integrity();
CREATE TRIGGER template_finding_rule_integrity BEFORE INSERT OR UPDATE ON "TemplateFindingRule" FOR EACH ROW EXECUTE FUNCTION template_child_edit_integrity();
CREATE TRIGGER template_mapping_integrity BEFORE INSERT OR UPDATE ON "TemplateQuestionControlMapping" FOR EACH ROW EXECUTE FUNCTION template_child_edit_integrity();

CREATE OR REPLACE FUNCTION template_publication_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (
       SELECT 1 FROM "RecordVersion" rv
        WHERE rv."id" = NEW."recordVersionId" AND rv."assessmentTemplateId" = NEW."templateId"
          AND rv."organizationId" = NEW."organizationId" AND rv."contentSha256" = NEW."contentSha256") THEN
    RAISE EXCEPTION 'A publication is a record version of its template, with its hash.';
  END IF;
  IF NOT EXISTS (
       SELECT 1 FROM "WorkflowInstance"
        WHERE "recordVersionId" = NEW."recordVersionId" AND "assessmentTemplateId" = NEW."templateId" AND "status" = 'APPROVED') THEN
    RAISE EXCEPTION 'Only an approved record version is published.';
  END IF;
  IF NEW."version" <> COALESCE((SELECT max("version") FROM "TemplatePublication" WHERE "templateId" = NEW."templateId"), 0) + 1 THEN
    RAISE EXCEPTION 'Publications are numbered in order.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."publishedById" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A publication is recorded by a person of its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER template_publication_integrity
  BEFORE INSERT ON "TemplatePublication"
  FOR EACH ROW EXECUTE FUNCTION template_publication_integrity();

ALTER TABLE "RecordVersion" DROP CONSTRAINT "RecordVersion_subject_matches_type";
ALTER TABLE "RecordVersion" ADD CONSTRAINT "RecordVersion_subject_matches_type"
  CHECK (
    ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL_MAPPING') = ("mappingId" IS NOT NULL)
    AND ("subjectType" = 'STATEMENT_OF_APPLICABILITY') = ("soaId" IS NOT NULL)
    AND ("subjectType" = 'ASSESSMENT_TEMPLATE') = ("assessmentTemplateId" IS NOT NULL)
  );

ALTER TABLE "WorkflowInstance" DROP CONSTRAINT "WorkflowInstance_subject_matches_type";
ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_subject_matches_type"
  CHECK (
    ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL_MAPPING') = ("mappingId" IS NOT NULL)
    AND ("subjectType" = 'STATEMENT_OF_APPLICABILITY') = ("soaId" IS NOT NULL)
    AND ("subjectType" = 'ASSESSMENT_TEMPLATE') = ("assessmentTemplateId" IS NOT NULL)
  );

CREATE UNIQUE INDEX "WorkflowInstance_one_in_progress_per_template"
  ON "WorkflowInstance"("assessmentTemplateId") WHERE "status" = 'IN_PROGRESS';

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
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION workflow_instance_template() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW."assessmentTemplateId" IS DISTINCT FROM OLD."assessmentTemplateId" THEN
      RAISE EXCEPTION 'A workflow run keeps its record.';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."assessmentTemplateId" IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM "RecordVersion" WHERE "id" = NEW."recordVersionId" AND "assessmentTemplateId" = NEW."assessmentTemplateId") THEN
      RAISE EXCEPTION 'A workflow run is for the record its record version snapshots.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "AssessmentTemplate" WHERE "id" = NEW."assessmentTemplateId" AND "status" = 'DRAFT') THEN
      RAISE EXCEPTION 'A template is submitted for approval from draft.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER workflow_instance_template
  BEFORE INSERT OR UPDATE ON "WorkflowInstance"
  FOR EACH ROW EXECUTE FUNCTION workflow_instance_template();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crip_app') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON "TemplatePublication" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "AssessmentTemplate" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "TemplateSection" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "TemplateQuestion" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "TemplateQuestionRule" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "TemplateScoringRule" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "TemplateFindingRule" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "TemplateQuestionControlMapping" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "QuestionLibraryItem" FROM crip_app;
  END IF;
END
$$;

INSERT INTO "WorkflowDefinitionVersion"
  ("id", "organizationId", "recordType", "version", "status", "isActive", "definition", "definitionSha256", "changeSummary", "effectiveFrom")
SELECT gen_random_uuid()::text, o."id", 'ASSESSMENT_TEMPLATE', 1, 'ACTIVE', true,
       '{"requiredFields":{"SUBMIT":["description"]},"segregation":{"exclude":["SUBMITTER","AUTHOR"]},"stages":[{"escalateTo":[],"key":"approval","label":"Assessment template approval","slaDays":10,"steps":[{"approvers":{"roles":["CISO"]},"key":"template_approval","label":"Assessment template approval"}]}]}'::jsonb,
       '6905442ce2e2391189ea2543027f6b8f734f66e71cb3632aa8eedb103956e6fa',
       'Default assessment template approval: one approval by the CISO, who did not submit or edit it.',
       CURRENT_TIMESTAMP
  FROM "Organization" o
 WHERE NOT EXISTS (
   SELECT 1 FROM "WorkflowDefinitionVersion" d WHERE d."organizationId" = o."id" AND d."recordType" = 'ASSESSMENT_TEMPLATE');