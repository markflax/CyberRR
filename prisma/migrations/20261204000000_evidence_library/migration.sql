-- CreateEnum
CREATE TYPE "EvidenceContentKind" AS ENUM ('FILE', 'NOTE', 'LINK');

-- CreateEnum
CREATE TYPE "FileStorageBackend" AS ENUM ('POSTGRES');

-- CreateEnum
CREATE TYPE "FileScanStatus" AS ENUM ('NOT_SCANNED', 'CLEAN');

-- CreateEnum
CREATE TYPE "EvidenceSubjectType" AS ENUM ('EXCEPTION');

-- CreateTable
CREATE TABLE "StoredFile" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "mediaType" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "storageBackend" "FileStorageBackend" NOT NULL DEFAULT 'POSTGRES',
    "storageKey" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StoredFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FileBlob" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "content" BYTEA NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FileBlob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FileScanResult" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "storedFileId" TEXT NOT NULL,
    "status" "FileScanStatus" NOT NULL,
    "engine" TEXT,
    "scannedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FileScanResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Evidence" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "labels" TEXT[],
    "legalHold" BOOLEAN NOT NULL DEFAULT false,
    "legalHoldReason" TEXT,
    "retainUntil" DATE,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "supersededAt" TIMESTAMPTZ(6),
    "supersededById" TEXT,
    "supersededReason" TEXT,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "Evidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EvidenceVersion" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "evidenceId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "contentKind" "EvidenceContentKind" NOT NULL,
    "storedFileId" TEXT,
    "body" TEXT,
    "externalUrl" TEXT,
    "sha256" CHAR(64) NOT NULL,
    "classification" "Classification" NOT NULL,
    "changeNote" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EvidenceVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EvidenceLink" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "evidenceId" TEXT NOT NULL,
    "subjectType" "EvidenceSubjectType" NOT NULL,
    "exceptionId" TEXT,
    "role" TEXT NOT NULL,
    "required" BOOLEAN NOT NULL DEFAULT false,
    "subjectVersion" INTEGER,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EvidenceLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Comment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "exceptionId" TEXT,
    "correctsId" TEXT,
    "body" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Comment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StoredFile_organizationId_idx" ON "StoredFile"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "StoredFile_storageBackend_storageKey_key" ON "StoredFile"("storageBackend", "storageKey");

-- CreateIndex
CREATE INDEX "FileScanResult_storedFileId_scannedAt_idx" ON "FileScanResult"("storedFileId", "scannedAt");

-- CreateIndex
CREATE INDEX "Evidence_organizationId_idx" ON "Evidence"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "EvidenceVersion_storedFileId_key" ON "EvidenceVersion"("storedFileId");

-- CreateIndex
CREATE UNIQUE INDEX "EvidenceVersion_evidenceId_version_key" ON "EvidenceVersion"("evidenceId", "version");

-- CreateIndex
CREATE INDEX "EvidenceLink_exceptionId_idx" ON "EvidenceLink"("exceptionId");

-- CreateIndex
CREATE INDEX "EvidenceLink_organizationId_idx" ON "EvidenceLink"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "EvidenceLink_evidenceId_exceptionId_key" ON "EvidenceLink"("evidenceId", "exceptionId");

-- CreateIndex
CREATE INDEX "Comment_exceptionId_createdAt_idx" ON "Comment"("exceptionId", "createdAt");

