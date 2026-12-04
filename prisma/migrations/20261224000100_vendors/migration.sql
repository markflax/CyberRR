-- G21 vendor inventory, services, tiering and risk links (ADR-042).

ALTER TABLE "Comment" ADD COLUMN "vendorId" TEXT;

CREATE TABLE "Vendor" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "vendorNumber" TEXT NOT NULL,
    "legalName" TEXT NOT NULL,
    "tradingName" TEXT,
    "parentVendorId" TEXT,
    "website" TEXT,
    "headquarters" TEXT,
    "geographicLocations" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "category" "VendorCategory",
    "lifecycleStatus" "VendorLifecycleStatus" NOT NULL DEFAULT 'DRAFT',
    "classification" "Classification" NOT NULL DEFAULT 'INTERNAL',
    "businessOwnerId" TEXT,
    "relationshipManagerId" TEXT,
    "procurementOwnerId" TEXT,
    "securityOwnerId" TEXT,
    "legalOwnerId" TEXT,
    "contractSummary" TEXT,
    "contractValue" DECIMAL(18,2),
    "annualSpend" DECIMAL(18,2),
    "contractStartDate" DATE,
    "contractEndDate" DATE,
    "renewalDate" DATE,
    "vendorCriticality" "VendorCriticality",
    "inherentRiskRating" "VendorQualitativeRating",
    "residualRiskRating" "VendorQualitativeRating",
    "dataClassification" "Classification",
    "dataProcessingLocations" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "processesPersonalInfo" BOOLEAN NOT NULL DEFAULT false,
    "privilegedAccess" BOOLEAN NOT NULL DEFAULT false,
    "networkConnectivity" BOOLEAN NOT NULL DEFAULT false,
    "productionAccess" BOOLEAN NOT NULL DEFAULT false,
    "usesSubprocessors" BOOLEAN NOT NULL DEFAULT false,
    "subprocessorNotes" TEXT,
    "businessContinuityNotes" TEXT,
    "regulatoryApplicability" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "assessmentStatus" "VendorAssessmentStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "approvalStatus" "VendorApprovalStatus" NOT NULL DEFAULT 'NOT_REQUIRED',
    "lastAssessmentDate" DATE,
    "nextAssessmentDate" DATE,
    "externalSecurityRating" TEXT,
    "retiredAt" TIMESTAMPTZ(6),
    "retiredById" TEXT,
    "retirementReason" TEXT,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    "searchVector" tsvector GENERATED ALWAYS AS (
      search_document(
        (COALESCE("vendorNumber", ''::text) || ' '::text) || COALESCE("legalName", ''::text),
        (((COALESCE("tradingName", ''::text) || ' '::text) || COALESCE("contractSummary", ''::text)) || ' '::text) || COALESCE(headquarters, ''::text)
      )
    ) STORED,

    CONSTRAINT "Vendor_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "VendorService" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "status" "VendorServiceStatus" NOT NULL DEFAULT 'ACTIVE',
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "VendorService_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "VendorContact" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "role" TEXT,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "VendorContact_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "VendorBusinessUnit" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "businessUnitId" TEXT NOT NULL,

    CONSTRAINT "VendorBusinessUnit_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "VendorTierAssessment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "modelVersion" TEXT NOT NULL,
    "businessCriticality" "VendorTierFactorLevel" NOT NULL DEFAULT 'NOT_RECORDED',
    "dataSensitivity" "VendorTierFactorLevel" NOT NULL DEFAULT 'NOT_RECORDED',
    "dataVolume" "VendorTierFactorLevel" NOT NULL DEFAULT 'NOT_RECORDED',
    "privilegedAccessFactor" "VendorTierFactorLevel" NOT NULL DEFAULT 'NOT_RECORDED',
    "operationalDependency" "VendorTierFactorLevel" NOT NULL DEFAULT 'NOT_RECORDED',
    "financialExposure" "VendorTierFactorLevel" NOT NULL DEFAULT 'NOT_RECORDED',
    "regulatoryExposure" "VendorTierFactorLevel" NOT NULL DEFAULT 'NOT_RECORDED',
    "geographicRisk" "VendorTierFactorLevel" NOT NULL DEFAULT 'NOT_RECORDED',
    "supplyChainConcentration" "VendorTierFactorLevel" NOT NULL DEFAULT 'NOT_RECORDED',
    "alternativeProviders" "VendorTierFactorLevel" NOT NULL DEFAULT 'NOT_RECORDED',
    "recoveryCapabilities" "VendorTierFactorLevel" NOT NULL DEFAULT 'NOT_RECORDED',
    "recommendedTier" "VendorTier" NOT NULL,
    "recommendedScore" INTEGER NOT NULL,
    "recommendedMaxScore" INTEGER NOT NULL,
    "recommendationComplete" BOOLEAN NOT NULL DEFAULT false,
    "recommendationExplanation" TEXT[] NOT NULL,
    "confirmedTier" "VendorTier",
    "confirmedById" TEXT,
    "confirmedAt" TIMESTAMPTZ(6),
    "overrideTier" "VendorTier",
    "overrideJustification" TEXT,
    "overriddenById" TEXT,
    "overriddenAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VendorTierAssessment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "RiskVendor" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "riskId" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RiskVendor_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Vendor_organizationId_vendorNumber_key" ON "Vendor"("organizationId", "vendorNumber");
