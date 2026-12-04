-- G22: vendor intake workflow tables and record-version arcs (ADR-043).

ALTER TABLE "EngagementAssessment" ADD COLUMN "vendorId" TEXT;

ALTER TABLE "RecordVersion" ADD COLUMN "vendorId" TEXT;

ALTER TABLE "WorkflowInstance" ADD COLUMN "vendorId" TEXT;

CREATE TABLE "VendorIntake" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "intakeAssessmentId" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "requestedAt" TIMESTAMPTZ(6) NOT NULL,
    "routingModelVersion" TEXT NOT NULL DEFAULT 'g22-routing-v1',
    "requiresSecurityAssessment" BOOLEAN NOT NULL DEFAULT true,
    "requiresPrivacyImpactAssessment" BOOLEAN NOT NULL DEFAULT false,
    "requiresLegalReview" BOOLEAN NOT NULL DEFAULT false,
    "intakeCompletedAt" TIMESTAMPTZ(6),
    "approvedRecordVersionId" TEXT,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "VendorIntake_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "VendorIntake_vendorId_key" ON "VendorIntake"("vendorId");
CREATE UNIQUE INDEX "VendorIntake_intakeAssessmentId_key" ON "VendorIntake"("intakeAssessmentId");
CREATE UNIQUE INDEX "VendorIntake_approvedRecordVersionId_key" ON "VendorIntake"("approvedRecordVersionId");
CREATE INDEX "VendorIntake_organizationId_requestedAt_idx" ON "VendorIntake"("organizationId", "requestedAt");

CREATE INDEX "EngagementAssessment_vendorId_idx" ON "EngagementAssessment"("vendorId");
CREATE UNIQUE INDEX "RecordVersion_vendorId_version_key" ON "RecordVersion"("vendorId", "version");
CREATE INDEX "WorkflowInstance_vendorId_idx" ON "WorkflowInstance"("vendorId");

ALTER TABLE "EngagementAssessment" ADD CONSTRAINT "EngagementAssessment_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "RecordVersion" ADD CONSTRAINT "RecordVersion_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VendorIntake" ADD CONSTRAINT "VendorIntake_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VendorIntake" ADD CONSTRAINT "VendorIntake_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VendorIntake" ADD CONSTRAINT "VendorIntake_intakeAssessmentId_fkey" FOREIGN KEY ("intakeAssessmentId") REFERENCES "EngagementAssessment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VendorIntake" ADD CONSTRAINT "VendorIntake_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VendorIntake" ADD CONSTRAINT "VendorIntake_approvedRecordVersionId_fkey" FOREIGN KEY ("approvedRecordVersionId") REFERENCES "RecordVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "RecordVersion" DROP CONSTRAINT "RecordVersion_subject_matches_type";
ALTER TABLE "RecordVersion" ADD CONSTRAINT "RecordVersion_subject_matches_type"
  CHECK (
    ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL_MAPPING') = ("mappingId" IS NOT NULL)
    AND ("subjectType" = 'STATEMENT_OF_APPLICABILITY') = ("soaId" IS NOT NULL)
    AND ("subjectType" = 'ASSESSMENT_TEMPLATE') = ("assessmentTemplateId" IS NOT NULL)
    AND ("subjectType" = 'ENGAGEMENT_ASSESSMENT') = ("engagementAssessmentId" IS NOT NULL)
    AND ("subjectType" = 'VENDOR') = ("vendorId" IS NOT NULL)
  );

ALTER TABLE "WorkflowInstance" DROP CONSTRAINT "WorkflowInstance_subject_matches_type";
ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_subject_matches_type"
  CHECK (
    ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL_MAPPING') = ("mappingId" IS NOT NULL)
    AND ("subjectType" = 'STATEMENT_OF_APPLICABILITY') = ("soaId" IS NOT NULL)
    AND ("subjectType" = 'ASSESSMENT_TEMPLATE') = ("assessmentTemplateId" IS NOT NULL)
    AND ("subjectType" = 'ENGAGEMENT_ASSESSMENT') = ("engagementAssessmentId" IS NOT NULL)
    AND ("subjectType" = 'VENDOR') = ("vendorId" IS NOT NULL)
  );

CREATE OR REPLACE FUNCTION vendor_intake_same_organization() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Vendor" v WHERE v."id" = NEW."vendorId" AND v."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Vendor intake must belong to the same organization as the vendor.' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "EngagementAssessment" e WHERE e."id" = NEW."intakeAssessmentId" AND e."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Vendor intake assessment must belong to the same organization.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER vendor_intake_same_organization
  BEFORE INSERT OR UPDATE ON "VendorIntake"
  FOR EACH ROW EXECUTE FUNCTION vendor_intake_same_organization();
