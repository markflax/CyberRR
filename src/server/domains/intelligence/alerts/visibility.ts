import type { RequestContext } from "@/server/authz/authorize";
import { can } from "@/server/authz/authorize";
import type { Db, Tx } from "@/server/db";
import { adapterFor } from "@/server/platform/records/registry";
import type { RecordType } from "@/server/platform/records/types";
import type { AlertSourceRef } from "./types";

const RECORD_KINDS: Record<string, RecordType> = {
  RISK: "RISK",
  EXCEPTION: "EXCEPTION",
  CONTROL: "CONTROL",
  VENDOR: "VENDOR",
  ENGAGEMENT_ASSESSMENT: "ENGAGEMENT_ASSESSMENT",
  EVIDENCE: "EVIDENCE",
};

export async function canViewAlertSource(db: Db | Tx, ctx: RequestContext, source: AlertSourceRef): Promise<boolean> {
  const recordType = RECORD_KINDS[source.kind];
  if (recordType) {
    try {
      return adapterFor(recordType).canView(ctx, source.id);
    } catch {
      return false;
    }
  }
  switch (source.kind) {
    case "FINDING":
      return can(ctx, "finding.view");
    case "REMEDIATION":
      return can(ctx, "finding.view");
    case "MONITORING_SIGNAL":
      return can(ctx, "vendor.view");
    case "OBLIGATION":
      return can(ctx, "framework.view");
    default:
      return false;
  }
}

export async function canViewAllAlertSources(db: Db | Tx, ctx: RequestContext, sources: readonly AlertSourceRef[]): Promise<boolean> {
  for (const source of sources) {
    if (source.kind === "VENDOR" && source.label.startsWith("VND-")) {
      const vendor = await db.vendor.findFirst({
        where: { organizationId: ctx.organizationId, OR: [{ id: source.id }, { vendorNumber: source.id }, { vendorNumber: source.label }] },
        select: { id: true },
      });
      if (!vendor || !(await adapterFor("VENDOR").canView(ctx, vendor.id))) return false;
      continue;
    }
    if (!(await canViewAlertSource(db, ctx, source))) return false;
  }
  return true;
}

export async function filterSourcesVisible(
  db: Db | Tx,
  ctx: RequestContext,
  sources: readonly AlertSourceRef[],
): Promise<AlertSourceRef[]> {
  const visible: AlertSourceRef[] = [];
  for (const source of sources) {
    if (await canViewAllAlertSources(db, ctx, [source])) visible.push(source);
  }
  return visible;
}