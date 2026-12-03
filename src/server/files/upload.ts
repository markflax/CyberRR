import type { FileScanStatus } from "@/generated/prisma/enums";
import { recordAudit } from "@/server/audit/audit";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb, type Db, type Tx } from "@/server/db";
import { notFound, validation, workflow } from "@/server/errors";
import { getMalwareScanner, type MalwareScanner } from "./scanner";
import { inspectUpload } from "./sniff";
import { getFileStore, sha256Hex, type FileStore } from "./store";

/**
 * Subject-agnostic file handling: one function stores a file and returns its id, another reads it
 * back. Neither knows what the file is attached to; the domain that attaches it authorizes the
 * caller first. Uploads and downloads are audited here as `file.uploaded` and `file.downloaded`.
 */

export interface UploadedFile {
  fileName: string;
  bytes: Buffer;
}

export interface UploadDeps {
  scanner?: MalwareScanner;
  fileStore?: FileStore;
  now?: Date;
}

export interface StoredFileInfo {
  fileId: string;
  fileName: string;
  mediaType: string;
  sizeBytes: number;
  sha256: string;
  scanStatus: FileScanStatus;
}

async function recordRefusal(ctx: RequestContext, sha256: string, values: Record<string, unknown>, reason: string) {
  await getDb().$transaction((tx) =>
    recordAudit(tx, ctx, { action: "file.upload_refused", recordType: "File", recordId: sha256, newValues: { sha256, ...values }, rationale: reason }),
  );
}

/**
 * Checks a file against the type allowlist from its bytes, hashes it, scans it when a scanner is
 * configured, and stores it with its scan result in one transaction. A refused file is recorded
 * in the audit history and nothing is stored. The file is committed on its own: if the caller
 * then fails to attach it, the file remains, unreferenced and audited.
 */
export async function uploadFile(ctx: RequestContext, file: UploadedFile, deps: UploadDeps = {}): Promise<StoredFileInfo> {
  if (!file) throw validation("Choose a file to upload.", [{ path: "file", message: "Choose a file to upload." }]);
  const inspection = inspectUpload(file.fileName, file.bytes);
  const sha256 = sha256Hex(file.bytes);
  if (!inspection.ok) {
    await recordRefusal(ctx, sha256, { fileName: file.fileName.slice(0, 200), sizeBytes: file.bytes.length }, inspection.reason);
    throw validation(inspection.reason, [{ path: "file", message: inspection.reason }]);
  }

  const outcome = await (deps.scanner ?? getMalwareScanner()).scan(file.bytes);
  if (outcome.status === "INFECTED") {
    await recordRefusal(ctx, sha256, { fileName: inspection.fileName, sizeBytes: file.bytes.length, scanEngine: outcome.engine, signature: outcome.signature.slice(0, 200) }, "Refused by the malware scan.");
    throw workflow("The file was refused because the malware scan found a problem with it. It was not stored.");
  }
  if (outcome.status === "ERROR") {
    await recordRefusal(ctx, sha256, { fileName: inspection.fileName, sizeBytes: file.bytes.length, scanEngine: outcome.engine }, `The malware scan could not complete: ${outcome.message}`);
    throw workflow("The file could not be scanned just now, so it was not stored. Try again shortly.");
  }

  const store = deps.fileStore ?? getFileStore();
  const now = deps.now ?? new Date();
  const scanStatus: FileScanStatus = outcome.status === "CLEAN" ? "CLEAN" : "NOT_SCANNED";
  const engine = outcome.status === "CLEAN" ? outcome.engine : null;

  return getDb().$transaction(async (tx) => {
    const { key } = await store.put({ organizationId: ctx.organizationId, bytes: file.bytes, sha256 }, tx);
    const stored = await tx.storedFile.create({
      data: {
        organizationId: ctx.organizationId,
        sha256,
        sizeBytes: file.bytes.length,
        mediaType: inspection.type.mediaType,
        fileName: inspection.fileName,
        storageBackend: store.backend,
        storageKey: key,
        createdById: ctx.userId,
        createdAt: now,
        scanResults: { create: { organizationId: ctx.organizationId, status: scanStatus, engine, scannedAt: now } },
      },
      select: { id: true },
    });
    await recordAudit(tx, ctx, {
      action: "file.uploaded",
      recordType: "File",
      recordId: stored.id,
      recordLabel: inspection.fileName,
      newValues: { fileName: inspection.fileName, mediaType: inspection.type.mediaType, sizeBytes: file.bytes.length, sha256, scanStatus, scanEngine: engine, storageBackend: store.backend },
    });
    return { fileId: stored.id, fileName: inspection.fileName, mediaType: inspection.type.mediaType, sizeBytes: file.bytes.length, sha256, scanStatus };
  });
}

/** The newest scan result of a file, or NOT_SCANNED when none was recorded. */
export function latestScanStatus(scanResults: readonly { status: FileScanStatus; scannedAt: Date }[]): FileScanStatus {
  const newest = [...scanResults].sort((a, b) => b.scannedAt.getTime() - a.scannedAt.getTime())[0];
  return newest?.status ?? "NOT_SCANNED";
}

/**
 * The bytes of a stored file. The stored bytes are checked against the recorded SHA-256 and the
 * read is audited as `file.downloaded`, with `context` (for example the evidence id) in the event.
 * The caller must already have authorized access to the record the file is attached to.
 */
export async function downloadFile(ctx: RequestContext, fileId: string, context: Record<string, unknown> = {}, db: Db | Tx = getDb()) {
  const file = await db.storedFile.findFirst({
    where: { id: fileId, organizationId: ctx.organizationId },
    include: { scanResults: { select: { status: true, scannedAt: true } } },
  });
  if (!file) throw notFound("File");
  const bytes = await getFileStore(file.storageBackend).get({ organizationId: ctx.organizationId, key: file.storageKey }, db);
  if (sha256Hex(bytes) !== file.sha256) {
    console.error(JSON.stringify({ level: "error", event: "file.hash_mismatch", fileId }));
    throw new Error("Stored file does not match its recorded hash.");
  }
  const scanStatus = latestScanStatus(file.scanResults);
  await getDb().$transaction((tx) =>
    recordAudit(tx, ctx, {
      action: "file.downloaded",
      recordType: "File",
      recordId: file.id,
      recordLabel: file.fileName,
      newValues: { ...context, fileName: file.fileName, sha256: file.sha256, scanStatus },
    }),
  );
  return { fileName: file.fileName, mediaType: file.mediaType, sha256: file.sha256, scanStatus, bytes };
}
