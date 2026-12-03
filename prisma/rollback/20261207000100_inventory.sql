-- Rollback for G3, organization context and inventory (migration 20261207000100_inventory). Run as
-- crip_migrator, and only after a backup: it deletes every asset, business process, link between
-- them and risks, comment on an asset or process, and asset import batch, which cannot be
-- recovered. Exception scope items are kept with their text identifiers; only their asset pointer
-- is removed. Risks, exceptions, risk imports and every other record are kept unchanged. Then
-- remove the row from "_prisma_migrations".
--
-- 20261207000000_inventory_enums is not rolled back: PostgreSQL cannot drop a value from an enum
-- type, and the unused types and "CounterKind" values ASSET and BUSINESS_PROCESS are harmless. Leave
-- that migration recorded as applied.

BEGIN;

DROP TRIGGER IF EXISTS exception_scope_asset_same_organization ON "ExceptionScopeItem";
DROP FUNCTION IF EXISTS exception_scope_asset_same_organization();
DROP TRIGGER IF EXISTS risk_asset_same_organization ON "RiskAsset";
DROP TRIGGER IF EXISTS risk_process_same_organization ON "RiskProcess";
DROP TRIGGER IF EXISTS process_asset_same_organization ON "ProcessAsset";
DROP FUNCTION IF EXISTS inventory_link_same_organization();
DROP TRIGGER IF EXISTS asset_integrity ON "Asset";
DROP TRIGGER IF EXISTS business_process_integrity ON "BusinessProcess";
DROP FUNCTION IF EXISTS inventory_record_integrity();

DELETE FROM "Comment" WHERE "assetId" IS NOT NULL OR "businessProcessId" IS NOT NULL;

ALTER TABLE "Comment" DROP CONSTRAINT IF EXISTS "Comment_exactly_one_subject";
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_exactly_one_subject" CHECK (num_nonnulls("exceptionId", "riskId") = 1);

CREATE OR REPLACE FUNCTION comment_corrects_same_subject() RETURNS trigger AS $$
BEGIN
  IF NEW."correctsId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Comment" c
        WHERE c."id" = NEW."correctsId"
          AND c."organizationId" = NEW."organizationId"
          AND c."exceptionId" IS NOT DISTINCT FROM NEW."exceptionId"
          AND c."riskId" IS NOT DISTINCT FROM NEW."riskId") THEN
    RAISE EXCEPTION 'A comment can only correct a comment on the same record.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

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
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

ALTER TABLE "Comment" DROP CONSTRAINT IF EXISTS "Comment_assetId_fkey";
ALTER TABLE "Comment" DROP CONSTRAINT IF EXISTS "Comment_businessProcessId_fkey";
DROP INDEX IF EXISTS "Comment_assetId_createdAt_idx";
DROP INDEX IF EXISTS "Comment_businessProcessId_createdAt_idx";
ALTER TABLE "Comment" DROP COLUMN IF EXISTS "assetId";
ALTER TABLE "Comment" DROP COLUMN IF EXISTS "businessProcessId";

ALTER TABLE "ExceptionScopeItem" DROP CONSTRAINT IF EXISTS "ExceptionScopeItem_assetId_fkey";
DROP INDEX IF EXISTS "ExceptionScopeItem_assetId_idx";
ALTER TABLE "ExceptionScopeItem" DROP COLUMN IF EXISTS "assetId";

DROP TABLE IF EXISTS "RiskProcess";
DROP TABLE IF EXISTS "RiskAsset";
DROP TABLE IF EXISTS "ProcessAsset";
DROP TABLE IF EXISTS "BusinessProcess";
DROP TABLE IF EXISTS "Asset";

DELETE FROM "ImportBatch" WHERE "module" <> 'risks';
ALTER TABLE "ImportBatch" DROP CONSTRAINT IF EXISTS "ImportBatch_module_format";
ALTER TABLE "ImportBatch" DROP COLUMN IF EXISTS "module";

COMMIT;
