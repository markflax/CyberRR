-- G25: MonitoringSignal, VendorDependency, VendorProductMapping, MonitoringReviewLink (ADR-046).

CREATE TABLE "MonitoringSignal" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "signalNumber" TEXT NOT NULL,
    "source" "MonitoringSignalSource" NOT NULL,
    "sourceConnectorKey" TEXT,
    "sourceReference" TEXT,
    "signalType" "MonitoringSignalType" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "vendorId" TEXT,
    "assetId" TEXT,
    "controlId" TEXT,
    "observedAt" TIMESTAMPTZ(6) NOT NULL,
    "severity" "FindingSeverity" NOT NULL,
    "confidence" "MonitoringSignalConfidence" NOT NULL DEFAULT 'MEDIUM',
    "verificationStatus" "ThreatVerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "verifiedAt" TIMESTAMPTZ(6),
    "verifiedById" TEXT,
    "threatIndicatorRefId" TEXT,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "MonitoringSignal_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "VendorDependency" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "kind" "VendorDependencyKind" NOT NULL,
    "providerVendorId" TEXT,
    "providerName" TEXT NOT NULL,
    "description" TEXT,
    "geography" TEXT,
    "criticality" "VendorCriticality",
    "hasViableAlternative" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "VendorDependency_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "VendorProductMapping" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "vendorProjectPattern" TEXT NOT NULL,
    "productPattern" TEXT,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "VendorProductMapping_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MonitoringReviewLink" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "ruleKey" TEXT NOT NULL,
    "subjectType" "MonitoringSubjectType" NOT NULL,
    "subjectId" TEXT NOT NULL,
    "findingId" TEXT NOT NULL,
    "monitoringSignalId" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MonitoringReviewLink_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MonitoringSignal_organizationId_signalNumber_key" ON "MonitoringSignal"("organizationId", "signalNumber");
CREATE INDEX "MonitoringSignal_organizationId_verificationStatus_observedAt_idx" ON "MonitoringSignal"("organizationId", "verificationStatus", "observedAt");
CREATE INDEX "MonitoringSignal_organizationId_vendorId_idx" ON "MonitoringSignal"("organizationId", "vendorId");

CREATE INDEX "VendorDependency_organizationId_vendorId_idx" ON "VendorDependency"("organizationId", "vendorId");
CREATE INDEX "VendorDependency_organizationId_providerVendorId_idx" ON "VendorDependency"("organizationId", "providerVendorId");

CREATE UNIQUE INDEX "VendorProductMapping_organizationId_vendorId_vendorProjectPattern_productPattern_key" ON "VendorProductMapping"("organizationId", "vendorId", "vendorProjectPattern", "productPattern");

CREATE UNIQUE INDEX "MonitoringReviewLink_organizationId_ruleKey_subjectType_subjectId_key" ON "MonitoringReviewLink"("organizationId", "ruleKey", "subjectType", "subjectId");
CREATE INDEX "MonitoringReviewLink_organizationId_findingId_idx" ON "MonitoringReviewLink"("organizationId", "findingId");

ALTER TABLE "MonitoringSignal" ADD CONSTRAINT "MonitoringSignal_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MonitoringSignal" ADD CONSTRAINT "MonitoringSignal_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MonitoringSignal" ADD CONSTRAINT "MonitoringSignal_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MonitoringSignal" ADD CONSTRAINT "MonitoringSignal_controlId_fkey" FOREIGN KEY ("controlId") REFERENCES "Control"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MonitoringSignal" ADD CONSTRAINT "MonitoringSignal_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MonitoringSignal" ADD CONSTRAINT "MonitoringSignal_threatIndicatorRefId_fkey" FOREIGN KEY ("threatIndicatorRefId") REFERENCES "ThreatIndicatorRef"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MonitoringSignal" ADD CONSTRAINT "MonitoringSignal_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "VendorDependency" ADD CONSTRAINT "VendorDependency_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VendorDependency" ADD CONSTRAINT "VendorDependency_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VendorDependency" ADD CONSTRAINT "VendorDependency_providerVendorId_fkey" FOREIGN KEY ("providerVendorId") REFERENCES "Vendor"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "VendorDependency" ADD CONSTRAINT "VendorDependency_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "VendorProductMapping" ADD CONSTRAINT "VendorProductMapping_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VendorProductMapping" ADD CONSTRAINT "VendorProductMapping_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VendorProductMapping" ADD CONSTRAINT "VendorProductMapping_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "MonitoringReviewLink" ADD CONSTRAINT "MonitoringReviewLink_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MonitoringReviewLink" ADD CONSTRAINT "MonitoringReviewLink_findingId_fkey" FOREIGN KEY ("findingId") REFERENCES "Finding"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MonitoringReviewLink" ADD CONSTRAINT "MonitoringReviewLink_monitoringSignalId_fkey" FOREIGN KEY ("monitoringSignalId") REFERENCES "MonitoringSignal"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "MonitoringSignal" ADD CONSTRAINT "MonitoringSignal_signalNumber_format" CHECK ("signalNumber" ~ '^SIG-[0-9]{4}-[0-9]{4}$') NOT VALID;
ALTER TABLE "MonitoringSignal" VALIDATE CONSTRAINT "MonitoringSignal_signalNumber_format";

