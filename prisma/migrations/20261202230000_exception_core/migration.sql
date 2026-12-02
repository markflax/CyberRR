-- Exception management, phase 1 (docs/EXCEPTION_MANAGEMENT.md, ADR-018).
-- Tables generated with `prisma migrate diff --from-schema ... --to-schema prisma/schema.prisma --script`;
-- the constraints, trigger, privileges and backfill at the end are written by hand.
-- Rollback: prisma/rollback/20261202230000_exception_core.sql.

-- CreateEnum
CREATE TYPE "ExceptionStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'INFORMATION_REQUIRED', 'PENDING_APPROVAL', 'APPROVED', 'ACTIVE', 'RENEWAL_PENDING', 'EXPIRED', 'SUSPENDED', 'REVOKED', 'REJECTED', 'WITHDRAWN', 'PENDING_CLOSURE_VALIDATION', 'CLOSED');

-- CreateEnum
CREATE TYPE "ExceptionRequestSource" AS ENUM ('BUSINESS_REQUEST', 'AUDIT_FINDING', 'VULNERABILITY_MANAGEMENT', 'RISK_ASSESSMENT', 'INCIDENT', 'PROJECT', 'OTHER');

-- CreateEnum
CREATE TYPE "ExceptionScopeKind" AS ENUM ('ASSET', 'APPLICATION', 'BUSINESS_SERVICE', 'HOSTNAME', 'CLOUD_RESOURCE', 'IDENTITY', 'USER_POPULATION', 'VENDOR', 'ENVIRONMENT', 'LOCATION');

-- CreateEnum
CREATE TYPE "ExceptionControlStatus" AS ENUM ('PLANNED', 'IN_PLACE');

-- CreateEnum
CREATE TYPE "ExceptionDocumentKind" AS ENUM ('BUSINESS_JUSTIFICATION', 'TECHNICAL_ASSESSMENT', 'SECURITY_ASSESSMENT', 'RISK_ACCEPTANCE_RATIONALE', 'ARCHITECTURE_DECISION', 'MEETING_NOTES', 'MANAGEMENT_DECISION', 'LEGAL_COMPLIANCE_ASSESSMENT', 'VENDOR_CORRESPONDENCE', 'CONTROL_VALIDATION', 'OPERATIONAL_CONSTRAINTS', 'REMEDIATION_PROGRESS', 'RENEWAL_JUSTIFICATION', 'CLOSURE_VERIFICATION', 'EXTERNAL_REFERENCE');

-- CreateEnum
CREATE TYPE "FundingStatus" AS ENUM ('NOT_REQUIRED', 'NOT_FUNDED', 'REQUESTED', 'APPROVED');

-- CreateEnum
CREATE TYPE "ExceptionRiskRelationship" AS ENUM ('CREATED_FROM', 'AFFECTS', 'INTRODUCES');

-- CreateEnum
CREATE TYPE "ExceptionApprovalStepKind" AS ENUM ('SECURITY_CONCURRENCE', 'RISK_ACCEPTANCE', 'TIER_APPROVAL');

-- CreateEnum
CREATE TYPE "ExceptionStepStatus" AS ENUM ('WAITING', 'PENDING', 'APPROVED', 'REJECTED', 'INVALIDATED');

-- CreateEnum
CREATE TYPE "ExceptionDecision" AS ENUM ('APPROVE', 'REJECT');

