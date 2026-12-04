DROP TRIGGER IF EXISTS monitoring_review_link_integrity ON "MonitoringReviewLink";
DROP FUNCTION IF EXISTS monitoring_review_link_integrity();
DROP TRIGGER IF EXISTS vendor_product_mapping_integrity ON "VendorProductMapping";
DROP FUNCTION IF EXISTS vendor_product_mapping_integrity();
DROP TRIGGER IF EXISTS vendor_dependency_integrity ON "VendorDependency";
DROP FUNCTION IF EXISTS vendor_dependency_integrity();
DROP TRIGGER IF EXISTS monitoring_signal_integrity ON "MonitoringSignal";
DROP FUNCTION IF EXISTS monitoring_signal_integrity();

DROP TABLE IF EXISTS "MonitoringReviewLink";
DROP TABLE IF EXISTS "VendorProductMapping";
DROP TABLE IF EXISTS "VendorDependency";
DROP TABLE IF EXISTS "MonitoringSignal";