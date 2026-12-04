-- G20: integration framework (ADR-041).

CREATE TABLE "IntegrationConnection" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "connectorKey" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "secretRef" TEXT,
    "config" JSONB,
    "healthStatus" "IntegrationHealthStatus" NOT NULL DEFAULT 'UNKNOWN',
    "healthMessage" TEXT,
    "lastSyncAt" TIMESTAMPTZ(6),
    "lastSuccessAt" TIMESTAMPTZ(6),
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "IntegrationConnection_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "IntegrationSyncRun" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "jobRunId" TEXT,
    "status" "IntegrationSyncStatus" NOT NULL DEFAULT 'RUNNING',
    "startedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(6),
    "idempotencyKey" TEXT NOT NULL,
    "summary" JSONB,
    "errorMessage" TEXT,
    "correlationId" TEXT NOT NULL,
    CONSTRAINT "IntegrationSyncRun_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ExternalRecordRef" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "connectorKey" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "recordType" TEXT NOT NULL,
    "internalRecordId" TEXT NOT NULL,
    "contentHash" TEXT,
    "sourceObservedAt" TIMESTAMPTZ(6) NOT NULL,
    "firstSeenAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ExternalRecordRef_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ThreatIndicatorRef" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "cveId" TEXT NOT NULL,
    "kevListed" BOOLEAN NOT NULL DEFAULT true,
    "vendorProject" TEXT,
    "product" TEXT,
    "vulnerabilityName" TEXT,
    "dateAdded" DATE,
    "shortDescription" TEXT,
    "requiredAction" TEXT,
    "dueDate" DATE,
    "knownRansomwareCampaignUse" TEXT,
    "notes" TEXT,
    "sourceConnectorKey" TEXT NOT NULL,
    "sourceObservedAt" TIMESTAMPTZ(6) NOT NULL,
    "verificationStatus" "ThreatVerificationStatus" NOT NULL DEFAULT 'VERIFIED',
    "contentHash" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "ThreatIndicatorRef_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "IntegrationWebhookNonce" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "connectorKey" TEXT NOT NULL,
    "nonce" TEXT NOT NULL,
    "receivedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "IntegrationWebhookNonce_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "IntegrationConnection" ADD CONSTRAINT "IntegrationConnection_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "IntegrationSyncRun" ADD CONSTRAINT "IntegrationSyncRun_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "IntegrationSyncRun" ADD CONSTRAINT "IntegrationSyncRun_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "IntegrationConnection"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "IntegrationSyncRun" ADD CONSTRAINT "IntegrationSyncRun_jobRunId_fkey" FOREIGN KEY ("jobRunId") REFERENCES "JobRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ExternalRecordRef" ADD CONSTRAINT "ExternalRecordRef_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ThreatIndicatorRef" ADD CONSTRAINT "ThreatIndicatorRef_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "IntegrationWebhookNonce" ADD CONSTRAINT "IntegrationWebhookNonce_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE UNIQUE INDEX "IntegrationConnection_organizationId_connectorKey_key" ON "IntegrationConnection"("organizationId", "connectorKey");
CREATE INDEX "IntegrationConnection_organizationId_healthStatus_idx" ON "IntegrationConnection"("organizationId", "healthStatus");
CREATE UNIQUE INDEX "IntegrationSyncRun_org_conn_idempotency_key" ON "IntegrationSyncRun"("organizationId", "connectionId", "idempotencyKey");
CREATE INDEX "IntegrationSyncRun_organizationId_connectionId_startedAt_idx" ON "IntegrationSyncRun"("organizationId", "connectionId", "startedAt");
CREATE UNIQUE INDEX "ExternalRecordRef_organizationId_connectorKey_externalId_key" ON "ExternalRecordRef"("organizationId", "connectorKey", "externalId");
CREATE INDEX "ExternalRecordRef_organizationId_internalRecordId_idx" ON "ExternalRecordRef"("organizationId", "internalRecordId");
CREATE UNIQUE INDEX "ThreatIndicatorRef_organizationId_cveId_sourceConnectorKey_key" ON "ThreatIndicatorRef"("organizationId", "cveId", "sourceConnectorKey");
CREATE INDEX "ThreatIndicatorRef_organizationId_kevListed_idx" ON "ThreatIndicatorRef"("organizationId", "kevListed");
CREATE UNIQUE INDEX "IntegrationWebhookNonce_organizationId_connectorKey_nonce_key" ON "IntegrationWebhookNonce"("organizationId", "connectorKey", "nonce");

