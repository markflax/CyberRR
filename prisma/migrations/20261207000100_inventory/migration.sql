-- G3 organization context and inventory: assets (including applications), business processes, the
-- links from risks and processes to them, an optional asset on exception scope items, comments on
-- assets and processes, and the register an import batch belongs to.
-- Additive: five new tables; nullable columns on "Comment" and "ExceptionScopeItem"; one column with
-- a constant default on "ImportBatch" (existing batches become `risks` imports). The table, column,
-- index and foreign key statements match `prisma migrate diff`; the constraints and triggers below
-- them are written by hand.

-- AlterTable
ALTER TABLE "Comment" ADD COLUMN     "assetId" TEXT,
ADD COLUMN     "businessProcessId" TEXT;

-- AlterTable
ALTER TABLE "ExceptionScopeItem" ADD COLUMN     "assetId" TEXT;

-- AlterTable
ALTER TABLE "ImportBatch" ADD COLUMN     "module" TEXT NOT NULL DEFAULT 'risks';

-- CreateTable
CREATE TABLE "Asset" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "assetNumber" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "kind" "AssetKind" NOT NULL,
    "status" "InventoryStatus" NOT NULL DEFAULT 'ACTIVE',
    "crownJewel" BOOLEAN NOT NULL DEFAULT false,
    "dataClassification" "Classification",
    "classification" "Classification" NOT NULL DEFAULT 'INTERNAL',
    "businessOwnerId" TEXT,
    "technicalOwnerId" TEXT,
    "businessUnitId" TEXT,
    "legalEntityId" TEXT,
    "regionId" TEXT,
    "sourceSystem" TEXT,
    "sourceRecordId" TEXT,
    "observedAt" TIMESTAMPTZ(6),
    "retrievedAt" TIMESTAMPTZ(6),
    "verificationStatus" "VerificationStatus",
    "confidence" "Confidence",
    "retiredAt" TIMESTAMPTZ(6),
    "retiredById" TEXT,
    "retirementReason" TEXT,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "Asset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BusinessProcess" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "processNumber" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "status" "InventoryStatus" NOT NULL DEFAULT 'ACTIVE',
    "criticality" "ProcessCriticality",
    "rtoMinutes" INTEGER,
    "rpoMinutes" INTEGER,
    "crownJewel" BOOLEAN NOT NULL DEFAULT false,
    "dataClassification" "Classification",
    "classification" "Classification" NOT NULL DEFAULT 'INTERNAL',
    "ownerId" TEXT,
    "businessUnitId" TEXT,
    "legalEntityId" TEXT,
    "regionId" TEXT,
    "sourceSystem" TEXT,
    "sourceRecordId" TEXT,
    "observedAt" TIMESTAMPTZ(6),
    "retrievedAt" TIMESTAMPTZ(6),
    "verificationStatus" "VerificationStatus",
    "confidence" "Confidence",
    "retiredAt" TIMESTAMPTZ(6),
    "retiredById" TEXT,
    "retirementReason" TEXT,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "BusinessProcess_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProcessAsset" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "processId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProcessAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RiskAsset" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "riskId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RiskAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RiskProcess" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "riskId" TEXT NOT NULL,
    "processId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RiskProcess_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Asset_organizationId_status_kind_idx" ON "Asset"("organizationId", "status", "kind");

-- CreateIndex
CREATE INDEX "Asset_organizationId_businessUnitId_idx" ON "Asset"("organizationId", "businessUnitId");

-- CreateIndex
CREATE INDEX "Asset_organizationId_regionId_idx" ON "Asset"("organizationId", "regionId");

-- CreateIndex
CREATE INDEX "Asset_organizationId_crownJewel_idx" ON "Asset"("organizationId", "crownJewel");

-- CreateIndex
CREATE UNIQUE INDEX "Asset_organizationId_assetNumber_key" ON "Asset"("organizationId", "assetNumber");

-- CreateIndex
CREATE INDEX "BusinessProcess_organizationId_status_criticality_idx" ON "BusinessProcess"("organizationId", "status", "criticality");

-- CreateIndex
CREATE INDEX "BusinessProcess_organizationId_businessUnitId_idx" ON "BusinessProcess"("organizationId", "businessUnitId");

-- CreateIndex
CREATE INDEX "BusinessProcess_organizationId_regionId_idx" ON "BusinessProcess"("organizationId", "regionId");

-- CreateIndex
CREATE UNIQUE INDEX "BusinessProcess_organizationId_processNumber_key" ON "BusinessProcess"("organizationId", "processNumber");

