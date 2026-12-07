-- G32: Report builder templates, schedules, runs and distribution lists (ADR-054).

CREATE TABLE "ReportTemplate" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "templateNumber" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "datasetKey" TEXT NOT NULL,
    "definition" JSONB NOT NULL,
    "createdById" TEXT NOT NULL,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "ReportTemplate_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ReportSchedule" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "scheduleNumber" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "frequency" "ReportScheduleFrequency" NOT NULL,
    "firstRunOn" DATE NOT NULL,
    "nextRunOn" DATE NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT NOT NULL,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "ReportSchedule_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ReportScheduleRecipient" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "scheduleId" TEXT NOT NULL,
    "recipientId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReportScheduleRecipient_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ReportRun" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "scheduleId" TEXT,
    "recipientId" TEXT NOT NULL,
    "jobRunId" TEXT,
    "status" "ReportRunStatus" NOT NULL DEFAULT 'PENDING',
    "runOn" DATE NOT NULL,
    "inputSnapshot" JSONB NOT NULL,
    "rowCount" INTEGER,
    "rows" JSONB,
    "errorMessage" TEXT,
    "generatedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReportRun_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ReportDistributionList" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "listNumber" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "ReportDistributionList_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ReportDistributionListMember" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "listId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReportDistributionListMember_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ReportTemplate_organizationId_templateNumber_key" ON "ReportTemplate"("organizationId", "templateNumber");
CREATE INDEX "ReportTemplate_organizationId_datasetKey_idx" ON "ReportTemplate"("organizationId", "datasetKey");

CREATE UNIQUE INDEX "ReportSchedule_organizationId_scheduleNumber_key" ON "ReportSchedule"("organizationId", "scheduleNumber");
CREATE INDEX "ReportSchedule_organizationId_enabled_nextRunOn_idx" ON "ReportSchedule"("organizationId", "enabled", "nextRunOn");

CREATE UNIQUE INDEX "ReportScheduleRecipient_scheduleId_recipientId_key" ON "ReportScheduleRecipient"("scheduleId", "recipientId");
CREATE INDEX "ReportScheduleRecipient_organizationId_idx" ON "ReportScheduleRecipient"("organizationId");
CREATE INDEX "ReportScheduleRecipient_recipientId_idx" ON "ReportScheduleRecipient"("recipientId");

CREATE INDEX "ReportRun_organizationId_recipientId_generatedAt_idx" ON "ReportRun"("organizationId", "recipientId", "generatedAt");
CREATE INDEX "ReportRun_organizationId_templateId_idx" ON "ReportRun"("organizationId", "templateId");

CREATE UNIQUE INDEX "ReportRun_schedule_recipient_runOn_key"
  ON "ReportRun"("scheduleId", "recipientId", "runOn")
  WHERE "scheduleId" IS NOT NULL;

CREATE UNIQUE INDEX "ReportDistributionList_organizationId_listNumber_key" ON "ReportDistributionList"("organizationId", "listNumber");
CREATE INDEX "ReportDistributionList_organizationId_idx" ON "ReportDistributionList"("organizationId");

CREATE UNIQUE INDEX "ReportDistributionListMember_listId_userId_key" ON "ReportDistributionListMember"("listId", "userId");
CREATE INDEX "ReportDistributionListMember_organizationId_idx" ON "ReportDistributionListMember"("organizationId");

ALTER TABLE "ReportTemplate" ADD CONSTRAINT "ReportTemplate_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReportTemplate" ADD CONSTRAINT "ReportTemplate_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ReportSchedule" ADD CONSTRAINT "ReportSchedule_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReportSchedule" ADD CONSTRAINT "ReportSchedule_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ReportTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReportSchedule" ADD CONSTRAINT "ReportSchedule_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ReportScheduleRecipient" ADD CONSTRAINT "ReportScheduleRecipient_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReportScheduleRecipient" ADD CONSTRAINT "ReportScheduleRecipient_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "ReportSchedule"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReportScheduleRecipient" ADD CONSTRAINT "ReportScheduleRecipient_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ReportRun" ADD CONSTRAINT "ReportRun_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReportRun" ADD CONSTRAINT "ReportRun_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ReportTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReportRun" ADD CONSTRAINT "ReportRun_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "ReportSchedule"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReportRun" ADD CONSTRAINT "ReportRun_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReportRun" ADD CONSTRAINT "ReportRun_jobRunId_fkey" FOREIGN KEY ("jobRunId") REFERENCES "JobRun"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ReportDistributionList" ADD CONSTRAINT "ReportDistributionList_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReportDistributionList" ADD CONSTRAINT "ReportDistributionList_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ReportDistributionListMember" ADD CONSTRAINT "ReportDistributionListMember_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReportDistributionListMember" ADD CONSTRAINT "ReportDistributionListMember_listId_fkey" FOREIGN KEY ("listId") REFERENCES "ReportDistributionList"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReportDistributionListMember" ADD CONSTRAINT "ReportDistributionListMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ReportTemplate" ADD CONSTRAINT "ReportTemplate_name_not_blank" CHECK (btrim("name") <> '');
ALTER TABLE "ReportTemplate" ADD CONSTRAINT "ReportTemplate_definition_is_object" CHECK (jsonb_typeof("definition") = 'object');
ALTER TABLE "ReportTemplate" ADD CONSTRAINT "ReportTemplate_dataset_key_known"
  CHECK ("datasetKey" IN ('risks', 'exceptions', 'findings', 'vendors', 'controls'));

