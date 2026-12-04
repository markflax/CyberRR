ALTER TABLE "RiskAcceptanceRecord" DROP CONSTRAINT IF EXISTS "RiskAcceptanceRecord_vendor_acceptance_segregation";
ALTER TABLE "RiskAcceptanceRecord" DROP CONSTRAINT IF EXISTS "RiskAcceptanceRecord_subject_exactly_one";

ALTER TABLE "RiskAcceptanceRecord" DROP CONSTRAINT IF EXISTS "RiskAcceptanceRecord_recordVersionId_fkey";
ALTER TABLE "RiskAcceptanceRecord" DROP CONSTRAINT IF EXISTS "RiskAcceptanceRecord_riskId_fkey";
ALTER TABLE "RiskAcceptanceRecord" DROP CONSTRAINT IF EXISTS "RiskAcceptanceRecord_vendorId_fkey";

DROP INDEX IF EXISTS "RiskAcceptanceRecord_riskId_idx";
DROP INDEX IF EXISTS "RiskAcceptanceRecord_vendorId_idx";

ALTER TABLE "RiskAcceptanceRecord" DROP COLUMN IF EXISTS "recordVersionId";
ALTER TABLE "RiskAcceptanceRecord" DROP COLUMN IF EXISTS "riskId";
ALTER TABLE "RiskAcceptanceRecord" DROP COLUMN IF EXISTS "vendorId";

-- G22 allows vendor and risk subjects with null exception columns; reverting requires exception-only rows.
DELETE FROM "RiskAcceptanceRecord" WHERE "exceptionId" IS NULL;

ALTER TABLE "RiskAcceptanceRecord" ALTER COLUMN "exceptionId" SET NOT NULL;
ALTER TABLE "RiskAcceptanceRecord" ALTER COLUMN "exceptionVersionId" SET NOT NULL;
ALTER TABLE "RiskAcceptanceRecord" ALTER COLUMN "policyVersionId" SET NOT NULL;