-- AddForeignKey
ALTER TABLE "StoredFile" ADD CONSTRAINT "StoredFile_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoredFile" ADD CONSTRAINT "StoredFile_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FileBlob" ADD CONSTRAINT "FileBlob_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FileScanResult" ADD CONSTRAINT "FileScanResult_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FileScanResult" ADD CONSTRAINT "FileScanResult_storedFileId_fkey" FOREIGN KEY ("storedFileId") REFERENCES "StoredFile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Evidence" ADD CONSTRAINT "Evidence_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Evidence" ADD CONSTRAINT "Evidence_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Evidence" ADD CONSTRAINT "Evidence_supersededById_fkey" FOREIGN KEY ("supersededById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceVersion" ADD CONSTRAINT "EvidenceVersion_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceVersion" ADD CONSTRAINT "EvidenceVersion_evidenceId_fkey" FOREIGN KEY ("evidenceId") REFERENCES "Evidence"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceVersion" ADD CONSTRAINT "EvidenceVersion_storedFileId_fkey" FOREIGN KEY ("storedFileId") REFERENCES "StoredFile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceVersion" ADD CONSTRAINT "EvidenceVersion_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceLink" ADD CONSTRAINT "EvidenceLink_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceLink" ADD CONSTRAINT "EvidenceLink_evidenceId_fkey" FOREIGN KEY ("evidenceId") REFERENCES "Evidence"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceLink" ADD CONSTRAINT "EvidenceLink_exceptionId_fkey" FOREIGN KEY ("exceptionId") REFERENCES "Exception"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceLink" ADD CONSTRAINT "EvidenceLink_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_exceptionId_fkey" FOREIGN KEY ("exceptionId") REFERENCES "Exception"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_correctsId_fkey" FOREIGN KEY ("correctsId") REFERENCES "Comment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ─────────────────────────── Rules the database enforces ───────────────────────────

-- A stored file is between 1 byte and 10 MiB, has a SHA-256 digest, a name and a media type.
ALTER TABLE "StoredFile" ADD CONSTRAINT "StoredFile_size_and_hash"
  CHECK ("sizeBytes" BETWEEN 1 AND 10485760 AND "sha256" ~ '^[0-9a-f]{64}$'
         AND length(btrim("fileName")) > 0 AND length(btrim("mediaType")) > 0 AND length(btrim("storageKey")) > 0);

ALTER TABLE "FileBlob" ADD CONSTRAINT "FileBlob_size"
  CHECK (octet_length("content") BETWEEN 1 AND 10485760);

-- A clean result names the engine that said so.
ALTER TABLE "FileScanResult" ADD CONSTRAINT "FileScanResult_clean_names_engine"
  CHECK ("status" <> 'CLEAN' OR length(btrim(coalesce("engine", ''))) > 0);

ALTER TABLE "Evidence" ADD CONSTRAINT "Evidence_title_not_blank"
  CHECK (length(btrim("title")) >= 3);

ALTER TABLE "Evidence" ADD CONSTRAINT "Evidence_legal_hold_reason"
  CHECK (NOT "legalHold" OR length(btrim(coalesce("legalHoldReason", ''))) >= 10);

-- Superseding records who, when and why; all three or none.
ALTER TABLE "Evidence" ADD CONSTRAINT "Evidence_supersession_recorded"
  CHECK (
    ("supersededAt" IS NULL AND "supersededById" IS NULL AND "supersededReason" IS NULL)
    OR ("supersededAt" IS NOT NULL AND "supersededById" IS NOT NULL AND length(btrim(coalesce("supersededReason", ''))) >= 10)
  );

-- A version holds exactly one of a stored file, a note or an external link, matching its kind, and a SHA-256.
ALTER TABLE "EvidenceVersion" ADD CONSTRAINT "EvidenceVersion_exactly_one_content"
  CHECK (
    "version" >= 1 AND "sha256" ~ '^[0-9a-f]{64}$' AND (
      ("contentKind" = 'FILE' AND "storedFileId" IS NOT NULL AND "body" IS NULL AND "externalUrl" IS NULL)
      OR ("contentKind" = 'NOTE' AND length(btrim(coalesce("body", ''))) > 0 AND "storedFileId" IS NULL AND "externalUrl" IS NULL)
      OR ("contentKind" = 'LINK' AND "externalUrl" ~* '^https?://[^[:space:]]+$' AND "storedFileId" IS NULL AND "body" IS NULL)
    )
  );

-- Every version after the first says what changed (the reason the previous version was superseded).
ALTER TABLE "EvidenceVersion" ADD CONSTRAINT "EvidenceVersion_change_note_required"
  CHECK ("version" = 1 OR length(btrim(coalesce("changeNote", ''))) >= 10);

-- A link points at exactly the record its type names, and has a role.
ALTER TABLE "EvidenceLink" ADD CONSTRAINT "EvidenceLink_subject_matches_type"
  CHECK (("subjectType" = 'EXCEPTION') = ("exceptionId" IS NOT NULL) AND length(btrim("role")) > 0);

-- A comment belongs to exactly one record (exclusive arc; exceptionId is the only arc for now).
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_exactly_one_subject"
  CHECK (num_nonnulls("exceptionId") = 1);

ALTER TABLE "Comment" ADD CONSTRAINT "Comment_body_length"
  CHECK (length(btrim("body")) BETWEEN 1 AND 4000);

-- A correction points at a comment on the same record.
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

CREATE TRIGGER comment_corrects_same_subject
  BEFORE INSERT ON "Comment"
  FOR EACH ROW EXECUTE FUNCTION comment_corrects_same_subject();

-- A new version never lowers the document's classification.
CREATE OR REPLACE FUNCTION evidence_version_classification() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "EvidenceVersion" v WHERE v."evidenceId" = NEW."evidenceId" AND v."classification" > NEW."classification") THEN
    RAISE EXCEPTION 'A new version cannot be classified lower than an earlier version.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER evidence_version_classification
  BEFORE INSERT ON "EvidenceVersion"
  FOR EACH ROW EXECUTE FUNCTION evidence_version_classification();

