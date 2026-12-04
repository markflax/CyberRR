-- G23: vendor due diligence evidence, attestations, finding links and licensed questionnaires (ADR-044).

ALTER TABLE "AssessmentTemplate" ADD COLUMN "requiresLicenceAttestation" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "EvidenceLink" ADD COLUMN "vendorId" TEXT;

ALTER TABLE "FindingLink" ADD COLUMN "vendorId" TEXT;

CREATE TABLE "EvidenceAttestationDetail" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "evidenceId" TEXT NOT NULL,
    "documentKind" "VendorDueDiligenceKind" NOT NULL,
    "issuedOn" DATE,
    "expiresOn" DATE,
    "scope" TEXT,
    "limitations" TEXT,
    "diligenceReviewStatus" "EvidenceReviewStatus",
    "diligenceReviewerId" TEXT,
    "diligenceReviewedAt" TIMESTAMPTZ(6),
    "diligenceReviewNote" TEXT,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "EvidenceAttestationDetail_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EvidenceAttestationDetail_evidenceId_key" ON "EvidenceAttestationDetail"("evidenceId");
CREATE INDEX "EvidenceAttestationDetail_organizationId_expiresOn_idx" ON "EvidenceAttestationDetail"("organizationId", "expiresOn");

CREATE INDEX "EvidenceLink_vendorId_idx" ON "EvidenceLink"("vendorId");
CREATE UNIQUE INDEX "EvidenceLink_evidenceId_vendorId_key" ON "EvidenceLink"("evidenceId", "vendorId");

CREATE INDEX "FindingLink_organizationId_vendorId_idx" ON "FindingLink"("organizationId", "vendorId");
CREATE UNIQUE INDEX "FindingLink_findingId_vendorId_key" ON "FindingLink"("findingId", "vendorId");

ALTER TABLE "EvidenceLink" ADD CONSTRAINT "EvidenceLink_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FindingLink" ADD CONSTRAINT "FindingLink_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EvidenceAttestationDetail" ADD CONSTRAINT "EvidenceAttestationDetail_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EvidenceAttestationDetail" ADD CONSTRAINT "EvidenceAttestationDetail_evidenceId_fkey" FOREIGN KEY ("evidenceId") REFERENCES "Evidence"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EvidenceAttestationDetail" ADD CONSTRAINT "EvidenceAttestationDetail_diligenceReviewerId_fkey" FOREIGN KEY ("diligenceReviewerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "EvidenceLink" DROP CONSTRAINT "EvidenceLink_subject_matches_type";
ALTER TABLE "EvidenceLink" ADD CONSTRAINT "EvidenceLink_subject_matches_type"
  CHECK (
    ("subjectType" = 'EXCEPTION') = ("exceptionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL') = ("controlId" IS NOT NULL)
    AND ("subjectType" = 'ASSESSMENT_CONTROL') = ("assessmentControlId" IS NOT NULL)
    AND ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND ("subjectType" = 'ENGAGEMENT_ASSESSMENT') = ("engagementAssessmentId" IS NOT NULL)
    AND ("subjectType" = 'VENDOR') = ("vendorId" IS NOT NULL)
    AND length(btrim("role")) > 0
  );

ALTER TABLE "FindingLink" DROP CONSTRAINT "FindingLink_target_matches_type";
ALTER TABLE "FindingLink" ADD CONSTRAINT "FindingLink_target_matches_type"
  CHECK (
    ("targetType" = 'RISK') = ("riskId" IS NOT NULL)
    AND ("targetType" = 'CONTROL') = ("controlId" IS NOT NULL)
    AND ("targetType" = 'EXCEPTION') = ("exceptionId" IS NOT NULL)
    AND ("targetType" = 'ASSET') = ("assetId" IS NOT NULL)
    AND ("targetType" = 'VENDOR') = ("vendorId" IS NOT NULL)
  );

ALTER TABLE "EvidenceAttestationDetail" ADD CONSTRAINT "EvidenceAttestationDetail_reviewer_not_uploader"
  CHECK (
    "diligenceReviewStatus" IS NULL
    OR "diligenceReviewerId" IS NOT NULL
  );

ALTER TABLE "EvidenceAttestationDetail" ADD CONSTRAINT "EvidenceAttestationDetail_rejection_explained"
  CHECK (
    "diligenceReviewStatus" IS DISTINCT FROM 'REJECTED'
    OR length(btrim(coalesce("diligenceReviewNote", ''))) >= 10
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
  IF NEW."vendorId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Vendor" WHERE "id" = NEW."vendorId" AND "organizationId" = NEW."organizationId") THEN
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
     OR NEW."vendorId" IS DISTINCT FROM OLD."vendorId"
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
     OR (NEW."assetId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Asset" WHERE "id" = NEW."assetId" AND "organizationId" = NEW."organizationId"))
     OR (NEW."vendorId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Vendor" WHERE "id" = NEW."vendorId" AND "organizationId" = NEW."organizationId")) THEN
    RAISE EXCEPTION 'A finding link joins records of one organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION evidence_attestation_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Evidence" WHERE "id" = NEW."evidenceId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Attestation detail belongs to evidence of the same organization.';
  END IF;
  IF NEW."diligenceReviewerId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "User" WHERE "id" = NEW."diligenceReviewerId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Attestation reviewer belongs to the organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER evidence_attestation_integrity
  BEFORE INSERT OR UPDATE ON "EvidenceAttestationDetail"
  FOR EACH ROW EXECUTE FUNCTION evidence_attestation_integrity();

REVOKE DELETE ON "EvidenceAttestationDetail" FROM crip_app;