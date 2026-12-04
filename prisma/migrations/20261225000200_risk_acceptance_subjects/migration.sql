-- G22: generalize RiskAcceptanceRecord for vendor onboarding (ADR-043).

ALTER TABLE "RiskAcceptanceRecord" ALTER COLUMN "exceptionId" DROP NOT NULL;
ALTER TABLE "RiskAcceptanceRecord" ALTER COLUMN "exceptionVersionId" DROP NOT NULL;
ALTER TABLE "RiskAcceptanceRecord" ALTER COLUMN "policyVersionId" DROP NOT NULL;

ALTER TABLE "RiskAcceptanceRecord" ADD COLUMN "vendorId" TEXT;
ALTER TABLE "RiskAcceptanceRecord" ADD COLUMN "riskId" TEXT;
ALTER TABLE "RiskAcceptanceRecord" ADD COLUMN "recordVersionId" TEXT;

CREATE INDEX "RiskAcceptanceRecord_vendorId_idx" ON "RiskAcceptanceRecord"("vendorId");
CREATE INDEX "RiskAcceptanceRecord_riskId_idx" ON "RiskAcceptanceRecord"("riskId");

ALTER TABLE "RiskAcceptanceRecord" ADD CONSTRAINT "RiskAcceptanceRecord_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RiskAcceptanceRecord" ADD CONSTRAINT "RiskAcceptanceRecord_riskId_fkey" FOREIGN KEY ("riskId") REFERENCES "Risk"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RiskAcceptanceRecord" ADD CONSTRAINT "RiskAcceptanceRecord_recordVersionId_fkey" FOREIGN KEY ("recordVersionId") REFERENCES "RecordVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "RiskAcceptanceRecord" ADD CONSTRAINT "RiskAcceptanceRecord_subject_exactly_one" CHECK (
  (
    "exceptionId" IS NOT NULL
    AND "exceptionVersionId" IS NOT NULL
    AND "policyVersionId" IS NOT NULL
    AND "vendorId" IS NULL
    AND "riskId" IS NULL
  )
  OR (
    "vendorId" IS NOT NULL
    AND "recordVersionId" IS NOT NULL
    AND "exceptionId" IS NULL
    AND "exceptionVersionId" IS NULL
    AND "policyVersionId" IS NULL
    AND "riskId" IS NULL
  )
  OR (
    "riskId" IS NOT NULL
    AND "exceptionId" IS NULL
    AND "exceptionVersionId" IS NULL
    AND "policyVersionId" IS NULL
    AND "vendorId" IS NULL
    AND "recordVersionId" IS NULL
  )
) NOT VALID;
ALTER TABLE "RiskAcceptanceRecord" VALIDATE CONSTRAINT "RiskAcceptanceRecord_subject_exactly_one";

ALTER TABLE "RiskAcceptanceRecord" ADD CONSTRAINT "RiskAcceptanceRecord_vendor_acceptance_segregation" CHECK (
  "vendorId" IS NULL
  OR "acceptedById" IS NOT NULL
) NOT VALID;
ALTER TABLE "RiskAcceptanceRecord" VALIDATE CONSTRAINT "RiskAcceptanceRecord_vendor_acceptance_segregation";