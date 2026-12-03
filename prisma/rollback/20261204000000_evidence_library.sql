-- Rollback for exception management phase 3 (migration 20261204000000_evidence_library). Run as
-- crip_migrator, and only after a backup: it deletes every evidence document, version, link, stored
-- file, scan result and comment, including uploaded file contents, which cannot be recovered. Then
-- remove the row from "_prisma_migrations".

BEGIN;
DROP TRIGGER IF EXISTS evidence_link_integrity ON "EvidenceLink";
DROP TRIGGER IF EXISTS evidence_integrity ON "Evidence";
DROP TRIGGER IF EXISTS evidence_version_classification ON "EvidenceVersion";
DROP TRIGGER IF EXISTS comment_corrects_same_subject ON "Comment";
DROP FUNCTION IF EXISTS evidence_link_integrity();
DROP FUNCTION IF EXISTS evidence_integrity();
DROP FUNCTION IF EXISTS evidence_version_classification();
DROP FUNCTION IF EXISTS comment_corrects_same_subject();
DROP TABLE IF EXISTS "Comment", "EvidenceLink", "EvidenceVersion", "Evidence", "FileScanResult", "StoredFile", "FileBlob" CASCADE;
DROP TYPE IF EXISTS "EvidenceContentKind", "FileStorageBackend", "FileScanStatus", "EvidenceSubjectType";
COMMIT;
