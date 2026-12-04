import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { recordIntegrationAudit } from "@/server/audit/audit";
import type { Db } from "@/server/db";
import { backoffMs, sleep } from "./backoff";
import { getConnector } from "./connector";
import { INTEGRATION_SERVICE_IDENTITY, type IntegrationContext } from "./context";
import { dailySyncIdempotencyKey } from "./dedupe";
import { catalogByKey, connectorEnabledInEnvironment } from "./registry";
import { ensureConnection } from "./service";
import type { FetchLike, SyncSummary } from "./types";

const MAX_ATTEMPTS = 3;
const MIN_INTERVAL_MS = 60_000;
const lastFetchAt = new Map<string, number>();

function rateLimited(key: string, now: Date): boolean {
  const prev = lastFetchAt.get(key) ?? 0;
  if (now.getTime() - prev < MIN_INTERVAL_MS) return true;
  lastFetchAt.set(key, now.getTime());
  return false;
}

export interface OrgSyncResult {
  connectorKey: string;
  skipped: boolean;
  reason?: string;
  syncRunId?: string;
  summary?: SyncSummary;
  error?: string;
}

export async function syncOrganizationConnectors(
  db: Db,
  organizationId: string,
  now: Date,
  jobRunId: string | null,
  fetchImpl: FetchLike,
): Promise<OrgSyncResult[]> {
  const results: OrgSyncResult[] = [];
  for (const key of ["cisa_kev"] as const) {
    const entry = catalogByKey(key);
    const connector = getConnector(key);
    if (!entry || !connector) continue;
    if (!connectorEnabledInEnvironment(entry)) {
      results.push({ connectorKey: key, skipped: true, reason: "environment_disabled" });
      continue;
    }
    const connection = await ensureConnection(db, organizationId, key);
    if (rateLimited(`${organizationId}:${key}`, now)) {
      results.push({ connectorKey: key, skipped: true, reason: "rate_limited" });
      continue;
    }
    const idempotencyKey = dailySyncIdempotencyKey(key, now);
    const existing = await db.integrationSyncRun.findUnique({
      where: { organizationId_connectionId_idempotencyKey: { organizationId, connectionId: connection.id, idempotencyKey } },
    });
    if (existing?.status === "SUCCEEDED") {
      results.push({ connectorKey: key, skipped: true, reason: "already_synced_today" });
      continue;
    }
    const correlationId = randomUUID();
    const syncRun = await db.integrationSyncRun.create({
      data: {
        organizationId,
        connectionId: connection.id,
        jobRunId,
        idempotencyKey,
        correlationId,
      },
    });
    const intCtx: IntegrationContext = { organizationId, correlationId, connection, observedAt: now };
    let summary: SyncSummary | undefined;
    let error: string | undefined;
    try {
      summary = await withRetries(() =>
        db.$transaction(async (tx) => {
          const s = await connector.sync(intCtx, tx, fetchImpl);
          await recordIntegrationAudit(tx, intCtx, {
            action: "integration.sync_completed",
            recordType: "IntegrationSyncRun",
            recordId: syncRun.id,
            recordLabel: key,
            sourceSystem: key,
            newValues: { connectorKey: key, ...s },
          });
          await tx.integrationConnection.update({
            where: { id: connection.id },
            data: {
              enabled: true,
              healthStatus: "HEALTHY",
              healthMessage: null,
              lastSyncAt: now,
              lastSuccessAt: now,
            },
          });
          return s;
        }),
      );
      await db.integrationSyncRun.update({
        where: { id: syncRun.id },
        data: { status: "SUCCEEDED", finishedAt: new Date(), summary: summary as unknown as Prisma.InputJsonValue },
      });
      results.push({ connectorKey: key, skipped: false, syncRunId: syncRun.id, summary });
    } catch (e) {
      error = e instanceof Error ? e.message.replace(/\s+/g, " ").slice(0, 500) : "Sync failed.";
      await db.$transaction(async (tx) => {
        await tx.integrationSyncRun.update({
          where: { id: syncRun.id },
          data: { status: "FAILED", finishedAt: new Date(), errorMessage: error },
        });
        await tx.integrationConnection.update({
          where: { id: connection.id },
          data: { healthStatus: "FAILED", healthMessage: error, lastSyncAt: now },
        });
        await recordIntegrationAudit(tx, intCtx, {
          action: "integration.sync_failed",
          recordType: "IntegrationSyncRun",
          recordId: syncRun.id,
          recordLabel: key,
          sourceSystem: key,
          newValues: { connectorKey: key, error },
        });
      });
      results.push({ connectorKey: key, skipped: false, syncRunId: syncRun.id, error });
    }
  }
  return results;
}

async function withRetries<T>(fn: () => Promise<T>): Promise<T> {
  let last: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      if (attempt === MAX_ATTEMPTS) break;
      await sleep(backoffMs(attempt));
    }
  }
  throw last;
}

export { INTEGRATION_SERVICE_IDENTITY };