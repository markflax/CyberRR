import { randomUUID } from "node:crypto";
import { recordIntegrationAudit } from "@/server/audit/audit";
import { requirePermission, type RequestContext } from "@/server/authz/authorize";
import { getDb, type Db } from "@/server/db";
import { notFound, validation } from "@/server/errors";
import "./bootstrap";
import { getConnector, registeredConnectorKeys } from "./connector";
import { catalogByKey, connectorEnabledInEnvironment, INTEGRATION_CATALOG, statusLabel } from "./registry";
import type { IntegrationCatalogEntry } from "./types";
import { parseWebhookHeaders, verifyWebhookSignature } from "./webhook";

export interface IntegrationStatusRow {
  entry: IntegrationCatalogEntry;
  implemented: boolean;
  envEnabled: boolean;
  connection: {
    healthStatus: string;
    healthMessage: string | null;
    lastSyncAt: Date | null;
    lastSuccessAt: Date | null;
    enabled: boolean;
  } | null;
}

/** Admin → Integrations: catalog truth merged with this organization's connection health. */
export async function listIntegrationStatus(ctx: RequestContext): Promise<IntegrationStatusRow[]> {
  requirePermission(ctx, "integration.view");
  const db = getDb();
  const connections = await db.integrationConnection.findMany({
    where: { organizationId: ctx.organizationId },
    select: {
      connectorKey: true,
      enabled: true,
      healthStatus: true,
      healthMessage: true,
      lastSyncAt: true,
      lastSuccessAt: true,
    },
  });
  const byKey = new Map(connections.map((c) => [c.connectorKey, c]));
  const implemented = new Set(registeredConnectorKeys());
  return INTEGRATION_CATALOG.map((entry) => {
    const conn = byKey.get(entry.key) ?? null;
    return {
      entry,
      implemented: implemented.has(entry.key),
      envEnabled: connectorEnabledInEnvironment(entry),
      connection: conn
        ? {
            enabled: conn.enabled,
            healthStatus: conn.healthStatus,
            healthMessage: conn.healthMessage,
            lastSyncAt: conn.lastSyncAt,
            lastSuccessAt: conn.lastSuccessAt,
          }
        : null,
    };
  });
}

export function catalogStatusForTests(): { key: string; statusLabel: string }[] {
  return INTEGRATION_CATALOG.map((e) => ({ key: e.key, statusLabel: statusLabel(e.status) }));
}

const defaultSecretRef = (connectorKey: string): string | null => {
  if (connectorKey === "cisa_kev") return "INTEGRATION_CISA_KEV_WEBHOOK_SECRET";
  return null;
};

export async function ensureConnection(db: Db, organizationId: string, connectorKey: string) {
  const entry = catalogByKey(connectorKey);
  if (!entry) throw notFound("Integration not found.");
  return db.integrationConnection.upsert({
    where: { organizationId_connectorKey: { organizationId, connectorKey } },
    create: {
      organizationId,
      connectorKey,
      enabled: false,
      secretRef: defaultSecretRef(connectorKey),
      healthStatus: connectorEnabledInEnvironment(entry) ? "UNKNOWN" : "DISABLED",
      healthMessage: connectorEnabledInEnvironment(entry) ? null : "Disabled by environment flag.",
    },
    update: {},
  });
}

export async function resolveWebhookSecret(connectorKey: string, secretRef: string | null): Promise<string> {
  if (!secretRef) throw validation("This connector is not configured for webhooks.", [{ path: "connector", message: "No secret reference." }]);
  const value = process.env[secretRef];
  if (!value) throw validation("This connector is not configured for webhooks.", [{ path: "secretRef", message: "Secret is not available." }]);
  return value;
}

export async function acceptIntegrationWebhook(input: {
  organizationSlug: string;
  connectorKey: string;
  body: string;
  headers: Headers;
  now: Date;
}): Promise<{ status: number; message: string }> {
  const db = getDb();
  const org = await db.organization.findFirst({ where: { slug: input.organizationSlug }, select: { id: true } });
  if (!org) return { status: 404, message: "Organization not found." };
  const connector = getConnector(input.connectorKey);
  if (!connector?.handleWebhook) return { status: 404, message: "Webhook not supported for this connector." };
  const entry = catalogByKey(input.connectorKey);
  if (!entry || !connectorEnabledInEnvironment(entry)) return { status: 403, message: "This connector is disabled." };

  const connection = await ensureConnection(db, org.id, input.connectorKey);
  const hdr = parseWebhookHeaders(input.headers);
  const secretRef = connection.secretRef ?? (entry.enableFlagEnv ? `${entry.enableFlagEnv.replace(/_ENABLED$/, "_WEBHOOK_SECRET")}` : null);
  if (!connection.secretRef && secretRef) {
    await db.integrationConnection.update({ where: { id: connection.id }, data: { secretRef } });
    connection.secretRef = secretRef;
  }
  let secret: string;
  try {
    secret = await resolveWebhookSecret(input.connectorKey, connection.secretRef);
  } catch {
    return { status: 403, message: "This connector is not configured for webhooks." };
  }
  const sigError = verifyWebhookSignature(secret, input.body, hdr, input.now);
  if (sigError) return { status: 401, message: sigError };
  if (!hdr.nonce) return { status: 401, message: "The webhook nonce is missing." };

  const correlationId = randomUUID();
  try {
    await db.$transaction(async (tx) => {
      await tx.integrationWebhookNonce.create({
        data: { organizationId: org.id, connectorKey: input.connectorKey, nonce: hdr.nonce! },
      });
      const intCtx = { organizationId: org.id, correlationId, connection, observedAt: input.now };
      const result = await connector.handleWebhook!(intCtx, tx, input.body);
      if (!result.accepted) throw new Error(result.message);
      await recordIntegrationAudit(tx, intCtx, {
        action: "integration.webhook_accepted",
        recordType: "IntegrationConnection",
        recordId: connection.id,
        recordLabel: input.connectorKey,
        sourceSystem: input.connectorKey,
        newValues: { connectorKey: input.connectorKey, nonce: hdr.nonce },
      });
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Webhook processing failed.";
    if (message.includes("Unique constraint")) return { status: 409, message: "This webhook was already processed." };
    return { status: 400, message };
  }
  return { status: 202, message: "Accepted." };
}