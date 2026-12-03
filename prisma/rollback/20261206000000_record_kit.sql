-- Rollback for G2, the shared record kit (migration 20261206000000_record_kit). Run as
-- crip_migrator, and only after a backup: it deletes every comment on a risk and every saved view
-- that is not a risk register view, which cannot be recovered. Exception comments and risk register
-- views are kept unchanged. Then remove the row from "_prisma_migrations".

BEGIN;

DROP TRIGGER IF EXISTS comment_subject_same_organization ON "Comment";
DROP FUNCTION IF EXISTS comment_subject_same_organization();

DELETE FROM "Comment" WHERE "riskId" IS NOT NULL;

ALTER TABLE "Comment" DROP CONSTRAINT IF EXISTS "Comment_exactly_one_subject";
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_exactly_one_subject" CHECK (num_nonnulls("exceptionId") = 1);

CREATE OR REPLACE FUNCTION comment_corrects_same_subject() RETURNS trigger AS $$
BEGIN
  IF NEW."correctsId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "Comment" c
        WHERE c."id" = NEW."correctsId"
          AND c."organizationId" = NEW."organizationId"
          AND c."exceptionId" IS NOT DISTINCT FROM NEW."exceptionId") THEN
    RAISE EXCEPTION 'A comment can only correct a comment on the same record.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

ALTER TABLE "Comment" DROP CONSTRAINT IF EXISTS "Comment_riskId_fkey";
DROP INDEX IF EXISTS "Comment_riskId_createdAt_idx";
ALTER TABLE "Comment" DROP COLUMN IF EXISTS "riskId";

DELETE FROM "SavedView" WHERE "module" <> 'risks';
CREATE UNIQUE INDEX IF NOT EXISTS "SavedView_userId_lower_name_key" ON "SavedView"("userId", lower("name"));
DROP INDEX IF EXISTS "SavedView_userId_module_lower_name_key";
ALTER TABLE "SavedView" DROP CONSTRAINT IF EXISTS "SavedView_columns_valid";
ALTER TABLE "SavedView" DROP CONSTRAINT IF EXISTS "SavedView_module_format";
ALTER TABLE "SavedView" DROP COLUMN IF EXISTS "columns";
ALTER TABLE "SavedView" DROP COLUMN IF EXISTS "module";

COMMIT;
