-- Methodology and appetite governance: changes are proposed, approved by someone else, then take
-- effect. The DDL below is generated from the schema diff; the backfill, checks and partial
-- indexes after it are written by hand.

-- CreateEnum
CREATE TYPE "ChangeStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'ACTIVE', 'SUPERSEDED', 'REJECTED');

-- AlterTable
ALTER TABLE "ScoringModelVersion" ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "decisionRationale" TEXT,
ADD COLUMN     "rejectedAt" TIMESTAMPTZ(6),
ADD COLUMN     "rejectedById" TEXT,
ADD COLUMN     "status" "ChangeStatus" NOT NULL DEFAULT 'DRAFT';

-- AlterTable
ALTER TABLE "AppetiteStatement" ADD COLUMN     "approvedAt" TIMESTAMPTZ(6),
ADD COLUMN     "changeSummary" TEXT,
ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "decisionRationale" TEXT,
ADD COLUMN     "rejectedAt" TIMESTAMPTZ(6),
ADD COLUMN     "rejectedById" TEXT,
ADD COLUMN     "status" "ChangeStatus" NOT NULL DEFAULT 'DRAFT';

-- AddForeignKey
ALTER TABLE "ScoringModelVersion" ADD CONSTRAINT "ScoringModelVersion_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScoringModelVersion" ADD CONSTRAINT "ScoringModelVersion_rejectedById_fkey" FOREIGN KEY ("rejectedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppetiteStatement" ADD CONSTRAINT "AppetiteStatement_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppetiteStatement" ADD CONSTRAINT "AppetiteStatement_rejectedById_fkey" FOREIGN KEY ("rejectedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill. Rows that exist were created by the bootstrap or the demo seed and were approved
-- at creation; the one in force is ACTIVE and anything else is history.
UPDATE "ScoringModelVersion" SET "status" = CASE WHEN "isActive" THEN 'ACTIVE'::"ChangeStatus" ELSE 'SUPERSEDED'::"ChangeStatus" END;
UPDATE "AppetiteStatement" SET "status" = CASE WHEN "isActive" THEN 'ACTIVE'::"ChangeStatus" ELSE 'SUPERSEDED'::"ChangeStatus" END;

-- The status and the active flag must always agree.
ALTER TABLE "ScoringModelVersion" ADD CONSTRAINT "ScoringModelVersion_active_matches_status"
  CHECK ("isActive" = ("status" = 'ACTIVE'));

ALTER TABLE "AppetiteStatement" ADD CONSTRAINT "AppetiteStatement_active_matches_status"
  CHECK ("isActive" = ("status" = 'ACTIVE'));

-- Nobody approves their own change. A change proposed by a person must be approved by a
-- different person before it is in force. Bootstrap and seed records have no proposer.
ALTER TABLE "ScoringModelVersion" ADD CONSTRAINT "ScoringModelVersion_approval_segregation_of_duties"
  CHECK ("status" <> 'ACTIVE' OR "createdById" IS NULL OR ("approvedById" IS NOT NULL AND "approvedById" <> "createdById"));

ALTER TABLE "AppetiteStatement" ADD CONSTRAINT "AppetiteStatement_approval_segregation_of_duties"
  CHECK ("status" <> 'ACTIVE' OR "createdById" IS NULL OR ("approvedById" IS NOT NULL AND "approvedById" <> "createdById"));

-- A rejected change records who rejected it, when, and that it was someone other than the proposer.
ALTER TABLE "ScoringModelVersion" ADD CONSTRAINT "ScoringModelVersion_rejection_recorded"
  CHECK ("status" <> 'REJECTED' OR ("rejectedById" IS NOT NULL AND "rejectedAt" IS NOT NULL AND ("createdById" IS NULL OR "rejectedById" <> "createdById")));

ALTER TABLE "AppetiteStatement" ADD CONSTRAINT "AppetiteStatement_rejection_recorded"
  CHECK ("status" <> 'REJECTED' OR ("rejectedById" IS NOT NULL AND "rejectedAt" IS NOT NULL AND ("createdById" IS NULL OR "rejectedById" <> "createdById")));

-- One statement in force per scope (enterprise, or each category), and one proposal awaiting
-- decision per scope. The scope is the category, or the empty string for the enterprise scope.
CREATE UNIQUE INDEX "AppetiteStatement_one_active_per_scope"
  ON "AppetiteStatement" ("organizationId", COALESCE("categoryId", ''))
  WHERE "isActive";

CREATE UNIQUE INDEX "AppetiteStatement_one_pending_per_scope"
  ON "AppetiteStatement" ("organizationId", COALESCE("categoryId", ''))
  WHERE "status" = 'PENDING_APPROVAL';

CREATE UNIQUE INDEX "ScoringModelVersion_one_pending_per_model"
  ON "ScoringModelVersion" ("scoringModelId")
  WHERE "status" = 'PENDING_APPROVAL';
