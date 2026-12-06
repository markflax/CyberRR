import type { Metadata } from "next";
import Link from "next/link";
import { AgingBuckets } from "@/components/charts/AgingBuckets";
import { BarChart } from "@/components/charts/BarChart";
import { MatrixChart } from "@/components/charts/MatrixChart";
import { StackedBarChart, type Series } from "@/components/charts/StackedBarChart";
import { TrendLine } from "@/components/charts/TrendLine";
import { GlobalFilterBar } from "@/components/GlobalFilterBar";
import { MetricTile } from "@/components/MetricTile";
import { Alert, PageHeader, Panel } from "@/components/ui";
import { fmtDateTime, label } from "@/lib/format";
import { flatParams, type SearchParams } from "@/lib/register";
import { getContext } from "@/server/auth/session";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { EXCEPTION_METRIC_GROUPS, exceptionMetricDomain, getExceptionOverview } from "@/server/domains/exception/metrics";
import { getExceptionFormOptions } from "@/server/domains/exception/service";
import { ratingForScore } from "@/server/domains/scoring/engine";
import { getActiveScoringDefinition } from "@/server/domains/scoring/repository";
import { AppError } from "@/server/errors";
import { DIMENSION_LABELS, globalParams, notAppliedAnywhere } from "@/server/platform/metrics/global-filters";

export const metadata: Metadata = { title: "Exception Overview" };

const SEVERITY_SERIES: Series[] = [
  { key: "CRITICAL", label: "Critical", fill: "fill-critical", stroke: "stroke-critical", pattern: "cross" },
  { key: "HIGH", label: "High", fill: "fill-high", stroke: "stroke-high", pattern: "diagonal" },
  { key: "MODERATE", label: "Moderate", fill: "fill-moderate", stroke: "stroke-moderate", pattern: "dots" },
  { key: "LOW", label: "Low", fill: "fill-low", stroke: "stroke-low", pattern: "solid" },
  { key: "UNASSESSED", label: "Unassessed", fill: "fill-unknown", stroke: "stroke-unknown", pattern: "hollow" },
];

/** Invalid filters in the address fall back to none, with a message, rather than an error page. */
async function loadOverview(ctx: RequestContext, now: Date, requested: Record<string, string>) {
  try {
    return { overview: await getExceptionOverview(ctx, requested, now), filterError: null };
  } catch (e) {
    if (!(e instanceof AppError && e.code === "VALIDATION")) throw e;
    return {
      overview: await getExceptionOverview(ctx, {}, now),
      filterError: "One of the filters in the address is not valid, so no filters are applied. Clear the filters or choose them again.",
    };
  }
}

