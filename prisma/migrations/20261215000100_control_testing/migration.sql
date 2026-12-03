-- G12 control testing and deficiencies (ADR-033). Additive: four new tables, three nullable or
-- defaulted columns on existing tables, and their rules. No existing row changes; existing
-- assessment drafts keep controlTestCheck = false, so their submission rules do not change.

-- AlterTable
ALTER TABLE "AssessmentControl" ADD COLUMN     "testOverrideRationale" TEXT;

-- AlterTable
ALTER TABLE "ExceptionControl" ADD COLUMN     "failedTestId" TEXT,
ADD COLUMN     "testFailureFlaggedAt" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "RiskAssessment" ADD COLUMN     "controlTestCheck" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "ControlTestPlan" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "controlId" TEXT NOT NULL,
    "frequency" "ControlFrequency" NOT NULL,
    "procedure" TEXT NOT NULL,
    "population" TEXT,
    "samplingMethod" TEXT,
    "sampleSize" INTEGER,
    "testsDesign" BOOLEAN NOT NULL DEFAULT true,
    "testsOperating" BOOLEAN NOT NULL DEFAULT true,
    "firstDueOn" DATE NOT NULL,
    "testerId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "retiredAt" TIMESTAMPTZ(6),
    "retiredById" TEXT,
    "retirementReason" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "ControlTestPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ControlTest" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "testNumber" TEXT NOT NULL,
    "controlId" TEXT NOT NULL,
    "planId" TEXT,
    "status" "ControlTestStatus" NOT NULL DEFAULT 'DRAFT',
    "periodStart" DATE NOT NULL,
    "periodEnd" DATE NOT NULL,
    "procedurePerformed" TEXT NOT NULL,
    "populationDescription" TEXT,
    "sampleSize" INTEGER,
    "sampleSelection" TEXT,
    "exceptionsFound" INTEGER,
    "expectedResult" TEXT NOT NULL,
    "actualResult" TEXT,
    "designConclusion" "EffectivenessState" NOT NULL DEFAULT 'NOT_TESTED',
    "operatingConclusion" "EffectivenessState" NOT NULL DEFAULT 'NOT_TESTED',
    "evidenceReference" TEXT,
    "deficiencySeverity" "FindingSeverity",
    "deficiencyRootCause" TEXT,
    "deficiencyImpact" TEXT,
    "proposedClassification" "DeficiencyClassification",
    "testerId" TEXT NOT NULL,
    "submittedAt" TIMESTAMPTZ(6),
    "reviewerId" TEXT,
    "reviewedAt" TIMESTAMPTZ(6),
    "reviewNotes" TEXT,
    "returnReason" TEXT,
    "cancellationReason" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "ControlTest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ControlTestResult" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "testId" TEXT NOT NULL,
    "controlId" TEXT NOT NULL,
    "designResult" "EffectivenessState" NOT NULL,
    "operatingResult" "EffectivenessState" NOT NULL,
    "overallResult" "EffectivenessState" NOT NULL,
    "ruleVersion" TEXT NOT NULL,
    "periodEnd" DATE NOT NULL,
    "testerId" TEXT NOT NULL,
    "reviewerId" TEXT NOT NULL,
    "reviewedAt" TIMESTAMPTZ(6) NOT NULL,
    "deficiencyFindingId" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ControlTestResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ControlDeficiencyDetail" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "findingId" TEXT NOT NULL,
    "controlId" TEXT NOT NULL,
    "testId" TEXT NOT NULL,
    "affectedRequirements" JSONB NOT NULL,
    "compensatingControls" JSONB NOT NULL,
    "retestRequired" BOOLEAN NOT NULL DEFAULT true,
    "retestTestId" TEXT,
    "retestSatisfiedAt" TIMESTAMPTZ(6),
    "proposedClassification" "DeficiencyClassification",
    "proposedById" TEXT,
    "proposedAt" TIMESTAMPTZ(6),
    "finalClassification" "DeficiencyClassification",
    "finalizedById" TEXT,
    "finalizedAt" TIMESTAMPTZ(6),
    "finalRationale" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "ControlDeficiencyDetail_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ControlTestPlan_organizationId_isActive_idx" ON "ControlTestPlan"("organizationId", "isActive");

-- CreateIndex
CREATE INDEX "ControlTestPlan_controlId_idx" ON "ControlTestPlan"("controlId");

-- CreateIndex
CREATE INDEX "ControlTest_organizationId_status_idx" ON "ControlTest"("organizationId", "status");

