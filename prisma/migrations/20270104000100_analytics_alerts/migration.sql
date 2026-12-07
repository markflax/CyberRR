-- G33: AnalyticsAlert and sources, integrity triggers (ADR-055).

CREATE TABLE "AnalyticsAlert" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "alertNumber" TEXT NOT NULL,
    "signalKey" "AnalyticsAlertSignal" NOT NULL,
    "ruleSetVersion" TEXT NOT NULL,
    "methodology" TEXT NOT NULL DEFAULT 'rule-based',
    "fingerprint" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "severity" "FindingSeverity" NOT NULL,
    "status" "AnalyticsAlertStatus" NOT NULL DEFAULT 'ACTIVE',
    "citations" JSONB NOT NULL,
    "detectedAt" TIMESTAMPTZ(6) NOT NULL,
    "acknowledgedAt" TIMESTAMPTZ(6),
    "acknowledgedById" TEXT,
    "acknowledgmentNote" TEXT,
    "clearedAt" TIMESTAMPTZ(6),
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "AnalyticsAlert_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AnalyticsAlertSource" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "alertId" TEXT NOT NULL,
    "sourceKind" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "sourceLabel" TEXT NOT NULL,

    CONSTRAINT "AnalyticsAlertSource_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AnalyticsAlert_organizationId_alertNumber_key" ON "AnalyticsAlert"("organizationId", "alertNumber");
CREATE UNIQUE INDEX "AnalyticsAlert_organizationId_fingerprint_key" ON "AnalyticsAlert"("organizationId", "fingerprint");
CREATE INDEX "AnalyticsAlert_organizationId_status_signalKey_idx" ON "AnalyticsAlert"("organizationId", "status", "signalKey");

CREATE INDEX "AnalyticsAlertSource_organizationId_sourceKind_sourceId_idx" ON "AnalyticsAlertSource"("organizationId", "sourceKind", "sourceId");
CREATE INDEX "AnalyticsAlertSource_alertId_idx" ON "AnalyticsAlertSource"("alertId");

ALTER TABLE "AnalyticsAlert" ADD CONSTRAINT "AnalyticsAlert_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AnalyticsAlert" ADD CONSTRAINT "AnalyticsAlert_acknowledgedById_fkey" FOREIGN KEY ("acknowledgedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "AnalyticsAlertSource" ADD CONSTRAINT "AnalyticsAlertSource_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AnalyticsAlertSource" ADD CONSTRAINT "AnalyticsAlertSource_alertId_fkey" FOREIGN KEY ("alertId") REFERENCES "AnalyticsAlert"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AnalyticsAlert" ADD CONSTRAINT "AnalyticsAlert_alertNumber_format" CHECK ("alertNumber" ~ '^ALT-[0-9]{4}-[0-9]{4}$') NOT VALID;
ALTER TABLE "AnalyticsAlert" VALIDATE CONSTRAINT "AnalyticsAlert_alertNumber_format";

ALTER TABLE "AnalyticsAlert" ADD CONSTRAINT "AnalyticsAlert_title_not_blank" CHECK (length(trim("title")) > 0) NOT VALID;
ALTER TABLE "AnalyticsAlert" VALIDATE CONSTRAINT "AnalyticsAlert_title_not_blank";

ALTER TABLE "AnalyticsAlert" ADD CONSTRAINT "AnalyticsAlert_summary_not_blank" CHECK (length(trim("summary")) > 0) NOT VALID;
ALTER TABLE "AnalyticsAlert" VALIDATE CONSTRAINT "AnalyticsAlert_summary_not_blank";

ALTER TABLE "AnalyticsAlert" ADD CONSTRAINT "AnalyticsAlert_methodology_rule_based" CHECK ("methodology" = 'rule-based') NOT VALID;
ALTER TABLE "AnalyticsAlert" VALIDATE CONSTRAINT "AnalyticsAlert_methodology_rule_based";

ALTER TABLE "AnalyticsAlert" ADD CONSTRAINT "AnalyticsAlert_acknowledgment_recorded" CHECK (
  ("status" <> 'ACKNOWLEDGED' AND "acknowledgedAt" IS NULL AND "acknowledgedById" IS NULL)
  OR ("status" = 'ACKNOWLEDGED' AND "acknowledgedAt" IS NOT NULL AND "acknowledgedById" IS NOT NULL)
) NOT VALID;
ALTER TABLE "AnalyticsAlert" VALIDATE CONSTRAINT "AnalyticsAlert_acknowledgment_recorded";

ALTER TABLE "AnalyticsAlert" ADD CONSTRAINT "AnalyticsAlert_cleared_recorded" CHECK (
  ("status" <> 'CLEARED' AND "clearedAt" IS NULL)
  OR ("status" = 'CLEARED' AND "clearedAt" IS NOT NULL)
) NOT VALID;
ALTER TABLE "AnalyticsAlert" VALIDATE CONSTRAINT "AnalyticsAlert_cleared_recorded";

ALTER TABLE "AnalyticsAlertSource" ADD CONSTRAINT "AnalyticsAlertSource_label_not_blank" CHECK (length(trim("sourceLabel")) > 0) NOT VALID;
ALTER TABLE "AnalyticsAlertSource" VALIDATE CONSTRAINT "AnalyticsAlertSource_label_not_blank";

ALTER TABLE "AnalyticsAlertSource" ADD CONSTRAINT "AnalyticsAlertSource_kind_known" CHECK (
  "sourceKind" IN (
    'RISK',
    'EXCEPTION',
    'CONTROL',
    'VENDOR',
    'FINDING',
    'REMEDIATION',
    'MONITORING_SIGNAL',
    'OBLIGATION',
    'EVIDENCE',
    'ENGAGEMENT_ASSESSMENT'
  )
) NOT VALID;
ALTER TABLE "AnalyticsAlertSource" VALIDATE CONSTRAINT "AnalyticsAlertSource_kind_known";

CREATE OR REPLACE FUNCTION analytics_alert_integrity() RETURNS trigger AS $$
BEGIN
  IF NEW."acknowledgedById" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "User" u WHERE u."id" = NEW."acknowledgedById" AND u."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Acknowledger belongs to the organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER analytics_alert_integrity
  BEFORE INSERT OR UPDATE ON "AnalyticsAlert"
  FOR EACH ROW EXECUTE FUNCTION analytics_alert_integrity();

CREATE OR REPLACE FUNCTION analytics_alert_source_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (
       SELECT 1 FROM "AnalyticsAlert" a WHERE a."id" = NEW."alertId" AND a."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Alert belongs to the organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER analytics_alert_source_integrity
  BEFORE INSERT OR UPDATE ON "AnalyticsAlertSource"
  FOR EACH ROW EXECUTE FUNCTION analytics_alert_source_integrity();

INSERT INTO "Job" ("key", "label", "description", "enabled")
VALUES (
  'analytics_alerts',
  'Rule-based analytics alerts',
  'Re-evaluates the versioned G33 alert rule set over existing data when ANALYTICS_ALERTS_JOB_ENABLED is true. Records facts only; never decides.',
  false
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crip_app') THEN
    REVOKE DELETE ON "AnalyticsAlert" FROM crip_app;
    REVOKE DELETE ON "AnalyticsAlertSource" FROM crip_app;
  END IF;
END $$;