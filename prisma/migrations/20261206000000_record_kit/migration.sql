-- G2 shared record kit: saved views per register module with a column selection, and comments on risks.
-- Additive: two columns with constant defaults on "SavedView" (existing views become `risks` views
-- with the default columns), one nullable arc on "Comment". The column and index statements match
-- `prisma migrate diff`; the constraints, the trigger and the unique index are written by hand.

-- AlterTable
ALTER TABLE "SavedView" ADD COLUMN     "columns" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "module" TEXT NOT NULL DEFAULT 'risks';

-- AlterTable
ALTER TABLE "Comment" ADD COLUMN     "riskId" TEXT;

-- CreateIndex
CREATE INDEX "Comment_riskId_createdAt_idx" ON "Comment"("riskId", "createdAt");

-- AddForeignKey
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_riskId_fkey" FOREIGN KEY ("riskId") REFERENCES "Risk"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ─────────────────────────── Rules the database enforces ───────────────────────────

-- A view names its register in a fixed lower-case form; the application checks that the register exists.
ALTER TABLE "SavedView" ADD CONSTRAINT "SavedView_module_format"
  CHECK ("module" ~ '^[a-z][a-z-]{1,39}$') NOT VALID;
ALTER TABLE "SavedView" VALIDATE CONSTRAINT "SavedView_module_format";

-- The column selection is a list (never null) of at most 40 non-blank keys.
ALTER TABLE "SavedView" ADD CONSTRAINT "SavedView_columns_valid"
  CHECK ("columns" IS NOT NULL AND cardinality("columns") <= 40 AND array_position("columns", NULL) IS NULL) NOT VALID;
ALTER TABLE "SavedView" VALIDATE CONSTRAINT "SavedView_columns_valid";

-- Names are unique per user and register, ignoring case. This replaces the per-user index, so the
-- same name can be used once in each register.
CREATE UNIQUE INDEX "SavedView_userId_module_lower_name_key" ON "SavedView"("userId", "module", lower("name"));
DROP INDEX "SavedView_userId_lower_name_key";

-- A comment belongs to exactly one record: an exception or a risk.
ALTER TABLE "Comment" DROP CONSTRAINT "Comment_exactly_one_subject";
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_exactly_one_subject"
  CHECK (num_nonnulls("exceptionId", "riskId") = 1) NOT VALID;
ALTER TABLE "Comment" VALIDATE CONSTRAINT "Comment_exactly_one_subject";

-- A correction points at a comment on the same record, whichever arc that record uses.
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

-- A comment and the risk it is on belong to one organization.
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

CREATE TRIGGER comment_subject_same_organization
  BEFORE INSERT ON "Comment"
  FOR EACH ROW EXECUTE FUNCTION comment_subject_same_organization();

-- "Comment" stays append-only for the runtime role (revoked in 20261204000000_evidence_library);
-- adding a column does not restore any privilege.
