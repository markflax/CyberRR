/**
 * FICTIONAL DEMONSTRATION INVENTORY for "Meridian Event Technologies".
 *
 * Every asset, process, owner and recovery objective below is invented. Records are created
 * through the inventory services, acting as the demo cyber risk manager, and are marked as
 * simulated with source system "demo-seed", which the database allows only in a demonstration
 * organization. Links to risks go through the same service as the risk page, so they obey the
 * risk edit rule and are audited on the risk.
 */
import type { RequestContext } from "@/server/authz/authorize";
import type { AssetKind, ProcessCriticality } from "@/generated/prisma/enums";
import { createAsset, createProcess, linkProcessAsset, linkRiskAsset, linkRiskProcess, type Provenance } from "@/server/domains/inventory/service";

interface DemoAsset {
  key: string;
  name: string;
  kind: AssetKind;
  description: string;
  crownJewel?: boolean;
  data?: "PUBLIC" | "INTERNAL" | "CONFIDENTIAL" | "RESTRICTED";
  classification?: "INTERNAL" | "CONFIDENTIAL" | "RESTRICTED";
  owner?: string;
  tech?: string;
  bu: string;
  /** Titles of demo risks that affect this asset. */
  risks?: string[];
}

interface DemoProcess {
  name: string;
  description: string;
  criticality?: ProcessCriticality;
  rto?: number;
  rpo?: number;
  crownJewel?: boolean;
  owner?: string;
  bu: string;
  assets: string[];
  risks?: string[];
}

const ASSETS: DemoAsset[] = [
  {
    key: "navigator", name: "Navigator event scheduling platform", kind: "APPLICATION", crownJewel: true, data: "CONFIDENTIAL", owner: "carla", tech: "mei", bu: "Event Technology",
    description: "Schedules events, allocates equipment and dispatches crews in every region.",
    risks: ["Ransomware outage of the Navigator event scheduling platform"],
  },
  {
    key: "polaris", name: "Polaris live production platform", kind: "APPLICATION", crownJewel: true, data: "CONFIDENTIAL", owner: "carla", tech: "mei", bu: "Event Technology",
    description: "Runs live event production and stores show files.",
    risks: ["Polaris production platform outage during live events"],
  },
  {
    key: "erp", name: "Oracle ERP", kind: "APPLICATION", crownJewel: true, data: "CONFIDENTIAL", owner: "jonas", tech: "ben", bu: "Finance",
    description: "General ledger, procurement, accounts payable and payroll interfaces.",
    risks: ["Business email compromise diverting supplier payments", "Unauthorized change to Oracle ERP financial configuration", "Oracle ERP unavailable during financial period close"],
  },
  {
    key: "entra", name: "Entra ID identity platform", kind: "SYSTEM", crownJewel: true, data: "RESTRICTED", classification: "RESTRICTED", owner: "robert", tech: "sam", bu: "IT Infrastructure",
    description: "Workforce identities, administrator roles and conditional access for every connected system.",
    risks: ["Compromise of privileged Entra ID administrator accounts"],
  },
  {
    key: "m365", name: "Microsoft 365 mail and files", kind: "CLOUD_RESOURCE", data: "CONFIDENTIAL", owner: "robert", tech: "lucia", bu: "IT Infrastructure",
    description: "Exchange Online mailboxes, SharePoint sites and OneDrive.",
    risks: ["Phishing leading to Microsoft 365 mailbox takeover", "Customer contract and pricing data overshared in SharePoint"],
  },
  {
    key: "easyjob", name: "Easyjob resource planning", kind: "APPLICATION", data: "INTERNAL", owner: "aisha", tech: "mei", bu: "Workforce and Logistics",
    description: "Crew and equipment planning for touring and venue events.",
    risks: ["Corruption of Easyjob crew and resource scheduling data"],
  },
  {
    key: "media", name: "Cloud media storage", kind: "DATA_STORE", data: "CONFIDENTIAL", owner: "robert", tech: "lucia", bu: "IT Infrastructure",
    description: "Object storage holding event recordings for customers.",
    risks: ["Misconfigured cloud storage exposes event recordings"],
  },
  {
    key: "gateways", name: "Venue remote access gateways", kind: "INFRASTRUCTURE", owner: "robert", tech: "lucia", bu: "IT Infrastructure",
    description: "Internet-facing VPN gateways used by venue teams.",
    risks: ["Unpatched internet-facing venue remote access gateways"],
  },
  {
    key: "showcontrol", name: "Networked show control devices", kind: "ENDPOINT_GROUP", owner: "nicole", bu: "Venue Operations",
    description: "AV and show control equipment on venue production networks. The data it holds has not been classified.",
    risks: ["Compromise of networked show control devices at venues"],
  },
  {
    key: "crm", name: "Customer relationship platform", kind: "APPLICATION", data: "CONFIDENTIAL", owner: "margaret", bu: "Sales and Customer Experience",
    description: "Customer accounts, contacts and opportunities.",
    risks: ["Departing sales staff take customer lists"],
  },
];

