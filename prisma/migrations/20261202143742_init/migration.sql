-- CreateEnum
CREATE TYPE "RoleKey" AS ENUM ('SYSTEM_ADMINISTRATOR', 'CISO', 'CYBER_RISK_MANAGER', 'SECURITY_ANALYST', 'BUSINESS_RISK_OWNER', 'CONTROL_OWNER', 'TREATMENT_OWNER', 'RISK_ASSESSOR', 'RISK_APPROVER', 'INTERNAL_AUDITOR', 'COMPLIANCE_MANAGER', 'LEGAL_REVIEWER', 'FINANCE_REVIEWER', 'EXECUTIVE', 'BOARD_VIEWER', 'READ_ONLY_USER');

-- CreateEnum
CREATE TYPE "LifecycleStatus" AS ENUM ('DRAFT', 'IDENTIFIED', 'TRIAGE', 'ASSESSMENT', 'REVIEW', 'TREATMENT_PLANNING', 'APPROVAL', 'TREATMENT_IN_PROGRESS', 'VALIDATION', 'MONITORING', 'CLOSED');

-- CreateEnum
CREATE TYPE "RiskAssessmentState" AS ENUM ('UNASSESSED', 'IN_PROGRESS', 'PENDING_APPROVAL', 'APPROVED', 'RETURNED');

-- CreateEnum
CREATE TYPE "AssessmentStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('NONE', 'PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ApprovalType" AS ENUM ('ASSESSMENT');

-- CreateEnum
CREATE TYPE "TreatmentStrategy" AS ENUM ('MITIGATE', 'ACCEPT', 'AVOID', 'TRANSFER', 'SHARE');

