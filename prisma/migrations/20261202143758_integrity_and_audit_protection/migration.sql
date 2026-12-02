-- Governance rules enforced in the database, independent of application code.

-- 1. Audit history is append-only.
--    Row triggers block UPDATE and DELETE; a statement trigger blocks TRUNCATE.
--    Limitation: a superuser or the table owner can still disable triggers. This is
--    tamper-resistance against the application role, not tamper-proof storage.
CREATE OR REPLACE FUNCTION audit_event_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'AuditEvent is append-only: % is not permitted', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_event_no_update_delete
  BEFORE UPDATE OR DELETE ON "AuditEvent"
  FOR EACH ROW EXECUTE FUNCTION audit_event_immutable();

CREATE TRIGGER audit_event_no_truncate
  BEFORE TRUNCATE ON "AuditEvent"
  FOR EACH STATEMENT EXECUTE FUNCTION audit_event_immutable();

-- The runtime role additionally loses the privileges outright where that role exists.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crip_app') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON "AuditEvent" FROM crip_app;
  END IF;
END
$$;

-- 2. Active risks require an accountable owner. Only drafts may be unowned.
ALTER TABLE "Risk" ADD CONSTRAINT "Risk_active_requires_owner"
  CHECK ("lifecycleStatus" = 'DRAFT' OR "ownerId" IS NOT NULL);

-- 3. Approved assessments require a documented rationale, an approver, and
--    segregation of duties between the assessor or submitter and the approver.
ALTER TABLE "RiskAssessment" ADD CONSTRAINT "RiskAssessment_approved_requires_rationale"
  CHECK (
    "status" NOT IN ('APPROVED', 'SUPERSEDED')
    OR ("rationale" IS NOT NULL AND length(btrim("rationale")) > 0)
  );

ALTER TABLE "RiskAssessment" ADD CONSTRAINT "RiskAssessment_approved_segregation_of_duties"
  CHECK (
    "status" NOT IN ('APPROVED', 'SUPERSEDED')
    OR (
      "approvedById" IS NOT NULL
      AND "approvedById" <> "assessorId"
      AND ("submittedById" IS NULL OR "approvedById" <> "submittedById")
    )
  );

-- 4. A decided approval request records who decided it, and that person is not the requester.
ALTER TABLE "ApprovalRequest" ADD CONSTRAINT "ApprovalRequest_decision_integrity"
  CHECK (
    "status" = 'PENDING'
    OR ("decidedById" IS NOT NULL AND "decidedAt" IS NOT NULL AND "decidedById" <> "requestedById")
  );

-- 5. Only one pending approval per assessment, and one active scoring version per model.
CREATE UNIQUE INDEX "ApprovalRequest_one_pending_per_assessment"
  ON "ApprovalRequest" ("assessmentId") WHERE "status" = 'PENDING';

CREATE UNIQUE INDEX "ScoringModelVersion_one_active_per_model"
  ON "ScoringModelVersion" ("scoringModelId") WHERE "isActive";

-- 6. Only one open (draft or submitted) assessment per risk.
CREATE UNIQUE INDEX "RiskAssessment_one_open_per_risk"
  ON "RiskAssessment" ("riskId") WHERE "status" IN ('DRAFT', 'SUBMITTED');

-- 7. Sanity bounds.
ALTER TABLE "RatingBand" ADD CONSTRAINT "RatingBand_range" CHECK ("minScore" >= 1 AND "minScore" <= "maxScore");
ALTER TABLE "AppetiteStatement" ADD CONSTRAINT "AppetiteStatement_tolerance_not_below_appetite"
  CHECK ("appetiteMaxScore" >= 0 AND "toleranceMaxScore" >= "appetiteMaxScore");
ALTER TABLE "ScoringLevel" ADD CONSTRAINT "ScoringLevel_positive" CHECK ("value" >= 1);
ALTER TABLE "IdCounter" ADD CONSTRAINT "IdCounter_non_negative" CHECK ("lastValue" >= 0);
