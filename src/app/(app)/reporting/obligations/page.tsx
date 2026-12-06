import type { Metadata } from "next";
import Link from "next/link";
import { BarChart } from "@/components/charts/BarChart";
import { GlobalFilterBar } from "@/components/GlobalFilterBar";
import { MetricTile } from "@/components/MetricTile";
import { Alert, PageHeader } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { flatParams, type SearchParams } from "@/lib/register";
import { getContext } from "@/server/auth/session";
import { getExceptionFormOptions } from "@/server/domains/exception/service";
import { OBLIGATION_METRIC_GROUPS, getObligationReporting, obligationMetricDomain } from "@/server/domains/framework/metrics";
import { AppError } from "@/server/errors";
import { globalParams, notAppliedAnywhere } from "@/server/platform/metrics/global-filters";

export const metadata: Metadata = { title: "Regulatory obligations dashboard" };

export default async function ObligationsReportingPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await getContext();
  const requested = globalParams(flatParams(await searchParams));
  let overview: Awaited<ReturnType<typeof getObligationReporting>>;
  let filterError: string | null = null;
  try {
    overview = await getObligationReporting(ctx, requested);
  } catch (e) {
    if (e instanceof AppError && e.code === "FORBIDDEN") return <Alert tone="error">You are not authorized to view regulatory obligations.</Alert>;
    if (e instanceof AppError && e.code === "VALIDATION") {
      filterError = "One of the filters in the address is not valid, so no filters are applied.";
      overview = await getObligationReporting(ctx, {});
    } else throw e;
  }
  const options = await getExceptionFormOptions(ctx);
  const updated = fmtDateTime(overview.generatedAt);
  const byKey = new Map(overview.metrics.map((m) => [m.key, m]));

  return (
    <>
      <PageHeader
        title="Regulatory obligations dashboard"
        description={`Upcoming and overdue regulatory deadlines. Calculated at ${updated}; metric definitions ${overview.version}.`}
        actions={
          <Link className="btn" href="/obligations">
            Open obligations register
          </Link>
        }
      />
      <GlobalFilterBar
        action="/reporting/obligations"
        global={overview.global}
        dimensions={obligationMetricDomain.barDimensions}
        options={{ businessUnits: options.businessUnits, legalEntities: options.legalEntities, regions: options.regions, owners: options.people }}
        range={overview.range}
        notApplied={notAppliedAnywhere(overview.metrics.map((m) => m.notApplied))}
      />
      {filterError && (
        <div className="mb-3">
          <Alert tone="error">{filterError}</Alert>
        </div>
      )}
      {OBLIGATION_METRIC_GROUPS.map((g) => (
        <section key={g.title} aria-label={g.title} className="mb-3">
          <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{g.title}</h2>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
            {g.keys.map((k) => {
              const m = byKey.get(k);
              if (!m) return null;
              return <MetricTile key={k} metric={m} noun={obligationMetricDomain.noun} updated={updated} version={overview.version} />;
            })}
          </div>
        </section>
      ))}
      {overview.charts.byDue.length > 0 && (
        <BarChart
          id="obligations-by-due"
          title="Obligations by deadline state"
          description="Each bar counts regulatory obligations you may see."
          noun="obligations"
          labelHeader="State"
          data={overview.charts.byDue}
          empty="No obligations in scope."
        />
      )}
      {overview.unavailable.length > 0 && (
        <section className="mb-3 text-sm text-muted" aria-label="Unavailable figures">
          {overview.unavailable.map((u) => (
            <p key={u.key}>
              <span className="font-medium text-fg">{u.label}</span>: {u.reason}
            </p>
          ))}
        </section>
      )}
    </>
  );
}