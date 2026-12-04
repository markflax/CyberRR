DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crip_app') THEN
    GRANT DELETE, TRUNCATE ON "Vendor" TO crip_app;
  END IF;
END
$$;

DROP TRIGGER IF EXISTS risk_vendor_same_organization ON "RiskVendor";
DROP FUNCTION IF EXISTS risk_vendor_same_organization();

DROP TRIGGER IF EXISTS vendor_tier_same_organization ON "VendorTierAssessment";
DROP TRIGGER IF EXISTS vendor_business_unit_same_organization ON "VendorBusinessUnit";
DROP TRIGGER IF EXISTS vendor_contact_same_organization ON "VendorContact";
DROP TRIGGER IF EXISTS vendor_service_same_organization ON "VendorService";
DROP FUNCTION IF EXISTS vendor_child_same_organization();

DROP TRIGGER IF EXISTS vendor_reference_same_organization ON "Vendor";
DROP FUNCTION IF EXISTS vendor_reference_same_organization();

ALTER TABLE "Comment" DROP CONSTRAINT IF EXISTS "Comment_vendorId_fkey";
ALTER TABLE "Comment" DROP COLUMN IF EXISTS "vendorId";

ALTER TABLE "Comment" DROP CONSTRAINT IF EXISTS "Comment_exactly_one_subject";
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_exactly_one_subject"
  CHECK (num_nonnulls("exceptionId", "riskId", "assetId", "businessProcessId", "engagementAssessmentId") = 1) NOT VALID;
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
          AND c."engagementAssessmentId" IS NOT DISTINCT FROM NEW."engagementAssessmentId") THEN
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
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TABLE IF EXISTS "RiskVendor";
DROP TABLE IF EXISTS "VendorTierAssessment";
DROP TABLE IF EXISTS "VendorBusinessUnit";
DROP TABLE IF EXISTS "VendorContact";
DROP TABLE IF EXISTS "VendorService";
DROP TABLE IF EXISTS "Vendor";