-- CreateEnum
CREATE TYPE "TreatmentStatus" AS ENUM ('PLANNED', 'IN_PROGRESS', 'COMPLETED_SELF_REPORTED', 'VALIDATED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AcceptanceStatus" AS ENUM ('NOT_REQUESTED', 'FORMAL_ACCEPTANCE_REQUIRED');

-- CreateEnum
CREATE TYPE "MonitoringStatus" AS ENUM ('NOT_STARTED', 'ACTIVE');

-- CreateEnum
CREATE TYPE "AppetiteStatus" AS ENUM ('NOT_EVALUATED', 'WITHIN_APPETITE', 'OUTSIDE_APPETITE', 'OUTSIDE_TOLERANCE');

-- CreateEnum
CREATE TYPE "RiskRating" AS ENUM ('LOW', 'MODERATE', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "EffectivenessState" AS ENUM ('EFFECTIVE', 'PARTIALLY_EFFECTIVE', 'INEFFECTIVE', 'NOT_TESTED', 'INSUFFICIENT_EVIDENCE', 'NOT_APPLICABLE');

-- CreateEnum
CREATE TYPE "ControlNature" AS ENUM ('PREVENTIVE', 'DETECTIVE', 'CORRECTIVE');

-- CreateEnum
CREATE TYPE "ControlAutomation" AS ENUM ('MANUAL', 'AUTOMATED', 'HYBRID');

-- CreateEnum
CREATE TYPE "ControlImplementationStatus" AS ENUM ('PLANNED', 'PARTIALLY_IMPLEMENTED', 'IMPLEMENTED', 'RETIRED');

-- CreateEnum
CREATE TYPE "Confidence" AS ENUM ('LOW', 'MEDIUM', 'HIGH');

-- CreateEnum
CREATE TYPE "ImpactDimension" AS ENUM ('FINANCIAL', 'OPERATIONAL', 'CONFIDENTIALITY', 'INTEGRITY', 'AVAILABILITY', 'LEGAL', 'REGULATORY', 'CUSTOMER', 'REPUTATIONAL', 'STRATEGIC', 'HEALTH_AND_SAFETY', 'FINANCIAL_REPORTING');

-- CreateEnum
CREATE TYPE "AssessmentStage" AS ENUM ('INHERENT', 'RESIDUAL', 'TARGET');

-- CreateEnum
CREATE TYPE "Classification" AS ENUM ('PUBLIC', 'INTERNAL', 'CONFIDENTIAL', 'RESTRICTED');

-- CreateEnum
CREATE TYPE "CategoryStatus" AS ENUM ('ACTIVE', 'RETIRED');

-- CreateEnum
CREATE TYPE "ScoringLevelKind" AS ENUM ('LIKELIHOOD', 'IMPACT');

-- CreateEnum
CREATE TYPE "CounterKind" AS ENUM ('RISK', 'TREATMENT', 'CONTROL');

-- CreateTable
CREATE TABLE "Organization" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "baseCurrency" CHAR(3) NOT NULL DEFAULT 'USD',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Organization_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegalEntity" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "country" TEXT,

    CONSTRAINT "LegalEntity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Region" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "Region_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BusinessUnit" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "regionId" TEXT,
    "legalEntityId" TEXT,

    CONSTRAINT "BusinessUnit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "title" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "entraObjectId" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoleAssignment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "RoleKey" NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RoleAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RiskCategory" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "parentId" TEXT,
    "status" "CategoryStatus" NOT NULL DEFAULT 'ACTIVE',
    "mergedIntoId" TEXT,

    CONSTRAINT "RiskCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IdCounter" (
    "organizationId" TEXT NOT NULL,
    "kind" "CounterKind" NOT NULL,
    "year" INTEGER NOT NULL,
    "lastValue" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "IdCounter_pkey" PRIMARY KEY ("organizationId","kind","year")
);

-- CreateTable
CREATE TABLE "ScoringModel" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,

    CONSTRAINT "ScoringModel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScoringModelVersion" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "scoringModelId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "effectiveFrom" TIMESTAMPTZ(6) NOT NULL,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMPTZ(6),
    "calculationRule" TEXT NOT NULL DEFAULT 'LIKELIHOOD_X_IMPACT',
    "impactAggregation" TEXT NOT NULL DEFAULT 'MAX',
    "changeSummary" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScoringModelVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScoringLevel" (
    "id" TEXT NOT NULL,
    "scoringModelVersionId" TEXT NOT NULL,
    "kind" "ScoringLevelKind" NOT NULL,
    "value" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "definition" TEXT NOT NULL,

    CONSTRAINT "ScoringLevel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RatingBand" (
    "id" TEXT NOT NULL,
    "scoringModelVersionId" TEXT NOT NULL,
    "rating" "RiskRating" NOT NULL,
    "minScore" INTEGER NOT NULL,
    "maxScore" INTEGER NOT NULL,

    CONSTRAINT "RatingBand_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AppetiteStatement" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "statement" TEXT NOT NULL,
    "categoryId" TEXT,
    "appetiteMaxScore" INTEGER NOT NULL,
    "toleranceMaxScore" INTEGER NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "effectiveFrom" TIMESTAMPTZ(6) NOT NULL,
    "approvedById" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AppetiteStatement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Risk" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "riskNumber" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "executiveSummary" TEXT,
    "description" TEXT,
    "threatOrCondition" TEXT NOT NULL,
    "riskEvent" TEXT NOT NULL,
    "affectedAssetOrProcess" TEXT NOT NULL,
    "businessConsequence" TEXT NOT NULL,
    "riskStatement" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "riskSource" TEXT,
    "threatSource" TEXT,
    "vulnerability" TEXT,
    "rootCause" TEXT,
    "dateIdentified" DATE NOT NULL,
    "identifiedById" TEXT NOT NULL,
    "parentRiskId" TEXT,
    "classification" "Classification" NOT NULL DEFAULT 'INTERNAL',
    "legalEntityId" TEXT,
    "regionId" TEXT,
    "businessUnitId" TEXT,
    "ownerId" TEXT,
    "executiveSponsorId" TEXT,
    "securityRiskManagerId" TEXT,
    "assessorId" TEXT,
    "lifecycleStatus" "LifecycleStatus" NOT NULL DEFAULT 'DRAFT',
    "assessmentState" "RiskAssessmentState" NOT NULL DEFAULT 'UNASSESSED',
    "approvalStatus" "ApprovalStatus" NOT NULL DEFAULT 'NONE',
    "treatmentStrategy" "TreatmentStrategy",
    "acceptanceStatus" "AcceptanceStatus" NOT NULL DEFAULT 'NOT_REQUESTED',
    "monitoringStatus" "MonitoringStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "currentAssessmentId" TEXT,
    "inherentLikelihood" INTEGER,
    "inherentImpact" INTEGER,
    "inherentScore" INTEGER,
    "inherentRating" "RiskRating",
    "residualLikelihood" INTEGER,
    "residualImpact" INTEGER,
    "residualScore" INTEGER,
    "residualRating" "RiskRating",
    "targetLikelihood" INTEGER,
    "targetImpact" INTEGER,
    "targetScore" INTEGER,
    "targetRating" "RiskRating",
    "appetiteStatus" "AppetiteStatus" NOT NULL DEFAULT 'NOT_EVALUATED',
    "lastAssessedAt" TIMESTAMPTZ(6),
    "nextReviewDate" DATE,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "archivedAt" TIMESTAMPTZ(6),
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "Risk_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RiskAssessment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "riskId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "AssessmentStatus" NOT NULL DEFAULT 'DRAFT',
    "scoringModelVersionId" TEXT NOT NULL,
    "assessorId" TEXT NOT NULL,
    "wizardStep" INTEGER NOT NULL DEFAULT 1,
    "scenario" TEXT,
    "affectedContext" TEXT,
    "threats" TEXT,
    "vulnerabilities" TEXT,
    "predisposingConditions" TEXT,
    "inherentLikelihood" INTEGER,
    "inherentLikelihoodRationale" TEXT,
    "inherentImpact" INTEGER,
    "inherentImpactRationale" TEXT,
    "inherentScore" INTEGER,
    "inherentRating" "RiskRating",
    "residualLikelihood" INTEGER,
    "residualImpact" INTEGER,
    "residualScore" INTEGER,
    "residualRating" "RiskRating",
    "residualRationale" TEXT,
    "overrideRationale" TEXT,
    "appetiteStatus" "AppetiteStatus" NOT NULL DEFAULT 'NOT_EVALUATED',
    "appetiteStatementId" TEXT,
    "appetiteMaxScore" INTEGER,
    "toleranceMaxScore" INTEGER,
    "treatmentStrategy" "TreatmentStrategy",
    "treatmentRationale" TEXT,
    "treatmentAction" TEXT,
    "treatmentOwnerId" TEXT,
    "treatmentTargetDate" DATE,
    "targetLikelihood" INTEGER,
    "targetImpact" INTEGER,
    "targetScore" INTEGER,
    "targetRating" "RiskRating",
    "targetRationale" TEXT,
    "confidence" "Confidence",
    "assumptions" TEXT,
    "evidenceSummary" TEXT,
    "rationale" TEXT,
    "nextAssessmentDate" DATE,
    "submittedAt" TIMESTAMPTZ(6),
    "submittedById" TEXT,
    "approvedAt" TIMESTAMPTZ(6),
    "approvedById" TEXT,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "RiskAssessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssessmentImpactRating" (
    "id" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "stage" "AssessmentStage" NOT NULL,
    "dimension" "ImpactDimension" NOT NULL,
    "level" INTEGER NOT NULL,

    CONSTRAINT "AssessmentImpactRating_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Control" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "controlCode" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "objective" TEXT,
    "ownerId" TEXT,
    "nature" "ControlNature" NOT NULL,
    "automation" "ControlAutomation" NOT NULL DEFAULT 'MANUAL',
    "implementationStatus" "ControlImplementationStatus" NOT NULL DEFAULT 'IMPLEMENTED',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Control_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RiskControl" (
    "organizationId" TEXT NOT NULL,
    "riskId" TEXT NOT NULL,
    "controlId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RiskControl_pkey" PRIMARY KEY ("riskId","controlId")
);

-- CreateTable
CREATE TABLE "AssessmentControl" (
    "id" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "controlId" TEXT NOT NULL,
    "designEffectiveness" "EffectivenessState" NOT NULL DEFAULT 'NOT_TESTED',
    "operatingEffectiveness" "EffectivenessState" NOT NULL DEFAULT 'NOT_TESTED',
    "evidenceReference" TEXT,

    CONSTRAINT "AssessmentControl_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RiskTreatment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "treatmentNumber" TEXT NOT NULL,
    "riskId" TEXT NOT NULL,
    "sourceAssessmentId" TEXT NOT NULL,
    "strategy" "TreatmentStrategy" NOT NULL,
    "action" TEXT NOT NULL,
    "rationale" TEXT,
    "ownerId" TEXT NOT NULL,
    "originalDueDate" DATE NOT NULL,
    "status" "TreatmentStatus" NOT NULL DEFAULT 'PLANNED',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RiskTreatment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApprovalRequest" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "type" "ApprovalType" NOT NULL,
    "riskId" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "requestedById" TEXT NOT NULL,
    "requestedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMPTZ(6),
    "decisionRationale" TEXT,

    CONSTRAINT "ApprovalRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "occurredAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorId" TEXT,
    "actorLabel" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "recordType" TEXT NOT NULL,
    "recordId" TEXT NOT NULL,
    "recordLabel" TEXT,
    "previousValues" JSONB,
    "newValues" JSONB,
    "rationale" TEXT,
    "approvalReference" TEXT,
    "sourceSystem" TEXT NOT NULL DEFAULT 'platform',
    "correlationId" TEXT,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Organization_slug_key" ON "Organization"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "LegalEntity_organizationId_name_key" ON "LegalEntity"("organizationId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Region_organizationId_name_key" ON "Region"("organizationId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "BusinessUnit_organizationId_name_key" ON "BusinessUnit"("organizationId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "User_entraObjectId_key" ON "User"("entraObjectId");

-- CreateIndex
CREATE INDEX "User_organizationId_isActive_idx" ON "User"("organizationId", "isActive");

-- CreateIndex
CREATE INDEX "RoleAssignment_organizationId_role_idx" ON "RoleAssignment"("organizationId", "role");

-- CreateIndex
CREATE UNIQUE INDEX "RoleAssignment_userId_role_key" ON "RoleAssignment"("userId", "role");

-- CreateIndex
CREATE UNIQUE INDEX "RiskCategory_organizationId_name_key" ON "RiskCategory"("organizationId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "ScoringModel_organizationId_name_key" ON "ScoringModel"("organizationId", "name");

-- CreateIndex
CREATE INDEX "ScoringModelVersion_organizationId_isActive_idx" ON "ScoringModelVersion"("organizationId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "ScoringModelVersion_scoringModelId_version_key" ON "ScoringModelVersion"("scoringModelId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "ScoringLevel_scoringModelVersionId_kind_value_key" ON "ScoringLevel"("scoringModelVersionId", "kind", "value");

-- CreateIndex
CREATE UNIQUE INDEX "RatingBand_scoringModelVersionId_rating_key" ON "RatingBand"("scoringModelVersionId", "rating");

-- CreateIndex
CREATE INDEX "AppetiteStatement_organizationId_isActive_categoryId_idx" ON "AppetiteStatement"("organizationId", "isActive", "categoryId");

-- CreateIndex
CREATE UNIQUE INDEX "Risk_currentAssessmentId_key" ON "Risk"("currentAssessmentId");

-- CreateIndex
CREATE INDEX "Risk_organizationId_isArchived_lifecycleStatus_idx" ON "Risk"("organizationId", "isArchived", "lifecycleStatus");

-- CreateIndex
CREATE INDEX "Risk_organizationId_isArchived_residualRating_idx" ON "Risk"("organizationId", "isArchived", "residualRating");

-- CreateIndex
CREATE INDEX "Risk_organizationId_isArchived_residualLikelihood_residualI_idx" ON "Risk"("organizationId", "isArchived", "residualLikelihood", "residualImpact");

-- CreateIndex
CREATE INDEX "Risk_organizationId_isArchived_appetiteStatus_idx" ON "Risk"("organizationId", "isArchived", "appetiteStatus");

-- CreateIndex
CREATE INDEX "Risk_organizationId_categoryId_idx" ON "Risk"("organizationId", "categoryId");

-- CreateIndex
CREATE INDEX "Risk_organizationId_ownerId_idx" ON "Risk"("organizationId", "ownerId");

-- CreateIndex
CREATE INDEX "Risk_organizationId_businessUnitId_idx" ON "Risk"("organizationId", "businessUnitId");

-- CreateIndex
CREATE INDEX "Risk_organizationId_regionId_idx" ON "Risk"("organizationId", "regionId");

-- CreateIndex
CREATE INDEX "Risk_organizationId_createdAt_idx" ON "Risk"("organizationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Risk_organizationId_riskNumber_key" ON "Risk"("organizationId", "riskNumber");

-- CreateIndex
CREATE INDEX "RiskAssessment_organizationId_status_idx" ON "RiskAssessment"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "RiskAssessment_riskId_version_key" ON "RiskAssessment"("riskId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "AssessmentImpactRating_assessmentId_stage_dimension_key" ON "AssessmentImpactRating"("assessmentId", "stage", "dimension");

-- CreateIndex
CREATE UNIQUE INDEX "Control_organizationId_controlCode_key" ON "Control"("organizationId", "controlCode");

-- CreateIndex
CREATE INDEX "RiskControl_controlId_idx" ON "RiskControl"("controlId");

-- CreateIndex
CREATE UNIQUE INDEX "AssessmentControl_assessmentId_controlId_key" ON "AssessmentControl"("assessmentId", "controlId");

-- CreateIndex
CREATE INDEX "RiskTreatment_organizationId_status_originalDueDate_idx" ON "RiskTreatment"("organizationId", "status", "originalDueDate");

-- CreateIndex
CREATE INDEX "RiskTreatment_riskId_idx" ON "RiskTreatment"("riskId");

-- CreateIndex
CREATE UNIQUE INDEX "RiskTreatment_organizationId_treatmentNumber_key" ON "RiskTreatment"("organizationId", "treatmentNumber");

-- CreateIndex
CREATE INDEX "ApprovalRequest_organizationId_status_requestedAt_idx" ON "ApprovalRequest"("organizationId", "status", "requestedAt");

-- CreateIndex
CREATE INDEX "ApprovalRequest_assessmentId_idx" ON "ApprovalRequest"("assessmentId");

-- CreateIndex
CREATE INDEX "AuditEvent_organizationId_occurredAt_idx" ON "AuditEvent"("organizationId", "occurredAt");

-- CreateIndex
CREATE INDEX "AuditEvent_organizationId_recordType_recordId_occurredAt_idx" ON "AuditEvent"("organizationId", "recordType", "recordId", "occurredAt");

-- CreateIndex
CREATE INDEX "AuditEvent_organizationId_actorId_occurredAt_idx" ON "AuditEvent"("organizationId", "actorId", "occurredAt");

-- AddForeignKey
ALTER TABLE "LegalEntity" ADD CONSTRAINT "LegalEntity_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Region" ADD CONSTRAINT "Region_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessUnit" ADD CONSTRAINT "BusinessUnit_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessUnit" ADD CONSTRAINT "BusinessUnit_regionId_fkey" FOREIGN KEY ("regionId") REFERENCES "Region"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessUnit" ADD CONSTRAINT "BusinessUnit_legalEntityId_fkey" FOREIGN KEY ("legalEntityId") REFERENCES "LegalEntity"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoleAssignment" ADD CONSTRAINT "RoleAssignment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoleAssignment" ADD CONSTRAINT "RoleAssignment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskCategory" ADD CONSTRAINT "RiskCategory_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskCategory" ADD CONSTRAINT "RiskCategory_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "RiskCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskCategory" ADD CONSTRAINT "RiskCategory_mergedIntoId_fkey" FOREIGN KEY ("mergedIntoId") REFERENCES "RiskCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IdCounter" ADD CONSTRAINT "IdCounter_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScoringModel" ADD CONSTRAINT "ScoringModel_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScoringModelVersion" ADD CONSTRAINT "ScoringModelVersion_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScoringModelVersion" ADD CONSTRAINT "ScoringModelVersion_scoringModelId_fkey" FOREIGN KEY ("scoringModelId") REFERENCES "ScoringModel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScoringModelVersion" ADD CONSTRAINT "ScoringModelVersion_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScoringLevel" ADD CONSTRAINT "ScoringLevel_scoringModelVersionId_fkey" FOREIGN KEY ("scoringModelVersionId") REFERENCES "ScoringModelVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RatingBand" ADD CONSTRAINT "RatingBand_scoringModelVersionId_fkey" FOREIGN KEY ("scoringModelVersionId") REFERENCES "ScoringModelVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppetiteStatement" ADD CONSTRAINT "AppetiteStatement_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppetiteStatement" ADD CONSTRAINT "AppetiteStatement_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "RiskCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppetiteStatement" ADD CONSTRAINT "AppetiteStatement_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Risk" ADD CONSTRAINT "Risk_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Risk" ADD CONSTRAINT "Risk_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "RiskCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Risk" ADD CONSTRAINT "Risk_identifiedById_fkey" FOREIGN KEY ("identifiedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Risk" ADD CONSTRAINT "Risk_parentRiskId_fkey" FOREIGN KEY ("parentRiskId") REFERENCES "Risk"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Risk" ADD CONSTRAINT "Risk_legalEntityId_fkey" FOREIGN KEY ("legalEntityId") REFERENCES "LegalEntity"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Risk" ADD CONSTRAINT "Risk_regionId_fkey" FOREIGN KEY ("regionId") REFERENCES "Region"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Risk" ADD CONSTRAINT "Risk_businessUnitId_fkey" FOREIGN KEY ("businessUnitId") REFERENCES "BusinessUnit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Risk" ADD CONSTRAINT "Risk_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Risk" ADD CONSTRAINT "Risk_executiveSponsorId_fkey" FOREIGN KEY ("executiveSponsorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Risk" ADD CONSTRAINT "Risk_securityRiskManagerId_fkey" FOREIGN KEY ("securityRiskManagerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Risk" ADD CONSTRAINT "Risk_assessorId_fkey" FOREIGN KEY ("assessorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Risk" ADD CONSTRAINT "Risk_currentAssessmentId_fkey" FOREIGN KEY ("currentAssessmentId") REFERENCES "RiskAssessment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Risk" ADD CONSTRAINT "Risk_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskAssessment" ADD CONSTRAINT "RiskAssessment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskAssessment" ADD CONSTRAINT "RiskAssessment_riskId_fkey" FOREIGN KEY ("riskId") REFERENCES "Risk"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskAssessment" ADD CONSTRAINT "RiskAssessment_scoringModelVersionId_fkey" FOREIGN KEY ("scoringModelVersionId") REFERENCES "ScoringModelVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskAssessment" ADD CONSTRAINT "RiskAssessment_assessorId_fkey" FOREIGN KEY ("assessorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskAssessment" ADD CONSTRAINT "RiskAssessment_appetiteStatementId_fkey" FOREIGN KEY ("appetiteStatementId") REFERENCES "AppetiteStatement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskAssessment" ADD CONSTRAINT "RiskAssessment_treatmentOwnerId_fkey" FOREIGN KEY ("treatmentOwnerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskAssessment" ADD CONSTRAINT "RiskAssessment_submittedById_fkey" FOREIGN KEY ("submittedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskAssessment" ADD CONSTRAINT "RiskAssessment_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentImpactRating" ADD CONSTRAINT "AssessmentImpactRating_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "RiskAssessment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Control" ADD CONSTRAINT "Control_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Control" ADD CONSTRAINT "Control_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskControl" ADD CONSTRAINT "RiskControl_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskControl" ADD CONSTRAINT "RiskControl_riskId_fkey" FOREIGN KEY ("riskId") REFERENCES "Risk"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskControl" ADD CONSTRAINT "RiskControl_controlId_fkey" FOREIGN KEY ("controlId") REFERENCES "Control"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentControl" ADD CONSTRAINT "AssessmentControl_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "RiskAssessment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentControl" ADD CONSTRAINT "AssessmentControl_controlId_fkey" FOREIGN KEY ("controlId") REFERENCES "Control"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskTreatment" ADD CONSTRAINT "RiskTreatment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskTreatment" ADD CONSTRAINT "RiskTreatment_riskId_fkey" FOREIGN KEY ("riskId") REFERENCES "Risk"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskTreatment" ADD CONSTRAINT "RiskTreatment_sourceAssessmentId_fkey" FOREIGN KEY ("sourceAssessmentId") REFERENCES "RiskAssessment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskTreatment" ADD CONSTRAINT "RiskTreatment_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalRequest" ADD CONSTRAINT "ApprovalRequest_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalRequest" ADD CONSTRAINT "ApprovalRequest_riskId_fkey" FOREIGN KEY ("riskId") REFERENCES "Risk"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalRequest" ADD CONSTRAINT "ApprovalRequest_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "RiskAssessment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalRequest" ADD CONSTRAINT "ApprovalRequest_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalRequest" ADD CONSTRAINT "ApprovalRequest_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