-- CreateTable
CREATE TABLE "ExceptionCategory" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "parentId" TEXT,
    "status" "CategoryStatus" NOT NULL DEFAULT 'ACTIVE',
    "riskCategoryId" TEXT,
    "reviewFrequencyDays" INTEGER NOT NULL DEFAULT 90,
    "maxDurationDays" INTEGER,
    "requirements" TEXT[],
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExceptionCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExceptionPolicyVersion" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "ChangeStatus" NOT NULL DEFAULT 'DRAFT',
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "policy" JSONB NOT NULL,
    "changeSummary" TEXT,
    "effectiveFrom" TIMESTAMPTZ(6) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExceptionPolicyVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Exception" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "exceptionNumber" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "categoryId" TEXT NOT NULL,
    "subcategoryId" TEXT,
    "status" "ExceptionStatus" NOT NULL DEFAULT 'DRAFT',
    "requestSource" "ExceptionRequestSource" NOT NULL DEFAULT 'BUSINESS_REQUEST',
    "tags" TEXT[],
    "classification" "Classification" NOT NULL DEFAULT 'CONFIDENTIAL',
    "requesterId" TEXT NOT NULL,
    "exceptionOwnerId" TEXT,
    "businessOwnerId" TEXT,
    "riskOwnerId" TEXT,
    "technicalOwnerId" TEXT,
    "controlOwnerId" TEXT,
    "businessUnitId" TEXT,
    "department" TEXT,
    "legalEntityId" TEXT,
    "country" CHAR(2),
    "regionId" TEXT,
    "policyReference" TEXT,
    "policyDocumentVersion" TEXT,
    "requirement" TEXT,
    "clauseReference" TEXT,
    "expectedState" TEXT,
    "actualState" TEXT,
    "deviationReason" TEXT,
    "proposedDeviation" TEXT,
    "obligations" TEXT,
    "businessPurpose" TEXT,
    "constraints" TEXT,
    "alternativesConsidered" TEXT,
    "alternativesRejectedReason" TEXT,
    "impactIfDenied" TEXT,
    "estimatedRemediationCost" DECIMAL(14,2),
    "dependencies" TEXT,
    "fundingRequirements" TEXT,
    "fundingStatus" "FundingStatus",
    "internetExposed" BOOLEAN NOT NULL DEFAULT false,
    "crownJewel" BOOLEAN NOT NULL DEFAULT false,
    "dataClassifications" "Classification"[],
    "privacyImpact" BOOLEAN NOT NULL DEFAULT false,
    "soxRelevant" BOOLEAN NOT NULL DEFAULT false,
    "monitoringApproach" TEXT,
    "exitStrategy" TEXT,
    "remediationTargetDate" DATE,
    "requestedEffectiveDate" DATE,
    "requestedExpirationDate" DATE,
    "approvedEffectiveDate" DATE,
    "originalExpirationDate" DATE,
    "currentExpirationDate" DATE,
    "nextReviewDate" DATE,
    "submittedAt" TIMESTAMPTZ(6),
    "submittedById" TEXT,
    "approvedAt" TIMESTAMPTZ(6),
    "firstAuthorizedAt" TIMESTAMPTZ(6),
    "closedAt" TIMESTAMPTZ(6),
    "renewalCount" INTEGER NOT NULL DEFAULT 0,
    "informationRequest" TEXT,
    "informationRequestedById" TEXT,
    "informationRequestedAt" TIMESTAMPTZ(6),
    "wizardStep" INTEGER NOT NULL DEFAULT 1,
    "currentVersionId" TEXT,
    "approvedVersionId" TEXT,
    "policyVersionId" TEXT,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "Exception_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExceptionRiskAssessment" (
    "id" TEXT NOT NULL,
    "exceptionId" TEXT NOT NULL,
    "scoringModelVersionId" TEXT NOT NULL,
    "assessorId" TEXT,
    "assessedAt" TIMESTAMPTZ(6),
    "threatScenario" TEXT,
    "vulnerabilities" TEXT,
    "consequences" TEXT,
    "inherentLikelihood" INTEGER,
    "inherentImpact" INTEGER,
    "inherentScore" INTEGER,
    "inherentRating" "RiskRating",
    "inherentRationale" TEXT,
    "residualLikelihood" INTEGER,
    "residualImpact" INTEGER,
    "residualScore" INTEGER,
    "residualRating" "RiskRating",
    "residualRationale" TEXT,
    "overrideRationale" TEXT,
    "projectedLikelihood" INTEGER,
    "projectedImpact" INTEGER,
    "projectedScore" INTEGER,
    "projectedRating" "RiskRating",
    "projectedRationale" TEXT,
    "targetLikelihood" INTEGER,
    "targetImpact" INTEGER,
    "targetScore" INTEGER,
    "targetRating" "RiskRating",
    "targetRationale" TEXT,
    "confidence" "Confidence",
    "appetiteStatus" "AppetiteStatus" NOT NULL DEFAULT 'NOT_EVALUATED',
    "appetiteStatementId" TEXT,
    "appetiteMaxScore" INTEGER,
    "toleranceMaxScore" INTEGER,

    CONSTRAINT "ExceptionRiskAssessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExceptionImpactRating" (
    "id" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "dimension" "ImpactDimension" NOT NULL,
    "level" INTEGER NOT NULL,

    CONSTRAINT "ExceptionImpactRating_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExceptionScopeItem" (
    "id" TEXT NOT NULL,
    "exceptionId" TEXT NOT NULL,
    "kind" "ExceptionScopeKind" NOT NULL,
    "identifier" TEXT NOT NULL,
    "description" TEXT,
    "excluded" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ExceptionScopeItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExceptionControl" (
    "id" TEXT NOT NULL,
    "exceptionId" TEXT NOT NULL,
    "controlId" TEXT NOT NULL,
    "status" "ExceptionControlStatus" NOT NULL DEFAULT 'IN_PLACE',
    "required" BOOLEAN NOT NULL DEFAULT true,
    "originalRequirement" TEXT,
    "mitigationRationale" TEXT,
    "designEffectiveness" "EffectivenessState" NOT NULL DEFAULT 'NOT_TESTED',
    "operatingEffectiveness" "EffectivenessState" NOT NULL DEFAULT 'NOT_TESTED',
    "evidenceReference" TEXT,

    CONSTRAINT "ExceptionControl_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExceptionDocument" (
    "id" TEXT NOT NULL,
    "exceptionId" TEXT NOT NULL,
    "kind" "ExceptionDocumentKind" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "reference" TEXT NOT NULL,
    "classification" "Classification" NOT NULL DEFAULT 'CONFIDENTIAL',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExceptionDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExceptionRiskLink" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "exceptionId" TEXT NOT NULL,
    "riskId" TEXT NOT NULL,
    "relationship" "ExceptionRiskRelationship" NOT NULL DEFAULT 'AFFECTS',
    "rationale" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExceptionRiskLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExceptionVersion" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "exceptionId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "contentSha256" CHAR(64) NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExceptionVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExceptionApprovalStep" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "exceptionId" TEXT NOT NULL,
    "exceptionVersionId" TEXT NOT NULL,
    "policyVersionId" TEXT NOT NULL,
    "kind" "ExceptionApprovalStepKind" NOT NULL,
    "sequence" INTEGER NOT NULL,
    "eligibleRoles" "RoleKey"[],
    "namedApproverId" TEXT,
    "status" "ExceptionStepStatus" NOT NULL DEFAULT 'WAITING',
    "activatedAt" TIMESTAMPTZ(6),
    "slaDueAt" TIMESTAMPTZ(6),
    "decidedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExceptionApprovalStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExceptionApprovalDecision" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "stepId" TEXT NOT NULL,
    "exceptionId" TEXT NOT NULL,
    "exceptionVersionId" TEXT NOT NULL,
    "contentSha256" CHAR(64) NOT NULL,
    "decision" "ExceptionDecision" NOT NULL,
    "rationale" TEXT NOT NULL,
    "conditions" TEXT,
    "approvedExpirationDate" DATE,
    "decidedById" TEXT NOT NULL,
    "requesterId" TEXT NOT NULL,
    "submittedById" TEXT NOT NULL,
    "assessorId" TEXT,
    "decidedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExceptionApprovalDecision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RiskAcceptanceRecord" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "exceptionId" TEXT NOT NULL,
    "exceptionVersionId" TEXT NOT NULL,
    "policyVersionId" TEXT NOT NULL,
    "scoringModelVersionId" TEXT NOT NULL,
    "acceptedById" TEXT NOT NULL,
    "decisionAuthority" TEXT NOT NULL,
    "acceptedScore" INTEGER NOT NULL,
    "acceptedRating" "RiskRating" NOT NULL,
    "appetiteStatus" "AppetiteStatus" NOT NULL,
    "rationale" TEXT NOT NULL,
    "conditions" TEXT,
    "terms" TEXT,
    "acceptedAt" TIMESTAMPTZ(6) NOT NULL,
    "validFrom" DATE NOT NULL,
    "validTo" DATE NOT NULL,

    CONSTRAINT "RiskAcceptanceRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExceptionAuthorizationPeriod" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "exceptionId" TEXT NOT NULL,
    "exceptionVersionId" TEXT NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "expiresOn" DATE NOT NULL,
    "grantedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "ExceptionAuthorizationPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ExceptionCategory_organizationId_code_key" ON "ExceptionCategory"("organizationId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "ExceptionPolicyVersion_organizationId_version_key" ON "ExceptionPolicyVersion"("organizationId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "Exception_currentVersionId_key" ON "Exception"("currentVersionId");

-- CreateIndex
CREATE UNIQUE INDEX "Exception_approvedVersionId_key" ON "Exception"("approvedVersionId");

-- CreateIndex
CREATE INDEX "Exception_organizationId_status_idx" ON "Exception"("organizationId", "status");

-- CreateIndex
CREATE INDEX "Exception_organizationId_currentExpirationDate_idx" ON "Exception"("organizationId", "currentExpirationDate");

-- CreateIndex
CREATE INDEX "Exception_organizationId_categoryId_idx" ON "Exception"("organizationId", "categoryId");

-- CreateIndex
CREATE INDEX "Exception_organizationId_businessUnitId_idx" ON "Exception"("organizationId", "businessUnitId");

-- CreateIndex
CREATE INDEX "Exception_organizationId_regionId_idx" ON "Exception"("organizationId", "regionId");

-- CreateIndex
CREATE INDEX "Exception_organizationId_requesterId_idx" ON "Exception"("organizationId", "requesterId");

-- CreateIndex
CREATE INDEX "Exception_organizationId_exceptionOwnerId_idx" ON "Exception"("organizationId", "exceptionOwnerId");

-- CreateIndex
CREATE INDEX "Exception_organizationId_riskOwnerId_idx" ON "Exception"("organizationId", "riskOwnerId");

-- CreateIndex
CREATE INDEX "Exception_organizationId_createdAt_idx" ON "Exception"("organizationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Exception_organizationId_exceptionNumber_key" ON "Exception"("organizationId", "exceptionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "ExceptionRiskAssessment_exceptionId_key" ON "ExceptionRiskAssessment"("exceptionId");

-- CreateIndex
CREATE UNIQUE INDEX "ExceptionImpactRating_assessmentId_dimension_key" ON "ExceptionImpactRating"("assessmentId", "dimension");

-- CreateIndex
CREATE INDEX "ExceptionScopeItem_exceptionId_idx" ON "ExceptionScopeItem"("exceptionId");

-- CreateIndex
CREATE UNIQUE INDEX "ExceptionControl_exceptionId_controlId_key" ON "ExceptionControl"("exceptionId", "controlId");

-- CreateIndex
CREATE INDEX "ExceptionDocument_exceptionId_idx" ON "ExceptionDocument"("exceptionId");

-- CreateIndex
CREATE INDEX "ExceptionRiskLink_organizationId_riskId_idx" ON "ExceptionRiskLink"("organizationId", "riskId");

-- CreateIndex
CREATE UNIQUE INDEX "ExceptionRiskLink_exceptionId_riskId_key" ON "ExceptionRiskLink"("exceptionId", "riskId");

-- CreateIndex
CREATE UNIQUE INDEX "ExceptionVersion_exceptionId_version_key" ON "ExceptionVersion"("exceptionId", "version");

-- CreateIndex
CREATE INDEX "ExceptionApprovalStep_organizationId_status_idx" ON "ExceptionApprovalStep"("organizationId", "status");

-- CreateIndex
CREATE INDEX "ExceptionApprovalStep_exceptionId_idx" ON "ExceptionApprovalStep"("exceptionId");

-- CreateIndex
CREATE UNIQUE INDEX "ExceptionApprovalStep_exceptionVersionId_kind_key" ON "ExceptionApprovalStep"("exceptionVersionId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "ExceptionApprovalDecision_stepId_key" ON "ExceptionApprovalDecision"("stepId");

-- CreateIndex
CREATE INDEX "ExceptionApprovalDecision_exceptionId_idx" ON "ExceptionApprovalDecision"("exceptionId");

-- CreateIndex
CREATE INDEX "RiskAcceptanceRecord_organizationId_acceptedAt_idx" ON "RiskAcceptanceRecord"("organizationId", "acceptedAt");

-- CreateIndex
CREATE INDEX "RiskAcceptanceRecord_exceptionId_idx" ON "RiskAcceptanceRecord"("exceptionId");

-- CreateIndex
CREATE INDEX "ExceptionAuthorizationPeriod_organizationId_effectiveFrom_e_idx" ON "ExceptionAuthorizationPeriod"("organizationId", "effectiveFrom", "expiresOn");

-- CreateIndex
CREATE INDEX "ExceptionAuthorizationPeriod_exceptionId_idx" ON "ExceptionAuthorizationPeriod"("exceptionId");

-- AddForeignKey
ALTER TABLE "ExceptionCategory" ADD CONSTRAINT "ExceptionCategory_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionCategory" ADD CONSTRAINT "ExceptionCategory_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "ExceptionCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionCategory" ADD CONSTRAINT "ExceptionCategory_riskCategoryId_fkey" FOREIGN KEY ("riskCategoryId") REFERENCES "RiskCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionPolicyVersion" ADD CONSTRAINT "ExceptionPolicyVersion_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exception" ADD CONSTRAINT "Exception_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exception" ADD CONSTRAINT "Exception_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ExceptionCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exception" ADD CONSTRAINT "Exception_subcategoryId_fkey" FOREIGN KEY ("subcategoryId") REFERENCES "ExceptionCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exception" ADD CONSTRAINT "Exception_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exception" ADD CONSTRAINT "Exception_exceptionOwnerId_fkey" FOREIGN KEY ("exceptionOwnerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exception" ADD CONSTRAINT "Exception_businessOwnerId_fkey" FOREIGN KEY ("businessOwnerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exception" ADD CONSTRAINT "Exception_riskOwnerId_fkey" FOREIGN KEY ("riskOwnerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exception" ADD CONSTRAINT "Exception_technicalOwnerId_fkey" FOREIGN KEY ("technicalOwnerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exception" ADD CONSTRAINT "Exception_controlOwnerId_fkey" FOREIGN KEY ("controlOwnerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exception" ADD CONSTRAINT "Exception_businessUnitId_fkey" FOREIGN KEY ("businessUnitId") REFERENCES "BusinessUnit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exception" ADD CONSTRAINT "Exception_legalEntityId_fkey" FOREIGN KEY ("legalEntityId") REFERENCES "LegalEntity"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exception" ADD CONSTRAINT "Exception_regionId_fkey" FOREIGN KEY ("regionId") REFERENCES "Region"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exception" ADD CONSTRAINT "Exception_submittedById_fkey" FOREIGN KEY ("submittedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exception" ADD CONSTRAINT "Exception_informationRequestedById_fkey" FOREIGN KEY ("informationRequestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exception" ADD CONSTRAINT "Exception_currentVersionId_fkey" FOREIGN KEY ("currentVersionId") REFERENCES "ExceptionVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exception" ADD CONSTRAINT "Exception_approvedVersionId_fkey" FOREIGN KEY ("approvedVersionId") REFERENCES "ExceptionVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exception" ADD CONSTRAINT "Exception_policyVersionId_fkey" FOREIGN KEY ("policyVersionId") REFERENCES "ExceptionPolicyVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionRiskAssessment" ADD CONSTRAINT "ExceptionRiskAssessment_exceptionId_fkey" FOREIGN KEY ("exceptionId") REFERENCES "Exception"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionRiskAssessment" ADD CONSTRAINT "ExceptionRiskAssessment_scoringModelVersionId_fkey" FOREIGN KEY ("scoringModelVersionId") REFERENCES "ScoringModelVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionRiskAssessment" ADD CONSTRAINT "ExceptionRiskAssessment_assessorId_fkey" FOREIGN KEY ("assessorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionRiskAssessment" ADD CONSTRAINT "ExceptionRiskAssessment_appetiteStatementId_fkey" FOREIGN KEY ("appetiteStatementId") REFERENCES "AppetiteStatement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionImpactRating" ADD CONSTRAINT "ExceptionImpactRating_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "ExceptionRiskAssessment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionScopeItem" ADD CONSTRAINT "ExceptionScopeItem_exceptionId_fkey" FOREIGN KEY ("exceptionId") REFERENCES "Exception"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionControl" ADD CONSTRAINT "ExceptionControl_exceptionId_fkey" FOREIGN KEY ("exceptionId") REFERENCES "Exception"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionControl" ADD CONSTRAINT "ExceptionControl_controlId_fkey" FOREIGN KEY ("controlId") REFERENCES "Control"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionDocument" ADD CONSTRAINT "ExceptionDocument_exceptionId_fkey" FOREIGN KEY ("exceptionId") REFERENCES "Exception"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionDocument" ADD CONSTRAINT "ExceptionDocument_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionRiskLink" ADD CONSTRAINT "ExceptionRiskLink_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionRiskLink" ADD CONSTRAINT "ExceptionRiskLink_exceptionId_fkey" FOREIGN KEY ("exceptionId") REFERENCES "Exception"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionRiskLink" ADD CONSTRAINT "ExceptionRiskLink_riskId_fkey" FOREIGN KEY ("riskId") REFERENCES "Risk"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionRiskLink" ADD CONSTRAINT "ExceptionRiskLink_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionVersion" ADD CONSTRAINT "ExceptionVersion_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionVersion" ADD CONSTRAINT "ExceptionVersion_exceptionId_fkey" FOREIGN KEY ("exceptionId") REFERENCES "Exception"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionVersion" ADD CONSTRAINT "ExceptionVersion_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionApprovalStep" ADD CONSTRAINT "ExceptionApprovalStep_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionApprovalStep" ADD CONSTRAINT "ExceptionApprovalStep_exceptionId_fkey" FOREIGN KEY ("exceptionId") REFERENCES "Exception"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionApprovalStep" ADD CONSTRAINT "ExceptionApprovalStep_exceptionVersionId_fkey" FOREIGN KEY ("exceptionVersionId") REFERENCES "ExceptionVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionApprovalStep" ADD CONSTRAINT "ExceptionApprovalStep_policyVersionId_fkey" FOREIGN KEY ("policyVersionId") REFERENCES "ExceptionPolicyVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionApprovalStep" ADD CONSTRAINT "ExceptionApprovalStep_namedApproverId_fkey" FOREIGN KEY ("namedApproverId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionApprovalDecision" ADD CONSTRAINT "ExceptionApprovalDecision_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionApprovalDecision" ADD CONSTRAINT "ExceptionApprovalDecision_stepId_fkey" FOREIGN KEY ("stepId") REFERENCES "ExceptionApprovalStep"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionApprovalDecision" ADD CONSTRAINT "ExceptionApprovalDecision_exceptionId_fkey" FOREIGN KEY ("exceptionId") REFERENCES "Exception"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionApprovalDecision" ADD CONSTRAINT "ExceptionApprovalDecision_exceptionVersionId_fkey" FOREIGN KEY ("exceptionVersionId") REFERENCES "ExceptionVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionApprovalDecision" ADD CONSTRAINT "ExceptionApprovalDecision_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskAcceptanceRecord" ADD CONSTRAINT "RiskAcceptanceRecord_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskAcceptanceRecord" ADD CONSTRAINT "RiskAcceptanceRecord_exceptionId_fkey" FOREIGN KEY ("exceptionId") REFERENCES "Exception"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskAcceptanceRecord" ADD CONSTRAINT "RiskAcceptanceRecord_exceptionVersionId_fkey" FOREIGN KEY ("exceptionVersionId") REFERENCES "ExceptionVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskAcceptanceRecord" ADD CONSTRAINT "RiskAcceptanceRecord_policyVersionId_fkey" FOREIGN KEY ("policyVersionId") REFERENCES "ExceptionPolicyVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskAcceptanceRecord" ADD CONSTRAINT "RiskAcceptanceRecord_scoringModelVersionId_fkey" FOREIGN KEY ("scoringModelVersionId") REFERENCES "ScoringModelVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskAcceptanceRecord" ADD CONSTRAINT "RiskAcceptanceRecord_acceptedById_fkey" FOREIGN KEY ("acceptedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionAuthorizationPeriod" ADD CONSTRAINT "ExceptionAuthorizationPeriod_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionAuthorizationPeriod" ADD CONSTRAINT "ExceptionAuthorizationPeriod_exceptionId_fkey" FOREIGN KEY ("exceptionId") REFERENCES "Exception"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionAuthorizationPeriod" ADD CONSTRAINT "ExceptionAuthorizationPeriod_exceptionVersionId_fkey" FOREIGN KEY ("exceptionVersionId") REFERENCES "ExceptionVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ─────────────────────────── Integrity rules (hand-written) ───────────────────────────

ALTER TABLE "Exception" ADD CONSTRAINT "Exception_title_not_blank"
  CHECK (length(btrim("title")) > 0);

-- Once an exception has been authorized it always carries the version and dates that authorized it.
ALTER TABLE "Exception" ADD CONSTRAINT "Exception_authorized_requires_dates"
  CHECK (
    "status" NOT IN ('APPROVED', 'ACTIVE', 'RENEWAL_PENDING', 'EXPIRED', 'SUSPENDED', 'REVOKED', 'PENDING_CLOSURE_VALIDATION', 'CLOSED')
    OR (
      "approvedVersionId" IS NOT NULL AND "approvedAt" IS NOT NULL AND "approvedEffectiveDate" IS NOT NULL
      AND "originalExpirationDate" IS NOT NULL AND "currentExpirationDate" IS NOT NULL AND "firstAuthorizedAt" IS NOT NULL
    )
  );

ALTER TABLE "Exception" ADD CONSTRAINT "Exception_expiry_after_effective"
  CHECK (
    ("requestedExpirationDate" IS NULL OR "requestedEffectiveDate" IS NULL OR "requestedExpirationDate" >= "requestedEffectiveDate")
    AND ("currentExpirationDate" IS NULL OR "approvedEffectiveDate" IS NULL OR "currentExpirationDate" >= "approvedEffectiveDate")
  );

-- Without a renewal the authorization can end earlier than first granted, never later.
ALTER TABLE "Exception" ADD CONSTRAINT "Exception_original_expiry_preserved"
  CHECK (
    "renewalCount" > 0 OR "originalExpirationDate" IS NULL OR "currentExpirationDate" IS NULL
    OR "currentExpirationDate" <= "originalExpirationDate"
  );

ALTER TABLE "Exception" ADD CONSTRAINT "Exception_renewal_count_non_negative"
  CHECK ("renewalCount" >= 0);

-- A submitted exception names its accountable people and the version that was submitted.
ALTER TABLE "Exception" ADD CONSTRAINT "Exception_submitted_requires_owners"
  CHECK (
    "status" IN ('DRAFT', 'WITHDRAWN')
    OR ("exceptionOwnerId" IS NOT NULL AND "riskOwnerId" IS NOT NULL AND "submittedById" IS NOT NULL AND "currentVersionId" IS NOT NULL)
  );

ALTER TABLE "ExceptionVersion" ADD CONSTRAINT "ExceptionVersion_sha256_format"
  CHECK ("contentSha256" ~ '^[0-9a-f]{64}$');

ALTER TABLE "ExceptionApprovalStep" ADD CONSTRAINT "ExceptionApprovalStep_has_approver"
  CHECK ("namedApproverId" IS NOT NULL OR cardinality("eligibleRoles") > 0);

-- Nobody approves an exception they requested, submitted or assessed.
ALTER TABLE "ExceptionApprovalDecision" ADD CONSTRAINT "ExceptionApprovalDecision_segregation_of_duties"
  CHECK (
    "decidedById" <> "requesterId" AND "decidedById" <> "submittedById"
    AND ("assessorId" IS NULL OR "decidedById" <> "assessorId")
  );

ALTER TABLE "ExceptionApprovalDecision" ADD CONSTRAINT "ExceptionApprovalDecision_rationale_required"
  CHECK (length(btrim("rationale")) >= 10);

-- One decision per person per version: concurrence and acceptance come from different people.
CREATE UNIQUE INDEX "ExceptionApprovalDecision_one_per_person_per_version"
  ON "ExceptionApprovalDecision"("exceptionVersionId", "decidedById");

ALTER TABLE "RiskAcceptanceRecord" ADD CONSTRAINT "RiskAcceptanceRecord_validity_range"
  CHECK ("validTo" >= "validFrom" AND "acceptedScore" >= 1);

ALTER TABLE "ExceptionAuthorizationPeriod" ADD CONSTRAINT "ExceptionAuthorizationPeriod_range"
  CHECK ("expiresOn" >= "effectiveFrom");

ALTER TABLE "ExceptionPolicyVersion" ADD CONSTRAINT "ExceptionPolicyVersion_active_matches_status"
  CHECK ("isActive" = ("status" = 'ACTIVE'));

CREATE UNIQUE INDEX "ExceptionPolicyVersion_one_active_per_org"
  ON "ExceptionPolicyVersion"("organizationId") WHERE "isActive";

-- The first authorization's expiry and start are history: once set they never change.
CREATE OR REPLACE FUNCTION exception_original_dates_immutable() RETURNS trigger AS $$
BEGIN
  IF OLD."originalExpirationDate" IS NOT NULL AND NEW."originalExpirationDate" IS DISTINCT FROM OLD."originalExpirationDate" THEN
    RAISE EXCEPTION 'The original expiration date of an exception cannot be changed.';
  END IF;
  IF OLD."firstAuthorizedAt" IS NOT NULL AND NEW."firstAuthorizedAt" IS DISTINCT FROM OLD."firstAuthorizedAt" THEN
    RAISE EXCEPTION 'The first authorization time of an exception cannot be changed.';
  END IF;
  IF NEW."exceptionNumber" IS DISTINCT FROM OLD."exceptionNumber" THEN
    RAISE EXCEPTION 'An exception number cannot be changed.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER exception_original_dates_immutable
  BEFORE UPDATE ON "Exception"
  FOR EACH ROW EXECUTE FUNCTION exception_original_dates_immutable();

-- Versions, decisions, acceptance records and authorization periods are append-only for the
-- runtime role. No trigger is used, so the migration role can still remove demo data.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crip_app') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON "ExceptionVersion" FROM crip_app;
    REVOKE UPDATE, DELETE, TRUNCATE ON "ExceptionApprovalDecision" FROM crip_app;
    REVOKE UPDATE, DELETE, TRUNCATE ON "RiskAcceptanceRecord" FROM crip_app;
    REVOKE UPDATE, DELETE, TRUNCATE ON "ExceptionAuthorizationPeriod" FROM crip_app;
  END IF;
END
$$;

-- ─────────────────────────── Backfill for existing organizations ───────────────────────────
-- Same taxonomy and policy as bootstrapOrganization (src/server/domains/exception/taxonomy.ts and
-- policy.ts). Idempotent: organizations that already have them are skipped.

CREATE TEMP TABLE exception_default_category (code text, name text, parent text, risk_category text, review_days int, max_days int, requirements text[]);
INSERT INTO exception_default_category VALUES
    ('POLICY', 'Policy', NULL, 'Security governance', 90, NULL, ARRAY[]::text[]),
    ('SECURITY_STANDARD', 'Security standard', NULL, 'Security governance', 90, NULL, ARRAY[]::text[]),
    ('VULNERABILITY', 'Vulnerability', NULL, 'Vulnerability management', 30, NULL, ARRAY['scope:ASSET']::text[]),
    ('PATCH_MANAGEMENT', 'Patch management', NULL, 'Vulnerability management', 30, NULL, ARRAY[]::text[]),
    ('PATCH_OS', 'Operating system patching', 'PATCH_MANAGEMENT', 'Vulnerability management', 30, NULL, ARRAY[]::text[]),
    ('PATCH_APPLICATION', 'Application patching', 'PATCH_MANAGEMENT', 'Vulnerability management', 30, NULL, ARRAY[]::text[]),
    ('IDENTITY_ACCESS', 'Identity and access', NULL, 'Identity and access management', 90, NULL, ARRAY[]::text[]),
    ('IAM_MFA', 'Multi-factor authentication', 'IDENTITY_ACCESS', 'Identity and access management', 90, NULL, ARRAY[]::text[]),
    ('IAM_PRIVILEGED', 'Privileged access', 'IDENTITY_ACCESS', 'Privileged access', 30, NULL, ARRAY[]::text[]),
    ('ENDPOINT', 'Endpoint security', NULL, 'Endpoint security', 90, NULL, ARRAY[]::text[]),
    ('NETWORK', 'Network security', NULL, 'Network security', 90, NULL, ARRAY[]::text[]),
    ('CLOUD', 'Cloud security', NULL, 'Cloud security', 90, NULL, ARRAY['scope:CLOUD_RESOURCE']::text[]),
    ('DATA_PROTECTION', 'Data protection', NULL, 'Data protection', 90, NULL, ARRAY['dataClassifications']::text[]),
    ('LEGACY_TECHNOLOGY', 'Legacy technology', NULL, 'Technology obsolescence', 90, NULL, ARRAY[]::text[]),
    ('THIRD_PARTY', 'Third-party security', NULL, 'Third-party security', 90, NULL, ARRAY['scope:VENDOR']::text[]),
    ('APPLICATION_SECURITY', 'Application security', NULL, 'Application security', 90, NULL, ARRAY['scope:APPLICATION']::text[]),
    ('ARCHITECTURE', 'Architecture', NULL, 'Security governance', 180, NULL, ARRAY['doc:ARCHITECTURE_DECISION']::text[]),
    ('REGULATORY', 'Regulatory', NULL, 'Regulatory compliance', 30, 90, ARRAY['obligations', 'doc:LEGAL_COMPLIANCE_ASSESSMENT']::text[]),
    ('BUSINESS_CONTINUITY', 'Business continuity', NULL, 'Business continuity', 90, NULL, ARRAY[]::text[]),
    ('M_AND_A', 'Mergers and acquisitions', NULL, 'Mergers and acquisitions', 90, NULL, ARRAY[]::text[]),
    ('AUDIT_FINDING_EXTENSION', 'Audit finding extension', NULL, 'Regulatory compliance', 30, 90, ARRAY['obligations']::text[]),
    ('EMERGENCY', 'Emergency', NULL, NULL, 7, 3, ARRAY[]::text[]),
    ('AI_SECURITY', 'AI security', NULL, 'Artificial intelligence', 90, NULL, ARRAY[]::text[]);

INSERT INTO "ExceptionCategory" ("id", "organizationId", "code", "name", "riskCategoryId", "reviewFrequencyDays", "maxDurationDays", "requirements")
SELECT gen_random_uuid()::text, o."id", d.code, d.name, rc."id", d.review_days, d.max_days, d.requirements
  FROM "Organization" o
 CROSS JOIN exception_default_category d
  LEFT JOIN "RiskCategory" rc ON rc."organizationId" = o."id" AND rc."name" = d.risk_category
 WHERE d.parent IS NULL
   AND NOT EXISTS (SELECT 1 FROM "ExceptionCategory" e WHERE e."organizationId" = o."id" AND e."code" = d.code);

INSERT INTO "ExceptionCategory" ("id", "organizationId", "code", "name", "parentId", "riskCategoryId", "reviewFrequencyDays", "maxDurationDays", "requirements")
SELECT gen_random_uuid()::text, o."id", d.code, d.name, p."id", rc."id", d.review_days, d.max_days, d.requirements
  FROM "Organization" o
 CROSS JOIN exception_default_category d
  JOIN "ExceptionCategory" p ON p."organizationId" = o."id" AND p."code" = d.parent
  LEFT JOIN "RiskCategory" rc ON rc."organizationId" = o."id" AND rc."name" = d.risk_category
 WHERE d.parent IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM "ExceptionCategory" e WHERE e."organizationId" = o."id" AND e."code" = d.code);

INSERT INTO "ExceptionPolicyVersion" ("id", "organizationId", "version", "status", "isActive", "policy", "changeSummary", "effectiveFrom")
SELECT gen_random_uuid()::text, o."id", 1, 'ACTIVE', true,
       '{"maxDurationDays":{"LOW":365,"MODERATE":180,"HIGH":90,"CRITICAL":30},"emergencyMaxHours":72,"securityConcurrenceRoles":["CYBER_RISK_MANAGER","CISO"],"tierApproverRoles":{"HIGH":["RISK_APPROVER","CISO"],"CRITICAL":["CISO"],"OUTSIDE_TOLERANCE":["CISO"]},"riskAcceptanceFallbackRoles":["RISK_APPROVER","CISO"],"approvalSlaDays":5,"expiringWindowDays":30}'::jsonb,
       'Initial default exception policy (exception-default-v1). Project defaults subject to organizational approval.',
       CURRENT_TIMESTAMP
  FROM "Organization" o
 WHERE NOT EXISTS (SELECT 1 FROM "ExceptionPolicyVersion" p WHERE p."organizationId" = o."id");

DROP TABLE exception_default_category;
