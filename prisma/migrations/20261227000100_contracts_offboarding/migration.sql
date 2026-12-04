-- G24: VendorContract, clause reviews, offboarding checklist (ADR-045).

CREATE TABLE "VendorContract" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "contractNumber" TEXT NOT NULL,
    "title" TEXT,
    "contractEndDate" DATE,
    "renewalDate" DATE,
    "legalSignOffAt" TIMESTAMPTZ(6),
    "legalSignOffById" TEXT,
    "legalSignOffNotes" TEXT,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "VendorContract_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "VendorContractClauseReview" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "requirement" "VendorContractClauseRequirement" NOT NULL,
    "status" "VendorContractClauseStatus",
    "reviewerId" TEXT,
    "reviewedAt" TIMESTAMPTZ(6),
    "notes" TEXT,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "VendorContractClauseReview_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "VendorOffboarding" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "startedAt" TIMESTAMPTZ(6) NOT NULL,
    "startedById" TEXT NOT NULL,
    "completedAt" TIMESTAMPTZ(6),
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "VendorOffboarding_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "VendorOffboardingItem" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "offboardingId" TEXT NOT NULL,
    "kind" "VendorOffboardingItemKind" NOT NULL,
    "status" "VendorOffboardingItemStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "assignedOwnerId" TEXT,
    "completedAt" TIMESTAMPTZ(6),
    "completedById" TEXT,
    "completionNotes" TEXT,
    "evidenceId" TEXT,
    "validatedAt" TIMESTAMPTZ(6),
    "validatedById" TEXT,
    "validationNotes" TEXT,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "VendorOffboardingItem_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "VendorContract_organizationId_contractNumber_key" ON "VendorContract"("organizationId", "contractNumber");
CREATE INDEX "VendorContract_organizationId_vendorId_idx" ON "VendorContract"("organizationId", "vendorId");
CREATE INDEX "VendorContract_organizationId_contractEndDate_idx" ON "VendorContract"("organizationId", "contractEndDate");
CREATE INDEX "VendorContract_organizationId_renewalDate_idx" ON "VendorContract"("organizationId", "renewalDate");

CREATE UNIQUE INDEX "VendorContractClauseReview_contractId_requirement_key" ON "VendorContractClauseReview"("contractId", "requirement");
CREATE INDEX "VendorContractClauseReview_organizationId_contractId_idx" ON "VendorContractClauseReview"("organizationId", "contractId");

CREATE UNIQUE INDEX "VendorOffboarding_vendorId_key" ON "VendorOffboarding"("vendorId");

CREATE UNIQUE INDEX "VendorOffboardingItem_offboardingId_kind_key" ON "VendorOffboardingItem"("offboardingId", "kind");
CREATE INDEX "VendorOffboardingItem_organizationId_offboardingId_idx" ON "VendorOffboardingItem"("organizationId", "offboardingId");