const PROCESSES: DemoProcess[] = [
  {
    name: "Live event delivery", criticality: "CRITICAL", rto: 60, rpo: 15, crownJewel: true, owner: "carla", bu: "Event Technology",
    description: "Planning, staffing and running customer events on the day.",
    assets: ["navigator", "polaris", "easyjob", "showcontrol"],
    risks: ["Ransomware outage of the Navigator event scheduling platform", "Polaris production platform outage during live events"],
  },
  {
    name: "Financial period close", criticality: "HIGH", rto: 1440, rpo: 240, owner: "jonas", bu: "Finance",
    description: "Month-end and year-end close, consolidation and reporting.",
    assets: ["erp"],
    risks: ["Oracle ERP unavailable during financial period close"],
  },
  {
    name: "Supplier payments", criticality: "HIGH", rto: 2880, rpo: 240, owner: "jonas", bu: "Finance",
    description: "Supplier onboarding, invoice approval and payment runs.",
    assets: ["erp", "m365"],
    risks: ["Business email compromise diverting supplier payments"],
  },
  {
    name: "Crew and equipment logistics", owner: "aisha", bu: "Workforce and Logistics",
    description: "Booking freight and moving crews and equipment between venues. Criticality and recovery objectives have not been stated yet.",
    assets: ["easyjob"],
  },
];

const PROVENANCE: Provenance = { sourceSystem: "demo-seed", verificationStatus: "SIMULATED" };

export async function seedDemoInventory(
  as: (key: string) => RequestContext,
  refs: { units: Map<string, string>; riskIds: Map<string, string> },
): Promise<{ assets: number; processes: number; riskLinks: number }> {
  const marcus = as("marcus");
  const unit = (name: string) => {
    const id = refs.units.get(name);
    if (!id) throw new Error(`Demo inventory is inconsistent: unknown business unit "${name}"`);
    return id;
  };
  const risk = (title: string) => {
    const id = refs.riskIds.get(title);
    if (!id) throw new Error(`Demo inventory is inconsistent: unknown risk "${title}"`);
    return id;
  };

  const assetIds = new Map<string, string>();
  let riskLinks = 0;
  for (const a of ASSETS) {
    const created = await createAsset(
      marcus,
      {
        name: a.name,
        kind: a.kind,
        description: a.description,
        crownJewel: a.crownJewel ?? false,
        dataClassification: a.data ?? "",
        classification: a.classification ?? "INTERNAL",
        businessOwnerId: a.owner ? as(a.owner).userId : "",
        technicalOwnerId: a.tech ? as(a.tech).userId : "",
        businessUnitId: unit(a.bu),
      },
      PROVENANCE,
    );
    assetIds.set(a.key, created.id);
    for (const title of a.risks ?? []) {
      await linkRiskAsset(marcus, risk(title), { targetId: created.id });
      riskLinks++;
    }
  }

  for (const p of PROCESSES) {
    const created = await createProcess(
      marcus,
      {
        name: p.name,
        description: p.description,
        criticality: p.criticality ?? "",
        rtoMinutes: p.rto ?? "",
        rpoMinutes: p.rpo ?? "",
        crownJewel: p.crownJewel ?? false,
        ownerId: p.owner ? as(p.owner).userId : "",
        businessUnitId: unit(p.bu),
      },
      PROVENANCE,
    );
    for (const key of p.assets) {
      const assetId = assetIds.get(key);
      if (!assetId) throw new Error(`Demo inventory is inconsistent: unknown asset "${key}"`);
      await linkProcessAsset(marcus, created.id, { targetId: assetId });
    }
    for (const title of p.risks ?? []) {
      await linkRiskProcess(marcus, risk(title), { targetId: created.id });
      riskLinks++;
    }
  }
  return { assets: ASSETS.length, processes: PROCESSES.length, riskLinks };
}
