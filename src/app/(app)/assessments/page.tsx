import type { Metadata } from "next";
import Link from "next/link";
import { GlobalFilterBar } from "@/components/GlobalFilterBar";
import { MetricTile } from "@/components/MetricTile";
import { Alert, PageHeader, Panel } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { flatParams, type SearchParams } from "@/lib/register";
import { getContext } from "@/server/auth/session";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { ENGAGEMENT_UNAVAILABLE, engagementMetricDomain, getEngagementOverview } from "@/server/domains/engagement/metrics";
import { AppError } from "@/server/errors";
import { globalParams, notAppliedAnywhere } from "@/server/platform/metrics/global-filters";

export const metadata: Metadata = { title: "Assessment overview" };

async function load(ctx: RequestContext, requested: Record<string, string>) {
  const now = new Date();
  try {
    return { overview: await getEngagementOverview(ctx, requested, now), filterError: null };
  } catch (e) {
    if (!(e instanceof AppError && e.code === "VALIDATION")) throw e;
    return { overview: await getEngagementOverview(ctx, {}, now), filterError: "One of the filters in the address is not valid, so no filters are applied." };
  }
}

export default async function AssessmentOverviewPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await getContext();
  const requested = globalParams(flatParams(await searchParams));
  let loaded: Awaited<ReturnType<typeof load>>;
  try {
    loaded = await load(ctx, requested);
  } catch (e) {
    if (e instanceof AppError && e.code === "FORBIDDEN") return <Alert tone="error">You are not authorized to view assessments.</Alert>;
    throw e;
  }
  const { overview, filterError } = loaded;
  const updated = fmtDateTime(overview.generatedAt);
  const db = getDb();
  const [businessUnits, legalEntities, regions, people] = await Promise.all([
    db.businessUnit.findMany({ where: { organizationId: ctx.organizationId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.legalEntity.findMany({ where: { organizationId: ctx.organizationId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.region.findMany({ where: { organizationId: ctx.organizationId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.user.findMany({ where: { organizationId: ctx.organizationId, isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" }, take: 200 }),
  ]);
  const pageNotApplied = notAppliedAnywhere([...overview.metrics.map((m) => m.notApplied), overview.base.notApplied]);

  return (
    <>
      <PageHeader
        title="Assessment overview"
        description={`Counts only assessments you may see. Calculated at ${updated}; metric definitions ${overview.version}.`}
        actions={
          <Link className="btn" href="/assessments/all">
            Open the register
          </Link>
        }
      />
      <GlobalFilterBar
        action="/assessments"
        global={overview.global}
        dimensions={engagementMetricDomain.barDimensions}
        options={{ businessUnits, legalEntities, regions, owners: people }}
        range={overview.range}
        notApplied={pageNotApplied}
      />
      {filterError ? <Alert tone="warning">{filterError}</Alert> : null}
      <div className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-6">
        {overview.metrics.map((m) => (
          <MetricTile key={m.key} metric={m} noun="assessments" updated={updated} version={overview.version} />
        ))}
      </div>
      <Panel title="Unavailable metrics" className="mt-6">
        <ul className="list-disc pl-5 text-sm text-muted">
          {ENGAGEMENT_UNAVAILABLE.map((u) => (
            <li key={u.key}>
              <strong>{u.label}</strong> — {u.reason}
            </li>
          ))}
        </ul>
      </Panel>
    </>
  );
}