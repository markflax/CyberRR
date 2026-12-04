import type { Tx } from "@/server/db";
import { recordIntegrationAudit } from "@/server/audit/audit";
import { contentHash } from "../dedupe";
import type { IntegrationContext } from "../context";
import { registerConnector, type IntegrationConnector } from "../connector";
import type { SyncSummary } from "../types";

export const CISA_KEV_URL = "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json";
export const CISA_KEV_CONNECTOR_KEY = "cisa_kev";
const RECORD_TYPE = "THREAT_INDICATOR";

interface KevVuln {
  cveID: string;
  vendorProject?: string;
  product?: string;
  vulnerabilityName?: string;
  dateAdded?: string;
  shortDescription?: string;
  requiredAction?: string;
  dueDate?: string;
  knownRansomwareCampaignUse?: string;
  notes?: string;
}

interface KevFeed {
  dateReleased?: string;
  vulnerabilities?: KevVuln[];
}

function parseDate(value: string | undefined): Date | null {
  if (!value) return null;
  const d = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function importKevFeed(ctx: IntegrationContext, tx: Tx, raw: KevFeed): Promise<SyncSummary> {
  const vulns = raw.vulnerabilities ?? [];
  let created = 0;
  let updated = 0;
  let unchanged = 0;
  for (const v of vulns) {
    const cveId = v.cveID?.trim();
    if (!cveId) continue;
    const hash = contentHash(v);
    const existingRef = await tx.externalRecordRef.findUnique({
      where: {
        organizationId_connectorKey_externalId: {
          organizationId: ctx.organizationId,
          connectorKey: CISA_KEV_CONNECTOR_KEY,
          externalId: cveId,
        },
      },
    });
    const fields = {
      kevListed: true,
      vendorProject: v.vendorProject ?? null,
      product: v.product ?? null,
      vulnerabilityName: v.vulnerabilityName ?? null,
      dateAdded: parseDate(v.dateAdded),
      shortDescription: v.shortDescription ?? null,
      requiredAction: v.requiredAction ?? null,
      dueDate: parseDate(v.dueDate),
      knownRansomwareCampaignUse: v.knownRansomwareCampaignUse ?? null,
      notes: v.notes ?? null,
      sourceConnectorKey: CISA_KEV_CONNECTOR_KEY,
      sourceObservedAt: ctx.observedAt,
      verificationStatus: "VERIFIED" as const,
      contentHash: hash,
    };
    if (!existingRef) {
      const indicator = await tx.threatIndicatorRef.create({
        data: { organizationId: ctx.organizationId, cveId, ...fields },
      });
      await tx.externalRecordRef.create({
        data: {
          organizationId: ctx.organizationId,
          connectorKey: CISA_KEV_CONNECTOR_KEY,
          externalId: cveId,
          recordType: RECORD_TYPE,
          internalRecordId: indicator.id,
          contentHash: hash,
          sourceObservedAt: ctx.observedAt,
        },
      });
      created += 1;
      await recordIntegrationAudit(tx, ctx, {
        action: "integration.threat_indicator_imported",
        recordType: "ThreatIndicatorRef",
        recordId: indicator.id,
        recordLabel: cveId,
        sourceSystem: CISA_KEV_CONNECTOR_KEY,
        newValues: { cveId, source: CISA_KEV_CONNECTOR_KEY, observedAt: ctx.observedAt.toISOString(), verificationStatus: "VERIFIED" },
      });
      continue;
    }
    if (existingRef.contentHash === hash) {
      await tx.externalRecordRef.update({
        where: { id: existingRef.id },
        data: { lastSeenAt: ctx.observedAt, sourceObservedAt: ctx.observedAt },
      });
      unchanged += 1;
      continue;
    }
    await tx.threatIndicatorRef.update({
      where: { id: existingRef.internalRecordId },
      data: fields,
    });
    await tx.externalRecordRef.update({
      where: { id: existingRef.id },
      data: { contentHash: hash, lastSeenAt: ctx.observedAt, sourceObservedAt: ctx.observedAt },
    });
    updated += 1;
    await recordIntegrationAudit(tx, ctx, {
      action: "integration.threat_indicator_updated",
      recordType: "ThreatIndicatorRef",
      recordId: existingRef.internalRecordId,
      recordLabel: cveId,
      sourceSystem: CISA_KEV_CONNECTOR_KEY,
      newValues: { cveId, source: CISA_KEV_CONNECTOR_KEY, observedAt: ctx.observedAt.toISOString() },
    });
  }
  return {
    created,
    updated,
    unchanged,
    source: CISA_KEV_CONNECTOR_KEY,
    observedAt: ctx.observedAt.toISOString(),
  };
}

const cisaKevConnector: IntegrationConnector = {
  key: CISA_KEV_CONNECTOR_KEY,
  async sync(ctx, tx, fetchImpl) {
    const response = await fetchImpl(CISA_KEV_URL, { method: "GET", headers: { Accept: "application/json" }, body: "" });
    if (!response.ok) throw new Error(`CISA KEV feed returned ${response.status}.`);
    const data = (await response.json()) as KevFeed;
    return importKevFeed(ctx, tx, data);
  },
  async handleWebhook(ctx, tx, body) {
    const data = JSON.parse(body) as KevFeed;
    await importKevFeed(ctx, tx, data);
    return { accepted: true, message: "KEV payload processed." };
  },
};

registerConnector(cisaKevConnector);