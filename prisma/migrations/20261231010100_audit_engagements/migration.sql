-- G30: Audit engagements, requests, auditor access and management responses (ADR-051).

CREATE TABLE "AuditEngagement" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "engagementNumber" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "auditType" "AuditType" NOT NULL,
    "scopeDescription" TEXT NOT NULL,
    "auditorFirm" TEXT NOT NULL,
    "auditorLeadName" TEXT,
    "ownerId" TEXT NOT NULL,
    "periodStart" DATE NOT NULL,
    "periodEnd" DATE NOT NULL,
    "startOn" DATE,
    "completedOn" DATE,
    "status" "AuditEngagementStatus" NOT NULL DEFAULT 'PLANNED',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "AuditEngagement_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AuditRequest" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "engagementId" TEXT NOT NULL,
    "requestNumber" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "submissionStatus" "AuditRequestSubmissionStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "reviewStatus" "AuditRequestReviewStatus" NOT NULL DEFAULT 'PENDING',
    "ownerId" TEXT NOT NULL,
    "dueOn" DATE NOT NULL,
    "waivedReason" TEXT,
    "submittedAt" TIMESTAMPTZ(6),
    "reviewedAt" TIMESTAMPTZ(6),
    "reviewerId" TEXT,
    "reviewNotes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "AuditRequest_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AuditFindingDetail" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "findingId" TEXT NOT NULL,
    "engagementId" TEXT NOT NULL,
    "auditRequestId" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditFindingDetail_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ManagementResponse" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "findingId" TEXT NOT NULL,
    "disposition" "ManagementResponseDisposition" NOT NULL,
    "responseText" TEXT NOT NULL,
    "managementOwnerId" TEXT NOT NULL,
    "respondedOn" DATE NOT NULL,
    "remediationCommitment" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "ManagementResponse_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AuditorAccessGrant" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "engagementId" TEXT NOT NULL,
    "inviteeEmail" TEXT NOT NULL,
    "granteeUserId" TEXT,
    "tokenHash" TEXT NOT NULL,
    "status" "AuditorAccessGrantStatus" NOT NULL DEFAULT 'PENDING',
    "validFrom" TIMESTAMPTZ(6) NOT NULL,
    "validUntil" TIMESTAMPTZ(6) NOT NULL,
    "acceptedAt" TIMESTAMPTZ(6),
    "revokedAt" TIMESTAMPTZ(6),
    "revokedById" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "AuditorAccessGrant_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AuditorAccessScopeEntry" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "grantId" TEXT NOT NULL,
    "recordType" "AuditorScopedRecordType" NOT NULL,
    "recordId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditorAccessScopeEntry_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "EvidenceLink" ADD COLUMN "auditRequestId" TEXT;

ALTER TABLE "RemediationAction" ADD COLUMN "auditRequestId" TEXT;

CREATE UNIQUE INDEX "AuditEngagement_organizationId_engagementNumber_key" ON "AuditEngagement"("organizationId", "engagementNumber");
CREATE INDEX "AuditEngagement_organizationId_status_idx" ON "AuditEngagement"("organizationId", "status");
CREATE INDEX "AuditEngagement_organizationId_ownerId_idx" ON "AuditEngagement"("organizationId", "ownerId");

CREATE UNIQUE INDEX "AuditRequest_organizationId_requestNumber_key" ON "AuditRequest"("organizationId", "requestNumber");
CREATE INDEX "AuditRequest_organizationId_engagementId_idx" ON "AuditRequest"("organizationId", "engagementId");
CREATE INDEX "AuditRequest_organizationId_ownerId_dueOn_idx" ON "AuditRequest"("organizationId", "ownerId", "dueOn");

CREATE UNIQUE INDEX "AuditFindingDetail_findingId_key" ON "AuditFindingDetail"("findingId");
CREATE INDEX "AuditFindingDetail_organizationId_engagementId_idx" ON "AuditFindingDetail"("organizationId", "engagementId");

CREATE UNIQUE INDEX "ManagementResponse_findingId_key" ON "ManagementResponse"("findingId");
CREATE INDEX "ManagementResponse_organizationId_managementOwnerId_idx" ON "ManagementResponse"("organizationId", "managementOwnerId");