CREATE INDEX "Vendor_organizationId_lifecycleStatus_idx" ON "Vendor"("organizationId", "lifecycleStatus");
CREATE INDEX "Vendor_organizationId_category_idx" ON "Vendor"("organizationId", "category");
CREATE INDEX "Vendor_searchVector_idx" ON "Vendor" USING GIN ("searchVector");

CREATE UNIQUE INDEX "VendorService_vendorId_name_key" ON "VendorService"("vendorId", "name");
CREATE INDEX "VendorService_organizationId_vendorId_idx" ON "VendorService"("organizationId", "vendorId");

CREATE INDEX "VendorContact_organizationId_vendorId_idx" ON "VendorContact"("organizationId", "vendorId");

CREATE UNIQUE INDEX "VendorBusinessUnit_vendorId_businessUnitId_key" ON "VendorBusinessUnit"("vendorId", "businessUnitId");
CREATE INDEX "VendorBusinessUnit_organizationId_businessUnitId_idx" ON "VendorBusinessUnit"("organizationId", "businessUnitId");

CREATE INDEX "VendorTierAssessment_organizationId_vendorId_createdAt_idx" ON "VendorTierAssessment"("organizationId", "vendorId", "createdAt" DESC);

CREATE UNIQUE INDEX "RiskVendor_riskId_vendorId_key" ON "RiskVendor"("riskId", "vendorId");
CREATE INDEX "RiskVendor_organizationId_vendorId_idx" ON "RiskVendor"("organizationId", "vendorId");

CREATE INDEX "Comment_vendorId_createdAt_idx" ON "Comment"("vendorId", "createdAt");

