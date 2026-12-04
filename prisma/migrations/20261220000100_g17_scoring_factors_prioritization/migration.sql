-- G17: qualitative scoring depth, factor ratings, prioritization rules and assessment configuration.

-- AlterTable
ALTER TABLE "ScoringModel" ADD COLUMN "matrixSize" "ScoringMatrixSize" NOT NULL DEFAULT 'FIVE';

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN "activeRiskScoringModelId" TEXT;

-- AlterTable
ALTER TABLE "Risk" ADD COLUMN "treatmentPriority" "TreatmentPriorityLevel",
ADD COLUMN "treatmentPriorityScore" INTEGER,
ADD COLUMN "treatmentPriorityExplanation" TEXT,
ADD COLUMN "prioritizationRuleVersionId" TEXT,
ADD COLUMN "riskTrend" "RiskTrend";

-- CreateTable
CREATE TABLE "AssessmentFactorRating" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "kind" "AssessmentFactorKind" NOT NULL,
    "level" INTEGER NOT NULL,
    "riskAssessmentId" TEXT,
    "engagementAssessmentId" TEXT,

    CONSTRAINT "AssessmentFactorRating_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RiskScoringModelSelection" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "scoringModelId" TEXT NOT NULL,
    "status" "ChangeStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "changeSummary" TEXT,
    "createdById" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMPTZ(6),
    "rejectedById" TEXT,
    "rejectedAt" TIMESTAMPTZ(6),
    "decisionRationale" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RiskScoringModelSelection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PrioritizationRuleVersion" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "status" "ChangeStatus" NOT NULL DEFAULT 'DRAFT',
    "effectiveFrom" TIMESTAMPTZ(6) NOT NULL,
    "weights" JSONB NOT NULL,
    "changeSummary" TEXT,
    "createdById" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMPTZ(6),
    "rejectedById" TEXT,
    "rejectedAt" TIMESTAMPTZ(6),
    "decisionRationale" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PrioritizationRuleVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FindingRuleDefaultVersion" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "status" "ChangeStatus" NOT NULL DEFAULT 'DRAFT',
    "effectiveFrom" TIMESTAMPTZ(6) NOT NULL,
    "defaultSeverity" "FindingSeverity" NOT NULL DEFAULT 'MODERATE',
    "changeSummary" TEXT,
    "createdById" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMPTZ(6),
    "rejectedById" TEXT,
    "rejectedAt" TIMESTAMPTZ(6),
    "decisionRationale" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FindingRuleDefaultVersion_pkey" PRIMARY KEY ("id")
);

-- Indexes
CREATE UNIQUE INDEX "AssessmentFactorRating_riskAssessmentId_kind_key" ON "AssessmentFactorRating"("riskAssessmentId", "kind");
CREATE UNIQUE INDEX "AssessmentFactorRating_engagementAssessmentId_kind_key" ON "AssessmentFactorRating"("engagementAssessmentId", "kind");
CREATE INDEX "AssessmentFactorRating_organizationId_idx" ON "AssessmentFactorRating"("organizationId");

CREATE INDEX "RiskScoringModelSelection_organizationId_status_idx" ON "RiskScoringModelSelection"("organizationId", "status");

CREATE UNIQUE INDEX "PrioritizationRuleVersion_organizationId_version_key" ON "PrioritizationRuleVersion"("organizationId", "version");
CREATE INDEX "PrioritizationRuleVersion_organizationId_isActive_idx" ON "PrioritizationRuleVersion"("organizationId", "isActive");

CREATE UNIQUE INDEX "FindingRuleDefaultVersion_organizationId_version_key" ON "FindingRuleDefaultVersion"("organizationId", "version");
CREATE INDEX "FindingRuleDefaultVersion_organizationId_isActive_idx" ON "FindingRuleDefaultVersion"("organizationId", "isActive");

