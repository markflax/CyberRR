-- G16 automated findings and proposed risks (ADR-037). An assessment's finding rules are evaluated
-- on submission and on approval; each matching rule creates one PROPOSED finding citing the rule,
-- the question and the answer. A person accepts it (to OPEN), merges it into an existing finding,
-- or dismisses it with a reason. Additive: new nullable columns on "Finding", checks, one partial
-- unique index and triggers. The rollback is prisma/rollback/20261219000100_finding_rules_runtime.sql.

-- AlterTable
ALTER TABLE "Finding" ADD COLUMN     "assessmentId" TEXT,
ADD COLUMN     "assessmentQuestionKey" TEXT,
ADD COLUMN     "assessmentRuleKey" TEXT,
ADD COLUMN     "generatedFromVersion" INTEGER,
ADD COLUMN     "generation" JSONB,
ADD COLUMN     "lastEvaluatedVersion" INTEGER,
ADD COLUMN     "mergedIntoId" TEXT,
ADD COLUMN     "ruleStillMatches" BOOLEAN,
ADD COLUMN     "triageExcludedIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "triageReason" TEXT,
ADD COLUMN     "triagedAt" TIMESTAMPTZ(6),
ADD COLUMN     "triagedById" TEXT;

-- CreateIndex
CREATE INDEX "Finding_assessmentId_idx" ON "Finding"("assessmentId");

-- CreateIndex
CREATE INDEX "Finding_mergedIntoId_idx" ON "Finding"("mergedIntoId");

-- AddForeignKey
ALTER TABLE "Finding" ADD CONSTRAINT "Finding_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "Assessment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Finding" ADD CONSTRAINT "Finding_triagedById_fkey" FOREIGN KEY ("triagedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Finding" ADD CONSTRAINT "Finding_mergedIntoId_fkey" FOREIGN KEY ("mergedIntoId") REFERENCES "Finding"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- One finding per assessment and rule, whatever its status: re-evaluating a submission, or
-- resubmitting, never creates a second one.
CREATE UNIQUE INDEX "Finding_one_per_assessment_rule" ON "Finding"("assessmentId", "assessmentRuleKey") WHERE "assessmentId" IS NOT NULL;

-- A generated finding carries its whole citation; a finding recorded by hand carries none.
ALTER TABLE "Finding" ADD CONSTRAINT "Finding_generation_complete" CHECK (
  ("assessmentId" IS NULL) = ("assessmentRuleKey" IS NULL)
  AND ("assessmentId" IS NULL) = ("assessmentQuestionKey" IS NULL)
  AND ("assessmentId" IS NULL) = ("generation" IS NULL)
  AND ("assessmentId" IS NULL) = ("generatedFromVersion" IS NULL)
  AND ("assessmentId" IS NULL) = ("lastEvaluatedVersion" IS NULL)
  AND ("assessmentId" IS NULL) = ("ruleStillMatches" IS NULL)
  AND ("assessmentId" IS NULL OR "source" = 'ASSESSMENT')
);

-- Proposed, dismissed and merged apply only to generated findings. A generated finding that is no
-- longer proposed records who triaged it and when; dismissing and merging record a reason.
ALTER TABLE "Finding" ADD CONSTRAINT "Finding_triage_matches_status" CHECK (
  ("status" NOT IN ('PROPOSED', 'DISMISSED', 'MERGED') OR "assessmentId" IS NOT NULL)
  AND ("triagedAt" IS NULL) = ("triagedById" IS NULL)
  AND ("status" <> 'PROPOSED' OR "triagedAt" IS NULL)
  AND ("assessmentId" IS NULL OR "status" = 'PROPOSED' OR "triagedAt" IS NOT NULL)
  AND ("assessmentId" IS NOT NULL OR ("triagedAt" IS NULL AND "triageReason" IS NULL))
  AND ("status" = 'MERGED') = ("mergedIntoId" IS NOT NULL)
  AND ("status" NOT IN ('DISMISSED', 'MERGED') OR btrim(COALESCE("triageReason", '')) <> '')
  AND ("mergedIntoId" IS NULL OR "mergedIntoId" <> "id")
);

-- Segregation of duties: the assessment's submitter, answerers and owner do not triage what their
-- own answers generated.
ALTER TABLE "Finding" ADD CONSTRAINT "Finding_triager_not_excluded" CHECK (
  "triagedById" IS NULL OR NOT ("triagedById" = ANY (COALESCE("triageExcludedIds", ARRAY[]::TEXT[])))
);

