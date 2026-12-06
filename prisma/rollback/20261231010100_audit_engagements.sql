DROP TRIGGER IF EXISTS auditor_access_scope_integrity ON "AuditorAccessScopeEntry";
DROP FUNCTION IF EXISTS auditor_access_scope_integrity();
DROP TRIGGER IF EXISTS auditor_access_grant_integrity ON "AuditorAccessGrant";
DROP FUNCTION IF EXISTS auditor_access_grant_integrity();
DROP TRIGGER IF EXISTS audit_request_integrity ON "AuditRequest";
DROP FUNCTION IF EXISTS audit_request_integrity();
DROP TRIGGER IF EXISTS audit_engagement_integrity ON "AuditEngagement";
DROP FUNCTION IF EXISTS audit_engagement_integrity();

ALTER TABLE "RemediationAction" DROP CONSTRAINT IF EXISTS "RemediationAction_one_parent";
ALTER TABLE "RemediationAction" DROP COLUMN IF EXISTS "auditRequestId";
ALTER TABLE "RemediationAction" ADD CONSTRAINT "RemediationAction_one_parent"
  CHECK (num_nonnulls("findingId", "exceptionId") = 1);

ALTER TABLE "EvidenceLink" DROP CONSTRAINT "EvidenceLink_subject_matches_type";
ALTER TABLE "EvidenceLink" DROP COLUMN IF EXISTS "auditRequestId";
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

DROP TABLE IF EXISTS "AuditorAccessScopeEntry";
DROP TABLE IF EXISTS "AuditorAccessGrant";
DROP TABLE IF EXISTS "ManagementResponse";
DROP TABLE IF EXISTS "AuditFindingDetail";
DROP TABLE IF EXISTS "AuditRequest";
DROP TABLE IF EXISTS "AuditEngagement";

DROP TYPE IF EXISTS "ManagementResponseDisposition";
DROP TYPE IF EXISTS "AuditorScopedRecordType";
DROP TYPE IF EXISTS "AuditorAccessGrantStatus";
DROP TYPE IF EXISTS "AuditRequestReviewStatus";
DROP TYPE IF EXISTS "AuditRequestSubmissionStatus";
DROP TYPE IF EXISTS "AuditType";
DROP TYPE IF EXISTS "AuditEngagementStatus";