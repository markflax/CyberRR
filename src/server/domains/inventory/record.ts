import {
  ASSET_ACCESS_SELECT,
  PROCESS_ACCESS_SELECT,
  assetVisibilityWhere,
  can,
  canOnAsset,
  canOnProcess,
  canViewAsset,
  canViewProcess,
  processVisibilityWhere,
  requireOnAsset,
  requireOnProcess,
} from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { listExceptionsForAsset } from "@/server/domains/exception/service";
import { label as words } from "@/lib/format";
import type { RecordAdapter, RelatedRecord } from "@/server/platform/records/types";
import { searchVisible } from "@/server/platform/search/match";
import {
  findVisibleAsset,
  findVisibleProcess,
  listAssetActivity,
  listAssetsForProcess,
  listProcessActivity,
  listProcessesForAsset,
  listRisksForAsset,
  listRisksForProcess,
} from "./service";

/** The inventory module's adapters in the record registry. Every answer comes from the inventory's own visibility rules. */

const assetHref = (assetNumber: string) => `/inventory/assets/${assetNumber}`;
const processHref = (processNumber: string) => `/inventory/processes/${processNumber}`;

export const assetRecords: RecordAdapter<"ASSET"> = {
  type: "ASSET",
  noun: "Asset",
  href: assetHref,
  async find(db, ctx, id) {
    const asset = await findVisibleAsset(db, ctx, id);
    return {
      type: "ASSET",
      id: asset.id,
      label: asset.assetNumber,
      title: asset.name,
      href: assetHref(asset.assetNumber),
      classification: asset.classification,
      audit: { prefix: "asset", recordType: "Asset" },
      can: () => canOnAsset(ctx, "inventory.comment", asset),
      require: () => requireOnAsset(ctx, "inventory.comment", asset),
    };
  },
  async canView(ctx, id) {
    const asset = await getDb().asset.findFirst({ where: { id, organizationId: ctx.organizationId }, select: ASSET_ACCESS_SELECT });
    return !!asset && canViewAsset(ctx, asset);
  },
  visibilityWhere: assetVisibilityWhere,
  async search(ctx, query, limit) {
    if (!can(ctx, "inventory.view")) return [];
    const rows = await searchVisible("Asset", ctx.organizationId, query, limit, (ids) =>
      getDb().asset.findMany({ where: { AND: [assetVisibilityWhere(ctx), { id: { in: ids } }] }, select: { id: true, assetNumber: true, name: true, classification: true } }),
    );
    return rows.map((r) => ({ type: "ASSET", id: r.id, label: r.assetNumber, title: r.name, href: assetHref(r.assetNumber), classification: r.classification }));
  },
  async listRelated(ctx, id) {
    const [risks, processes, exceptions] = await Promise.all([listRisksForAsset(ctx, id), listProcessesForAsset(ctx, id), listExceptionsForAsset(ctx, id)]);
    const rows: RelatedRecord[] = [
      ...risks.rows.map((r) => ({ type: "RISK" as const, id: r.id, label: r.riskNumber, title: r.title, href: `/risks/${r.riskNumber}`, classification: r.classification, relationship: "Affects this asset" })),
      ...processes.rows.map((p) => ({ type: "BUSINESS_PROCESS" as const, id: p.id, label: p.processNumber, title: p.name, href: processHref(p.processNumber), classification: p.classification, relationship: "Depends on this asset" })),
      ...exceptions.rows.map(({ exception: e, excluded }) => ({
        type: "EXCEPTION" as const,
        id: e.id,
        label: e.exceptionNumber,
        title: e.title,
        href: `/exceptions/${e.exceptionNumber}`,
        classification: e.classification,
        relationship: excluded ? "Excludes this asset from its scope" : "Covers this asset",
      })),
    ];
    return { rows, hidden: risks.hidden + processes.hidden + exceptions.hidden };
  },
  activity: listAssetActivity,
  commentArc: (id) => ({ assetId: id }),
};

export const processRecords: RecordAdapter<"BUSINESS_PROCESS"> = {
  type: "BUSINESS_PROCESS",
  noun: "Business process",
  href: processHref,
  async find(db, ctx, id) {
    const process = await findVisibleProcess(db, ctx, id);
    return {
      type: "BUSINESS_PROCESS",
      id: process.id,
      label: process.processNumber,
      title: process.name,
      href: processHref(process.processNumber),
      classification: process.classification,
      audit: { prefix: "business_process", recordType: "BusinessProcess" },
      can: () => canOnProcess(ctx, "inventory.comment", process),
      require: () => requireOnProcess(ctx, "inventory.comment", process),
    };
  },
  async canView(ctx, id) {
    const process = await getDb().businessProcess.findFirst({ where: { id, organizationId: ctx.organizationId }, select: PROCESS_ACCESS_SELECT });
    return !!process && canViewProcess(ctx, process);
  },
  visibilityWhere: processVisibilityWhere,
  async search(ctx, query, limit) {
    if (!can(ctx, "inventory.view")) return [];
    const rows = await searchVisible("BusinessProcess", ctx.organizationId, query, limit, (ids) =>
      getDb().businessProcess.findMany({
        where: { AND: [processVisibilityWhere(ctx), { id: { in: ids } }] },
        select: { id: true, processNumber: true, name: true, classification: true },
      }),
    );
    return rows.map((r) => ({ type: "BUSINESS_PROCESS", id: r.id, label: r.processNumber, title: r.name, href: processHref(r.processNumber), classification: r.classification }));
  },
  async listRelated(ctx, id) {
    const [risks, assets] = await Promise.all([listRisksForProcess(ctx, id), listAssetsForProcess(ctx, id)]);
    return {
      rows: [
        ...risks.rows.map((r) => ({ type: "RISK" as const, id: r.id, label: r.riskNumber, title: r.title, href: `/risks/${r.riskNumber}`, classification: r.classification, relationship: "Affects this process" })),
        ...assets.rows.map((a) => ({
          type: "ASSET" as const,
          id: a.id,
          label: a.assetNumber,
          title: a.name,
          href: assetHref(a.assetNumber),
          classification: a.classification,
          relationship: `Supports this process (${words(a.kind)})`,
        })),
      ],
      hidden: risks.hidden + assets.hidden,
    };
  },
  activity: listProcessActivity,
  commentArc: (id) => ({ businessProcessId: id }),
};
