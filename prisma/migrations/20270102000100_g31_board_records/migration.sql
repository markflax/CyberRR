-- G31: BoardRecord and immutable publications (ADR-052).

CREATE TABLE "BoardRecord" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "boardNumber" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" "BoardRecordStatus" NOT NULL DEFAULT 'DRAFT',
    "meetingOn" DATE,
    "reportSnapshotId" TEXT NOT NULL,
    "managementActions" TEXT NOT NULL DEFAULT '',
    "decisionsRequiringAttention" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "BoardRecord_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "BoardRecordPublication" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "boardRecordId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "recordVersionId" TEXT NOT NULL,
    "contentSha256" CHAR(64) NOT NULL,
    "publishedById" TEXT NOT NULL,
    "publishedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "BoardRecordPublication_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BoardRecord_organizationId_boardNumber_key" ON "BoardRecord"("organizationId", "boardNumber");
CREATE INDEX "BoardRecord_organizationId_status_idx" ON "BoardRecord"("organizationId", "status");
CREATE INDEX "BoardRecord_organizationId_reportSnapshotId_idx" ON "BoardRecord"("organizationId", "reportSnapshotId");

CREATE UNIQUE INDEX "BoardRecordPublication_recordVersionId_key" ON "BoardRecordPublication"("recordVersionId");
CREATE UNIQUE INDEX "BoardRecordPublication_boardRecordId_version_key" ON "BoardRecordPublication"("boardRecordId", "version");
CREATE INDEX "BoardRecordPublication_organizationId_idx" ON "BoardRecordPublication"("organizationId");

ALTER TABLE "BoardRecord" ADD CONSTRAINT "BoardRecord_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BoardRecord" ADD CONSTRAINT "BoardRecord_reportSnapshotId_fkey" FOREIGN KEY ("reportSnapshotId") REFERENCES "ReportSnapshot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BoardRecord" ADD CONSTRAINT "BoardRecord_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "BoardRecordPublication" ADD CONSTRAINT "BoardRecordPublication_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BoardRecordPublication" ADD CONSTRAINT "BoardRecordPublication_boardRecordId_fkey" FOREIGN KEY ("boardRecordId") REFERENCES "BoardRecord"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BoardRecordPublication" ADD CONSTRAINT "BoardRecordPublication_recordVersionId_fkey" FOREIGN KEY ("recordVersionId") REFERENCES "RecordVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BoardRecordPublication" ADD CONSTRAINT "BoardRecordPublication_publishedById_fkey" FOREIGN KEY ("publishedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "RecordVersion" ADD COLUMN "boardRecordId" TEXT;
ALTER TABLE "RecordVersion" ADD CONSTRAINT "RecordVersion_boardRecordId_fkey" FOREIGN KEY ("boardRecordId") REFERENCES "BoardRecord"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX "RecordVersion_boardRecordId_version_key" ON "RecordVersion"("boardRecordId", "version");

ALTER TABLE "WorkflowInstance" ADD COLUMN "boardRecordId" TEXT;
ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_boardRecordId_fkey" FOREIGN KEY ("boardRecordId") REFERENCES "BoardRecord"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "RecordVersion" DROP CONSTRAINT "RecordVersion_subject_matches_type";
ALTER TABLE "RecordVersion" ADD CONSTRAINT "RecordVersion_subject_matches_type"
  CHECK (
    ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL_MAPPING') = ("mappingId" IS NOT NULL)
    AND ("subjectType" = 'STATEMENT_OF_APPLICABILITY') = ("soaId" IS NOT NULL)
    AND ("subjectType" = 'ASSESSMENT_TEMPLATE') = ("assessmentTemplateId" IS NOT NULL)
    AND ("subjectType" = 'ENGAGEMENT_ASSESSMENT') = ("engagementAssessmentId" IS NOT NULL)
    AND ("subjectType" = 'VENDOR') = ("vendorId" IS NOT NULL)
    AND ("subjectType" = 'BOARD_RECORD') = ("boardRecordId" IS NOT NULL)
  );

ALTER TABLE "WorkflowInstance" DROP CONSTRAINT "WorkflowInstance_subject_matches_type";
ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_subject_matches_type"
  CHECK (
    ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL_MAPPING') = ("mappingId" IS NOT NULL)
    AND ("subjectType" = 'STATEMENT_OF_APPLICABILITY') = ("soaId" IS NOT NULL)
    AND ("subjectType" = 'ASSESSMENT_TEMPLATE') = ("assessmentTemplateId" IS NOT NULL)
    AND ("subjectType" = 'ENGAGEMENT_ASSESSMENT') = ("engagementAssessmentId" IS NOT NULL)
    AND ("subjectType" = 'VENDOR') = ("vendorId" IS NOT NULL)
    AND ("subjectType" = 'BOARD_RECORD') = ("boardRecordId" IS NOT NULL)
  );

ALTER TABLE "BoardRecord" ADD CONSTRAINT "BoardRecord_title_not_blank" CHECK (btrim("title") <> '');
ALTER TABLE "BoardRecordPublication" ADD CONSTRAINT "BoardRecordPublication_version_positive" CHECK ("version" > 0);

CREATE OR REPLACE FUNCTION board_record_same_organization() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "ReportSnapshot" s WHERE s."id" = NEW."reportSnapshotId" AND s."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Board record must reference a reporting snapshot in the same organization.' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "User" u WHERE u."id" = NEW."createdById" AND u."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Board record creator belongs to the organization.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER board_record_same_organization
  BEFORE INSERT OR UPDATE ON "BoardRecord"
  FOR EACH ROW EXECUTE FUNCTION board_record_same_organization();

CREATE OR REPLACE FUNCTION board_record_immutable_when_published() RETURNS trigger AS $$
BEGIN
  IF OLD."status" = 'PUBLISHED' THEN
    RAISE EXCEPTION 'Published board records cannot be changed.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER board_record_immutable_when_published
  BEFORE UPDATE ON "BoardRecord"
  FOR EACH ROW EXECUTE FUNCTION board_record_immutable_when_published();

CREATE OR REPLACE FUNCTION board_record_publication_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "BoardRecord" b WHERE b."id" = NEW."boardRecordId" AND b."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Board publication belongs to a board record of the same organization.' USING ERRCODE = '23514';
  END IF;
  IF NEW."version" <> COALESCE((SELECT max("version") FROM "BoardRecordPublication" WHERE "boardRecordId" = NEW."boardRecordId"), 0) + 1 THEN
    RAISE EXCEPTION 'Board publication versions must increase by one.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER board_record_publication_integrity
  BEFORE INSERT ON "BoardRecordPublication"
  FOR EACH ROW EXECUTE FUNCTION board_record_publication_integrity();

CREATE OR REPLACE FUNCTION workflow_instance_board_record() RETURNS trigger AS $$
BEGIN
  IF NEW."boardRecordId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "BoardRecord" b WHERE b."id" = NEW."boardRecordId" AND b."organizationId" = NEW."organizationId"
  ) THEN
    RAISE EXCEPTION 'Workflow instance board record belongs to the organization.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER workflow_instance_board_record
  BEFORE INSERT OR UPDATE ON "WorkflowInstance"
  FOR EACH ROW EXECUTE FUNCTION workflow_instance_board_record();

