import { createHash } from "node:crypto";
import type { FileStorageBackend } from "@/generated/prisma/enums";
import type { Db, Tx } from "@/server/db";
import { notFound } from "@/server/errors";

/**
 * Where file bytes live. The default keeps them in PostgreSQL (the FileBlob table), in the same
 * transaction as the StoredFile row that refers to them, so a file never exists without its record.
 * A different backend (for example blob storage) implements this interface and adds a value to
 * FileStorageBackend; it would write before the transaction and must then handle orphaned objects.
 * Keys are opaque and never contain a record number or a file name.
 */
export interface FileStore {
  readonly backend: FileStorageBackend;
  /** Stores bytes for an organization and returns the key that `get` takes. `db` is used by stores that keep bytes in the database. */
  put(input: { organizationId: string; bytes: Buffer; sha256: string }, db: Db | Tx): Promise<{ key: string }>;
  /** Returns the bytes, or throws not found when the key does not exist in that organization. */
  get(input: { organizationId: string; key: string }, db: Db | Tx): Promise<Buffer>;
}

export const sha256Hex = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

export const postgresFileStore: FileStore = {
  backend: "POSTGRES",
  async put({ organizationId, bytes }, db) {
    const row = await db.fileBlob.create({ data: { organizationId, content: new Uint8Array(bytes) }, select: { id: true } });
    return { key: row.id };
  },
  async get({ organizationId, key }, db) {
    const row = await db.fileBlob.findFirst({ where: { id: key, organizationId }, select: { content: true } });
    if (!row) throw notFound("File");
    return Buffer.from(row.content);
  },
};

/** The store for a recorded backend. Only PostgreSQL exists today. */
export function getFileStore(backend: FileStorageBackend = "POSTGRES"): FileStore {
  switch (backend) {
    case "POSTGRES":
      return postgresFileStore;
  }
}