-- Evidence keeps its identity, and superseding cannot be undone or applied to held or required evidence.
CREATE OR REPLACE FUNCTION evidence_integrity() RETURNS trigger AS $$
BEGIN
  IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."title" IS DISTINCT FROM OLD."title"
     OR NEW."createdById" IS DISTINCT FROM OLD."createdById" THEN
    RAISE EXCEPTION 'The identity of an evidence document cannot be changed.';
  END IF;
  IF OLD."supersededAt" IS NOT NULL AND (
       NEW."supersededAt" IS DISTINCT FROM OLD."supersededAt"
       OR NEW."supersededById" IS DISTINCT FROM OLD."supersededById"
       OR NEW."supersededReason" IS DISTINCT FROM OLD."supersededReason") THEN
    RAISE EXCEPTION 'A superseded evidence document cannot be restored or changed.';
  END IF;
  IF OLD."supersededAt" IS NULL AND NEW."supersededAt" IS NOT NULL AND (
       NEW."legalHold" OR EXISTS (SELECT 1 FROM "EvidenceLink" WHERE "evidenceId" = NEW."id" AND "required")) THEN
    RAISE EXCEPTION 'Required or held evidence cannot be superseded.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER evidence_integrity
  BEFORE UPDATE ON "Evidence"
  FOR EACH ROW EXECUTE FUNCTION evidence_integrity();

-- A link keeps its document, record and role; only the required flag can change, and it cannot be
-- set on superseded evidence.
CREATE OR REPLACE FUNCTION evidence_link_integrity() RETURNS trigger AS $$
BEGIN
  IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."evidenceId" IS DISTINCT FROM OLD."evidenceId"
     OR NEW."subjectType" IS DISTINCT FROM OLD."subjectType"
     OR NEW."exceptionId" IS DISTINCT FROM OLD."exceptionId"
     OR NEW."role" IS DISTINCT FROM OLD."role"
     OR NEW."subjectVersion" IS DISTINCT FROM OLD."subjectVersion"
     OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'An evidence link cannot be changed except for its required flag.';
  END IF;
  IF NEW."required" AND NOT OLD."required"
     AND EXISTS (SELECT 1 FROM "Evidence" WHERE "id" = NEW."evidenceId" AND "supersededAt" IS NOT NULL) THEN
    RAISE EXCEPTION 'Superseded evidence cannot be marked as required.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER evidence_link_integrity
  BEFORE UPDATE ON "EvidenceLink"
  FOR EACH ROW EXECUTE FUNCTION evidence_link_integrity();

-- Files, scan results, versions and comments are append-only for the runtime role. Documents and
-- links can be updated (flags, superseding) but never deleted or truncated.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crip_app') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON "StoredFile" FROM crip_app;
    REVOKE UPDATE, DELETE, TRUNCATE ON "FileBlob" FROM crip_app;
    REVOKE UPDATE, DELETE, TRUNCATE ON "FileScanResult" FROM crip_app;
    REVOKE UPDATE, DELETE, TRUNCATE ON "EvidenceVersion" FROM crip_app;
    REVOKE UPDATE, DELETE, TRUNCATE ON "Comment" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "Evidence" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "EvidenceLink" FROM crip_app;
  END IF;
END
$$;