-- Foreign keys
ALTER TABLE "Organization" ADD CONSTRAINT "Organization_activeRiskScoringModelId_fkey" FOREIGN KEY ("activeRiskScoringModelId") REFERENCES "ScoringModel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Risk" ADD CONSTRAINT "Risk_prioritizationRuleVersionId_fkey" FOREIGN KEY ("prioritizationRuleVersionId") REFERENCES "PrioritizationRuleVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "AssessmentFactorRating" ADD CONSTRAINT "AssessmentFactorRating_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AssessmentFactorRating" ADD CONSTRAINT "AssessmentFactorRating_riskAssessmentId_fkey" FOREIGN KEY ("riskAssessmentId") REFERENCES "RiskAssessment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AssessmentFactorRating" ADD CONSTRAINT "AssessmentFactorRating_engagementAssessmentId_fkey" FOREIGN KEY ("engagementAssessmentId") REFERENCES "EngagementAssessment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "RiskScoringModelSelection" ADD CONSTRAINT "RiskScoringModelSelection_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RiskScoringModelSelection" ADD CONSTRAINT "RiskScoringModelSelection_scoringModelId_fkey" FOREIGN KEY ("scoringModelId") REFERENCES "ScoringModel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RiskScoringModelSelection" ADD CONSTRAINT "RiskScoringModelSelection_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "RiskScoringModelSelection" ADD CONSTRAINT "RiskScoringModelSelection_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "RiskScoringModelSelection" ADD CONSTRAINT "RiskScoringModelSelection_rejectedById_fkey" FOREIGN KEY ("rejectedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PrioritizationRuleVersion" ADD CONSTRAINT "PrioritizationRuleVersion_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PrioritizationRuleVersion" ADD CONSTRAINT "PrioritizationRuleVersion_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PrioritizationRuleVersion" ADD CONSTRAINT "PrioritizationRuleVersion_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PrioritizationRuleVersion" ADD CONSTRAINT "PrioritizationRuleVersion_rejectedById_fkey" FOREIGN KEY ("rejectedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "FindingRuleDefaultVersion" ADD CONSTRAINT "FindingRuleDefaultVersion_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FindingRuleDefaultVersion" ADD CONSTRAINT "FindingRuleDefaultVersion_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "FindingRuleDefaultVersion" ADD CONSTRAINT "FindingRuleDefaultVersion_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "FindingRuleDefaultVersion" ADD CONSTRAINT "FindingRuleDefaultVersion_rejectedById_fkey" FOREIGN KEY ("rejectedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill: point each organization at its existing scoring model (one model today).
UPDATE "Organization" o
SET "activeRiskScoringModelId" = (
  SELECT sm."id" FROM "ScoringModel" sm WHERE sm."organizationId" = o."id" ORDER BY sm."name" LIMIT 1
)
WHERE o."activeRiskScoringModelId" IS NULL;

-- Default prioritization and finding-rule defaults (version 1, active).
INSERT INTO "PrioritizationRuleVersion" (
  "id", "organizationId", "version", "isActive", "status", "effectiveFrom", "weights", "changeSummary"
)
SELECT
  gen_random_uuid()::text,
  o."id",
  1,
  true,
  'ACTIVE',
  o."createdAt",
  '{"residualScore":30,"appetiteExceedance":25,"crownJewelExposure":15,"riskVelocity":10,"riskPersistence":5,"riskProximity":5,"threatCapability":5,"threatIntent":5,"vulnerabilityExposure":5,"lowConfidence":10,"bandCriticalMin":75,"bandHighMin":50,"bandMediumMin":25}'::jsonb,
  'Initial default treatment prioritization weights.'
FROM "Organization" o
WHERE NOT EXISTS (SELECT 1 FROM "PrioritizationRuleVersion" p WHERE p."organizationId" = o."id");

INSERT INTO "FindingRuleDefaultVersion" (
  "id", "organizationId", "version", "isActive", "status", "effectiveFrom", "defaultSeverity", "changeSummary"
)
SELECT
  gen_random_uuid()::text,
  o."id",
  1,
  true,
  'ACTIVE',
  o."createdAt",
  'MODERATE',
  'Initial default severity for generated assessment findings.'
FROM "Organization" o
WHERE NOT EXISTS (SELECT 1 FROM "FindingRuleDefaultVersion" f WHERE f."organizationId" = o."id");

-- Integrity checks (written by hand)
ALTER TABLE "AssessmentFactorRating" ADD CONSTRAINT "AssessmentFactorRating_level_range"
  CHECK ("level" BETWEEN 1 AND 5);

ALTER TABLE "AssessmentFactorRating" ADD CONSTRAINT "AssessmentFactorRating_exactly_one_parent"
  CHECK (
    ("riskAssessmentId" IS NOT NULL AND "engagementAssessmentId" IS NULL)
    OR ("riskAssessmentId" IS NULL AND "engagementAssessmentId" IS NOT NULL)
  );

ALTER TABLE "PrioritizationRuleVersion" ADD CONSTRAINT "PrioritizationRuleVersion_active_matches_status"
  CHECK ("isActive" = ("status" = 'ACTIVE'));

ALTER TABLE "PrioritizationRuleVersion" ADD CONSTRAINT "PrioritizationRuleVersion_approval_segregation_of_duties"
  CHECK ("status" <> 'ACTIVE' OR "createdById" IS NULL OR ("approvedById" IS NOT NULL AND "approvedById" <> "createdById"));

ALTER TABLE "PrioritizationRuleVersion" ADD CONSTRAINT "PrioritizationRuleVersion_rejection_recorded"
  CHECK ("status" <> 'REJECTED' OR ("rejectedById" IS NOT NULL AND "rejectedAt" IS NOT NULL AND ("createdById" IS NULL OR "rejectedById" <> "createdById")));

ALTER TABLE "FindingRuleDefaultVersion" ADD CONSTRAINT "FindingRuleDefaultVersion_active_matches_status"
  CHECK ("isActive" = ("status" = 'ACTIVE'));

ALTER TABLE "FindingRuleDefaultVersion" ADD CONSTRAINT "FindingRuleDefaultVersion_approval_segregation_of_duties"
  CHECK ("status" <> 'ACTIVE' OR "createdById" IS NULL OR ("approvedById" IS NOT NULL AND "approvedById" <> "createdById"));

ALTER TABLE "FindingRuleDefaultVersion" ADD CONSTRAINT "FindingRuleDefaultVersion_rejection_recorded"
  CHECK ("status" <> 'REJECTED' OR ("rejectedById" IS NOT NULL AND "rejectedAt" IS NOT NULL AND ("createdById" IS NULL OR "rejectedById" <> "createdById")));

ALTER TABLE "RiskScoringModelSelection" ADD CONSTRAINT "RiskScoringModelSelection_approval_segregation_of_duties"
  CHECK ("status" <> 'ACTIVE' OR "createdById" IS NULL OR ("approvedById" IS NOT NULL AND "approvedById" <> "createdById"));

ALTER TABLE "RiskScoringModelSelection" ADD CONSTRAINT "RiskScoringModelSelection_rejection_recorded"
  CHECK ("status" <> 'REJECTED' OR ("rejectedById" IS NOT NULL AND "rejectedAt" IS NOT NULL AND ("createdById" IS NULL OR "rejectedById" <> "createdById")));

CREATE UNIQUE INDEX "PrioritizationRuleVersion_one_active_per_org"
  ON "PrioritizationRuleVersion" ("organizationId")
  WHERE "isActive";

CREATE UNIQUE INDEX "PrioritizationRuleVersion_one_pending_per_org"
  ON "PrioritizationRuleVersion" ("organizationId")
  WHERE "status" = 'PENDING_APPROVAL';

CREATE UNIQUE INDEX "FindingRuleDefaultVersion_one_active_per_org"
  ON "FindingRuleDefaultVersion" ("organizationId")
  WHERE "isActive";

CREATE UNIQUE INDEX "FindingRuleDefaultVersion_one_pending_per_org"
  ON "FindingRuleDefaultVersion" ("organizationId")
  WHERE "status" = 'PENDING_APPROVAL';

CREATE UNIQUE INDEX "RiskScoringModelSelection_one_pending_per_org"
  ON "RiskScoringModelSelection" ("organizationId")
  WHERE "status" = 'PENDING_APPROVAL';

CREATE OR REPLACE FUNCTION assessment_factor_rating_integrity() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."riskAssessmentId" IS DISTINCT FROM OLD."riskAssessmentId"
     OR NEW."engagementAssessmentId" IS DISTINCT FROM OLD."engagementAssessmentId" THEN
    IF NEW."riskAssessmentId" IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM "RiskAssessment" ra WHERE ra."id" = NEW."riskAssessmentId" AND ra."organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'A factor rating belongs to its organization''s risk assessment.';
    END IF;
    IF NEW."engagementAssessmentId" IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM "EngagementAssessment" ea WHERE ea."id" = NEW."engagementAssessmentId" AND ea."organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'A factor rating belongs to its organization''s engagement assessment.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER assessment_factor_rating_integrity
  BEFORE INSERT OR UPDATE ON "AssessmentFactorRating"
  FOR EACH ROW EXECUTE FUNCTION assessment_factor_rating_integrity();