CREATE UNIQUE INDEX "AuditorAccessGrant_organizationId_tokenHash_key" ON "AuditorAccessGrant"("organizationId", "tokenHash");
CREATE INDEX "AuditorAccessGrant_organizationId_engagementId_idx" ON "AuditorAccessGrant"("organizationId", "engagementId");
CREATE INDEX "AuditorAccessGrant_granteeUserId_idx" ON "AuditorAccessGrant"("granteeUserId");

CREATE UNIQUE INDEX "AuditorAccessScopeEntry_grantId_recordType_recordId_key" ON "AuditorAccessScopeEntry"("grantId", "recordType", "recordId");
CREATE INDEX "AuditorAccessScopeEntry_organizationId_recordType_recordId_idx" ON "AuditorAccessScopeEntry"("organizationId", "recordType", "recordId");

CREATE UNIQUE INDEX "EvidenceLink_evidenceId_auditRequestId_key" ON "EvidenceLink"("evidenceId", "auditRequestId");
CREATE INDEX "EvidenceLink_auditRequestId_idx" ON "EvidenceLink"("auditRequestId");

CREATE INDEX "RemediationAction_auditRequestId_idx" ON "RemediationAction"("auditRequestId");

ALTER TABLE "AuditEngagement" ADD CONSTRAINT "AuditEngagement_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AuditEngagement" ADD CONSTRAINT "AuditEngagement_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AuditEngagement" ADD CONSTRAINT "AuditEngagement_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "AuditRequest" ADD CONSTRAINT "AuditRequest_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AuditRequest" ADD CONSTRAINT "AuditRequest_engagementId_fkey" FOREIGN KEY ("engagementId") REFERENCES "AuditEngagement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AuditRequest" ADD CONSTRAINT "AuditRequest_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AuditRequest" ADD CONSTRAINT "AuditRequest_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AuditRequest" ADD CONSTRAINT "AuditRequest_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "AuditFindingDetail" ADD CONSTRAINT "AuditFindingDetail_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AuditFindingDetail" ADD CONSTRAINT "AuditFindingDetail_findingId_fkey" FOREIGN KEY ("findingId") REFERENCES "Finding"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AuditFindingDetail" ADD CONSTRAINT "AuditFindingDetail_engagementId_fkey" FOREIGN KEY ("engagementId") REFERENCES "AuditEngagement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AuditFindingDetail" ADD CONSTRAINT "AuditFindingDetail_auditRequestId_fkey" FOREIGN KEY ("auditRequestId") REFERENCES "AuditRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ManagementResponse" ADD CONSTRAINT "ManagementResponse_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ManagementResponse" ADD CONSTRAINT "ManagementResponse_findingId_fkey" FOREIGN KEY ("findingId") REFERENCES "Finding"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ManagementResponse" ADD CONSTRAINT "ManagementResponse_managementOwnerId_fkey" FOREIGN KEY ("managementOwnerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ManagementResponse" ADD CONSTRAINT "ManagementResponse_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "AuditorAccessGrant" ADD CONSTRAINT "AuditorAccessGrant_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AuditorAccessGrant" ADD CONSTRAINT "AuditorAccessGrant_engagementId_fkey" FOREIGN KEY ("engagementId") REFERENCES "AuditEngagement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AuditorAccessGrant" ADD CONSTRAINT "AuditorAccessGrant_granteeUserId_fkey" FOREIGN KEY ("granteeUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AuditorAccessGrant" ADD CONSTRAINT "AuditorAccessGrant_revokedById_fkey" FOREIGN KEY ("revokedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AuditorAccessGrant" ADD CONSTRAINT "AuditorAccessGrant_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "AuditorAccessScopeEntry" ADD CONSTRAINT "AuditorAccessScopeEntry_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AuditorAccessScopeEntry" ADD CONSTRAINT "AuditorAccessScopeEntry_grantId_fkey" FOREIGN KEY ("grantId") REFERENCES "AuditorAccessGrant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "EvidenceLink" ADD CONSTRAINT "EvidenceLink_auditRequestId_fkey" FOREIGN KEY ("auditRequestId") REFERENCES "AuditRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "RemediationAction" ADD CONSTRAINT "RemediationAction_auditRequestId_fkey" FOREIGN KEY ("auditRequestId") REFERENCES "AuditRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "AuditEngagement" ADD CONSTRAINT "AuditEngagement_number_format"
  CHECK ("engagementNumber" ~ '^AUD-[0-9]{4}-[0-9]{4,}$');

ALTER TABLE "AuditEngagement" ADD CONSTRAINT "AuditEngagement_name_valid"
  CHECK (length(btrim("name")) BETWEEN 3 AND 200);

ALTER TABLE "AuditEngagement" ADD CONSTRAINT "AuditEngagement_scope_valid"
  CHECK (length(btrim("scopeDescription")) BETWEEN 10 AND 4000);

ALTER TABLE "AuditEngagement" ADD CONSTRAINT "AuditEngagement_auditor_firm_valid"
  CHECK (length(btrim("auditorFirm")) BETWEEN 2 AND 200);

ALTER TABLE "AuditEngagement" ADD CONSTRAINT "AuditEngagement_period_valid"
  CHECK ("periodEnd" >= "periodStart");

ALTER TABLE "AuditEngagement" ADD CONSTRAINT "AuditEngagement_completion_after_start"
  CHECK ("completedOn" IS NULL OR "startOn" IS NULL OR "completedOn" >= "startOn");

ALTER TABLE "AuditRequest" ADD CONSTRAINT "AuditRequest_number_format"
  CHECK ("requestNumber" ~ '^REQ-[0-9]{4}-[0-9]{4,}$');

ALTER TABLE "AuditRequest" ADD CONSTRAINT "AuditRequest_title_valid"
  CHECK (length(btrim("title")) BETWEEN 3 AND 200);

ALTER TABLE "AuditRequest" ADD CONSTRAINT "AuditRequest_description_valid"
  CHECK (length(btrim("description")) BETWEEN 10 AND 4000);

ALTER TABLE "AuditRequest" ADD CONSTRAINT "AuditRequest_waived_reason"
  CHECK (
    ("submissionStatus" <> 'WAIVED' AND "waivedReason" IS NULL)
    OR ("submissionStatus" = 'WAIVED' AND "waivedReason" IS NOT NULL AND length(btrim("waivedReason")) BETWEEN 10 AND 1000)
  );

ALTER TABLE "AuditRequest" ADD CONSTRAINT "AuditRequest_submitted_recorded"
  CHECK (
    ("submissionStatus" IN ('NOT_STARTED', 'IN_PROGRESS') AND "submittedAt" IS NULL)
    OR ("submissionStatus" IN ('SUBMITTED', 'WAIVED') AND "submittedAt" IS NOT NULL)
  );

ALTER TABLE "AuditRequest" ADD CONSTRAINT "AuditRequest_review_recorded"
  CHECK (
    ("reviewStatus" IN ('PENDING', 'IN_REVIEW') AND "reviewedAt" IS NULL AND "reviewerId" IS NULL)
    OR ("reviewStatus" IN ('ACCEPTED', 'REJECTED', 'NEEDS_CLARIFICATION') AND "reviewedAt" IS NOT NULL AND "reviewerId" IS NOT NULL)
  );

ALTER TABLE "ManagementResponse" ADD CONSTRAINT "ManagementResponse_text_valid"
  CHECK (length(btrim("responseText")) BETWEEN 10 AND 4000);

ALTER TABLE "AuditorAccessGrant" ADD CONSTRAINT "AuditorAccessGrant_invitee_email_not_blank"
  CHECK (length(btrim("inviteeEmail")) BETWEEN 3 AND 254);

ALTER TABLE "AuditorAccessGrant" ADD CONSTRAINT "AuditorAccessGrant_token_hash_format"
  CHECK ("tokenHash" ~ '^[a-f0-9]{64}$');

ALTER TABLE "AuditorAccessGrant" ADD CONSTRAINT "AuditorAccessGrant_valid_window"
  CHECK ("validUntil" > "validFrom");

ALTER TABLE "AuditorAccessGrant" ADD CONSTRAINT "AuditorAccessGrant_revocation_recorded"
  CHECK (
    ("revokedAt" IS NULL AND "revokedById" IS NULL AND "status" <> 'REVOKED')
    OR ("revokedAt" IS NOT NULL AND "revokedById" IS NOT NULL AND "status" = 'REVOKED')
  );

ALTER TABLE "AuditorAccessGrant" ADD CONSTRAINT "AuditorAccessGrant_acceptance_recorded"
  CHECK (
    ("acceptedAt" IS NULL AND "granteeUserId" IS NULL)
    OR ("acceptedAt" IS NOT NULL AND "granteeUserId" IS NOT NULL)
  );

ALTER TABLE "RemediationAction" DROP CONSTRAINT IF EXISTS "RemediationAction_one_parent";
ALTER TABLE "RemediationAction" ADD CONSTRAINT "RemediationAction_one_parent"
  CHECK (num_nonnulls("findingId", "exceptionId", "auditRequestId") = 1);

ALTER TABLE "EvidenceLink" DROP CONSTRAINT "EvidenceLink_subject_matches_type";
ALTER TABLE "EvidenceLink" ADD CONSTRAINT "EvidenceLink_subject_matches_type"
  CHECK (
    ("subjectType" = 'EXCEPTION') = ("exceptionId" IS NOT NULL)
    AND ("subjectType" = 'CONTROL') = ("controlId" IS NOT NULL)
    AND ("subjectType" = 'ASSESSMENT_CONTROL') = ("assessmentControlId" IS NOT NULL)
    AND ("subjectType" = 'POLICY_VERSION') = ("policyVersionId" IS NOT NULL)
    AND ("subjectType" = 'ENGAGEMENT_ASSESSMENT') = ("engagementAssessmentId" IS NOT NULL)
    AND ("subjectType" = 'VENDOR') = ("vendorId" IS NOT NULL)
    AND ("subjectType" = 'AUDIT_REQUEST') = ("auditRequestId" IS NOT NULL)
    AND length(btrim("role")) > 0
  );

CREATE OR REPLACE FUNCTION audit_engagement_integrity() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW."ownerId" IS DISTINCT FROM OLD."ownerId" THEN
    IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."ownerId" AND "organizationId" = NEW."organizationId" AND "isActive" = true) THEN
      RAISE EXCEPTION 'audit_engagement owner must be an active user in the organization';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_engagement_integrity
  BEFORE INSERT OR UPDATE ON "AuditEngagement"
  FOR EACH ROW EXECUTE FUNCTION audit_engagement_integrity();