-- CreateIndex
CREATE INDEX "ProcessAsset_organizationId_assetId_idx" ON "ProcessAsset"("organizationId", "assetId");

-- CreateIndex
CREATE UNIQUE INDEX "ProcessAsset_processId_assetId_key" ON "ProcessAsset"("processId", "assetId");

-- CreateIndex
CREATE INDEX "RiskAsset_organizationId_assetId_idx" ON "RiskAsset"("organizationId", "assetId");

-- CreateIndex
CREATE UNIQUE INDEX "RiskAsset_riskId_assetId_key" ON "RiskAsset"("riskId", "assetId");

-- CreateIndex
CREATE INDEX "RiskProcess_organizationId_processId_idx" ON "RiskProcess"("organizationId", "processId");

-- CreateIndex
CREATE UNIQUE INDEX "RiskProcess_riskId_processId_key" ON "RiskProcess"("riskId", "processId");

-- CreateIndex
CREATE INDEX "Comment_assetId_createdAt_idx" ON "Comment"("assetId", "createdAt");

-- CreateIndex
CREATE INDEX "Comment_businessProcessId_createdAt_idx" ON "Comment"("businessProcessId", "createdAt");

-- CreateIndex
CREATE INDEX "ExceptionScopeItem_assetId_idx" ON "ExceptionScopeItem"("assetId");

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_businessOwnerId_fkey" FOREIGN KEY ("businessOwnerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_technicalOwnerId_fkey" FOREIGN KEY ("technicalOwnerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_businessUnitId_fkey" FOREIGN KEY ("businessUnitId") REFERENCES "BusinessUnit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_legalEntityId_fkey" FOREIGN KEY ("legalEntityId") REFERENCES "LegalEntity"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_regionId_fkey" FOREIGN KEY ("regionId") REFERENCES "Region"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_retiredById_fkey" FOREIGN KEY ("retiredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessProcess" ADD CONSTRAINT "BusinessProcess_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessProcess" ADD CONSTRAINT "BusinessProcess_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessProcess" ADD CONSTRAINT "BusinessProcess_businessUnitId_fkey" FOREIGN KEY ("businessUnitId") REFERENCES "BusinessUnit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessProcess" ADD CONSTRAINT "BusinessProcess_legalEntityId_fkey" FOREIGN KEY ("legalEntityId") REFERENCES "LegalEntity"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessProcess" ADD CONSTRAINT "BusinessProcess_regionId_fkey" FOREIGN KEY ("regionId") REFERENCES "Region"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessProcess" ADD CONSTRAINT "BusinessProcess_retiredById_fkey" FOREIGN KEY ("retiredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessProcess" ADD CONSTRAINT "BusinessProcess_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcessAsset" ADD CONSTRAINT "ProcessAsset_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcessAsset" ADD CONSTRAINT "ProcessAsset_processId_fkey" FOREIGN KEY ("processId") REFERENCES "BusinessProcess"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcessAsset" ADD CONSTRAINT "ProcessAsset_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcessAsset" ADD CONSTRAINT "ProcessAsset_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskAsset" ADD CONSTRAINT "RiskAsset_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskAsset" ADD CONSTRAINT "RiskAsset_riskId_fkey" FOREIGN KEY ("riskId") REFERENCES "Risk"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskAsset" ADD CONSTRAINT "RiskAsset_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskAsset" ADD CONSTRAINT "RiskAsset_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskProcess" ADD CONSTRAINT "RiskProcess_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskProcess" ADD CONSTRAINT "RiskProcess_riskId_fkey" FOREIGN KEY ("riskId") REFERENCES "Risk"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskProcess" ADD CONSTRAINT "RiskProcess_processId_fkey" FOREIGN KEY ("processId") REFERENCES "BusinessProcess"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskProcess" ADD CONSTRAINT "RiskProcess_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionScopeItem" ADD CONSTRAINT "ExceptionScopeItem_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_businessProcessId_fkey" FOREIGN KEY ("businessProcessId") REFERENCES "BusinessProcess"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ─────────────────────────── Rules the database enforces ───────────────────────────

-- A batch names its register in the same fixed form as a saved view.
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_module_format"
  CHECK ("module" ~ '^[a-z][a-z-]{1,39}$') NOT VALID;
ALTER TABLE "ImportBatch" VALIDATE CONSTRAINT "ImportBatch_module_format";

ALTER TABLE "Asset" ADD CONSTRAINT "Asset_name_not_blank" CHECK (length(btrim("name")) > 0);
ALTER TABLE "BusinessProcess" ADD CONSTRAINT "BusinessProcess_name_not_blank" CHECK (length(btrim("name")) > 0);

