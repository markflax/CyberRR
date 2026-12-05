-- G27: ReportSnapshot multi-domain reporting snapshots (ADR-049).

CREATE TABLE "ReportSnapshot" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "capturedAt" TIMESTAMPTZ(6) NOT NULL,
    "capturedById" TEXT,
    "captureKind" "ReportSnapshotCaptureKind" NOT NULL,
    "period" "ReportSnapshotPeriod" NOT NULL,
    "periodEnd" DATE NOT NULL,
    "metricsVersion" TEXT NOT NULL,
    "riskCount" INTEGER NOT NULL,
    "exceptionCount" INTEGER NOT NULL,

    CONSTRAINT "ReportSnapshot_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ReportSnapshotSection" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "snapshotId" TEXT NOT NULL,
    "domainKey" TEXT NOT NULL,
    "metricsVersion" TEXT NOT NULL,
    "definitions" JSONB NOT NULL,
    "metrics" JSONB NOT NULL,
    "unavailable" JSONB NOT NULL,

    CONSTRAINT "ReportSnapshotSection_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ReportSnapshotRiskRow" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "snapshotId" TEXT NOT NULL,
    "riskNumber" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "classification" "Classification" NOT NULL,
    "categoryName" TEXT NOT NULL,
    "lifecycleStatus" "LifecycleStatus" NOT NULL,
    "residualScore" INTEGER,
    "residualRating" "RiskRating",
    "appetiteStatus" "AppetiteStatus" NOT NULL,
    "treatmentStrategy" "TreatmentStrategy",

    CONSTRAINT "ReportSnapshotRiskRow_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ReportSnapshotExceptionRow" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "snapshotId" TEXT NOT NULL,
    "exceptionNumber" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "classification" "Classification" NOT NULL,
    "effectiveStatusAtCapture" "ExceptionStatus" NOT NULL,
    "authorizedAtCapture" BOOLEAN NOT NULL,

    CONSTRAINT "ReportSnapshotExceptionRow_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ReportSnapshot_organizationId_capturedAt_idx" ON "ReportSnapshot"("organizationId", "capturedAt");
CREATE UNIQUE INDEX "ReportSnapshot_organizationId_label_key" ON "ReportSnapshot"("organizationId", "label");
CREATE INDEX "ReportSnapshot_organizationId_period_periodEnd_idx" ON "ReportSnapshot"("organizationId", "period", "periodEnd");
CREATE UNIQUE INDEX "ReportSnapshot_organizationId_period_periodEnd_scheduled_key"
  ON "ReportSnapshot"("organizationId", "period", "periodEnd")
  WHERE "captureKind" = 'SCHEDULED';

CREATE UNIQUE INDEX "ReportSnapshotSection_snapshotId_domainKey_key" ON "ReportSnapshotSection"("snapshotId", "domainKey");
CREATE INDEX "ReportSnapshotSection_organizationId_idx" ON "ReportSnapshotSection"("organizationId");

CREATE UNIQUE INDEX "ReportSnapshotRiskRow_snapshotId_riskNumber_key" ON "ReportSnapshotRiskRow"("snapshotId", "riskNumber");
CREATE INDEX "ReportSnapshotRiskRow_organizationId_idx" ON "ReportSnapshotRiskRow"("organizationId");
CREATE INDEX "ReportSnapshotRiskRow_snapshotId_classification_idx" ON "ReportSnapshotRiskRow"("snapshotId", "classification");

CREATE UNIQUE INDEX "ReportSnapshotExceptionRow_snapshotId_exceptionNumber_key" ON "ReportSnapshotExceptionRow"("snapshotId", "exceptionNumber");
CREATE INDEX "ReportSnapshotExceptionRow_organizationId_idx" ON "ReportSnapshotExceptionRow"("organizationId");
CREATE INDEX "ReportSnapshotExceptionRow_snapshotId_classification_idx" ON "ReportSnapshotExceptionRow"("snapshotId", "classification");

ALTER TABLE "ReportSnapshot" ADD CONSTRAINT "ReportSnapshot_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReportSnapshot" ADD CONSTRAINT "ReportSnapshot_capturedById_fkey" FOREIGN KEY ("capturedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReportSnapshotSection" ADD CONSTRAINT "ReportSnapshotSection_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReportSnapshotSection" ADD CONSTRAINT "ReportSnapshotSection_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "ReportSnapshot"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReportSnapshotRiskRow" ADD CONSTRAINT "ReportSnapshotRiskRow_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReportSnapshotRiskRow" ADD CONSTRAINT "ReportSnapshotRiskRow_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "ReportSnapshot"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReportSnapshotExceptionRow" ADD CONSTRAINT "ReportSnapshotExceptionRow_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReportSnapshotExceptionRow" ADD CONSTRAINT "ReportSnapshotExceptionRow_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "ReportSnapshot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ReportSnapshot" ADD CONSTRAINT "ReportSnapshot_label_not_blank" CHECK (length(btrim("label")) > 0);
ALTER TABLE "ReportSnapshot" ADD CONSTRAINT "ReportSnapshot_risk_count_non_negative" CHECK ("riskCount" >= 0);
ALTER TABLE "ReportSnapshot" ADD CONSTRAINT "ReportSnapshot_exception_count_non_negative" CHECK ("exceptionCount" >= 0);
ALTER TABLE "ReportSnapshotSection" ADD CONSTRAINT "ReportSnapshotSection_domain_key_known"
  CHECK ("domainKey" IN ('risk', 'exception', 'engagement'));

INSERT INTO "Job" ("key", "label", "description", "enabled")
VALUES (
  'report_snapshots',
  'Reporting snapshots',
  'Captures scheduled monthly and quarterly multi-domain reporting snapshots when REPORT_SNAPSHOT_SCHEDULE_ENABLED is true. Records facts only; never decides.',
  true
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crip_app') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON "ReportSnapshot" FROM crip_app;
    REVOKE UPDATE, DELETE, TRUNCATE ON "ReportSnapshotSection" FROM crip_app;
    REVOKE UPDATE, DELETE, TRUNCATE ON "ReportSnapshotRiskRow" FROM crip_app;
    REVOKE UPDATE, DELETE, TRUNCATE ON "ReportSnapshotExceptionRow" FROM crip_app;
  END IF;
END
$$;