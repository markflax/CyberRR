-- G23 vendor due diligence rollback (ADR-044).

DROP TRIGGER IF EXISTS evidence_attestation_integrity ON "EvidenceAttestationDetail";
DROP FUNCTION IF EXISTS evidence_attestation_integrity();

DELETE FROM "EvidenceAttestationDetail";
DELETE FROM "EvidenceLink" WHERE "subjectType" = 'VENDOR';
DELETE FROM "FindingLink" WHERE "targetType" = 'VENDOR';

DROP TABLE IF EXISTS "EvidenceAttestationDetail";

ALTER TABLE "AssessmentTemplate" DROP COLUMN IF EXISTS "requiresLicenceAttestation";

ALTER TABLE "EvidenceLink" DROP CONSTRAINT IF EXISTS "EvidenceLink_vendorId_fkey";
DROP INDEX IF EXISTS "EvidenceLink_evidenceId_vendorId_key";
DROP INDEX IF EXISTS "EvidenceLink_vendorId_idx";
ALTER TABLE "EvidenceLink" DROP COLUMN IF EXISTS "vendorId";

ALTER TABLE "FindingLink" DROP CONSTRAINT IF EXISTS "FindingLink_vendorId_fkey";
DROP INDEX IF EXISTS "FindingLink_findingId_vendorId_key";
DROP INDEX IF EXISTS "FindingLink_organizationId_vendorId_idx";
ALTER TABLE "FindingLink" DROP COLUMN IF EXISTS "vendorId";

ALTER TABLE "EvidenceLink" DROP CONSTRAINT IF EXISTS "EvidenceLink_subject_matches_type";
ALTER TABLE "EvidenceLink" ADD CONSTRAINT "EvidenceLink_subject_matches_type"
  CHECK (
    ("subjectType" = 'EXCEPTION') = ("exceptionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL') = ("controlId" IS NOT NULL)
    AND ("subjectType" = 'ASSESSMENT_CONTROL') = ("assessmentControlId" IS NOT NULL)
    AND ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND ("subjectType" = 'ENGAGEMENT_ASSESSMENT') = ("engagementAssessmentId" IS NOT NULL)
    AND length(btrim("role")) > 0
  );

ALTER TABLE "FindingLink" DROP CONSTRAINT IF EXISTS "FindingLink_target_matches_type";
ALTER TABLE "FindingLink" ADD CONSTRAINT "FindingLink_target_matches_type"
  CHECK (
    num_nonnulls("riskId", "controlId", "exceptionId", "assetId") = 1
    AND ("targetType" = 'RISK') = ("riskId" IS NOT NULL)
    AND ("targetType" = 'CONTROL') = ("controlId" IS NOT NULL)
    AND ("targetType" = 'EXCEPTION') = ("exceptionId" IS NOT NULL)
    AND ("targetType" = 'ASSET') = ("assetId" IS NOT NULL)
  );

CREATE OR REPLACE FUNCTION evidence_link_same_organization() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Evidence" WHERE "id" = NEW."evidenceId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Evidence can only be linked within its organization.';
  END IF;
  IF NEW."exceptionId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Exception" WHERE "id" = NEW."exceptionId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Evidence can only be linked to a record in its organization.';
  END IF;
  IF NEW."controlId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Control" WHERE "id" = NEW."controlId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Evidence can only be linked to a record in its organization.';
  END IF;
  IF NEW."assessmentControlId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "AssessmentControl" ac
         JOIN "RiskAssessment" a ON a."id" = ac."assessmentId"
        WHERE ac."id" = NEW."assessmentControlId" AND a."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Evidence can only be linked to a record in its organization.';
  END IF;
  IF NEW."policyVersionId" IS NOT NULL THEN
    IF NOT EXISTS (
         SELECT 1 FROM "PolicyVersion" WHERE "id" = NEW."policyVersionId" AND "organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'Evidence can only be linked to a record in its organization.';
    END IF;
    IF NOT EXISTS (
         SELECT 1 FROM "PolicyVersion" WHERE "id" = NEW."policyVersionId" AND "status" IN ('DRAFT', 'IN_REVIEW')) THEN
      RAISE EXCEPTION 'Evidence is attached to a policy version only before it is approved.';
    END IF;
  END IF;
  IF NEW."engagementAssessmentId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "EngagementAssessment" WHERE "id" = NEW."engagementAssessmentId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Evidence can only be linked to a record in its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION evidence_link_integrity() RETURNS trigger AS $$
BEGIN
  IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."evidenceId" IS DISTINCT FROM OLD."evidenceId"
     OR NEW."subjectType" IS DISTINCT FROM OLD."subjectType"
     OR NEW."exceptionId" IS DISTINCT FROM OLD."exceptionId"
     OR NEW."controlId" IS DISTINCT FROM OLD."controlId"
     OR NEW."assessmentControlId" IS DISTINCT FROM OLD."assessmentControlId"
     OR NEW."policyVersionId" IS DISTINCT FROM OLD."policyVersionId"
     OR NEW."engagementAssessmentId" IS DISTINCT FROM OLD."engagementAssessmentId"
     OR NEW."role" IS DISTINCT FROM OLD."role"
     OR NEW."subjectVersion" IS DISTINCT FROM OLD."subjectVersion"
     OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'An evidence link cannot be changed except for its required flag.';
  END IF;
  IF NEW."required" AND NOT OLD."required"
     AND EXISTS (SELECT 1 FROM "Evidence" WHERE "id" = NEW."evidenceId" AND "supersededAt" IS NOT NULL) THEN
    RAISE EXCEPTION 'Superseded evidence cannot be marked as required.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION finding_link_integrity() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."relation" = 'PROPOSED_RISK' THEN
      RAISE EXCEPTION 'The link to a risk proposed from a finding is kept.';
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'A finding link is never edited; remove it and link again.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "Finding" WHERE "id" = NEW."findingId" AND "organizationId" = NEW."organizationId")
     OR NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId")
     OR (NEW."riskId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Risk" WHERE "id" = NEW."riskId" AND "organizationId" = NEW."organizationId"))
     OR (NEW."controlId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Control" WHERE "id" = NEW."controlId" AND "organizationId" = NEW."organizationId"))
     OR (NEW."exceptionId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Exception" WHERE "id" = NEW."exceptionId" AND "organizationId" = NEW."organizationId"))
     OR (NEW."assetId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Asset" WHERE "id" = NEW."assetId" AND "organizationId" = NEW."organizationId")) THEN
    RAISE EXCEPTION 'A finding link joins records of one organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;