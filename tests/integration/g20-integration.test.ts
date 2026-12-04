import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getDb } from "@/server/db";
import { importKevFeed, CISA_KEV_CONNECTOR_KEY } from "@/server/domains/integration/connectors/cisa-kev";
import { connectorEnabledInEnvironment, catalogByKey } from "@/server/domains/integration/registry";
import { syncOrganizationConnectors } from "@/server/domains/integration/sync";
import { acceptIntegrationWebhook } from "@/server/domains/integration/service";
import { createTestOrg } from "./helpers";

const sampleFeed = {
  vulnerabilities: [
    {
      cveID: "CVE-2024-0001",
      vendorProject: "Acme",
      product: "Widget",
      dateAdded: "2024-01-01",
      shortDescription: "Test KEV entry for integration tests.",
    },
  ],
};

describe("G20 integrations", () => {
  let organizationId: string;
  let slug: string;
  const env = process.env.INTEGRATION_CISA_KEV_ENABLED;

  beforeEach(async () => {
    const org = await createTestOrg(`G20 ${Date.now()}`);
    organizationId = org.organizationId;
    slug = org.organization.slug;
  });

  afterEach(() => {
    process.env.INTEGRATION_CISA_KEV_ENABLED = env;
    process.env.INTEGRATION_CISA_KEV_WEBHOOK_SECRET = "";
  });

  it("imports KEV records with source attribution and dedupes on repeat", async () => {
    const db = getDb();
    const connection = await db.integrationConnection.create({
      data: { organizationId, connectorKey: CISA_KEV_CONNECTOR_KEY, enabled: true },
    });
    const now = new Date("2026-12-04T12:00:00.000Z");
    const ctx = { organizationId, correlationId: "c1", connection, observedAt: now };
    await db.$transaction(async (tx) => importKevFeed(ctx, tx, sampleFeed));
    await db.$transaction(async (tx) => importKevFeed(ctx, tx, sampleFeed));
    const indicators = await db.threatIndicatorRef.findMany({ where: { organizationId } });
    expect(indicators).toHaveLength(1);
    expect(indicators[0]?.sourceConnectorKey).toBe(CISA_KEV_CONNECTOR_KEY);
    const audit = await db.auditEvent.findFirst({
      where: { organizationId, action: "integration.threat_indicator_imported", actorType: "INTEGRATION" },
    });
    expect(audit?.newValues).toMatchObject({ source: CISA_KEV_CONNECTOR_KEY });
    expect(JSON.stringify(audit)).not.toMatch(/INTEGRATION_CISA_KEV_WEBHOOK_SECRET/);
  });

  it("skips sync when the environment flag is off", async () => {
    process.env.INTEGRATION_CISA_KEV_ENABLED = "false";
    const results = await syncOrganizationConnectors(getDb(), organizationId, new Date(), null, async () => new Response("no"));
    expect(results[0]).toMatchObject({ skipped: true, reason: "environment_disabled" });
    expect(connectorEnabledInEnvironment(catalogByKey("cisa_kev")!)).toBe(false);
  });

  it("accepts a signed webhook once and rejects replay", async () => {
    process.env.INTEGRATION_CISA_KEV_ENABLED = "true";
    process.env.INTEGRATION_CISA_KEV_WEBHOOK_SECRET = "whsec-test";
    const body = JSON.stringify(sampleFeed);
    const ts = String(Date.now());
    const nonce = `n-${Date.now()}`;
    const sig = `sha256=${createHmac("sha256", "whsec-test").update(`${ts}.${nonce}.${body}`).digest("hex")}`;
    const headers = new Headers({
      "x-cyberrr-signature": sig,
      "x-cyberrr-timestamp": ts,
      "x-cyberrr-nonce": nonce,
    });
    const ok = await acceptIntegrationWebhook({ organizationSlug: slug, connectorKey: CISA_KEV_CONNECTOR_KEY, body, headers, now: new Date(Number(ts)) });
    expect(ok.status).toBe(202);
    const replay = await acceptIntegrationWebhook({ organizationSlug: slug, connectorKey: CISA_KEV_CONNECTOR_KEY, body, headers, now: new Date(Number(ts)) });
    expect(replay.status).toBe(409);
  });
});