-- Permanent identifiers keep their published form.
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_number_format" CHECK ("assetNumber" ~ '^AST-[0-9]{4}-[0-9]{4,}$');
ALTER TABLE "BusinessProcess" ADD CONSTRAINT "BusinessProcess_number_format" CHECK ("processNumber" ~ '^BPR-[0-9]{4}-[0-9]{4,}$');

-- A retired record says when, by whom and why; an active one carries none of that.
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_retirement_recorded" CHECK (
  ("status" = 'RETIRED') = ("retiredAt" IS NOT NULL)
  AND ("status" <> 'RETIRED' OR ("retiredById" IS NOT NULL AND length(btrim(coalesce("retirementReason", ''))) > 0))
  AND ("status" = 'RETIRED' OR ("retiredById" IS NULL AND "retirementReason" IS NULL)));
ALTER TABLE "BusinessProcess" ADD CONSTRAINT "BusinessProcess_retirement_recorded" CHECK (
  ("status" = 'RETIRED') = ("retiredAt" IS NOT NULL)
  AND ("status" <> 'RETIRED' OR ("retiredById" IS NOT NULL AND length(btrim(coalesce("retirementReason", ''))) > 0))
  AND ("status" = 'RETIRED' OR ("retiredById" IS NULL AND "retirementReason" IS NULL)));

-- Stated recovery objectives are durations, never negative.
ALTER TABLE "BusinessProcess" ADD CONSTRAINT "BusinessProcess_recovery_objectives_valid"
  CHECK (("rtoMinutes" IS NULL OR "rtoMinutes" >= 0) AND ("rpoMinutes" IS NULL OR "rpoMinutes" >= 0));

-- Provenance is all or nothing: a record that came from somewhere names the source and how far it
-- has been confirmed, and a record entered in the application carries no provenance at all.
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_provenance_complete" CHECK (
  ("sourceSystem" IS NULL) = ("verificationStatus" IS NULL)
  AND ("sourceSystem" IS NOT NULL OR ("sourceRecordId" IS NULL AND "observedAt" IS NULL AND "retrievedAt" IS NULL AND "confidence" IS NULL))
  AND ("sourceSystem" IS NULL OR length(btrim("sourceSystem")) > 0));
ALTER TABLE "BusinessProcess" ADD CONSTRAINT "BusinessProcess_provenance_complete" CHECK (
  ("sourceSystem" IS NULL) = ("verificationStatus" IS NULL)
  AND ("sourceSystem" IS NOT NULL OR ("sourceRecordId" IS NULL AND "observedAt" IS NULL AND "retrievedAt" IS NULL AND "confidence" IS NULL))
  AND ("sourceSystem" IS NULL OR length(btrim("sourceSystem")) > 0));

-- An inventory record, its owners and the units it is scoped to belong to one organization, and
-- simulated provenance exists only in demonstration organizations (plan section 3).
CREATE FUNCTION inventory_record_integrity() RETURNS trigger AS $$
DECLARE
  rec jsonb := to_jsonb(NEW);
  col text;
BEGIN
  IF NEW."verificationStatus" = 'SIMULATED' AND NOT EXISTS (
       SELECT 1 FROM "Organization" o WHERE o."id" = NEW."organizationId" AND o."isDemo") THEN
    RAISE EXCEPTION 'Simulated records are allowed only in demonstration organizations.' USING ERRCODE = '23514';
  END IF;
  IF rec->>'businessUnitId' IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "BusinessUnit" b WHERE b."id" = rec->>'businessUnitId' AND b."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'An inventory record and its business unit must belong to the same organization.' USING ERRCODE = '23514';
  END IF;
  IF rec->>'legalEntityId' IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "LegalEntity" l WHERE l."id" = rec->>'legalEntityId' AND l."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'An inventory record and its legal entity must belong to the same organization.' USING ERRCODE = '23514';
  END IF;
  IF rec->>'regionId' IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Region" r WHERE r."id" = rec->>'regionId' AND r."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'An inventory record and its region must belong to the same organization.' USING ERRCODE = '23514';
  END IF;
  FOREACH col IN ARRAY ARRAY['businessOwnerId', 'technicalOwnerId', 'ownerId', 'createdById'] LOOP
    IF rec->>col IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM "User" u WHERE u."id" = rec->>col AND u."organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'An inventory record and the people named on it must belong to the same organization.' USING ERRCODE = '23514';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER asset_integrity
  BEFORE INSERT OR UPDATE ON "Asset"
  FOR EACH ROW EXECUTE FUNCTION inventory_record_integrity();

