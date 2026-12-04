DROP TRIGGER IF EXISTS engagement_assessment_finding_integrity ON "EngagementAssessmentFinding";
DROP FUNCTION IF EXISTS engagement_assessment_finding_integrity();
DROP TABLE IF EXISTS "EngagementAssessmentFinding";

-- G16 statuses are not representable under the pre-G16 closure check; fold them into OPEN/CLOSED.
UPDATE "Finding"
SET "status" = 'OPEN', "closedAt" = NULL, "closedById" = NULL, "closureReason" = NULL
WHERE "status" = 'PROPOSED';
UPDATE "Finding" SET "status" = 'CLOSED' WHERE "status" = 'DISMISSED';

ALTER TABLE "Finding" DROP CONSTRAINT "Finding_closure_matches_status";
ALTER TABLE "Finding" ADD CONSTRAINT "Finding_closure_matches_status"
  CHECK (
    ("status" = 'CLOSED') = (
      "closedAt" IS NOT NULL AND "closedById" IS NOT NULL
      AND "closureReason" IS NOT NULL AND length(btrim("closureReason")) > 0
    )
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
    IF NEW."status" <> 'OPEN' THEN
      RAISE EXCEPTION 'A finding starts open.';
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