-- CreateIndex
CREATE INDEX "ControlTest_controlId_status_idx" ON "ControlTest"("controlId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ControlTest_organizationId_testNumber_key" ON "ControlTest"("organizationId", "testNumber");

-- CreateIndex
CREATE UNIQUE INDEX "ControlTestResult_testId_key" ON "ControlTestResult"("testId");

-- CreateIndex
CREATE INDEX "ControlTestResult_controlId_reviewedAt_idx" ON "ControlTestResult"("controlId", "reviewedAt");

-- CreateIndex
CREATE INDEX "ControlTestResult_organizationId_reviewedAt_idx" ON "ControlTestResult"("organizationId", "reviewedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ControlDeficiencyDetail_findingId_key" ON "ControlDeficiencyDetail"("findingId");

-- CreateIndex
CREATE UNIQUE INDEX "ControlDeficiencyDetail_testId_key" ON "ControlDeficiencyDetail"("testId");

-- CreateIndex
CREATE INDEX "ControlDeficiencyDetail_organizationId_finalClassification_idx" ON "ControlDeficiencyDetail"("organizationId", "finalClassification");

-- CreateIndex
CREATE INDEX "ControlDeficiencyDetail_controlId_idx" ON "ControlDeficiencyDetail"("controlId");

-- AddForeignKey
ALTER TABLE "ExceptionControl" ADD CONSTRAINT "ExceptionControl_failedTestId_fkey" FOREIGN KEY ("failedTestId") REFERENCES "ControlTest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlTestPlan" ADD CONSTRAINT "ControlTestPlan_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlTestPlan" ADD CONSTRAINT "ControlTestPlan_controlId_fkey" FOREIGN KEY ("controlId") REFERENCES "Control"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlTestPlan" ADD CONSTRAINT "ControlTestPlan_testerId_fkey" FOREIGN KEY ("testerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlTestPlan" ADD CONSTRAINT "ControlTestPlan_retiredById_fkey" FOREIGN KEY ("retiredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlTestPlan" ADD CONSTRAINT "ControlTestPlan_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlTest" ADD CONSTRAINT "ControlTest_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlTest" ADD CONSTRAINT "ControlTest_controlId_fkey" FOREIGN KEY ("controlId") REFERENCES "Control"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlTest" ADD CONSTRAINT "ControlTest_planId_fkey" FOREIGN KEY ("planId") REFERENCES "ControlTestPlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlTest" ADD CONSTRAINT "ControlTest_testerId_fkey" FOREIGN KEY ("testerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlTest" ADD CONSTRAINT "ControlTest_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlTestResult" ADD CONSTRAINT "ControlTestResult_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlTestResult" ADD CONSTRAINT "ControlTestResult_testId_fkey" FOREIGN KEY ("testId") REFERENCES "ControlTest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlTestResult" ADD CONSTRAINT "ControlTestResult_controlId_fkey" FOREIGN KEY ("controlId") REFERENCES "Control"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlTestResult" ADD CONSTRAINT "ControlTestResult_testerId_fkey" FOREIGN KEY ("testerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlTestResult" ADD CONSTRAINT "ControlTestResult_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlTestResult" ADD CONSTRAINT "ControlTestResult_deficiencyFindingId_fkey" FOREIGN KEY ("deficiencyFindingId") REFERENCES "Finding"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlDeficiencyDetail" ADD CONSTRAINT "ControlDeficiencyDetail_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlDeficiencyDetail" ADD CONSTRAINT "ControlDeficiencyDetail_findingId_fkey" FOREIGN KEY ("findingId") REFERENCES "Finding"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlDeficiencyDetail" ADD CONSTRAINT "ControlDeficiencyDetail_controlId_fkey" FOREIGN KEY ("controlId") REFERENCES "Control"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlDeficiencyDetail" ADD CONSTRAINT "ControlDeficiencyDetail_testId_fkey" FOREIGN KEY ("testId") REFERENCES "ControlTest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlDeficiencyDetail" ADD CONSTRAINT "ControlDeficiencyDetail_retestTestId_fkey" FOREIGN KEY ("retestTestId") REFERENCES "ControlTest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlDeficiencyDetail" ADD CONSTRAINT "ControlDeficiencyDetail_proposedById_fkey" FOREIGN KEY ("proposedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlDeficiencyDetail" ADD CONSTRAINT "ControlDeficiencyDetail_finalizedById_fkey" FOREIGN KEY ("finalizedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Governance rules enforced in the database, independent of application code.

ALTER TABLE "ControlTestPlan" ADD CONSTRAINT "ControlTestPlan_tests_an_aspect" CHECK ("testsDesign" OR "testsOperating");
ALTER TABLE "ControlTestPlan" ADD CONSTRAINT "ControlTestPlan_frequency_schedulable"
  CHECK ("frequency" IN ('DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'SEMI_ANNUALLY', 'ANNUALLY'));
ALTER TABLE "ControlTestPlan" ADD CONSTRAINT "ControlTestPlan_text_valid"
  CHECK (length(btrim("procedure")) >= 10 AND ("sampleSize" IS NULL OR "sampleSize" > 0));
-- A retired plan records who retired it, when and why; an active one carries no retirement.
ALTER TABLE "ControlTestPlan" ADD CONSTRAINT "ControlTestPlan_retirement_matches_status"
  CHECK (
    "isActive" = ("retiredAt" IS NULL AND "retiredById" IS NULL AND "retirementReason" IS NULL)
    AND ("isActive" OR length(btrim("retirementReason")) > 0)
  );
-- One active test plan per control.
CREATE UNIQUE INDEX "ControlTestPlan_one_active_per_control" ON "ControlTestPlan"("controlId") WHERE "isActive";

ALTER TABLE "ControlTest" ADD CONSTRAINT "ControlTest_number_format" CHECK ("testNumber" ~ '^TST-[0-9]{4}-[0-9]{4,}$');
ALTER TABLE "ControlTest" ADD CONSTRAINT "ControlTest_period_valid" CHECK ("periodEnd" >= "periodStart");
ALTER TABLE "ControlTest" ADD CONSTRAINT "ControlTest_sample_valid"
  CHECK (
    ("sampleSize" IS NULL OR "sampleSize" > 0)
    AND ("exceptionsFound" IS NULL OR ("exceptionsFound" >= 0 AND ("sampleSize" IS NULL OR "exceptionsFound" <= "sampleSize")))
  );
ALTER TABLE "ControlTest" ADD CONSTRAINT "ControlTest_conclusions_valid"
  CHECK (
    "designConclusion" IN ('EFFECTIVE', 'PARTIALLY_EFFECTIVE', 'INEFFECTIVE', 'NOT_TESTED')
    AND "operatingConclusion" IN ('EFFECTIVE', 'PARTIALLY_EFFECTIVE', 'INEFFECTIVE', 'NOT_TESTED')
  );
-- A submitted or reviewed test has its result, at least one conclusion and its working papers.
ALTER TABLE "ControlTest" ADD CONSTRAINT "ControlTest_submission_complete"
  CHECK (
    "status" IN ('DRAFT', 'CANCELLED')
    OR (
      "submittedAt" IS NOT NULL
      AND "actualResult" IS NOT NULL AND length(btrim("actualResult")) > 0
      AND "evidenceReference" IS NOT NULL AND length(btrim("evidenceReference")) > 0
      AND ("designConclusion" <> 'NOT_TESTED' OR "operatingConclusion" <> 'NOT_TESTED')
    )
  );
-- A test that found the control not effective documents the deficiency before review.
ALTER TABLE "ControlTest" ADD CONSTRAINT "ControlTest_deficiency_documented"
  CHECK (
    "status" IN ('DRAFT', 'CANCELLED')
    OR NOT ("designConclusion" IN ('INEFFECTIVE', 'PARTIALLY_EFFECTIVE') OR "operatingConclusion" IN ('INEFFECTIVE', 'PARTIALLY_EFFECTIVE'))
    OR (
      "deficiencySeverity" IS NOT NULL
      AND "deficiencyRootCause" IS NOT NULL AND length(btrim("deficiencyRootCause")) > 0
      AND "deficiencyImpact" IS NOT NULL AND length(btrim("deficiencyImpact")) > 0
    )
  );
-- The reviewer is independent of the tester, and a review is recorded exactly when reviewed.
ALTER TABLE "ControlTest" ADD CONSTRAINT "ControlTest_reviewer_independent"
  CHECK ("reviewerId" IS NULL OR "reviewerId" <> "testerId");
ALTER TABLE "ControlTest" ADD CONSTRAINT "ControlTest_review_matches_status"
  CHECK (("status" = 'REVIEWED') = ("reviewerId" IS NOT NULL AND "reviewedAt" IS NOT NULL));
ALTER TABLE "ControlTest" ADD CONSTRAINT "ControlTest_cancellation_requires_reason"
  CHECK (("status" = 'CANCELLED') = ("cancellationReason" IS NOT NULL AND length(btrim("cancellationReason")) > 0));

ALTER TABLE "ControlTestResult" ADD CONSTRAINT "ControlTestResult_reviewer_independent" CHECK ("reviewerId" <> "testerId");

ALTER TABLE "ControlDeficiencyDetail" ADD CONSTRAINT "ControlDeficiencyDetail_final_complete"
  CHECK (
    ("finalClassification" IS NULL) = ("finalizedById" IS NULL)
    AND ("finalClassification" IS NULL) = ("finalizedAt" IS NULL)
    AND ("finalClassification" IS NULL OR length(btrim(coalesce("finalRationale", ''))) >= 10)
  );
ALTER TABLE "ControlDeficiencyDetail" ADD CONSTRAINT "ControlDeficiencyDetail_proposal_complete"
  CHECK (("proposedClassification" IS NULL) = ("proposedById" IS NULL) AND ("proposedClassification" IS NULL) = ("proposedAt" IS NULL));
ALTER TABLE "ControlDeficiencyDetail" ADD CONSTRAINT "ControlDeficiencyDetail_retest_matches"
  CHECK (("retestTestId" IS NULL) = ("retestSatisfiedAt" IS NULL) AND ("retestTestId" IS NULL OR "retestTestId" <> "testId"));
ALTER TABLE "ControlDeficiencyDetail" ADD CONSTRAINT "ControlDeficiencyDetail_snapshots_are_arrays"
  CHECK (jsonb_typeof("affectedRequirements") = 'array' AND jsonb_typeof("compensatingControls") = 'array');

CREATE OR REPLACE FUNCTION control_test_plan_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Control" WHERE "id" = NEW."controlId" AND "organizationId" = NEW."organizationId")
     OR NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId")
     OR (NEW."testerId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."testerId" AND "organizationId" = NEW."organizationId"))
     OR (NEW."retiredById" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."retiredById" AND "organizationId" = NEW."organizationId")) THEN
    RAISE EXCEPTION 'A test plan is for a control of its organization and names people of it.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT NEW."isActive" THEN
      RAISE EXCEPTION 'A test plan starts active.';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."controlId" IS DISTINCT FROM OLD."controlId"
     OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'A test plan keeps its organization, control and author.';
  END IF;
  IF NOT OLD."isActive" THEN
    RAISE EXCEPTION 'A retired test plan cannot change.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER control_test_plan_integrity
  BEFORE INSERT OR UPDATE ON "ControlTestPlan"
  FOR EACH ROW EXECUTE FUNCTION control_test_plan_integrity();

-- The tester never tests a control they operate, and the reviewer is neither the tester nor the
-- control's operator. A reviewed or cancelled test never changes; content changes only as a draft.
CREATE OR REPLACE FUNCTION control_test_integrity() RETURNS trigger AS $$
DECLARE
  operator TEXT;
BEGIN
  SELECT "operatorId" INTO operator FROM "Control" WHERE "id" = NEW."controlId" AND "organizationId" = NEW."organizationId";
  IF NOT FOUND THEN
    RAISE EXCEPTION 'A test is of a control of its organization.';
  END IF;
  IF (NEW."planId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "ControlTestPlan" WHERE "id" = NEW."planId" AND "controlId" = NEW."controlId"))
     OR NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."testerId" AND "organizationId" = NEW."organizationId")
     OR (NEW."reviewerId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."reviewerId" AND "organizationId" = NEW."organizationId")) THEN
    RAISE EXCEPTION 'A test follows a plan of its control and names people of its organization.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'DRAFT' THEN
      RAISE EXCEPTION 'A test starts as a draft.';
    END IF;
    IF operator IS NOT NULL AND NEW."testerId" = operator THEN
      RAISE EXCEPTION 'The operator of a control cannot test it.';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."testNumber" IS DISTINCT FROM OLD."testNumber"
     OR NEW."controlId" IS DISTINCT FROM OLD."controlId"
     OR NEW."testerId" IS DISTINCT FROM OLD."testerId"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'A test keeps its organization, number, control and tester.';
  END IF;
  IF OLD."status" IN ('REVIEWED', 'CANCELLED') THEN
    RAISE EXCEPTION 'A reviewed or cancelled test cannot change.';
  END IF;
  IF NEW."status" IS DISTINCT FROM OLD."status" AND NOT (
       (OLD."status" = 'DRAFT' AND NEW."status" IN ('PENDING_REVIEW', 'CANCELLED'))
    OR (OLD."status" = 'PENDING_REVIEW' AND NEW."status" IN ('DRAFT', 'REVIEWED'))) THEN
    RAISE EXCEPTION 'That test status change is not allowed.';
  END IF;
  IF OLD."status" = 'PENDING_REVIEW' AND (
       NEW."planId" IS DISTINCT FROM OLD."planId"
    OR NEW."periodStart" IS DISTINCT FROM OLD."periodStart"
    OR NEW."periodEnd" IS DISTINCT FROM OLD."periodEnd"
    OR NEW."procedurePerformed" IS DISTINCT FROM OLD."procedurePerformed"
    OR NEW."populationDescription" IS DISTINCT FROM OLD."populationDescription"
    OR NEW."sampleSize" IS DISTINCT FROM OLD."sampleSize"
    OR NEW."sampleSelection" IS DISTINCT FROM OLD."sampleSelection"
    OR NEW."exceptionsFound" IS DISTINCT FROM OLD."exceptionsFound"
    OR NEW."expectedResult" IS DISTINCT FROM OLD."expectedResult"
    OR NEW."actualResult" IS DISTINCT FROM OLD."actualResult"
    OR NEW."designConclusion" IS DISTINCT FROM OLD."designConclusion"
    OR NEW."operatingConclusion" IS DISTINCT FROM OLD."operatingConclusion"
    OR NEW."evidenceReference" IS DISTINCT FROM OLD."evidenceReference"
    OR NEW."deficiencySeverity" IS DISTINCT FROM OLD."deficiencySeverity"
    OR NEW."deficiencyRootCause" IS DISTINCT FROM OLD."deficiencyRootCause"
    OR NEW."deficiencyImpact" IS DISTINCT FROM OLD."deficiencyImpact"
    OR NEW."proposedClassification" IS DISTINCT FROM OLD."proposedClassification") THEN
    RAISE EXCEPTION 'A test awaiting review cannot be edited; the reviewer returns it first.';
  END IF;
  IF NEW."status" = 'REVIEWED' AND operator IS NOT NULL AND NEW."reviewerId" = operator THEN
    RAISE EXCEPTION 'The operator of a control cannot review its test.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER control_test_integrity
  BEFORE INSERT OR UPDATE ON "ControlTest"
  FOR EACH ROW EXECUTE FUNCTION control_test_integrity();

-- A result repeats the reviewed test it concludes.
CREATE OR REPLACE FUNCTION control_test_result_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "ControlTest" t
     WHERE t."id" = NEW."testId" AND t."organizationId" = NEW."organizationId" AND t."controlId" = NEW."controlId"
       AND t."status" = 'REVIEWED' AND t."testerId" = NEW."testerId" AND t."reviewerId" = NEW."reviewerId"
       AND t."designConclusion" = NEW."designResult" AND t."operatingConclusion" = NEW."operatingResult"
       AND t."periodEnd" = NEW."periodEnd") THEN
    RAISE EXCEPTION 'A test result repeats the reviewed test it concludes.';
  END IF;
  IF NEW."deficiencyFindingId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "Finding" WHERE "id" = NEW."deficiencyFindingId" AND "organizationId" = NEW."organizationId" AND "kind" = 'DEFICIENCY') THEN
    RAISE EXCEPTION 'A test result points at a control deficiency of its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER control_test_result_integrity
  BEFORE INSERT ON "ControlTestResult"
  FOR EACH ROW EXECUTE FUNCTION control_test_result_integrity();

-- A deficiency detail belongs to a deficiency finding of the tested control. Its snapshots, control
-- and test never change; a final classification is decided once, by someone other than the tester.
CREATE OR REPLACE FUNCTION control_deficiency_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Finding" WHERE "id" = NEW."findingId" AND "organizationId" = NEW."organizationId" AND "kind" = 'DEFICIENCY')
     OR NOT EXISTS (SELECT 1 FROM "ControlTest" WHERE "id" = NEW."testId" AND "organizationId" = NEW."organizationId" AND "controlId" = NEW."controlId")
     OR (NEW."retestTestId" IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM "ControlTest" WHERE "id" = NEW."retestTestId" AND "controlId" = NEW."controlId" AND "status" = 'REVIEWED'))
     OR (NEW."proposedById" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."proposedById" AND "organizationId" = NEW."organizationId"))
     OR (NEW."finalizedById" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."finalizedById" AND "organizationId" = NEW."organizationId")) THEN
    RAISE EXCEPTION 'A control deficiency joins a deficiency finding, its control and tests of one organization.';
  END IF;
  IF NEW."finalizedById" IS NOT NULL AND EXISTS (SELECT 1 FROM "ControlTest" WHERE "id" = NEW."testId" AND "testerId" = NEW."finalizedById") THEN
    RAISE EXCEPTION 'The tester cannot finalize the classification of a deficiency they found.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."finalClassification" IS NOT NULL OR NEW."retestTestId" IS NOT NULL THEN
      RAISE EXCEPTION 'A deficiency starts unclassified and not yet retested.';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."findingId" IS DISTINCT FROM OLD."findingId"
     OR NEW."controlId" IS DISTINCT FROM OLD."controlId"
     OR NEW."testId" IS DISTINCT FROM OLD."testId"
     OR NEW."affectedRequirements" IS DISTINCT FROM OLD."affectedRequirements"
     OR NEW."compensatingControls" IS DISTINCT FROM OLD."compensatingControls"
     OR NEW."retestRequired" IS DISTINCT FROM OLD."retestRequired"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'A control deficiency keeps its finding, control, test and what was recorded when it was found.';
  END IF;
  IF OLD."finalClassification" IS NOT NULL AND (
       NEW."finalClassification" IS DISTINCT FROM OLD."finalClassification"
    OR NEW."finalizedById" IS DISTINCT FROM OLD."finalizedById"
    OR NEW."finalizedAt" IS DISTINCT FROM OLD."finalizedAt"
    OR NEW."finalRationale" IS DISTINCT FROM OLD."finalRationale"
    OR NEW."proposedClassification" IS DISTINCT FROM OLD."proposedClassification") THEN
    RAISE EXCEPTION 'A finalized classification never changes.';
  END IF;
  IF OLD."retestTestId" IS NOT NULL AND NEW."retestTestId" IS DISTINCT FROM OLD."retestTestId" THEN
    RAISE EXCEPTION 'A satisfied retest is kept.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER control_deficiency_integrity
  BEFORE INSERT OR UPDATE ON "ControlDeficiencyDetail"
  FOR EACH ROW EXECUTE FUNCTION control_deficiency_integrity();

-- The failed test flagged on an exception's compensating control is a reviewed test of that control.
CREATE OR REPLACE FUNCTION exception_control_failed_test() RETURNS trigger AS $$
BEGIN
  IF NEW."failedTestId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "ControlTest" WHERE "id" = NEW."failedTestId" AND "controlId" = NEW."controlId" AND "status" = 'REVIEWED') THEN
    RAISE EXCEPTION 'A failed test flagged on an exception control is a reviewed test of that control.';
  END IF;
  IF (NEW."failedTestId" IS NULL) <> (NEW."testFailureFlaggedAt" IS NULL) THEN
    RAISE EXCEPTION 'A failed test flag records when it was raised.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER exception_control_failed_test
  BEFORE INSERT OR UPDATE ON "ExceptionControl"
  FOR EACH ROW EXECUTE FUNCTION exception_control_failed_test();

-- A deficiency finding stays a control-test deficiency, and keeps its link to the deficient control.
CREATE OR REPLACE FUNCTION finding_deficiency_kept() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "ControlDeficiencyDetail" WHERE "findingId" = NEW."id")
     AND (NEW."kind" <> 'DEFICIENCY' OR NEW."source" <> 'CONTROL_TEST' OR NEW."sourceReference" IS DISTINCT FROM OLD."sourceReference") THEN
    RAISE EXCEPTION 'A control deficiency keeps its kind, source and test reference.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER finding_deficiency_kept
  BEFORE UPDATE ON "Finding"
  FOR EACH ROW EXECUTE FUNCTION finding_deficiency_kept();

CREATE OR REPLACE FUNCTION finding_link_deficiency_control() RETURNS trigger AS $$
BEGIN
  IF OLD."controlId" IS NOT NULL AND EXISTS (
    SELECT 1 FROM "ControlDeficiencyDetail" WHERE "findingId" = OLD."findingId" AND "controlId" = OLD."controlId") THEN
    RAISE EXCEPTION 'A control deficiency keeps its link to the deficient control.';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER finding_link_deficiency_control
  BEFORE DELETE ON "FindingLink"
  FOR EACH ROW EXECUTE FUNCTION finding_link_deficiency_control();

-- Results are append-only for the runtime role; plans, tests and deficiencies are never deleted.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crip_app') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON "ControlTestResult" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "ControlTestPlan" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "ControlTest" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "ControlDeficiencyDetail" FROM crip_app;
  END IF;
END
$$;