-- Replaces the G11 function: adds the generation and triage rules.
CREATE OR REPLACE FUNCTION finding_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId")
     OR (NEW."ownerId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."ownerId" AND "organizationId" = NEW."organizationId"))
     OR (NEW."closedById" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."closedById" AND "organizationId" = NEW."organizationId"))
     OR (NEW."triagedById" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."triagedById" AND "organizationId" = NEW."organizationId")) THEN
    RAISE EXCEPTION 'A finding names people of its organization.';
  END IF;
  IF (NEW."businessUnitId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "BusinessUnit" WHERE "id" = NEW."businessUnitId" AND "organizationId" = NEW."organizationId"))
     OR (NEW."legalEntityId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "LegalEntity" WHERE "id" = NEW."legalEntityId" AND "organizationId" = NEW."organizationId"))
     OR (NEW."regionId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Region" WHERE "id" = NEW."regionId" AND "organizationId" = NEW."organizationId")) THEN
    RAISE EXCEPTION 'A finding is scoped to its own organization''s structure.';
  END IF;
  IF NEW."assessmentId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Assessment" WHERE "id" = NEW."assessmentId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A finding is generated by an assessment of its own organization.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."assessmentId" IS NULL AND NEW."status" <> 'OPEN' THEN
      RAISE EXCEPTION 'A finding starts open.';
    END IF;
    IF NEW."assessmentId" IS NOT NULL AND NEW."status" <> 'PROPOSED' THEN
      RAISE EXCEPTION 'A finding generated by an assessment starts proposed.';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."findingNumber" IS DISTINCT FROM OLD."findingNumber"
     OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'A finding keeps its organization, number and author.';
  END IF;
  IF NEW."assessmentId" IS DISTINCT FROM OLD."assessmentId"
     OR NEW."assessmentRuleKey" IS DISTINCT FROM OLD."assessmentRuleKey"
     OR NEW."assessmentQuestionKey" IS DISTINCT FROM OLD."assessmentQuestionKey"
     OR NEW."generation" IS DISTINCT FROM OLD."generation"
     OR NEW."generatedFromVersion" IS DISTINCT FROM OLD."generatedFromVersion" THEN
    RAISE EXCEPTION 'What generated a finding is never changed.';
  END IF;
  IF OLD."status" IN ('DISMISSED', 'MERGED') THEN
    RAISE EXCEPTION 'A dismissed or merged finding is final.';
  END IF;
  IF OLD."triagedAt" IS NOT NULL AND (
       NEW."triagedAt" IS DISTINCT FROM OLD."triagedAt"
    OR NEW."triagedById" IS DISTINCT FROM OLD."triagedById"
    OR NEW."triageReason" IS DISTINCT FROM OLD."triageReason"
    OR NEW."mergedIntoId" IS DISTINCT FROM OLD."mergedIntoId") THEN
    RAISE EXCEPTION 'A triage decision is never changed.';
  END IF;
  IF NEW."status" IS DISTINCT FROM OLD."status" THEN
    IF OLD."status" = 'PROPOSED' AND NEW."status" NOT IN ('OPEN', 'DISMISSED', 'MERGED') THEN
      RAISE EXCEPTION 'A proposed finding is accepted, merged or dismissed.';
    END IF;
    IF OLD."status" <> 'PROPOSED' AND NEW."status" IN ('PROPOSED', 'DISMISSED', 'MERGED') THEN
      RAISE EXCEPTION 'Only a proposed finding is merged or dismissed, and no finding returns to proposed.';
    END IF;
  END IF;
  IF NEW."triageExcludedIds" IS DISTINCT FROM OLD."triageExcludedIds" AND NOT (OLD."status" = 'PROPOSED' AND NEW."status" = 'PROPOSED') THEN
    RAISE EXCEPTION 'Who may not triage a finding changes only while it is proposed.';
  END IF;
  IF NEW."mergedIntoId" IS NOT NULL AND OLD."mergedIntoId" IS NULL
     AND NOT EXISTS (SELECT 1 FROM "Finding" WHERE "id" = NEW."mergedIntoId" AND "organizationId" = NEW."organizationId" AND "status" IN ('OPEN', 'IN_REMEDIATION')) THEN
    RAISE EXCEPTION 'A finding is merged into an open finding of its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Remediation is planned on accepted findings only.
CREATE OR REPLACE FUNCTION remediation_finding_triaged() RETURNS trigger AS $$
BEGIN
  IF NEW."findingId" IS NOT NULL AND EXISTS (SELECT 1 FROM "Finding" WHERE "id" = NEW."findingId" AND "status" IN ('PROPOSED', 'DISMISSED', 'MERGED')) THEN
    RAISE EXCEPTION 'Remediation is planned on an accepted finding.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER remediation_finding_triaged
  BEFORE INSERT ON "RemediationAction"
  FOR EACH ROW EXECUTE FUNCTION remediation_finding_triaged();

-- A dismissed or merged finding gains no links, and a risk is proposed only from an accepted one.
CREATE OR REPLACE FUNCTION finding_link_triaged() RETURNS trigger AS $$
DECLARE
  current_status "FindingStatus";
BEGIN
  SELECT "status" INTO current_status FROM "Finding" WHERE "id" = NEW."findingId";
  IF current_status IN ('DISMISSED', 'MERGED') THEN
    RAISE EXCEPTION 'A dismissed or merged finding is final.';
  END IF;
  IF current_status = 'PROPOSED' AND NEW."relation" = 'PROPOSED_RISK' THEN
    RAISE EXCEPTION 'A risk is proposed only from an accepted finding.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER finding_link_triaged
  BEFORE INSERT ON "FindingLink"
  FOR EACH ROW EXECUTE FUNCTION finding_link_triaged();