ALTER TABLE "MonitoringSignal" ADD CONSTRAINT "MonitoringSignal_title_not_blank" CHECK (length(trim("title")) > 0) NOT VALID;
ALTER TABLE "MonitoringSignal" VALIDATE CONSTRAINT "MonitoringSignal_title_not_blank";

ALTER TABLE "MonitoringSignal" ADD CONSTRAINT "MonitoringSignal_subject_exactly_one" CHECK (
  (CASE WHEN "vendorId" IS NOT NULL THEN 1 ELSE 0 END)
  + (CASE WHEN "assetId" IS NOT NULL THEN 1 ELSE 0 END)
  + (CASE WHEN "controlId" IS NOT NULL THEN 1 ELSE 0 END) = 1
) NOT VALID;
ALTER TABLE "MonitoringSignal" VALIDATE CONSTRAINT "MonitoringSignal_subject_exactly_one";

ALTER TABLE "MonitoringSignal" ADD CONSTRAINT "MonitoringSignal_verification_recorded" CHECK (
  ("verificationStatus" = 'UNVERIFIED' AND "verifiedAt" IS NULL AND "verifiedById" IS NULL)
  OR ("verifiedAt" IS NOT NULL AND "verifiedById" IS NOT NULL)
) NOT VALID;
ALTER TABLE "MonitoringSignal" VALIDATE CONSTRAINT "MonitoringSignal_verification_recorded";

ALTER TABLE "VendorDependency" ADD CONSTRAINT "VendorDependency_providerName_not_blank" CHECK (length(trim("providerName")) > 0) NOT VALID;
ALTER TABLE "VendorDependency" VALIDATE CONSTRAINT "VendorDependency_providerName_not_blank";

ALTER TABLE "VendorProductMapping" ADD CONSTRAINT "VendorProductMapping_vendorProjectPattern_not_blank" CHECK (length(trim("vendorProjectPattern")) > 0) NOT VALID;
ALTER TABLE "VendorProductMapping" VALIDATE CONSTRAINT "VendorProductMapping_vendorProjectPattern_not_blank";

CREATE OR REPLACE FUNCTION monitoring_signal_integrity() RETURNS trigger AS $$
BEGIN
  IF NEW."vendorId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Vendor" v WHERE v."id" = NEW."vendorId" AND v."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Monitoring signal vendor belongs to the organization.';
  END IF;
  IF NEW."assetId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Asset" a WHERE a."id" = NEW."assetId" AND a."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Monitoring signal asset belongs to the organization.';
  END IF;
  IF NEW."controlId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Control" c WHERE c."id" = NEW."controlId" AND c."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Monitoring signal control belongs to the organization.';
  END IF;
  IF NEW."verifiedById" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "User" u WHERE u."id" = NEW."verifiedById" AND u."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Verifier belongs to the organization.';
  END IF;
  IF NEW."threatIndicatorRefId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "ThreatIndicatorRef" t WHERE t."id" = NEW."threatIndicatorRefId" AND t."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Threat indicator belongs to the organization.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "User" u WHERE u."id" = NEW."createdById" AND u."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Creator belongs to the organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER monitoring_signal_integrity
  BEFORE INSERT OR UPDATE ON "MonitoringSignal"
  FOR EACH ROW EXECUTE FUNCTION monitoring_signal_integrity();

CREATE OR REPLACE FUNCTION vendor_dependency_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Vendor" v WHERE v."id" = NEW."vendorId" AND v."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Dependency vendor belongs to the organization.';
  END IF;
  IF NEW."providerVendorId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Vendor" v WHERE v."id" = NEW."providerVendorId" AND v."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Provider vendor belongs to the organization.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "User" u WHERE u."id" = NEW."createdById" AND u."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Creator belongs to the organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER vendor_dependency_integrity
  BEFORE INSERT OR UPDATE ON "VendorDependency"
  FOR EACH ROW EXECUTE FUNCTION vendor_dependency_integrity();

CREATE OR REPLACE FUNCTION vendor_product_mapping_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Vendor" v WHERE v."id" = NEW."vendorId" AND v."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Product mapping vendor belongs to the organization.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "User" u WHERE u."id" = NEW."createdById" AND u."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Creator belongs to the organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER vendor_product_mapping_integrity
  BEFORE INSERT OR UPDATE ON "VendorProductMapping"
  FOR EACH ROW EXECUTE FUNCTION vendor_product_mapping_integrity();

CREATE OR REPLACE FUNCTION monitoring_review_link_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Finding" f WHERE f."id" = NEW."findingId" AND f."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Finding belongs to the organization.';
  END IF;
  IF NEW."monitoringSignalId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "MonitoringSignal" s WHERE s."id" = NEW."monitoringSignalId" AND s."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Monitoring signal belongs to the organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER monitoring_review_link_integrity
  BEFORE INSERT OR UPDATE ON "MonitoringReviewLink"
  FOR EACH ROW EXECUTE FUNCTION monitoring_review_link_integrity();

REVOKE DELETE ON "MonitoringSignal" FROM crip_app;
REVOKE DELETE ON "VendorDependency" FROM crip_app;
REVOKE DELETE ON "VendorProductMapping" FROM crip_app;
REVOKE DELETE ON "MonitoringReviewLink" FROM crip_app;