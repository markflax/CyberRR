-- G19: quantitative analysis (ADR-040).

CREATE TABLE "QuantAnalysis" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "analysisNumber" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "riskId" TEXT,
    "classification" "Classification" NOT NULL DEFAULT 'INTERNAL',
    "status" "QuantAnalysisStatus" NOT NULL DEFAULT 'DRAFT',
    "simulationSeed" INTEGER,
    "iterationCount" INTEGER NOT NULL DEFAULT 10000,
    "engineVersion" TEXT NOT NULL DEFAULT '1',
    "createdById" TEXT NOT NULL,
    "submittedById" TEXT,
    "submittedAt" TIMESTAMPTZ(6),
    "approvedById" TEXT,
    "approvedAt" TIMESTAMPTZ(6),
    "returnedById" TEXT,
    "returnedAt" TIMESTAMPTZ(6),
    "returnReason" TEXT,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "QuantAnalysis_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "QuantMitigationScenario" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "analysisId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "isBaseline" BOOLEAN NOT NULL DEFAULT false,
    "mitigationCost" DECIMAL(18,2),
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "QuantMitigationScenario_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "QuantAnalysisInput" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "analysisId" TEXT NOT NULL,
    "scenarioId" TEXT NOT NULL,
    "inputKind" "QuantInputKind" NOT NULL,
    "minimum" DECIMAL(18,6) NOT NULL,
    "mostLikely" DECIMAL(18,6) NOT NULL,
    "maximum" DECIMAL(18,6) NOT NULL,
    "distribution" "QuantDistributionKind" NOT NULL DEFAULT 'PERT',
    "valueBasis" "QuantValueBasis" NOT NULL DEFAULT 'ESTIMATED',
    "sourceNote" TEXT,
    CONSTRAINT "QuantAnalysisInput_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "QuantSimulationResult" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "analysisId" TEXT NOT NULL,
    "scenarioId" TEXT NOT NULL,
    "simulationSeed" INTEGER NOT NULL,
    "iterationCount" INTEGER NOT NULL,
    "engineVersion" TEXT NOT NULL,
    "meanAnnualLoss" DECIMAL(18,2) NOT NULL,
    "medianAnnualLoss" DECIMAL(18,2) NOT NULL,
    "sle" DECIMAL(18,2) NOT NULL,
    "aro" DECIMAL(18,6) NOT NULL,
    "ale" DECIMAL(18,2) NOT NULL,
    "p90AnnualLoss" DECIMAL(18,2) NOT NULL,
    "p95AnnualLoss" DECIMAL(18,2) NOT NULL,
    "ciLower" DECIMAL(18,2) NOT NULL,
    "ciUpper" DECIMAL(18,2) NOT NULL,
    "rosiPercent" DECIMAL(18,2),
    "lossExceedanceCurve" JSONB NOT NULL,
    "sensitivityTornado" JSONB NOT NULL,
    "computedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "QuantSimulationResult_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "QuantAnalysis" ADD CONSTRAINT "QuantAnalysis_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "QuantAnalysis" ADD CONSTRAINT "QuantAnalysis_riskId_fkey" FOREIGN KEY ("riskId") REFERENCES "Risk"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "QuantAnalysis" ADD CONSTRAINT "QuantAnalysis_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "QuantAnalysis" ADD CONSTRAINT "QuantAnalysis_submittedById_fkey" FOREIGN KEY ("submittedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "QuantAnalysis" ADD CONSTRAINT "QuantAnalysis_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "QuantAnalysis" ADD CONSTRAINT "QuantAnalysis_returnedById_fkey" FOREIGN KEY ("returnedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "QuantMitigationScenario" ADD CONSTRAINT "QuantMitigationScenario_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "QuantMitigationScenario" ADD CONSTRAINT "QuantMitigationScenario_analysisId_fkey" FOREIGN KEY ("analysisId") REFERENCES "QuantAnalysis"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "QuantAnalysisInput" ADD CONSTRAINT "QuantAnalysisInput_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "QuantAnalysisInput" ADD CONSTRAINT "QuantAnalysisInput_analysisId_fkey" FOREIGN KEY ("analysisId") REFERENCES "QuantAnalysis"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "QuantAnalysisInput" ADD CONSTRAINT "QuantAnalysisInput_scenarioId_fkey" FOREIGN KEY ("scenarioId") REFERENCES "QuantMitigationScenario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "QuantSimulationResult" ADD CONSTRAINT "QuantSimulationResult_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "QuantSimulationResult" ADD CONSTRAINT "QuantSimulationResult_analysisId_fkey" FOREIGN KEY ("analysisId") REFERENCES "QuantAnalysis"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "QuantSimulationResult" ADD CONSTRAINT "QuantSimulationResult_scenarioId_fkey" FOREIGN KEY ("scenarioId") REFERENCES "QuantMitigationScenario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE UNIQUE INDEX "QuantAnalysis_organizationId_analysisNumber_key" ON "QuantAnalysis"("organizationId", "analysisNumber");
CREATE INDEX "QuantAnalysis_organizationId_status_idx" ON "QuantAnalysis"("organizationId", "status");
CREATE INDEX "QuantAnalysis_organizationId_riskId_idx" ON "QuantAnalysis"("organizationId", "riskId");

CREATE INDEX "QuantMitigationScenario_organizationId_analysisId_idx" ON "QuantMitigationScenario"("organizationId", "analysisId");

CREATE UNIQUE INDEX "QuantAnalysisInput_scenarioId_inputKind_key" ON "QuantAnalysisInput"("scenarioId", "inputKind");
CREATE INDEX "QuantAnalysisInput_organizationId_analysisId_idx" ON "QuantAnalysisInput"("organizationId", "analysisId");

CREATE UNIQUE INDEX "QuantSimulationResult_scenarioId_key" ON "QuantSimulationResult"("scenarioId");
CREATE INDEX "QuantSimulationResult_organizationId_analysisId_idx" ON "QuantSimulationResult"("organizationId", "analysisId");

ALTER TABLE "QuantAnalysis" ADD CONSTRAINT "QuantAnalysis_title_not_blank" CHECK (length(trim("title")) > 0);
ALTER TABLE "QuantAnalysis" ADD CONSTRAINT "QuantAnalysis_iteration_bounds" CHECK ("iterationCount" >= 1000 AND "iterationCount" <= 50000);
ALTER TABLE "QuantAnalysis" ADD CONSTRAINT "QuantAnalysis_return_recorded" CHECK (
  ("status" <> 'RETURNED') OR ("returnedById" IS NOT NULL AND "returnedAt" IS NOT NULL AND "returnReason" IS NOT NULL AND length(trim("returnReason")) > 0)
);
ALTER TABLE "QuantAnalysis" ADD CONSTRAINT "QuantAnalysis_approval_segregation" CHECK (
  "approvedById" IS NULL OR ("approvedById" <> "createdById" AND ("submittedById" IS NULL OR "approvedById" <> "submittedById"))
);

ALTER TABLE "QuantAnalysisInput" ADD CONSTRAINT "QuantAnalysisInput_triple_order" CHECK ("minimum" <= "mostLikely" AND "mostLikely" <= "maximum");
ALTER TABLE "QuantAnalysisInput" ADD CONSTRAINT "QuantAnalysisInput_vulnerability_range" CHECK (
  ("inputKind" <> 'VULNERABILITY') OR ("minimum" >= 0 AND "maximum" <= 1)
);

CREATE UNIQUE INDEX "QuantMitigationScenario_one_baseline" ON "QuantMitigationScenario"("analysisId") WHERE "isBaseline" = true;

CREATE OR REPLACE FUNCTION quant_analysis_integrity() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM "User" u WHERE u."id" = NEW."createdById" AND u."organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'A quantitative analysis is created by a person of its organization.';
    END IF;
    IF NEW."riskId" IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM "Risk" r WHERE r."id" = NEW."riskId" AND r."organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'A quantitative analysis links only to a risk of its organization.';
    END IF;
    IF NEW."status" <> 'DRAFT' THEN
      RAISE EXCEPTION 'A quantitative analysis is created in draft.';
    END IF;
  ELSE
    IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
       OR NEW."analysisNumber" IS DISTINCT FROM OLD."analysisNumber"
       OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
       OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
      RAISE EXCEPTION 'A quantitative analysis keeps its organization, number and creator.';
    END IF;
    IF OLD."status" = 'APPROVED' AND (
         NEW."title" IS DISTINCT FROM OLD."title"
         OR NEW."description" IS DISTINCT FROM OLD."description"
         OR NEW."riskId" IS DISTINCT FROM OLD."riskId"
         OR NEW."classification" IS DISTINCT FROM OLD."classification"
         OR NEW."simulationSeed" IS DISTINCT FROM OLD."simulationSeed"
         OR NEW."iterationCount" IS DISTINCT FROM OLD."iterationCount"
         OR NEW."engineVersion" IS DISTINCT FROM OLD."engineVersion") THEN
      RAISE EXCEPTION 'An approved quantitative analysis cannot be edited.';
    END IF;
    IF NEW."status" = 'APPROVED' AND OLD."status" <> 'APPROVED' AND (
         NEW."approvedById" IS NULL OR NEW."approvedAt" IS NULL OR NEW."submittedById" IS NULL OR NEW."submittedAt" IS NULL) THEN
      RAISE EXCEPTION 'An approved quantitative analysis records submitter and approver.';
    END IF;
    IF NEW."status" = 'SUBMITTED' AND OLD."status" = 'DRAFT' AND (NEW."submittedById" IS NULL OR NEW."submittedAt" IS NULL) THEN
      RAISE EXCEPTION 'A submitted quantitative analysis records who submitted it.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER quant_analysis_integrity
  BEFORE INSERT OR UPDATE ON "QuantAnalysis"
  FOR EACH ROW EXECUTE FUNCTION quant_analysis_integrity();

CREATE OR REPLACE FUNCTION quant_scenario_locked() RETURNS trigger AS $$
DECLARE
  aid TEXT;
  parent_status "QuantAnalysisStatus";
BEGIN
  IF TG_OP = 'DELETE' THEN
    aid := OLD."analysisId";
  ELSE
    aid := NEW."analysisId";
  END IF;
  SELECT "status" INTO parent_status FROM "QuantAnalysis" WHERE "id" = aid;
  IF parent_status = 'APPROVED' THEN
    RAISE EXCEPTION 'An approved quantitative analysis cannot change scenarios or inputs.';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER quant_scenario_integrity
  BEFORE INSERT OR UPDATE OR DELETE ON "QuantMitigationScenario"
  FOR EACH ROW EXECUTE FUNCTION quant_scenario_locked();

CREATE TRIGGER quant_input_integrity
  BEFORE INSERT OR UPDATE OR DELETE ON "QuantAnalysisInput"
  FOR EACH ROW EXECUTE FUNCTION quant_scenario_locked();

CREATE OR REPLACE FUNCTION quant_scenario_same_org() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (
       SELECT 1 FROM "QuantAnalysis" a
        WHERE a."id" = NEW."analysisId" AND a."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A quantitative scenario belongs to an analysis of its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER quant_mitigation_scenario_org
  BEFORE INSERT OR UPDATE ON "QuantMitigationScenario"
  FOR EACH ROW EXECUTE FUNCTION quant_scenario_same_org();

CREATE OR REPLACE FUNCTION quant_input_same_org() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (
       SELECT 1 FROM "QuantMitigationScenario" s
        WHERE s."id" = NEW."scenarioId"
          AND s."analysisId" = NEW."analysisId"
          AND s."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A quantitative input belongs to a scenario of its analysis and organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER quant_analysis_input_org
  BEFORE INSERT OR UPDATE ON "QuantAnalysisInput"
  FOR EACH ROW EXECUTE FUNCTION quant_input_same_org();

CREATE OR REPLACE FUNCTION quant_result_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (
       SELECT 1 FROM "QuantMitigationScenario" s
        WHERE s."id" = NEW."scenarioId"
          AND s."analysisId" = NEW."analysisId"
          AND s."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A quantitative result belongs to a scenario of its analysis.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER quant_simulation_result_integrity
  BEFORE INSERT OR UPDATE ON "QuantSimulationResult"
  FOR EACH ROW EXECUTE FUNCTION quant_result_integrity();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crip_app') THEN
    REVOKE DELETE, TRUNCATE ON "QuantAnalysis" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "QuantMitigationScenario" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "QuantAnalysisInput" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "QuantSimulationResult" FROM crip_app;
  END IF;
END
$$;