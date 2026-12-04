-- G18: assessment campaigns, schedules, overview support (ADR-038).

ALTER TABLE "EngagementAssessment"
  ADD COLUMN "reassessmentMonths" INTEGER,
  ADD COLUMN "campaignId" TEXT,
  ADD COLUMN "scheduleId" TEXT,
  ADD COLUMN "scheduleRunOn" DATE;

CREATE TABLE "AssessmentCampaign" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "campaignNumber" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "templatePublicationId" TEXT,
    "assessmentDueOn" DATE,
    "reassessmentMonths" INTEGER,
    "message" TEXT,
    "launchedById" TEXT,
    "launchedAt" TIMESTAMPTZ(6),
    "closedAt" TIMESTAMPTZ(6),
    "closedById" TEXT,
    "closeReason" TEXT,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "AssessmentCampaign_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AssessmentCampaignTarget" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "targetKind" "AssessmentCampaignTargetKind" NOT NULL,
    "targetId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AssessmentCampaignTarget_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AssessmentCampaignIssuance" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "targetKind" "AssessmentCampaignTargetKind" NOT NULL,
    "targetId" TEXT NOT NULL,
    "engagementAssessmentId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AssessmentCampaignIssuance_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AssessmentSchedule" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "scheduleNumber" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "frequency" "AssessmentScheduleFrequency" NOT NULL,
    "firstRunOn" DATE NOT NULL,
    "nextRunOn" DATE NOT NULL,
    "assessmentDueDays" INTEGER NOT NULL DEFAULT 30,
    "reassessmentMonths" INTEGER,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT NOT NULL,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "AssessmentSchedule_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AssessmentScheduleTarget" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "scheduleId" TEXT NOT NULL,
    "targetKind" "AssessmentCampaignTargetKind" NOT NULL,
    "targetId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AssessmentScheduleTarget_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AssessmentScheduleIssuance" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "scheduleId" TEXT NOT NULL,
    "runOn" DATE NOT NULL,
    "targetKind" "AssessmentCampaignTargetKind" NOT NULL,
    "targetId" TEXT NOT NULL,
    "engagementAssessmentId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AssessmentScheduleIssuance_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AssessmentCampaign_organizationId_campaignNumber_key" ON "AssessmentCampaign"("organizationId", "campaignNumber");
CREATE INDEX "AssessmentCampaign_organizationId_launchedAt_idx" ON "AssessmentCampaign"("organizationId", "launchedAt");
CREATE UNIQUE INDEX "AssessmentCampaignTarget_campaignId_targetKind_targetId_key" ON "AssessmentCampaignTarget"("campaignId", "targetKind", "targetId");
CREATE INDEX "AssessmentCampaignTarget_organizationId_idx" ON "AssessmentCampaignTarget"("organizationId");
CREATE UNIQUE INDEX "AssessmentCampaignIssuance_engagementAssessmentId_key" ON "AssessmentCampaignIssuance"("engagementAssessmentId");
CREATE UNIQUE INDEX "AssessmentCampaignIssuance_campaignId_targetKind_targetId_key" ON "AssessmentCampaignIssuance"("campaignId", "targetKind", "targetId");
CREATE INDEX "AssessmentCampaignIssuance_organizationId_idx" ON "AssessmentCampaignIssuance"("organizationId");
CREATE UNIQUE INDEX "AssessmentSchedule_organizationId_scheduleNumber_key" ON "AssessmentSchedule"("organizationId", "scheduleNumber");
CREATE INDEX "AssessmentSchedule_organizationId_enabled_nextRunOn_idx" ON "AssessmentSchedule"("organizationId", "enabled", "nextRunOn");
CREATE UNIQUE INDEX "AssessmentScheduleTarget_scheduleId_targetKind_targetId_key" ON "AssessmentScheduleTarget"("scheduleId", "targetKind", "targetId");
CREATE INDEX "AssessmentScheduleTarget_organizationId_idx" ON "AssessmentScheduleTarget"("organizationId");
CREATE UNIQUE INDEX "AssessmentScheduleIssuance_engagementAssessmentId_key" ON "AssessmentScheduleIssuance"("engagementAssessmentId");
CREATE UNIQUE INDEX "AssessmentScheduleIssuance_scheduleId_runOn_targetKind_targetId_key" ON "AssessmentScheduleIssuance"("scheduleId", "runOn", "targetKind", "targetId");
CREATE INDEX "AssessmentScheduleIssuance_organizationId_idx" ON "AssessmentScheduleIssuance"("organizationId");
CREATE INDEX "EngagementAssessment_campaignId_idx" ON "EngagementAssessment"("campaignId");
CREATE INDEX "EngagementAssessment_scheduleId_idx" ON "EngagementAssessment"("scheduleId");
CREATE INDEX "EngagementAssessment_organizationId_nextReassessmentOn_idx" ON "EngagementAssessment"("organizationId", "nextReassessmentOn");