CREATE OR REPLACE FUNCTION record_version_same_organization() RETURNS trigger AS $$
BEGIN
  IF NEW."policyVersionId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "PolicyVersion" v JOIN "PolicyDocument" d ON d."id" = v."policyDocumentId" WHERE v."id" = NEW."policyVersionId" AND d."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Record version policy belongs to the organization.' USING ERRCODE = '23514';
  END IF;
  IF NEW."mappingId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "ControlRequirementMapping" m WHERE m."id" = NEW."mappingId" AND m."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Record version mapping belongs to the organization.' USING ERRCODE = '23514';
  END IF;
  IF NEW."soaId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "StatementOfApplicability" s WHERE s."id" = NEW."soaId" AND s."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Record version Statement of Applicability belongs to the organization.' USING ERRCODE = '23514';
  END IF;
  IF NEW."assessmentTemplateId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "AssessmentTemplate" t WHERE t."id" = NEW."assessmentTemplateId" AND t."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Record version template belongs to the organization.' USING ERRCODE = '23514';
  END IF;
  IF NEW."engagementAssessmentId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "EngagementAssessment" e WHERE e."id" = NEW."engagementAssessmentId" AND e."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Record version engagement belongs to the organization.' USING ERRCODE = '23514';
  END IF;
  IF NEW."vendorId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Vendor" v WHERE v."id" = NEW."vendorId" AND v."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Record version vendor belongs to the organization.' USING ERRCODE = '23514';
  END IF;
  IF NEW."boardRecordId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "BoardRecord" b WHERE b."id" = NEW."boardRecordId" AND b."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Record version board record belongs to the organization.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crip_app') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON "BoardRecordPublication" FROM crip_app;
  END IF;
END
$$;

INSERT INTO "WorkflowDefinitionVersion"
  ("id", "organizationId", "recordType", "version", "status", "isActive", "definition", "definitionSha256", "changeSummary", "effectiveFrom")
SELECT gen_random_uuid()::text, o."id", 'BOARD_RECORD', 1, 'ACTIVE', true,
       '{"requiredFields":{"SUBMIT":["title","managementActions","decisionsRequiringAttention"]},"segregation":{"exclude":["SUBMITTER"]},"stages":[{"escalateTo":[],"key":"ciso_approval","label":"CISO approval","slaDays":10,"steps":[{"approvers":{"roles":["CISO"]},"key":"board_ciso","label":"CISO approval"}]},{"escalateTo":["CISO"],"key":"secondary_approval","label":"Secondary approval","slaDays":7,"steps":[{"approvers":{"roles":["EXECUTIVE"]},"key":"board_executive","label":"Executive confirmation"}]}]}'::jsonb,
       'dacb2ada712d1f107365fef68421d2b3a321a54bab6cf629578385b401407999',
       'Default board record approval: CISO, then executive confirmation. Narrative topics are entered before submission.',
       CURRENT_TIMESTAMP
  FROM "Organization" o
 WHERE NOT EXISTS (
   SELECT 1 FROM "WorkflowDefinitionVersion" d WHERE d."organizationId" = o."id" AND d."recordType" = 'BOARD_RECORD');