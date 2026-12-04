DROP TRIGGER IF EXISTS vendor_offboarding_item_integrity ON "VendorOffboardingItem";
DROP FUNCTION IF EXISTS vendor_offboarding_item_integrity();
DROP TRIGGER IF EXISTS vendor_offboarding_integrity ON "VendorOffboarding";
DROP FUNCTION IF EXISTS vendor_offboarding_integrity();
DROP TRIGGER IF EXISTS vendor_contract_clause_integrity ON "VendorContractClauseReview";
DROP FUNCTION IF EXISTS vendor_contract_clause_integrity();
DROP TRIGGER IF EXISTS vendor_contract_integrity ON "VendorContract";
DROP FUNCTION IF EXISTS vendor_contract_integrity();

DROP TABLE IF EXISTS "VendorOffboardingItem";
DROP TABLE IF EXISTS "VendorOffboarding";
DROP TABLE IF EXISTS "VendorContractClauseReview";
DROP TABLE IF EXISTS "VendorContract";