export default async function ExceptionOverviewPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await getContext();
  const now = new Date();
  const requested = globalParams(flatParams(await searchParams));
  let loaded: Awaited<ReturnType<typeof loadOverview>>;
  try {
    loaded = await loadOverview(ctx, now, requested);
  } catch (e) {
    if (e instanceof AppError && e.code === "FORBIDDEN") return <Alert tone="error">You are not authorized to view exceptions.</Alert>;
    throw e;
  }
  const { overview, filterError } = loaded;
  const [options, definition] = await Promise.all([getExceptionFormOptions(ctx), getActiveScoringDefinition(getDb(), ctx.organizationId)]);
  const updated = fmtDateTime(overview.generatedAt);
  const byKey = new Map(overview.metrics.map((m) => [m.key, m]));
  const { charts, range } = overview;

  const baseNotes = overview.base.notApplied.map((n) => `${DIMENSION_LABELS[n.dimension]} not applied: ${n.reason}`);
  const pointInTime = range ? [`Date range not applied: ${overview.pointInTimeReason}`, ...baseNotes] : baseNotes;
  // The request trend applies every dimension the domain maps, the date range included.
  const pageNotApplied = notAppliedAnywhere([...overview.metrics.map((m) => m.notApplied), overview.base.notApplied]);
  const ratingFor = (l: number, i: number) => ratingForScore(definition, l * i);

  return (
    <>
      <PageHeader
        title="Exception Overview"
        description={`Every figure counts only the exceptions you are allowed to see, worked out from today's date, and links to exactly those exceptions in the register. Calculated at ${updated}; metric definitions ${overview.version}.`}
        actions={
          <Link className="btn" href="/exceptions/register">
            Open the register
          </Link>
        }
      />

      <GlobalFilterBar
        action="/exceptions/overview"
        global={overview.global}
        dimensions={exceptionMetricDomain.barDimensions}
        options={{ businessUnits: options.businessUnits, legalEntities: options.legalEntities, regions: options.regions, owners: options.people }}
        range={range}
        notApplied={pageNotApplied}
      />
      {filterError && (
        <div className="mb-3">
          <Alert tone="error">{filterError}</Alert>
        </div>
      )}
      {overview.hiddenByAccess > 0 && (
        <div className="mb-3">
          <Alert tone="warning">
            {overview.hiddenByAccess} active exception{overview.hiddenByAccess === 1 ? " is" : "s are"} hidden by your access level and are not included in these figures.
          </Alert>
        </div>
      )}

      {EXCEPTION_METRIC_GROUPS.map((g) => (
        <section key={g.title} aria-label={g.title} className="mb-3">
          <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{g.title}</h2>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-6">
            {g.keys.map((k) => {
              const m = byKey.get(k);
              return m ? <MetricTile key={k} metric={m} noun="Exception register" updated={updated} version={overview.version} /> : null;
            })}
          </div>
        </section>
      ))}

      <div className="mb-3 grid gap-3 xl:grid-cols-2">
        <BarChart
          id="by-status"
          title="Exceptions by status"
          description="Every exception you can see by its status today. Active authorizations (Active, Renewal pending, Pending closure validation) are counted apart from requests, expired, closed and rejected exceptions."
          noun="exceptions"
          labelHeader="Status"
          data={charts.byStatus.filter((p) => p.value > 0).map((p) => ({ ...p, label: p.label === "APPROVED" ? "Approved, not yet effective" : label(p.label) }))}
          notes={pointInTime}
          empty="No exceptions have been recorded yet."
        />
        <TrendLine
          id="requests-trend"
          title="Requests by month"
          description={`Exceptions by the month the request was created${range ? `, ${range.label}` : ", last 12 months"}. Each point opens the requests made that month.`}
          noun="requests"
          labelHeader="Month"
          data={charts.trend}
          notes={baseNotes}
          empty="No months in the selected range."
        />
        <StackedBarChart
          id="severity-by-unit"
          title="Active exceptions by business unit and residual rating"
          description="Active exceptions by the business unit in scope, split by current residual rating. Unassessed is shown separately, not as low."
          noun="active exceptions"
          labelHeader="Business unit"
          series={SEVERITY_SERIES}
          data={charts.severityByUnit}
          notes={pointInTime}
          empty="No active exceptions."
        />
        <AgingBuckets
          id="aging"
          title="Age of active exceptions"
          description="Active exceptions by days since their authorization started. A renewal keeps the original start."
          noun="active exceptions"
          data={charts.aging}
          notes={pointInTime}
          empty="No active exceptions."
        />
        <MatrixChart
          id="residual-matrix"
          title="Risk concentration of active exceptions"
          description={`Active exceptions by current residual likelihood and impact, banded by ${definition.modelName} v${definition.version}.${charts.matrixUnassessed > 0 ? ` ${charts.matrixUnassessed} active ${charts.matrixUnassessed === 1 ? "exception is" : "exceptions are"} unassessed and not shown.` : ""}`}
          noun="active exceptions"
          cells={charts.matrix}
          likelihoodLevels={definition.likelihoodLevels}
          impactLevels={definition.impactLevels}
          ratingFor={ratingFor}
          notes={pointInTime}
        />
        <BarChart
          id="by-region"
          title="Active exceptions by geography"
          description="Active exceptions by the region in scope."
          noun="active exceptions"
          labelHeader="Geography"
          data={charts.byRegion}
          notes={pointInTime}
          empty="No active exceptions."
        />
        <BarChart
          id="by-category"
          title="Active exceptions by type"
          description="Active exceptions by exception category."
          noun="active exceptions"
          labelHeader="Category"
          data={charts.byCategory}
          notes={pointInTime}
          empty="No active exceptions."
        />
        <Panel title="Not yet available">
          <ul className="divide-y divide-line" data-unavailable-metrics>
            {overview.unavailable.map((u) => (
              <li key={u.key} className="px-3 py-1.5">
                <div className="font-medium">{u.label}</div>
                <div className="text-xs text-muted">Unavailable, not zero. {u.reason}</div>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}