CREATE TRIGGER business_process_integrity
  BEFORE INSERT OR UPDATE ON "BusinessProcess"
  FOR EACH ROW EXECUTE FUNCTION inventory_record_integrity();

-- Both ends of a link belong to the organization of the link row.
CREATE FUNCTION inventory_link_same_organization() RETURNS trigger AS $$
DECLARE
  rec jsonb := to_jsonb(NEW);
BEGIN
  IF rec->>'riskId' IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Risk" r WHERE r."id" = rec->>'riskId' AND r."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Linked records must belong to the same organization.' USING ERRCODE = '23514';
  END IF;
  IF rec->>'assetId' IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Asset" a WHERE a."id" = rec->>'assetId' AND a."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Linked records must belong to the same organization.' USING ERRCODE = '23514';
  END IF;
  IF rec->>'processId' IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "BusinessProcess" p WHERE p."id" = rec->>'processId' AND p."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Linked records must belong to the same organization.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER risk_asset_same_organization
  BEFORE INSERT OR UPDATE ON "RiskAsset"
  FOR EACH ROW EXECUTE FUNCTION inventory_link_same_organization();

CREATE TRIGGER risk_process_same_organization
  BEFORE INSERT OR UPDATE ON "RiskProcess"
  FOR EACH ROW EXECUTE FUNCTION inventory_link_same_organization();

CREATE TRIGGER process_asset_same_organization
  BEFORE INSERT OR UPDATE ON "ProcessAsset"
  FOR EACH ROW EXECUTE FUNCTION inventory_link_same_organization();

-- A scope item points only at an asset of its exception's organization. "ExceptionScopeItem" has no
-- organization column of its own, so the exception decides.
CREATE FUNCTION exception_scope_asset_same_organization() RETURNS trigger AS $$
BEGIN
  IF NEW."assetId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Exception" e JOIN "Asset" a ON a."organizationId" = e."organizationId"
        WHERE e."id" = NEW."exceptionId" AND a."id" = NEW."assetId") THEN
    RAISE EXCEPTION 'An exception and the asset in its scope must belong to the same organization.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER exception_scope_asset_same_organization
  BEFORE INSERT OR UPDATE ON "ExceptionScopeItem"
  FOR EACH ROW EXECUTE FUNCTION exception_scope_asset_same_organization();

-- A comment belongs to exactly one record: an exception, a risk, an asset or a business process.
ALTER TABLE "Comment" DROP CONSTRAINT "Comment_exactly_one_subject";
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_exactly_one_subject"
  CHECK (num_nonnulls("exceptionId", "riskId", "assetId", "businessProcessId") = 1) NOT VALID;
ALTER TABLE "Comment" VALIDATE CONSTRAINT "Comment_exactly_one_subject";

-- A correction points at a comment on the same record, whichever arc that record uses.
CREATE OR REPLACE FUNCTION comment_corrects_same_subject() RETURNS trigger AS $$
BEGIN
  IF NEW."correctsId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Comment" c
        WHERE c."id" = NEW."correctsId"
          AND c."organizationId" = NEW."organizationId"
          AND c."exceptionId" IS NOT DISTINCT FROM NEW."exceptionId"
          AND c."riskId" IS NOT DISTINCT FROM NEW."riskId"
          AND c."assetId" IS NOT DISTINCT FROM NEW."assetId"
          AND c."businessProcessId" IS NOT DISTINCT FROM NEW."businessProcessId") THEN
    RAISE EXCEPTION 'A comment can only correct a comment on the same record.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- A comment and the record it is on belong to one organization.
CREATE OR REPLACE FUNCTION comment_subject_same_organization() RETURNS trigger AS $$
BEGIN
  IF NEW."riskId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Risk" r WHERE r."id" = NEW."riskId" AND r."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A comment and its record must belong to the same organization.' USING ERRCODE = '23514';
  END IF;
  IF NEW."exceptionId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Exception" e WHERE e."id" = NEW."exceptionId" AND e."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A comment and its record must belong to the same organization.' USING ERRCODE = '23514';
  END IF;
  IF NEW."assetId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Asset" a WHERE a."id" = NEW."assetId" AND a."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A comment and its record must belong to the same organization.' USING ERRCODE = '23514';
  END IF;
  IF NEW."businessProcessId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "BusinessProcess" p WHERE p."id" = NEW."businessProcessId" AND p."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A comment and its record must belong to the same organization.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Assets and processes are retired, never deleted. Link rows can be removed (unlinking is audited on
-- the risk or process); the default privileges already grant that.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crip_app') THEN
    REVOKE DELETE, TRUNCATE ON "Asset" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "BusinessProcess" FROM crip_app;
  END IF;
END
$$;
