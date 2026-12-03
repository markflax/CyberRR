-- Rollback for G7, global search (migration 20261211000000_search_vectors). Run as crip_migrator.
-- Only the generated search columns, their indexes and the function are removed; no record data is
-- lost, because every value in them is derived. Then remove the row from "_prisma_migrations".

BEGIN;

DROP INDEX IF EXISTS "Risk_searchVector_idx";
ALTER TABLE "Risk" DROP COLUMN IF EXISTS "searchVector";

DROP INDEX IF EXISTS "Exception_searchVector_idx";
ALTER TABLE "Exception" DROP COLUMN IF EXISTS "searchVector";

DROP INDEX IF EXISTS "Control_searchVector_idx";
ALTER TABLE "Control" DROP COLUMN IF EXISTS "searchVector";

DROP INDEX IF EXISTS "PolicyDocument_searchVector_idx";
ALTER TABLE "PolicyDocument" DROP COLUMN IF EXISTS "searchVector";

DROP INDEX IF EXISTS "Evidence_searchVector_idx";
ALTER TABLE "Evidence" DROP COLUMN IF EXISTS "searchVector";

DROP INDEX IF EXISTS "Asset_searchVector_idx";
ALTER TABLE "Asset" DROP COLUMN IF EXISTS "searchVector";

DROP INDEX IF EXISTS "BusinessProcess_searchVector_idx";
ALTER TABLE "BusinessProcess" DROP COLUMN IF EXISTS "searchVector";

DROP FUNCTION IF EXISTS "search_document"(TEXT, TEXT);

COMMIT;
