-- G9: control library v2. Additive only: nullable columns on "Control" (every new field starts
-- empty and is shown as not recorded), a row version with a constant default, and two new tables:
-- where a control applies (business unit, legal entity, region or asset, one per row) and which
-- controls compensate for which. No existing column, row or constraint changes.

-- CreateEnum
CREATE TYPE "ControlDomain" AS ENUM ('GOVERNANCE', 'RISK_MANAGEMENT', 'ASSET_MANAGEMENT', 'IDENTITY_AND_ACCESS', 'DATA_PROTECTION', 'CRYPTOGRAPHY', 'NETWORK_SECURITY', 'ENDPOINT_SECURITY', 'CLOUD_SECURITY', 'SECURE_DEVELOPMENT', 'VULNERABILITY_MANAGEMENT', 'CHANGE_MANAGEMENT', 'LOGGING_AND_MONITORING', 'INCIDENT_RESPONSE', 'BUSINESS_CONTINUITY', 'THIRD_PARTY', 'AWARENESS_AND_TRAINING', 'PHYSICAL_SECURITY', 'PRIVACY', 'OTHER');

-- CreateEnum
CREATE TYPE "ControlType" AS ENUM ('ADMINISTRATIVE', 'TECHNICAL', 'PHYSICAL');

-- CreateEnum
CREATE TYPE "ControlFrequency" AS ENUM ('CONTINUOUS', 'DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'SEMI_ANNUALLY', 'ANNUALLY', 'EVENT_DRIVEN');

-- CreateEnum
CREATE TYPE "ControlMaturity" AS ENUM ('INITIAL', 'DEVELOPING', 'DEFINED', 'MANAGED', 'OPTIMIZING');

-- CreateEnum
CREATE TYPE "ControlScopeType" AS ENUM ('BUSINESS_UNIT', 'LEGAL_ENTITY', 'REGION', 'ASSET');


-- AlterTable
ALTER TABLE "Control" ADD COLUMN     "businessOwnerId" TEXT,
ADD COLUMN     "category" TEXT,
ADD COLUMN     "controlType" "ControlType",
ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "domain" "ControlDomain",
ADD COLUMN     "evidenceRequirements" TEXT,
ADD COLUMN     "frequency" "ControlFrequency",
ADD COLUMN     "implementationDescription" TEXT,
ADD COLUMN     "keyControl" BOOLEAN,
ADD COLUMN     "maturity" "ControlMaturity",
ADD COLUMN     "operatorId" TEXT,
ADD COLUMN     "rowVersion" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "soxRelevant" BOOLEAN,
ADD COLUMN     "testingFrequency" "ControlFrequency",
ADD COLUMN     "updatedAt" TIMESTAMPTZ(6);

-- CreateTable
CREATE TABLE "ControlApplicability" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "controlId" TEXT NOT NULL,
    "scopeType" "ControlScopeType" NOT NULL,
    "businessUnitId" TEXT,
    "legalEntityId" TEXT,
    "regionId" TEXT,
    "assetId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ControlApplicability_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ControlCompensation" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "controlId" TEXT NOT NULL,
    "compensatingControlId" TEXT NOT NULL,
    "rationale" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ControlCompensation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ControlApplicability_organizationId_scopeType_idx" ON "ControlApplicability"("organizationId", "scopeType");

-- CreateIndex
CREATE INDEX "ControlApplicability_businessUnitId_idx" ON "ControlApplicability"("businessUnitId");

-- CreateIndex
CREATE INDEX "ControlApplicability_legalEntityId_idx" ON "ControlApplicability"("legalEntityId");

-- CreateIndex
CREATE INDEX "ControlApplicability_regionId_idx" ON "ControlApplicability"("regionId");

-- CreateIndex
CREATE INDEX "ControlApplicability_assetId_idx" ON "ControlApplicability"("assetId");

-- CreateIndex
CREATE UNIQUE INDEX "ControlApplicability_controlId_businessUnitId_key" ON "ControlApplicability"("controlId", "businessUnitId");

-- CreateIndex
CREATE UNIQUE INDEX "ControlApplicability_controlId_legalEntityId_key" ON "ControlApplicability"("controlId", "legalEntityId");

-- CreateIndex
CREATE UNIQUE INDEX "ControlApplicability_controlId_regionId_key" ON "ControlApplicability"("controlId", "regionId");

-- CreateIndex
CREATE UNIQUE INDEX "ControlApplicability_controlId_assetId_key" ON "ControlApplicability"("controlId", "assetId");

-- CreateIndex
CREATE INDEX "ControlCompensation_compensatingControlId_idx" ON "ControlCompensation"("compensatingControlId");

-- CreateIndex
CREATE INDEX "ControlCompensation_organizationId_idx" ON "ControlCompensation"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "ControlCompensation_controlId_compensatingControlId_key" ON "ControlCompensation"("controlId", "compensatingControlId");

-- CreateIndex
CREATE INDEX "Control_organizationId_domain_idx" ON "Control"("organizationId", "domain");

-- AddForeignKey
ALTER TABLE "Control" ADD CONSTRAINT "Control_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Control" ADD CONSTRAINT "Control_businessOwnerId_fkey" FOREIGN KEY ("businessOwnerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Control" ADD CONSTRAINT "Control_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlApplicability" ADD CONSTRAINT "ControlApplicability_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlApplicability" ADD CONSTRAINT "ControlApplicability_controlId_fkey" FOREIGN KEY ("controlId") REFERENCES "Control"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlApplicability" ADD CONSTRAINT "ControlApplicability_businessUnitId_fkey" FOREIGN KEY ("businessUnitId") REFERENCES "BusinessUnit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlApplicability" ADD CONSTRAINT "ControlApplicability_legalEntityId_fkey" FOREIGN KEY ("legalEntityId") REFERENCES "LegalEntity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlApplicability" ADD CONSTRAINT "ControlApplicability_regionId_fkey" FOREIGN KEY ("regionId") REFERENCES "Region"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlApplicability" ADD CONSTRAINT "ControlApplicability_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlApplicability" ADD CONSTRAINT "ControlApplicability_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlCompensation" ADD CONSTRAINT "ControlCompensation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlCompensation" ADD CONSTRAINT "ControlCompensation_controlId_fkey" FOREIGN KEY ("controlId") REFERENCES "Control"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlCompensation" ADD CONSTRAINT "ControlCompensation_compensatingControlId_fkey" FOREIGN KEY ("compensatingControlId") REFERENCES "Control"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlCompensation" ADD CONSTRAINT "ControlCompensation_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- An applicability row names exactly the one target its type says.
ALTER TABLE "ControlApplicability" ADD CONSTRAINT "ControlApplicability_target_matches_type"
  CHECK (
    ("scopeType" = 'BUSINESS_UNIT') = ("businessUnitId" IS NOT NULL)
    AND ("scopeType" = 'LEGAL_ENTITY') = ("legalEntityId" IS NOT NULL)
    AND ("scopeType" = 'REGION') = ("regionId" IS NOT NULL)
    AND ("scopeType" = 'ASSET') = ("assetId" IS NOT NULL)
  );

-- A control never compensates for itself, and the reason it is relied on is written down.
ALTER TABLE "ControlCompensation" ADD CONSTRAINT "ControlCompensation_not_self"
  CHECK ("controlId" <> "compensatingControlId");

ALTER TABLE "ControlCompensation" ADD CONSTRAINT "ControlCompensation_rationale_valid"
  CHECK (length(btrim("rationale")) BETWEEN 10 AND 1000);

-- A control's people belong to its organization; its identifier never changes, and its creator,
-- once recorded, never changes. Controls created before G9 keep a null creator.
CREATE OR REPLACE FUNCTION control_integrity() RETURNS trigger AS $$
BEGIN
  IF (NEW."ownerId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."ownerId" AND "organizationId" = NEW."organizationId"))
     OR (NEW."operatorId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."operatorId" AND "organizationId" = NEW."organizationId"))
     OR (NEW."businessOwnerId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."businessOwnerId" AND "organizationId" = NEW."organizationId"))
     OR (NEW."createdById" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId")) THEN
    RAISE EXCEPTION 'A control''s owner, operator, business owner and creator belong to its organization.';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
       OR NEW."controlCode" IS DISTINCT FROM OLD."controlCode"
       OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt"
       OR (OLD."createdById" IS NOT NULL AND NEW."createdById" IS DISTINCT FROM OLD."createdById") THEN
      RAISE EXCEPTION 'The identifier and creator of a control cannot be changed.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER control_integrity
  BEFORE INSERT OR UPDATE ON "Control"
  FOR EACH ROW EXECUTE FUNCTION control_integrity();

-- Applicability joins a control to a target of the same organization, recorded by a person of it.
CREATE OR REPLACE FUNCTION control_applicability_same_organization() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Control" WHERE "id" = NEW."controlId" AND "organizationId" = NEW."organizationId")
     OR NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId")
     OR (NEW."businessUnitId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "BusinessUnit" WHERE "id" = NEW."businessUnitId" AND "organizationId" = NEW."organizationId"))
     OR (NEW."legalEntityId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "LegalEntity" WHERE "id" = NEW."legalEntityId" AND "organizationId" = NEW."organizationId"))
     OR (NEW."regionId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Region" WHERE "id" = NEW."regionId" AND "organizationId" = NEW."organizationId"))
     OR (NEW."assetId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Asset" WHERE "id" = NEW."assetId" AND "organizationId" = NEW."organizationId")) THEN
    RAISE EXCEPTION 'A control applies only within its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER control_applicability_same_organization
  BEFORE INSERT OR UPDATE ON "ControlApplicability"
  FOR EACH ROW EXECUTE FUNCTION control_applicability_same_organization();

-- A compensation joins two controls of one organization, recorded by a person of it.
CREATE OR REPLACE FUNCTION control_compensation_same_organization() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Control" WHERE "id" = NEW."controlId" AND "organizationId" = NEW."organizationId")
     OR NOT EXISTS (SELECT 1 FROM "Control" WHERE "id" = NEW."compensatingControlId" AND "organizationId" = NEW."organizationId")
     OR NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."createdById" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A control is compensated only by controls of its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER control_compensation_same_organization
  BEFORE INSERT OR UPDATE ON "ControlCompensation"
  FOR EACH ROW EXECUTE FUNCTION control_compensation_same_organization();