ALTER TABLE "EngagementAssessment" ADD CONSTRAINT "EngagementAssessment_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "AssessmentCampaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EngagementAssessment" ADD CONSTRAINT "EngagementAssessment_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "AssessmentSchedule"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AssessmentCampaign" ADD CONSTRAINT "AssessmentCampaign_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AssessmentCampaign" ADD CONSTRAINT "AssessmentCampaign_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "AssessmentTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AssessmentCampaign" ADD CONSTRAINT "AssessmentCampaign_templatePublicationId_fkey" FOREIGN KEY ("templatePublicationId") REFERENCES "TemplatePublication"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AssessmentCampaign" ADD CONSTRAINT "AssessmentCampaign_launchedById_fkey" FOREIGN KEY ("launchedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AssessmentCampaign" ADD CONSTRAINT "AssessmentCampaign_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AssessmentCampaignTarget" ADD CONSTRAINT "AssessmentCampaignTarget_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AssessmentCampaignTarget" ADD CONSTRAINT "AssessmentCampaignTarget_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "AssessmentCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AssessmentCampaignIssuance" ADD CONSTRAINT "AssessmentCampaignIssuance_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AssessmentCampaignIssuance" ADD CONSTRAINT "AssessmentCampaignIssuance_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "AssessmentCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AssessmentCampaignIssuance" ADD CONSTRAINT "AssessmentCampaignIssuance_engagementAssessmentId_fkey" FOREIGN KEY ("engagementAssessmentId") REFERENCES "EngagementAssessment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AssessmentSchedule" ADD CONSTRAINT "AssessmentSchedule_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AssessmentSchedule" ADD CONSTRAINT "AssessmentSchedule_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "AssessmentTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AssessmentSchedule" ADD CONSTRAINT "AssessmentSchedule_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AssessmentScheduleTarget" ADD CONSTRAINT "AssessmentScheduleTarget_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AssessmentScheduleTarget" ADD CONSTRAINT "AssessmentScheduleTarget_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "AssessmentSchedule"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AssessmentScheduleIssuance" ADD CONSTRAINT "AssessmentScheduleIssuance_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AssessmentScheduleIssuance" ADD CONSTRAINT "AssessmentScheduleIssuance_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "AssessmentSchedule"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AssessmentScheduleIssuance" ADD CONSTRAINT "AssessmentScheduleIssuance_engagementAssessmentId_fkey" FOREIGN KEY ("engagementAssessmentId") REFERENCES "EngagementAssessment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "AssessmentCampaign" ADD CONSTRAINT "AssessmentCampaign_reassessmentMonths_range" CHECK ("reassessmentMonths" IS NULL OR ("reassessmentMonths" >= 1 AND "reassessmentMonths" <= 120));
ALTER TABLE "AssessmentCampaign" ADD CONSTRAINT "AssessmentCampaign_title_not_blank" CHECK (length(trim("title")) >= 3);
ALTER TABLE "AssessmentSchedule" ADD CONSTRAINT "AssessmentSchedule_assessmentDueDays_range" CHECK ("assessmentDueDays" >= 1 AND "assessmentDueDays" <= 730);
ALTER TABLE "AssessmentSchedule" ADD CONSTRAINT "AssessmentSchedule_reassessmentMonths_range" CHECK ("reassessmentMonths" IS NULL OR ("reassessmentMonths" >= 1 AND "reassessmentMonths" <= 120));
ALTER TABLE "AssessmentSchedule" ADD CONSTRAINT "AssessmentSchedule_title_not_blank" CHECK (length(trim("title")) >= 3);
ALTER TABLE "EngagementAssessment" ADD CONSTRAINT "EngagementAssessment_reassessmentMonths_range" CHECK ("reassessmentMonths" IS NULL OR ("reassessmentMonths" >= 1 AND "reassessmentMonths" <= 120));

