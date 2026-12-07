import { requirePermission, type RequestContext } from "@/server/authz/authorize";
import { vendorVisibilityWhere } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { listMonitoringSignals } from "@/server/domains/vendor/monitoring/service";

export interface ThreatIntelligenceSummary {
  methodology: "rule-based";
  kevIndicatorsListed: number;
  kevExposureSignals: number;
  unverifiedSignals: number;
  signals: Awaited<ReturnType<typeof listMonitoringSignals>>;
  recentIndicators: {
    cveId: string;
    vendorProject: string;
    product: string | null;
    dateAdded: string | null;
    kevListed: boolean;
  }[];
}

/** Read-only threat intelligence over existing monitoring signals and stored KEV indicators. No outbound fetch. */
export async function getThreatIntelligence(ctx: RequestContext): Promise<ThreatIntelligenceSummary> {
  requirePermission(ctx, "intelligence.alert.view");
  const db = getDb();
  const signals = await listMonitoringSignals(ctx);
  const kevExposureSignals = signals.filter((s) => s.signalType === "KEV_EXPOSURE").length;
  const unverifiedSignals = signals.filter((s) => s.verificationStatus === "UNVERIFIED").length;
  const indicators = await db.threatIndicatorRef.findMany({
    where: { organizationId: ctx.organizationId, kevListed: true },
    orderBy: { dateAdded: "desc" },
    take: 25,
    select: { cveId: true, vendorProject: true, product: true, dateAdded: true, kevListed: true },
  });
  const kevIndicatorsListed = await db.threatIndicatorRef.count({
    where: { organizationId: ctx.organizationId, kevListed: true },
  });
  void vendorVisibilityWhere;
  return {
    methodology: "rule-based",
    kevIndicatorsListed,
    kevExposureSignals,
    unverifiedSignals,
    signals,
    recentIndicators: indicators.map((i) => ({
      cveId: i.cveId,
      vendorProject: i.vendorProject ?? "—",
      product: i.product,
      dateAdded: i.dateAdded?.toISOString().slice(0, 10) ?? null,
      kevListed: i.kevListed,
    })),
  };
}