ALTER TABLE "VendorContract" ADD CONSTRAINT "VendorContract_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VendorContract" ADD CONSTRAINT "VendorContract_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VendorContract" ADD CONSTRAINT "VendorContract_legalSignOffById_fkey" FOREIGN KEY ("legalSignOffById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "VendorContract" ADD CONSTRAINT "VendorContract_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "VendorContractClauseReview" ADD CONSTRAINT "VendorContractClauseReview_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VendorContractClauseReview" ADD CONSTRAINT "VendorContractClauseReview_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "VendorContract"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VendorContractClauseReview" ADD CONSTRAINT "VendorContractClauseReview_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "VendorOffboarding" ADD CONSTRAINT "VendorOffboarding_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VendorOffboarding" ADD CONSTRAINT "VendorOffboarding_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VendorOffboarding" ADD CONSTRAINT "VendorOffboarding_startedById_fkey" FOREIGN KEY ("startedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "VendorOffboardingItem" ADD CONSTRAINT "VendorOffboardingItem_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VendorOffboardingItem" ADD CONSTRAINT "VendorOffboardingItem_offboardingId_fkey" FOREIGN KEY ("offboardingId") REFERENCES "VendorOffboarding"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VendorOffboardingItem" ADD CONSTRAINT "VendorOffboardingItem_assignedOwnerId_fkey" FOREIGN KEY ("assignedOwnerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "VendorOffboardingItem" ADD CONSTRAINT "VendorOffboardingItem_completedById_fkey" FOREIGN KEY ("completedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "VendorOffboardingItem" ADD CONSTRAINT "VendorOffboardingItem_evidenceId_fkey" FOREIGN KEY ("evidenceId") REFERENCES "Evidence"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "VendorOffboardingItem" ADD CONSTRAINT "VendorOffboardingItem_validatedById_fkey" FOREIGN KEY ("validatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "VendorContract" ADD CONSTRAINT "VendorContract_contractNumber_format" CHECK ("contractNumber" ~ '^CTR-[0-9]{4}-[0-9]{4}$') NOT VALID;
ALTER TABLE "VendorContract" VALIDATE CONSTRAINT "VendorContract_contractNumber_format";

ALTER TABLE "VendorContract" ADD CONSTRAINT "VendorContract_legal_signoff_recorded" CHECK (
  ("legalSignOffAt" IS NULL) = ("legalSignOffById" IS NULL)
) NOT VALID;
ALTER TABLE "VendorContract" VALIDATE CONSTRAINT "VendorContract_legal_signoff_recorded";

ALTER TABLE "VendorContractClauseReview" ADD CONSTRAINT "VendorContractClause_review_recorded" CHECK (
  ("status" IS NULL) = ("reviewerId" IS NULL AND "reviewedAt" IS NULL)
  OR ("status" IS NOT NULL AND "reviewerId" IS NOT NULL AND "reviewedAt" IS NOT NULL)
) NOT VALID;
ALTER TABLE "VendorContractClauseReview" VALIDATE CONSTRAINT "VendorContractClause_review_recorded";

ALTER TABLE "VendorOffboardingItem" ADD CONSTRAINT "VendorOffboardingItem_completion_recorded" CHECK (
  ("status" = 'NOT_STARTED' AND "completedAt" IS NULL AND "completedById" IS NULL)
  OR ("status" <> 'NOT_STARTED' AND "completedAt" IS NOT NULL AND "completedById" IS NOT NULL)
) NOT VALID;
ALTER TABLE "VendorOffboardingItem" VALIDATE CONSTRAINT "VendorOffboardingItem_completion_recorded";

ALTER TABLE "VendorOffboardingItem" ADD CONSTRAINT "VendorOffboardingItem_validation_recorded" CHECK (
  ("status" <> 'VALIDATED' AND "validatedAt" IS NULL AND "validatedById" IS NULL)
  OR ("status" = 'VALIDATED' AND "validatedAt" IS NOT NULL AND "validatedById" IS NOT NULL)
) NOT VALID;
ALTER TABLE "VendorOffboardingItem" VALIDATE CONSTRAINT "VendorOffboardingItem_validation_recorded";

ALTER TABLE "VendorOffboardingItem" ADD CONSTRAINT "VendorOffboardingItem_validation_segregation_of_duties" CHECK (
  "validatedById" IS NULL OR "completedById" IS NULL OR "validatedById" <> "completedById"
) NOT VALID;
ALTER TABLE "VendorOffboardingItem" VALIDATE CONSTRAINT "VendorOffboardingItem_validation_segregation_of_duties";

CREATE OR REPLACE FUNCTION vendor_contract_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Vendor" v WHERE v."id" = NEW."vendorId" AND v."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Contract must belong to the same organization as the vendor.';
  END IF;
  IF NEW."legalSignOffById" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "User" u WHERE u."id" = NEW."legalSignOffById" AND u."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Legal sign-off belongs to the organization.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "User" u WHERE u."id" = NEW."createdById" AND u."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Contract creator belongs to the organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER vendor_contract_integrity
  BEFORE INSERT OR UPDATE ON "VendorContract"
  FOR EACH ROW EXECUTE FUNCTION vendor_contract_integrity();

CREATE OR REPLACE FUNCTION vendor_contract_clause_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (
       SELECT 1 FROM "VendorContract" c WHERE c."id" = NEW."contractId" AND c."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Clause review belongs to a contract of the same organization.';
  END IF;
  IF NEW."reviewerId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "User" u WHERE u."id" = NEW."reviewerId" AND u."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Clause reviewer belongs to the organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER vendor_contract_clause_integrity
  BEFORE INSERT OR UPDATE ON "VendorContractClauseReview"
  FOR EACH ROW EXECUTE FUNCTION vendor_contract_clause_integrity();

CREATE OR REPLACE FUNCTION vendor_offboarding_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Vendor" v WHERE v."id" = NEW."vendorId" AND v."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Offboarding must belong to the same organization as the vendor.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "User" u WHERE u."id" = NEW."startedById" AND u."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Offboarding starter belongs to the organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER vendor_offboarding_integrity
  BEFORE INSERT OR UPDATE ON "VendorOffboarding"
  FOR EACH ROW EXECUTE FUNCTION vendor_offboarding_integrity();

CREATE OR REPLACE FUNCTION vendor_offboarding_item_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (
       SELECT 1 FROM "VendorOffboarding" o WHERE o."id" = NEW."offboardingId" AND o."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Offboarding item belongs to an offboarding of the same organization.';
  END IF;
  IF NEW."assignedOwnerId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "User" u WHERE u."id" = NEW."assignedOwnerId" AND u."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Assigned owner belongs to the organization.';
  END IF;
  IF NEW."completedById" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "User" u WHERE u."id" = NEW."completedById" AND u."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Completer belongs to the organization.';
  END IF;
  IF NEW."validatedById" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "User" u WHERE u."id" = NEW."validatedById" AND u."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Validator belongs to the organization.';
  END IF;
  IF NEW."evidenceId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Evidence" e WHERE e."id" = NEW."evidenceId" AND e."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Evidence belongs to the organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER vendor_offboarding_item_integrity
  BEFORE INSERT OR UPDATE ON "VendorOffboardingItem"
  FOR EACH ROW EXECUTE FUNCTION vendor_offboarding_item_integrity();

REVOKE DELETE ON "VendorContract" FROM crip_app;
REVOKE DELETE ON "VendorContractClauseReview" FROM crip_app;
REVOKE DELETE ON "VendorOffboarding" FROM crip_app;
REVOKE DELETE ON "VendorOffboardingItem" FROM crip_app;