CREATE OR REPLACE FUNCTION assessment_campaign_integrity() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM "AssessmentTemplate" WHERE "id" = NEW."templateId" AND "organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'A campaign uses a template of its organization.';
    END IF;
    IF NEW."launchedAt" IS NOT NULL OR NEW."launchedById" IS NOT NULL OR NEW."templatePublicationId" IS NOT NULL THEN
      RAISE EXCEPTION 'A campaign is created as a draft before launch.';
    END IF;
    IF NEW."closedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'A campaign is created open or as a draft, not closed.';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."closedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'A closed campaign cannot change.';
  END IF;
  IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."campaignNumber" IS DISTINCT FROM OLD."campaignNumber"
     OR NEW."templateId" IS DISTINCT FROM OLD."templateId" THEN
    RAISE EXCEPTION 'A campaign keeps its organization, number and template.';
  END IF;
  IF OLD."launchedAt" IS NULL AND NEW."launchedAt" IS NOT NULL THEN
    IF NEW."launchedById" IS NULL OR NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."launchedById" AND "organizationId" = NEW."organizationId")
       OR NEW."templatePublicationId" IS NULL
       OR NOT EXISTS (
            SELECT 1 FROM "TemplatePublication" p
             WHERE p."id" = NEW."templatePublicationId"
               AND p."templateId" = NEW."templateId"
               AND p."organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'A campaign is launched with a published template version by a person of its organization.';
    END IF;
  ELSIF OLD."launchedAt" IS NOT NULL AND (
       NEW."launchedAt" IS DISTINCT FROM OLD."launchedAt"
       OR NEW."launchedById" IS DISTINCT FROM OLD."launchedById"
       OR NEW."templatePublicationId" IS DISTINCT FROM OLD."templatePublicationId"
       OR NEW."assessmentDueOn" IS DISTINCT FROM OLD."assessmentDueOn"
       OR NEW."reassessmentMonths" IS DISTINCT FROM OLD."reassessmentMonths"
       OR NEW."message" IS DISTINCT FROM OLD."message") THEN
    RAISE EXCEPTION 'A launched campaign cannot be edited, only closed.';
  END IF;
  IF NEW."closedById" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "User" WHERE "id" = NEW."closedById" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A campaign is closed by a person of its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER assessment_campaign_integrity
  BEFORE INSERT OR UPDATE ON "AssessmentCampaign"
  FOR EACH ROW EXECUTE FUNCTION assessment_campaign_integrity();

CREATE OR REPLACE FUNCTION assessment_campaign_target_integrity() RETURNS trigger AS $$
DECLARE c "AssessmentCampaign"%ROWTYPE;
BEGIN
  SELECT * INTO c FROM "AssessmentCampaign" WHERE "id" = NEW."campaignId";
  IF NOT FOUND OR c."organizationId" IS DISTINCT FROM NEW."organizationId" THEN
    RAISE EXCEPTION 'A campaign target belongs to a campaign of its organization.';
  END IF;
  IF c."launchedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'Targets cannot change after a campaign is launched.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER assessment_campaign_target_integrity
  BEFORE INSERT OR UPDATE ON "AssessmentCampaignTarget"
  FOR EACH ROW EXECUTE FUNCTION assessment_campaign_target_integrity();

CREATE OR REPLACE FUNCTION assessment_campaign_issuance_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (
       SELECT 1 FROM "AssessmentCampaign" c
        WHERE c."id" = NEW."campaignId"
          AND c."organizationId" = NEW."organizationId"
          AND c."launchedAt" IS NOT NULL) THEN
    RAISE EXCEPTION 'An issuance belongs to a launched campaign of its organization.';
  END IF;
  IF NOT EXISTS (
       SELECT 1 FROM "EngagementAssessment" e
        WHERE e."id" = NEW."engagementAssessmentId"
          AND e."organizationId" = NEW."organizationId"
          AND e."campaignId" = NEW."campaignId") THEN
    RAISE EXCEPTION 'An issuance links the campaign assessment of its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER assessment_campaign_issuance_integrity
  BEFORE INSERT ON "AssessmentCampaignIssuance"
  FOR EACH ROW EXECUTE FUNCTION assessment_campaign_issuance_integrity();

CREATE OR REPLACE FUNCTION assessment_schedule_integrity() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId")
       OR NOT EXISTS (SELECT 1 FROM "AssessmentTemplate" WHERE "id" = NEW."templateId" AND "organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'A schedule is created for a template of its organization by a person of that organization.';
    END IF;
    IF NEW."nextRunOn" < NEW."firstRunOn" THEN
      RAISE EXCEPTION 'The next run is on or after the first run.';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."scheduleNumber" IS DISTINCT FROM OLD."scheduleNumber"
     OR NEW."templateId" IS DISTINCT FROM OLD."templateId"
     OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
     OR NEW."firstRunOn" IS DISTINCT FROM OLD."firstRunOn"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'A schedule keeps its organization, number, template, creator and first run.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER assessment_schedule_integrity
  BEFORE INSERT OR UPDATE ON "AssessmentSchedule"
  FOR EACH ROW EXECUTE FUNCTION assessment_schedule_integrity();

CREATE OR REPLACE FUNCTION assessment_schedule_target_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (
       SELECT 1 FROM "AssessmentSchedule" s
        WHERE s."id" = NEW."scheduleId"
          AND s."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A schedule target belongs to a schedule of its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER assessment_schedule_target_integrity
  BEFORE INSERT OR UPDATE ON "AssessmentScheduleTarget"
  FOR EACH ROW EXECUTE FUNCTION assessment_schedule_target_integrity();

CREATE OR REPLACE FUNCTION assessment_schedule_issuance_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (
       SELECT 1 FROM "AssessmentSchedule" s
        WHERE s."id" = NEW."scheduleId"
          AND s."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A schedule issuance belongs to a schedule of its organization.';
  END IF;
  IF NOT EXISTS (
       SELECT 1 FROM "EngagementAssessment" e
        WHERE e."id" = NEW."engagementAssessmentId"
          AND e."organizationId" = NEW."organizationId"
          AND e."scheduleId" = NEW."scheduleId"
          AND e."scheduleRunOn" = NEW."runOn") THEN
    RAISE EXCEPTION 'A schedule issuance links the run assessment of its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER assessment_schedule_issuance_integrity
  BEFORE INSERT ON "AssessmentScheduleIssuance"
  FOR EACH ROW EXECUTE FUNCTION assessment_schedule_issuance_integrity();

INSERT INTO "Job" ("key", "label", "description", "enabled")
VALUES (
  'assessment_schedules',
  'Assessment schedules',
  'Materializes recurring assessment schedules and marks reassessment due dates. Run by the external scheduler alongside reminders.',
  true
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crip_app') THEN
    REVOKE DELETE, TRUNCATE ON "AssessmentCampaign" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "AssessmentCampaignTarget" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "AssessmentCampaignIssuance" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "AssessmentSchedule" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "AssessmentScheduleTarget" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "AssessmentScheduleIssuance" FROM crip_app;
  END IF;
END
$$;