CREATE OR REPLACE FUNCTION audit_request_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "AuditEngagement" WHERE "id" = NEW."engagementId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'audit_request engagement organization mismatch';
  END IF;
  IF TG_OP = 'INSERT' OR NEW."ownerId" IS DISTINCT FROM OLD."ownerId" THEN
    IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."ownerId" AND "organizationId" = NEW."organizationId" AND "isActive" = true) THEN
      RAISE EXCEPTION 'audit_request owner must be an active user in the organization';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_request_integrity
  BEFORE INSERT OR UPDATE ON "AuditRequest"
  FOR EACH ROW EXECUTE FUNCTION audit_request_integrity();

CREATE OR REPLACE FUNCTION auditor_access_grant_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "AuditEngagement" WHERE "id" = NEW."engagementId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'auditor_access_grant engagement organization mismatch';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER auditor_access_grant_integrity
  BEFORE INSERT OR UPDATE ON "AuditorAccessGrant"
  FOR EACH ROW EXECUTE FUNCTION auditor_access_grant_integrity();

CREATE OR REPLACE FUNCTION auditor_access_scope_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "AuditorAccessGrant" WHERE "id" = NEW."grantId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'auditor_access_scope grant organization mismatch';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER auditor_access_scope_integrity
  BEFORE INSERT OR UPDATE ON "AuditorAccessScopeEntry"
  FOR EACH ROW EXECUTE FUNCTION auditor_access_scope_integrity();

REVOKE DELETE, TRUNCATE ON "AuditorAccessScopeEntry" FROM crip_app;
REVOKE DELETE, TRUNCATE ON "AuditFindingDetail" FROM crip_app;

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
  IF NEW."auditRequestId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "AuditRequest" WHERE "id" = NEW."auditRequestId" AND "organizationId" = NEW."organizationId") THEN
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
     OR NEW."auditRequestId" IS DISTINCT FROM OLD."auditRequestId"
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