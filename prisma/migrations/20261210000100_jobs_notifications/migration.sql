-- G6: the scheduler's job runs and in-app notifications (ADR-027). Jobs record facts and create
-- reminders; they never decide.

-- CreateEnum
CREATE TYPE "JobRunStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'FAILED');

-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('EMAIL', 'TEAMS');

-- CreateEnum
CREATE TYPE "NotificationDeliveryStatus" AS ENUM ('SENT', 'FAILED');

-- CreateTable
CREATE TABLE "Job" (
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Job_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "JobRun" (
    "id" TEXT NOT NULL,
    "jobKey" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "status" "JobRunStatus" NOT NULL DEFAULT 'RUNNING',
    "startedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(6),
    "asOf" TIMESTAMPTZ(6) NOT NULL,
    "summary" JSONB,
    "errorMessage" TEXT,
    "correlationId" TEXT NOT NULL,

    CONSTRAINT "JobRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "recipientId" TEXT NOT NULL,
    "ruleKey" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "href" TEXT NOT NULL,
    "subjectType" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "dueOn" DATE,
    "jobRunId" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMPTZ(6),

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationDelivery" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "notificationId" TEXT NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "status" "NotificationDeliveryStatus" NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 1,
    "lastAttemptAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "errorMessage" TEXT,

    CONSTRAINT "NotificationDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserNotificationPreference" (
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "ruleKey" TEXT NOT NULL,
    "inApp" BOOLEAN NOT NULL DEFAULT true,
    "email" BOOLEAN NOT NULL DEFAULT false,
    "teams" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "UserNotificationPreference_pkey" PRIMARY KEY ("userId","ruleKey")
);

-- CreateIndex
CREATE INDEX "JobRun_organizationId_jobKey_startedAt_idx" ON "JobRun"("organizationId", "jobKey", "startedAt");

-- CreateIndex
CREATE INDEX "Notification_organizationId_recipientId_readAt_idx" ON "Notification"("organizationId", "recipientId", "readAt");

-- CreateIndex
CREATE UNIQUE INDEX "Notification_recipientId_dedupeKey_key" ON "Notification"("recipientId", "dedupeKey");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationDelivery_notificationId_channel_key" ON "NotificationDelivery"("notificationId", "channel");

-- AddForeignKey
ALTER TABLE "JobRun" ADD CONSTRAINT "JobRun_jobKey_fkey" FOREIGN KEY ("jobKey") REFERENCES "Job"("key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobRun" ADD CONSTRAINT "JobRun_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_jobRunId_fkey" FOREIGN KEY ("jobRunId") REFERENCES "JobRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationDelivery" ADD CONSTRAINT "NotificationDelivery_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationDelivery" ADD CONSTRAINT "NotificationDelivery_notificationId_fkey" FOREIGN KEY ("notificationId") REFERENCES "Notification"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserNotificationPreference" ADD CONSTRAINT "UserNotificationPreference_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserNotificationPreference" ADD CONSTRAINT "UserNotificationPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The one job G6 ships. Platform-wide; each run records one row per organization.
INSERT INTO "Job" ("key", "label", "description")
VALUES ('reminders', 'Reminders and due dates',
        'Creates in-app reminders for approvals, exception expiry and review, evidence expiry, policy review and policy acknowledgement. Never changes a record or decides anything.');

-- A finished run says when it finished; a failed run says why; a run is about a known kind of work.
ALTER TABLE "JobRun" ADD CONSTRAINT "JobRun_outcome_recorded"
  CHECK (
    ("status" = 'RUNNING') = ("finishedAt" IS NULL)
    AND ("status" <> 'FAILED' OR length(btrim(coalesce("errorMessage", ''))) > 0)
    AND ("finishedAt" IS NULL OR "finishedAt" >= "startedAt")
  );

-- A run only moves from RUNNING to an outcome, once. What it was about never changes.
CREATE OR REPLACE FUNCTION job_run_integrity() RETURNS trigger AS $$
BEGIN
  IF OLD."status" <> 'RUNNING' THEN
    RAISE EXCEPTION 'A finished job run cannot change.';
  END IF;
  IF NEW."jobKey" IS DISTINCT FROM OLD."jobKey"
     OR NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."startedAt" IS DISTINCT FROM OLD."startedAt"
     OR NEW."asOf" IS DISTINCT FROM OLD."asOf"
     OR NEW."correlationId" IS DISTINCT FROM OLD."correlationId" THEN
    RAISE EXCEPTION 'A job run records its outcome only.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER job_run_integrity
  BEFORE UPDATE ON "JobRun"
  FOR EACH ROW EXECUTE FUNCTION job_run_integrity();

-- A notification points inside the application and names its rule and subject.
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_content_valid"
  CHECK (
    "ruleKey" ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$'
    AND length("dedupeKey") BETWEEN 3 AND 400
    AND length(btrim("title")) BETWEEN 1 AND 200
    AND length("body") <= 1000
    AND "href" ~ '^/[A-Za-z0-9]'
    AND length("href") <= 500
    AND length(btrim("subjectType")) > 0
    AND length(btrim("subjectId")) > 0
  );

-- A notification is for a person of its organization, from a run of that organization. Only its
-- read time can be set, once.
CREATE OR REPLACE FUNCTION notification_integrity() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."recipientId" AND "organizationId" = NEW."organizationId")
       OR (NEW."jobRunId" IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM "JobRun" WHERE "id" = NEW."jobRunId" AND "organizationId" = NEW."organizationId")) THEN
      RAISE EXCEPTION 'A notification is for a person of its organization.';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."recipientId" IS DISTINCT FROM OLD."recipientId"
     OR NEW."ruleKey" IS DISTINCT FROM OLD."ruleKey"
     OR NEW."dedupeKey" IS DISTINCT FROM OLD."dedupeKey"
     OR NEW."title" IS DISTINCT FROM OLD."title"
     OR NEW."body" IS DISTINCT FROM OLD."body"
     OR NEW."href" IS DISTINCT FROM OLD."href"
     OR NEW."subjectType" IS DISTINCT FROM OLD."subjectType"
     OR NEW."subjectId" IS DISTINCT FROM OLD."subjectId"
     OR NEW."dueOn" IS DISTINCT FROM OLD."dueOn"
     OR NEW."jobRunId" IS DISTINCT FROM OLD."jobRunId"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'A notification can only be marked read.';
  END IF;
  IF OLD."readAt" IS NOT NULL AND NEW."readAt" IS DISTINCT FROM OLD."readAt" THEN
    RAISE EXCEPTION 'A notification is marked read once.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER notification_integrity
  BEFORE INSERT OR UPDATE ON "Notification"
  FOR EACH ROW EXECUTE FUNCTION notification_integrity();

ALTER TABLE "NotificationDelivery" ADD CONSTRAINT "NotificationDelivery_outcome_recorded"
  CHECK (
    "attempts" >= 1
    AND ("status" <> 'FAILED' OR length(btrim(coalesce("errorMessage", ''))) > 0)
    AND ("errorMessage" IS NULL OR length("errorMessage") <= 500)
  );

CREATE OR REPLACE FUNCTION notification_delivery_same_organization() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Notification" WHERE "id" = NEW."notificationId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A delivery is for a notification of its organization.';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW."notificationId" IS DISTINCT FROM OLD."notificationId" OR NEW."channel" IS DISTINCT FROM OLD."channel") THEN
    RAISE EXCEPTION 'A delivery stays with its notification and channel.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER notification_delivery_same_organization
  BEFORE INSERT OR UPDATE ON "NotificationDelivery"
  FOR EACH ROW EXECUTE FUNCTION notification_delivery_same_organization();

ALTER TABLE "UserNotificationPreference" ADD CONSTRAINT "UserNotificationPreference_rule_format"
  CHECK ("ruleKey" ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$');

CREATE OR REPLACE FUNCTION user_notification_preference_same_organization() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."userId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A preference belongs to a person of its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER user_notification_preference_same_organization
  BEFORE INSERT OR UPDATE ON "UserNotificationPreference"
  FOR EACH ROW EXECUTE FUNCTION user_notification_preference_same_organization();

-- Job runs, notifications and delivery attempts are history: the runtime role never deletes them.
-- No trigger is used, so the migration role can still remove demo data.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crip_app') THEN
    REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON "Job" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "JobRun" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "Notification" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "NotificationDelivery" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "UserNotificationPreference" FROM crip_app;
  END IF;
END
$$;