ALTER TABLE "ReportSchedule" ADD CONSTRAINT "ReportSchedule_title_not_blank" CHECK (btrim("title") <> '');
ALTER TABLE "ReportSchedule" ADD CONSTRAINT "ReportSchedule_next_run_not_before_first" CHECK ("nextRunOn" >= "firstRunOn");

ALTER TABLE "ReportDistributionList" ADD CONSTRAINT "ReportDistributionList_name_not_blank" CHECK (btrim("name") <> '');

ALTER TABLE "ReportRun" ADD CONSTRAINT "ReportRun_outcome_recorded"
  CHECK (
    ("status" = 'PENDING') = ("generatedAt" IS NULL AND "rowCount" IS NULL AND "rows" IS NULL)
    AND ("status" <> 'FAILED' OR length(btrim(coalesce("errorMessage", ''))) > 0)
    AND ("status" = 'SUCCEEDED' OR "rows" IS NULL)
    AND ("rowCount" IS NULL OR "rowCount" >= 0)
  );

CREATE OR REPLACE FUNCTION report_template_same_organization() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "User" u WHERE u."id" = NEW."createdById" AND u."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Report template creator belongs to the organization.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER report_template_same_organization
  BEFORE INSERT OR UPDATE ON "ReportTemplate"
  FOR EACH ROW EXECUTE FUNCTION report_template_same_organization();

CREATE OR REPLACE FUNCTION report_schedule_same_organization() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "ReportTemplate" t WHERE t."id" = NEW."templateId" AND t."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Report schedule template belongs to the organization.' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "User" u WHERE u."id" = NEW."createdById" AND u."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Report schedule creator belongs to the organization.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER report_schedule_same_organization
  BEFORE INSERT OR UPDATE ON "ReportSchedule"
  FOR EACH ROW EXECUTE FUNCTION report_schedule_same_organization();

CREATE OR REPLACE FUNCTION report_schedule_recipient_same_organization() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "ReportSchedule" s WHERE s."id" = NEW."scheduleId" AND s."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Schedule recipient belongs to the schedule organization.' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "User" u WHERE u."id" = NEW."recipientId" AND u."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Schedule recipient belongs to the organization.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER report_schedule_recipient_same_organization
  BEFORE INSERT OR UPDATE ON "ReportScheduleRecipient"
  FOR EACH ROW EXECUTE FUNCTION report_schedule_recipient_same_organization();

CREATE OR REPLACE FUNCTION report_run_integrity() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD."status" <> 'PENDING' THEN
    RAISE EXCEPTION 'A finished report run cannot change.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "ReportTemplate" t WHERE t."id" = NEW."templateId" AND t."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Report run template belongs to the organization.' USING ERRCODE = '23514';
  END IF;
  IF NEW."scheduleId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "ReportSchedule" s WHERE s."id" = NEW."scheduleId" AND s."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Report run schedule belongs to the organization.' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "User" u WHERE u."id" = NEW."recipientId" AND u."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Report run recipient belongs to the organization.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER report_run_integrity
  BEFORE INSERT OR UPDATE ON "ReportRun"
  FOR EACH ROW EXECUTE FUNCTION report_run_integrity();

CREATE OR REPLACE FUNCTION report_distribution_list_same_organization() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "User" u WHERE u."id" = NEW."createdById" AND u."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Distribution list creator belongs to the organization.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER report_distribution_list_same_organization
  BEFORE INSERT OR UPDATE ON "ReportDistributionList"
  FOR EACH ROW EXECUTE FUNCTION report_distribution_list_same_organization();

CREATE OR REPLACE FUNCTION report_distribution_list_member_same_organization() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "ReportDistributionList" l WHERE l."id" = NEW."listId" AND l."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Distribution list member belongs to the list organization.' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "User" u WHERE u."id" = NEW."userId" AND u."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Distribution list member belongs to the organization.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER report_distribution_list_member_same_organization
  BEFORE INSERT OR UPDATE ON "ReportDistributionListMember"
  FOR EACH ROW EXECUTE FUNCTION report_distribution_list_member_same_organization();

INSERT INTO "Job" ("key", "label", "description")
VALUES (
  'report_schedules',
  'Scheduled reports',
  'Generates saved report templates for in-app distribution list recipients under each recipient access rules. Never sends email unless outbound notification is approved (M10).'
)
ON CONFLICT ("key") DO NOTHING;