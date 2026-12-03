-- Exception management, phase 2: renewal, suspension, revocation, closure validation, the
-- emergency path, periodic reviews and the reassessment flag (docs/EXCEPTION_MANAGEMENT.md, ADR-019).
-- DDL generated from the schema diff; integrity rules, privileges and the policy upgrade written by hand.
-- Rollback SQL: prisma/rollback/20261203010000_exception_lifecycle.sql
-- CreateEnum
CREATE TYPE "ExceptionRenewalStatus" AS ENUM ('DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ExceptionReviewOutcome" AS ENUM ('CONTINUE', 'ACTION_REQUIRED', 'RECOMMEND_CLOSURE', 'RECOMMEND_REVOCATION');

-- CreateEnum
CREATE TYPE "ExceptionTerminationReason" AS ENUM ('REVOKED', 'CLOSED');

-- AlterTable
ALTER TABLE "Exception" ADD COLUMN     "closureEvidence" TEXT,
ADD COLUMN     "closureRequestedAt" TIMESTAMPTZ(6),
ADD COLUMN     "closureRequestedById" TEXT,
ADD COLUMN     "closureSummary" TEXT,
ADD COLUMN     "closureValidatedAt" TIMESTAMPTZ(6),
ADD COLUMN     "closureValidatedById" TEXT,
ADD COLUMN     "closureValidationNote" TEXT,
ADD COLUMN     "emergency" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "revocationReason" TEXT,
ADD COLUMN     "revokedAt" TIMESTAMPTZ(6),
ADD COLUMN     "revokedById" TEXT,
ADD COLUMN     "statusBeforeClosure" "ExceptionStatus",
ADD COLUMN     "suspendedAt" TIMESTAMPTZ(6),
ADD COLUMN     "suspendedById" TEXT,
ADD COLUMN     "suspensionReason" TEXT;

-- AlterTable
ALTER TABLE "ExceptionRiskLink" ADD COLUMN     "reassessmentFlaggedAt" TIMESTAMPTZ(6),
ADD COLUMN     "reassessmentReason" TEXT,
ADD COLUMN     "reassessmentRequired" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "ExceptionPeriodTermination" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "exceptionId" TEXT NOT NULL,
    "periodId" TEXT NOT NULL,
    "reason" "ExceptionTerminationReason" NOT NULL,
    "terminatedOn" DATE NOT NULL,
    "terminatedAt" TIMESTAMPTZ(6) NOT NULL,
    "terminatedById" TEXT NOT NULL,
    "note" TEXT NOT NULL,

    CONSTRAINT "ExceptionPeriodTermination_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExceptionRenewal" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "exceptionId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "status" "ExceptionRenewalStatus" NOT NULL DEFAULT 'DRAFT',
    "justification" TEXT NOT NULL,
    "progressSummary" TEXT NOT NULL,
    "previousExpirationDate" DATE NOT NULL,
    "requestedById" TEXT NOT NULL,
    "requestedAt" TIMESTAMPTZ(6) NOT NULL,
    "submittedAt" TIMESTAMPTZ(6),
    "versionId" TEXT,
    "decidedAt" TIMESTAMPTZ(6),
    "outcomeNote" TEXT,
    "periodId" TEXT,

    CONSTRAINT "ExceptionRenewal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExceptionReview" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "exceptionId" TEXT NOT NULL,
    "reviewedById" TEXT NOT NULL,
    "reviewedAt" TIMESTAMPTZ(6) NOT NULL,
    "outcome" "ExceptionReviewOutcome" NOT NULL,
    "notes" TEXT NOT NULL,
    "dueDate" DATE,
    "nextReviewDate" DATE,

    CONSTRAINT "ExceptionReview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ExceptionPeriodTermination_periodId_key" ON "ExceptionPeriodTermination"("periodId");

-- CreateIndex
CREATE INDEX "ExceptionPeriodTermination_exceptionId_idx" ON "ExceptionPeriodTermination"("exceptionId");

-- CreateIndex
CREATE UNIQUE INDEX "ExceptionRenewal_periodId_key" ON "ExceptionRenewal"("periodId");

-- CreateIndex
CREATE INDEX "ExceptionRenewal_organizationId_status_idx" ON "ExceptionRenewal"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ExceptionRenewal_exceptionId_sequence_key" ON "ExceptionRenewal"("exceptionId", "sequence");

-- CreateIndex
CREATE INDEX "ExceptionReview_exceptionId_idx" ON "ExceptionReview"("exceptionId");

-- CreateIndex
CREATE INDEX "ExceptionReview_organizationId_reviewedAt_idx" ON "ExceptionReview"("organizationId", "reviewedAt");

-- AddForeignKey
ALTER TABLE "Exception" ADD CONSTRAINT "Exception_suspendedById_fkey" FOREIGN KEY ("suspendedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exception" ADD CONSTRAINT "Exception_revokedById_fkey" FOREIGN KEY ("revokedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exception" ADD CONSTRAINT "Exception_closureRequestedById_fkey" FOREIGN KEY ("closureRequestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exception" ADD CONSTRAINT "Exception_closureValidatedById_fkey" FOREIGN KEY ("closureValidatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionPeriodTermination" ADD CONSTRAINT "ExceptionPeriodTermination_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionPeriodTermination" ADD CONSTRAINT "ExceptionPeriodTermination_exceptionId_fkey" FOREIGN KEY ("exceptionId") REFERENCES "Exception"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionPeriodTermination" ADD CONSTRAINT "ExceptionPeriodTermination_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "ExceptionAuthorizationPeriod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionPeriodTermination" ADD CONSTRAINT "ExceptionPeriodTermination_terminatedById_fkey" FOREIGN KEY ("terminatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionRenewal" ADD CONSTRAINT "ExceptionRenewal_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionRenewal" ADD CONSTRAINT "ExceptionRenewal_exceptionId_fkey" FOREIGN KEY ("exceptionId") REFERENCES "Exception"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionRenewal" ADD CONSTRAINT "ExceptionRenewal_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionRenewal" ADD CONSTRAINT "ExceptionRenewal_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "ExceptionVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionRenewal" ADD CONSTRAINT "ExceptionRenewal_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "ExceptionAuthorizationPeriod"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionReview" ADD CONSTRAINT "ExceptionReview_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionReview" ADD CONSTRAINT "ExceptionReview_exceptionId_fkey" FOREIGN KEY ("exceptionId") REFERENCES "Exception"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionReview" ADD CONSTRAINT "ExceptionReview_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ─────────────────────────── Integrity rules (hand-written) ───────────────────────────

-- A suspension, revocation or closure request always records who, when and why.
ALTER TABLE "Exception" ADD CONSTRAINT "Exception_suspension_recorded"
  CHECK (
    "status" <> 'SUSPENDED'
    OR ("suspendedAt" IS NOT NULL AND "suspendedById" IS NOT NULL AND length(btrim(coalesce("suspensionReason", ''))) >= 10)
  );

ALTER TABLE "Exception" ADD CONSTRAINT "Exception_revocation_recorded"
  CHECK (
    "status" <> 'REVOKED'
    OR ("revokedAt" IS NOT NULL AND "revokedById" IS NOT NULL AND length(btrim(coalesce("revocationReason", ''))) >= 10)
  );

ALTER TABLE "Exception" ADD CONSTRAINT "Exception_closure_request_recorded"
  CHECK (
    "status" NOT IN ('PENDING_CLOSURE_VALIDATION', 'CLOSED')
    OR (
      "closureRequestedAt" IS NOT NULL AND "closureRequestedById" IS NOT NULL AND "statusBeforeClosure" IS NOT NULL
      AND length(btrim(coalesce("closureSummary", ''))) >= 10 AND length(btrim(coalesce("closureEvidence", ''))) > 0
    )
  );

-- Closure is validated by someone independent of the request: not the person who asked for
-- closure, not the requester and not the exception owner.
ALTER TABLE "Exception" ADD CONSTRAINT "Exception_closure_validation_segregation_of_duties"
  CHECK (
    "status" <> 'CLOSED'
    OR (
      "closureValidatedById" IS NOT NULL AND "closureValidatedAt" IS NOT NULL AND "closedAt" IS NOT NULL
      AND "closureValidatedById" <> "closureRequestedById"
      AND "closureValidatedById" <> "requesterId"
      AND ("exceptionOwnerId" IS NULL OR "closureValidatedById" <> "exceptionOwnerId")
    )
  );

-- Emergency exceptions are never renewed, and never last longer than the most any policy permits
-- (168 hours: an effective day plus six).
ALTER TABLE "Exception" ADD CONSTRAINT "Exception_emergency_not_renewed"
  CHECK (NOT "emergency" OR "renewalCount" = 0);

ALTER TABLE "Exception" ADD CONSTRAINT "Exception_emergency_duration"
  CHECK (
    NOT "emergency" OR "approvedEffectiveDate" IS NULL OR "currentExpirationDate" IS NULL
    OR "currentExpirationDate" - "approvedEffectiveDate" <= 6
  );

ALTER TABLE "ExceptionRenewal" ADD CONSTRAINT "ExceptionRenewal_text_required"
  CHECK (length(btrim("justification")) >= 20 AND length(btrim("progressSummary")) >= 20 AND "sequence" >= 1);

-- A submitted renewal refers to the version that was submitted; a decided one records when.
ALTER TABLE "ExceptionRenewal" ADD CONSTRAINT "ExceptionRenewal_submission_recorded"
  CHECK ("status" NOT IN ('PENDING', 'APPROVED', 'REJECTED') OR ("submittedAt" IS NOT NULL AND "versionId" IS NOT NULL));

ALTER TABLE "ExceptionRenewal" ADD CONSTRAINT "ExceptionRenewal_decision_recorded"
  CHECK (
    "status" IN ('DRAFT', 'PENDING')
    OR ("decidedAt" IS NOT NULL AND ("status" <> 'APPROVED' OR "periodId" IS NOT NULL))
  );

-- At most one renewal is being prepared or approved at a time.
CREATE UNIQUE INDEX "ExceptionRenewal_one_open_per_exception"
  ON "ExceptionRenewal"("exceptionId") WHERE "status" IN ('DRAFT', 'PENDING');

ALTER TABLE "ExceptionPeriodTermination" ADD CONSTRAINT "ExceptionPeriodTermination_note_required"
  CHECK (length(btrim("note")) >= 10);

ALTER TABLE "ExceptionReview" ADD CONSTRAINT "ExceptionReview_notes_required"
  CHECK (length(btrim("notes")) >= 10);

ALTER TABLE "ExceptionRiskLink" ADD CONSTRAINT "ExceptionRiskLink_reassessment_recorded"
  CHECK (NOT "reassessmentRequired" OR ("reassessmentReason" IS NOT NULL AND "reassessmentFlaggedAt" IS NOT NULL));

-- History that never changes: original dates and number (phase 1), plus the renewal count never
-- going down and the emergency flag never changing once the exception has been authorized.
CREATE OR REPLACE FUNCTION exception_original_dates_immutable() RETURNS trigger AS $$
BEGIN
  IF OLD."originalExpirationDate" IS NOT NULL AND NEW."originalExpirationDate" IS DISTINCT FROM OLD."originalExpirationDate" THEN
    RAISE EXCEPTION 'The original expiration date of an exception cannot be changed.';
  END IF;
  IF OLD."firstAuthorizedAt" IS NOT NULL AND NEW."firstAuthorizedAt" IS DISTINCT FROM OLD."firstAuthorizedAt" THEN
    RAISE EXCEPTION 'The first authorization time of an exception cannot be changed.';
  END IF;
  IF NEW."exceptionNumber" IS DISTINCT FROM OLD."exceptionNumber" THEN
    RAISE EXCEPTION 'An exception number cannot be changed.';
  END IF;
  IF NEW."renewalCount" < OLD."renewalCount" THEN
    RAISE EXCEPTION 'The renewal count of an exception cannot go down.';
  END IF;
  IF OLD."firstAuthorizedAt" IS NOT NULL AND NEW."emergency" IS DISTINCT FROM OLD."emergency" THEN
    RAISE EXCEPTION 'The emergency flag of an authorized exception cannot be changed.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Terminations and reviews are append-only for the runtime role, like periods and decisions.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crip_app') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON "ExceptionPeriodTermination" FROM crip_app;
    REVOKE UPDATE, DELETE, TRUNCATE ON "ExceptionReview" FROM crip_app;
  END IF;
END
$$;

-- ─────────────────────────── Policy upgrade for existing organizations ───────────────────────────
-- The active policy of each organization that predates phase 2 is superseded by a new version with
-- the phase 2 settings added (src/server/domains/exception/policy.ts, DEFAULT_EXCEPTION_POLICY).
-- Existing settings are kept as they are. Idempotent: policies that already have them are skipped.

CREATE TEMP TABLE exception_policy_upgrade AS
SELECT p."id", p."organizationId", p."policy",
       (SELECT max(v."version") FROM "ExceptionPolicyVersion" v WHERE v."organizationId" = p."organizationId") + 1 AS next_version
  FROM "ExceptionPolicyVersion" p
 WHERE p."isActive" AND NOT (p."policy" ? 'emergencyApproverRoles');

UPDATE "ExceptionPolicyVersion" SET "status" = 'SUPERSEDED', "isActive" = false
 WHERE "id" IN (SELECT "id" FROM exception_policy_upgrade);

INSERT INTO "ExceptionPolicyVersion" ("id", "organizationId", "version", "status", "isActive", "policy", "changeSummary", "effectiveFrom")
SELECT gen_random_uuid()::text, u."organizationId", u.next_version, 'ACTIVE', true,
       u."policy" || '{"emergencyApproverRoles":["CISO"],"retrospectiveReviewRoles":["CYBER_RISK_MANAGER","CISO"],"renewalEscalation":{"fromRenewal":3,"roles":["CISO"]},"nonWaivableRequirements":[]}'::jsonb,
       'Adds the phase 2 settings (exception-default-v2): emergency approver and retrospective review roles, renewal escalation from the third renewal, and an empty list of non-waivable requirements. Project defaults subject to organizational approval.',
       CURRENT_TIMESTAMP
  FROM exception_policy_upgrade u;

DROP TABLE exception_policy_upgrade;
