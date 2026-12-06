import { can, type RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import type { MetricDomainKey } from "@/server/platform/metrics/registry";
import { fmtDate } from "@/lib/format";

/** Points for a trend chart from reporting snapshots with the same metric definitions. */
export async function snapshotMetricTrend(
  ctx: RequestContext,
  domainKey: MetricDomainKey,
  metricKey: string,
  limit = 6,
): Promise<{ label: string; value: number; href: string }[] | null> {
  if (!can(ctx, "reporting.snapshot.view")) return null;
  const rows = (
    await getDb().reportSnapshot.findMany({
      where: { organizationId: ctx.organizationId, period: { in: ["MONTHLY", "QUARTERLY", "AD_HOC"] } },
      orderBy: { capturedAt: "desc" },
      take: limit,
    select: {
      id: true,
      label: true,
      capturedAt: true,
      metricsVersion: true,
      sections: { where: { domainKey }, select: { metrics: true, metricsVersion: true } },
    },
  })
  ).reverse();
  if (rows.length < 2) return null;
  const currentVersion = rows[rows.length - 1]?.sections[0]?.metricsVersion;
  const points: { label: string; value: number; href: string }[] = [];
  for (const snap of rows) {
    const section = snap.sections[0];
    if (!section || section.metricsVersion !== currentVersion) continue;
    const metrics = section.metrics as Record<string, number | null>;
    const value = metrics[metricKey];
    if (typeof value !== "number") continue;
    points.push({
      label: fmtDate(snap.capturedAt),
      value,
      href: `/reporting/snapshots/${snap.id}`,
    });
  }
  return points.length >= 2 ? points : null;
}