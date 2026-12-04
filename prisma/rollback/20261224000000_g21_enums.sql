-- Rollback G21 enums. CounterKind value VENDOR remains (PostgreSQL cannot drop enum values).

DROP TYPE IF EXISTS "VendorTierFactorLevel";
DROP TYPE IF EXISTS "VendorTier";
DROP TYPE IF EXISTS "VendorServiceStatus";
DROP TYPE IF EXISTS "VendorApprovalStatus";
DROP TYPE IF EXISTS "VendorAssessmentStatus";
DROP TYPE IF EXISTS "VendorQualitativeRating";
DROP TYPE IF EXISTS "VendorCriticality";
DROP TYPE IF EXISTS "VendorCategory";
DROP TYPE IF EXISTS "VendorLifecycleStatus";