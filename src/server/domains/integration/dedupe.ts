import { createHash } from "node:crypto";

/** Stable key for idempotent scheduled sync runs (one successful pull per UTC day per connector). */
export function dailySyncIdempotencyKey(connectorKey: string, asOf: Date): string {
  const day = asOf.toISOString().slice(0, 10);
  return `${connectorKey}:${day}`;
}

export function externalDedupeKey(connectorKey: string, externalId: string): string {
  return `${connectorKey}:${externalId}`;
}

export function contentHash(payload: unknown): string {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}