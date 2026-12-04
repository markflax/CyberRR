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

DROP TABLE IF EXISTS "RiskVendor";
DROP TABLE IF EXISTS "VendorTierAssessment";
DROP TABLE IF EXISTS "VendorBusinessUnit";
DROP TABLE IF EXISTS "VendorContact";
DROP TABLE IF EXISTS "VendorService";
DROP TABLE IF EXISTS "Vendor";

ALTER TABLE "Comment" DROP CONSTRAINT IF EXISTS "Comment_vendorId_fkey";
ALTER TABLE "Comment" DROP COLUMN IF EXISTS "vendorId";