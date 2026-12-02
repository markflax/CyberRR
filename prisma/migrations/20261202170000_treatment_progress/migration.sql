-- Treatment progress: status changes, self-reported completion, independent validation,
-- cancellation, and due date changes that keep the original date.

-- AlterTable
ALTER TABLE "RiskTreatment"
  ADD COLUMN "currentDueDate" DATE,
  ADD COLUMN "startedAt" TIMESTAMPTZ(6),
  ADD COLUMN "completedAt" TIMESTAMPTZ(6),
  ADD COLUMN "completedById" TEXT,
  ADD COLUMN "completionSummary" TEXT,
  ADD COLUMN "completionEvidence" TEXT,
  ADD COLUMN "validatedAt" TIMESTAMPTZ(6),
  ADD COLUMN "validatedById" TEXT,
  ADD COLUMN "cancellationReason" TEXT,
  ADD COLUMN "rowVersion" INTEGER NOT NULL DEFAULT 1;

-- Existing treatments have never been extended: their current due date is the original one.
UPDATE "RiskTreatment" SET "currentDueDate" = "originalDueDate";
ALTER TABLE "RiskTreatment" ALTER COLUMN "currentDueDate" SET NOT NULL;

-- CreateTable
CREATE TABLE "TreatmentDueDateChange" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "treatmentId" TEXT NOT NULL,
    "previousDueDate" DATE NOT NULL,
    "newDueDate" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "changedById" TEXT NOT NULL,
    "changedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TreatmentDueDateChange_pkey" PRIMARY KEY ("id")
);

-- DropIndex
DROP INDEX "RiskTreatment_organizationId_status_originalDueDate_idx";

-- CreateIndex
CREATE INDEX "RiskTreatment_organizationId_status_currentDueDate_idx" ON "RiskTreatment"("organizationId", "status", "currentDueDate");

-- CreateIndex
CREATE INDEX "TreatmentDueDateChange_treatmentId_idx" ON "TreatmentDueDateChange"("treatmentId");

-- AddForeignKey
ALTER TABLE "RiskTreatment" ADD CONSTRAINT "RiskTreatment_completedById_fkey" FOREIGN KEY ("completedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskTreatment" ADD CONSTRAINT "RiskTreatment_validatedById_fkey" FOREIGN KEY ("validatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreatmentDueDateChange" ADD CONSTRAINT "TreatmentDueDateChange_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreatmentDueDateChange" ADD CONSTRAINT "TreatmentDueDateChange_treatmentId_fkey" FOREIGN KEY ("treatmentId") REFERENCES "RiskTreatment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreatmentDueDateChange" ADD CONSTRAINT "TreatmentDueDateChange_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Governance rules enforced in the database, independent of application code.

-- A treatment reported complete records who reported it, when, and what was done.
ALTER TABLE "RiskTreatment" ADD CONSTRAINT "RiskTreatment_completion_recorded"
  CHECK (
    "status" NOT IN ('COMPLETED_SELF_REPORTED', 'VALIDATED')
    OR (
      "completedAt" IS NOT NULL AND "completedById" IS NOT NULL
      AND "completionSummary" IS NOT NULL AND length(btrim("completionSummary")) > 0
      AND "completionEvidence" IS NOT NULL AND length(btrim("completionEvidence")) > 0
    )
  );

-- Validation is independent: not by the treatment owner and not by whoever reported completion.
ALTER TABLE "RiskTreatment" ADD CONSTRAINT "RiskTreatment_validation_segregation_of_duties"
  CHECK (
    "status" <> 'VALIDATED'
    OR (
      "validatedAt" IS NOT NULL AND "validatedById" IS NOT NULL
      AND "validatedById" <> "ownerId" AND "validatedById" <> "completedById"
    )
  );

-- A cancelled treatment records why.
ALTER TABLE "RiskTreatment" ADD CONSTRAINT "RiskTreatment_cancellation_requires_reason"
  CHECK (
    "status" <> 'CANCELLED'
    OR ("cancellationReason" IS NOT NULL AND length(btrim("cancellationReason")) > 0)
  );

-- A due date change is a real change, with a reason.
ALTER TABLE "TreatmentDueDateChange" ADD CONSTRAINT "TreatmentDueDateChange_real_change_with_reason"
  CHECK ("newDueDate" <> "previousDueDate" AND length(btrim("reason")) > 0);

-- The record of due date changes is append-only for the runtime role where that role exists.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crip_app') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON "TreatmentDueDateChange" FROM crip_app;
  END IF;
END
$$;