ALTER TABLE "Comment" ADD CONSTRAINT "Comment_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Vendor" ADD CONSTRAINT "Vendor_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Vendor" ADD CONSTRAINT "Vendor_parentVendorId_fkey" FOREIGN KEY ("parentVendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Vendor" ADD CONSTRAINT "Vendor_businessOwnerId_fkey" FOREIGN KEY ("businessOwnerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Vendor" ADD CONSTRAINT "Vendor_relationshipManagerId_fkey" FOREIGN KEY ("relationshipManagerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Vendor" ADD CONSTRAINT "Vendor_procurementOwnerId_fkey" FOREIGN KEY ("procurementOwnerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Vendor" ADD CONSTRAINT "Vendor_securityOwnerId_fkey" FOREIGN KEY ("securityOwnerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Vendor" ADD CONSTRAINT "Vendor_legalOwnerId_fkey" FOREIGN KEY ("legalOwnerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Vendor" ADD CONSTRAINT "Vendor_retiredById_fkey" FOREIGN KEY ("retiredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Vendor" ADD CONSTRAINT "Vendor_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "VendorService" ADD CONSTRAINT "VendorService_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VendorService" ADD CONSTRAINT "VendorService_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "VendorContact" ADD CONSTRAINT "VendorContact_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VendorContact" ADD CONSTRAINT "VendorContact_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VendorContact" ADD CONSTRAINT "VendorContact_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "VendorBusinessUnit" ADD CONSTRAINT "VendorBusinessUnit_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VendorBusinessUnit" ADD CONSTRAINT "VendorBusinessUnit_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VendorBusinessUnit" ADD CONSTRAINT "VendorBusinessUnit_businessUnitId_fkey" FOREIGN KEY ("businessUnitId") REFERENCES "BusinessUnit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "VendorTierAssessment" ADD CONSTRAINT "VendorTierAssessment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VendorTierAssessment" ADD CONSTRAINT "VendorTierAssessment_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VendorTierAssessment" ADD CONSTRAINT "VendorTierAssessment_confirmedById_fkey" FOREIGN KEY ("confirmedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "VendorTierAssessment" ADD CONSTRAINT "VendorTierAssessment_overriddenById_fkey" FOREIGN KEY ("overriddenById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "RiskVendor" ADD CONSTRAINT "RiskVendor_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RiskVendor" ADD CONSTRAINT "RiskVendor_riskId_fkey" FOREIGN KEY ("riskId") REFERENCES "Risk"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RiskVendor" ADD CONSTRAINT "RiskVendor_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RiskVendor" ADD CONSTRAINT "RiskVendor_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Vendor" ADD CONSTRAINT "Vendor_vendorNumber_format" CHECK ("vendorNumber" ~ '^VND-[0-9]{4}-[0-9]{4}$') NOT VALID;
ALTER TABLE "Vendor" VALIDATE CONSTRAINT "Vendor_vendorNumber_format";

ALTER TABLE "Vendor" ADD CONSTRAINT "Vendor_legal_name_not_blank" CHECK (length(trim("legalName")) > 0) NOT VALID;
ALTER TABLE "Vendor" VALIDATE CONSTRAINT "Vendor_legal_name_not_blank";

ALTER TABLE "Vendor" ADD CONSTRAINT "Vendor_retirement_recorded" CHECK (
  ("retiredAt" IS NULL AND "retiredById" IS NULL AND "retirementReason" IS NULL)
  OR ("retiredAt" IS NOT NULL AND "retiredById" IS NOT NULL AND length(trim("retirementReason")) > 0)
) NOT VALID;
ALTER TABLE "Vendor" VALIDATE CONSTRAINT "Vendor_retirement_recorded";

ALTER TABLE "Vendor" ADD CONSTRAINT "Vendor_not_own_parent" CHECK ("parentVendorId" IS NULL OR "parentVendorId" <> "id") NOT VALID;
ALTER TABLE "Vendor" VALIDATE CONSTRAINT "Vendor_not_own_parent";

ALTER TABLE "VendorTierAssessment" ADD CONSTRAINT "VendorTierAssessment_override_justified" CHECK (
  "overrideTier" IS NULL
  OR (length(trim(COALESCE("overrideJustification", ''))) > 0)
) NOT VALID;
ALTER TABLE "VendorTierAssessment" VALIDATE CONSTRAINT "VendorTierAssessment_override_justified";

CREATE OR REPLACE FUNCTION vendor_reference_same_organization() RETURNS trigger AS $$
BEGIN
  IF NEW."businessOwnerId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "User" u WHERE u."id" = NEW."businessOwnerId" AND u."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Vendor references must belong to the same organization.' USING ERRCODE = '23514';
  END IF;
  IF NEW."relationshipManagerId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "User" u WHERE u."id" = NEW."relationshipManagerId" AND u."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Vendor references must belong to the same organization.' USING ERRCODE = '23514';
  END IF;
  IF NEW."parentVendorId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Vendor" v WHERE v."id" = NEW."parentVendorId" AND v."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Vendor parent must belong to the same organization.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER vendor_reference_same_organization
  BEFORE INSERT OR UPDATE ON "Vendor"
  FOR EACH ROW EXECUTE FUNCTION vendor_reference_same_organization();

CREATE OR REPLACE FUNCTION vendor_child_same_organization() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Vendor" v WHERE v."id" = NEW."vendorId" AND v."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Vendor child records must belong to the same organization as the vendor.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER vendor_service_same_organization BEFORE INSERT OR UPDATE ON "VendorService" FOR EACH ROW EXECUTE FUNCTION vendor_child_same_organization();
CREATE TRIGGER vendor_contact_same_organization BEFORE INSERT OR UPDATE ON "VendorContact" FOR EACH ROW EXECUTE FUNCTION vendor_child_same_organization();
CREATE TRIGGER vendor_business_unit_same_organization BEFORE INSERT OR UPDATE ON "VendorBusinessUnit" FOR EACH ROW EXECUTE FUNCTION vendor_child_same_organization();
CREATE TRIGGER vendor_tier_same_organization BEFORE INSERT OR UPDATE ON "VendorTierAssessment" FOR EACH ROW EXECUTE FUNCTION vendor_child_same_organization();

CREATE OR REPLACE FUNCTION risk_vendor_same_organization() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Risk" r WHERE r."id" = NEW."riskId" AND r."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Risk and vendor link must belong to the same organization.' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "Vendor" v WHERE v."id" = NEW."vendorId" AND v."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Risk and vendor link must belong to the same organization.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER risk_vendor_same_organization BEFORE INSERT OR UPDATE ON "RiskVendor" FOR EACH ROW EXECUTE FUNCTION risk_vendor_same_organization();

ALTER TABLE "Comment" DROP CONSTRAINT "Comment_exactly_one_subject";
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_exactly_one_subject"
  CHECK (num_nonnulls("exceptionId", "riskId", "assetId", "businessProcessId", "engagementAssessmentId", "vendorId") = 1) NOT VALID;
ALTER TABLE "Comment" VALIDATE CONSTRAINT "Comment_exactly_one_subject";

CREATE OR REPLACE FUNCTION comment_corrects_same_subject() RETURNS trigger AS $$
BEGIN
  IF NEW."correctsId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Comment" c
        WHERE c."id" = NEW."correctsId"
          AND c."organizationId" = NEW."organizationId"
          AND c."exceptionId" IS NOT DISTINCT FROM NEW."exceptionId"
          AND c."riskId" IS NOT DISTINCT FROM NEW."riskId"
          AND c."assetId" IS NOT DISTINCT FROM NEW."assetId"
          AND c."businessProcessId" IS NOT DISTINCT FROM NEW."businessProcessId"
          AND c."engagementAssessmentId" IS NOT DISTINCT FROM NEW."engagementAssessmentId"
          AND c."vendorId" IS NOT DISTINCT FROM NEW."vendorId") THEN
    RAISE EXCEPTION 'A comment can only correct a comment on the same record.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION comment_subject_same_organization() RETURNS trigger AS $$
BEGIN
  IF NEW."riskId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Risk" r WHERE r."id" = NEW."riskId" AND r."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A comment and its record must belong to the same organization.' USING ERRCODE = '23514';
  END IF;
  IF NEW."exceptionId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Exception" e WHERE e."id" = NEW."exceptionId" AND e."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A comment and its record must belong to the same organization.' USING ERRCODE = '23514';
  END IF;
  IF NEW."assetId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Asset" a WHERE a."id" = NEW."assetId" AND a."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A comment and its record must belong to the same organization.' USING ERRCODE = '23514';
  END IF;
  IF NEW."businessProcessId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "BusinessProcess" p WHERE p."id" = NEW."businessProcessId" AND p."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A comment and its record must belong to the same organization.' USING ERRCODE = '23514';
  END IF;
  IF NEW."engagementAssessmentId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "EngagementAssessment" e WHERE e."id" = NEW."engagementAssessmentId" AND e."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A comment and its record must belong to the same organization.' USING ERRCODE = '23514';
  END IF;
  IF NEW."vendorId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Vendor" v WHERE v."id" = NEW."vendorId" AND v."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A comment and its record must belong to the same organization.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crip_app') THEN
    REVOKE DELETE, TRUNCATE ON "Vendor" FROM crip_app;
  END IF;
END
$$;