ALTER TABLE "IntegrationConnection" ADD CONSTRAINT "IntegrationConnection_connector_key_valid"
  CHECK ("connectorKey" ~ '^[a-z][a-z0-9_]*$' AND length("connectorKey") BETWEEN 2 AND 80);

ALTER TABLE "IntegrationConnection" ADD CONSTRAINT "IntegrationConnection_secret_ref_valid"
  CHECK ("secretRef" IS NULL OR ("secretRef" ~ '^[A-Z][A-Z0-9_]*$' AND length("secretRef") BETWEEN 3 AND 120));

ALTER TABLE "IntegrationSyncRun" ADD CONSTRAINT "IntegrationSyncRun_outcome_recorded"
  CHECK (
    ("status" = 'RUNNING') = ("finishedAt" IS NULL)
    AND ("status" <> 'FAILED' OR length(btrim(coalesce("errorMessage", ''))) > 0)
    AND ("finishedAt" IS NULL OR "finishedAt" >= "startedAt")
    AND length(btrim("idempotencyKey")) BETWEEN 3 AND 200
  );

ALTER TABLE "ExternalRecordRef" ADD CONSTRAINT "ExternalRecordRef_external_id_valid"
  CHECK (length(btrim("externalId")) BETWEEN 1 AND 200 AND length(btrim("recordType")) BETWEEN 1 AND 80);

ALTER TABLE "ThreatIndicatorRef" ADD CONSTRAINT "ThreatIndicatorRef_cve_valid"
  CHECK ("cveId" ~ '^CVE-[0-9]{4}-[0-9]{4,}$');

CREATE OR REPLACE FUNCTION integration_sync_run_integrity() RETURNS trigger AS $$
BEGIN
  IF OLD."status" <> 'RUNNING' THEN
    RAISE EXCEPTION 'A finished integration sync run cannot change.';
  END IF;
  IF NEW."connectionId" IS DISTINCT FROM OLD."connectionId"
     OR NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."startedAt" IS DISTINCT FROM OLD."startedAt"
     OR NEW."idempotencyKey" IS DISTINCT FROM OLD."idempotencyKey"
     OR NEW."correlationId" IS DISTINCT FROM OLD."correlationId"
     OR NEW."jobRunId" IS DISTINCT FROM OLD."jobRunId" THEN
    RAISE EXCEPTION 'An integration sync run records its outcome only.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER integration_sync_run_integrity
  BEFORE UPDATE ON "IntegrationSyncRun"
  FOR EACH ROW EXECUTE FUNCTION integration_sync_run_integrity();

CREATE OR REPLACE FUNCTION integration_connection_row_version() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    NEW."rowVersion" := OLD."rowVersion" + 1;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER integration_connection_row_version
  BEFORE UPDATE ON "IntegrationConnection"
  FOR EACH ROW EXECUTE FUNCTION integration_connection_row_version();

INSERT INTO "Job" ("key", "label", "description", "enabled")
VALUES (
  'integration_sync',
  'Integration synchronization',
  'Pulls enabled inbound connectors (for example CISA Known Exploited Vulnerabilities) under the integration service identity. Read-only: imports threat indicators with source attribution only. Off at the connector level until explicitly enabled.',
  true
);

REVOKE DELETE ON "IntegrationSyncRun" FROM crip_app;
REVOKE DELETE ON "IntegrationWebhookNonce" FROM crip_app;