-- G16: runtime evaluation of assessment template finding rules.

CREATE TABLE "EngagementAssessmentFinding" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "engagementAssessmentId" TEXT NOT NULL,
    "findingId" TEXT NOT NULL,
    "ruleName" TEXT NOT NULL,
    "questionKey" TEXT,
    "citedAnswer" JSONB,
    "evaluatedRecordVersionId" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "EngagementAssessmentFinding_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EngagementAssessmentFinding_engagementAssessmentId_ruleName_key" ON "EngagementAssessmentFinding"("engagementAssessmentId", "ruleName");
CREATE INDEX "EngagementAssessmentFinding_organizationId_findingId_idx" ON "EngagementAssessmentFinding"("organizationId", "findingId");

ALTER TABLE "EngagementAssessmentFinding" ADD CONSTRAINT "EngagementAssessmentFinding_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EngagementAssessmentFinding" ADD CONSTRAINT "EngagementAssessmentFinding_engagementAssessmentId_fkey" FOREIGN KEY ("engagementAssessmentId") REFERENCES "EngagementAssessment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EngagementAssessmentFinding" ADD CONSTRAINT "EngagementAssessmentFinding_findingId_fkey" FOREIGN KEY ("findingId") REFERENCES "Finding"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EngagementAssessmentFinding" ADD CONSTRAINT "EngagementAssessmentFinding_evaluatedRecordVersionId_fkey" FOREIGN KEY ("evaluatedRecordVersionId") REFERENCES "RecordVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "EngagementAssessmentFinding" ADD CONSTRAINT "EngagementAssessmentFinding_rule_name_valid"
  CHECK (length(btrim("ruleName")) BETWEEN 1 AND 200);

-- Dismissed and closed findings both record closure; proposed findings do not.
ALTER TABLE "Finding" DROP CONSTRAINT "Finding_closure_matches_status";
ALTER TABLE "Finding" ADD CONSTRAINT "Finding_closure_matches_status"
  CHECK (
    CASE
      WHEN "status" IN ('CLOSED', 'DISMISSED') THEN
        "closedAt" IS NOT NULL AND "closedById" IS NOT NULL
        AND "closureReason" IS NOT NULL AND length(btrim("closureReason")) > 0
      ELSE
        "closedAt" IS NULL AND "closedById" IS NULL AND "closureReason" IS NULL
    END
  );

CREATE OR REPLACE FUNCTION finding_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId")
     OR (NEW."ownerId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."ownerId" AND "organizationId" = NEW."organizationId"))
     OR (NEW."closedById" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."closedById" AND "organizationId" = NEW."organizationId")) THEN
    RAISE EXCEPTION 'A finding names people of its organization.';
  END IF;
  IF (NEW."businessUnitId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "BusinessUnit" WHERE "id" = NEW."businessUnitId" AND "organizationId" = NEW."organizationId"))
     OR (NEW."legalEntityId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "LegalEntity" WHERE "id" = NEW."legalEntityId" AND "organizationId" = NEW."organizationId"))
     OR (NEW."regionId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Region" WHERE "id" = NEW."regionId" AND "organizationId" = NEW."organizationId")) THEN
    RAISE EXCEPTION 'A finding is scoped to its own organization''s structure.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" NOT IN ('OPEN', 'PROPOSED') THEN
      RAISE EXCEPTION 'A finding starts open or proposed.';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."findingNumber" IS DISTINCT FROM OLD."findingNumber"
     OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'A finding keeps its organization, number and author.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION engagement_assessment_finding_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (
       SELECT 1 FROM "EngagementAssessment" ea
       WHERE ea."id" = NEW."engagementAssessmentId" AND ea."organizationId" = NEW."organizationId")
     OR NOT EXISTS (
       SELECT 1 FROM "Finding" f
       WHERE f."id" = NEW."findingId" AND f."organizationId" = NEW."organizationId")
     OR (NEW."evaluatedRecordVersionId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "RecordVersion" rv
       WHERE rv."id" = NEW."evaluatedRecordVersionId" AND rv."organizationId" = NEW."organizationId")) THEN
    RAISE EXCEPTION 'An assessment finding citation joins records of one organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER engagement_assessment_finding_integrity
  BEFORE INSERT OR UPDATE ON "EngagementAssessmentFinding"
  FOR EACH ROW EXECUTE FUNCTION engagement_assessment_finding_integrity();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crip_app') THEN
    REVOKE DELETE, TRUNCATE ON "EngagementAssessmentFinding" FROM crip_app;
  END IF;
END
$$;