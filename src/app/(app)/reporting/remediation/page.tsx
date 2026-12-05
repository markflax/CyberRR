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
import { REMEDIATION_METRIC_GROUPS, getRemediationOverview, remediationMetricDomain } from "@/server/domains/remediation/metrics";
import { AppError } from "@/server/errors";
import { globalParams, notAppliedAnywhere } from "@/server/platform/metrics/global-filters";

export const metadata: Metadata = { title: "Remediation dashboard" };

export default async function RemediationReportingPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await getContext();
  const requested = globalParams(flatParams(await searchParams));
  let overview: Awaited<ReturnType<typeof getRemediationOverview>>;
  let filterError: string | null = null;
  try {
    overview = await getRemediationOverview(ctx, requested);
  } catch (e) {
    if (e instanceof AppError && e.code === "FORBIDDEN") return <Alert tone="error">You are not authorized to view remediation actions.</Alert>;
    if (e instanceof AppError && e.code === "VALIDATION") {
      filterError = "One of the filters in the address is not valid, so no filters are applied.";
      overview = await getRemediationOverview(ctx, {});
    } else throw e;
  }
  const options = await getExceptionFormOptions(ctx);
  const updated = fmtDateTime(overview.generatedAt);
  const byKey = new Map(overview.metrics.map((m) => [m.key, m]));

  return (
    <>
      <PageHeader
        title="Remediation dashboard"
        description={`Remediation actions for findings and exception plans. Calculated at ${updated}; metric definitions ${overview.version}.`}
        actions={
          <Link className="btn" href="/remediation">
            Open the register
          </Link>
        }
      />
      <GlobalFilterBar
        action="/reporting/remediation"
        global={overview.global}
        dimensions={remediationMetricDomain.barDimensions}
        options={{ businessUnits: options.businessUnits, legalEntities: options.legalEntities, regions: options.regions, owners: options.people }}
        range={overview.range}
        notApplied={notAppliedAnywhere(overview.metrics.map((m) => m.notApplied))}
      />
      {filterError && (
        <div className="mb-3">
          <Alert tone="error">{filterError}</Alert>
        </div>
      )}
      {REMEDIATION_METRIC_GROUPS.map((g) => (
        <section key={g.title} aria-label={g.title} className="mb-3">
          <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{g.title}</h2>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {g.keys.map((k) => {
              const m = byKey.get(k);
              if (!m) return null;
              return <MetricTile key={k} metric={m} noun={remediationMetricDomain.noun} updated={updated} version={overview.version} />;
            })}
          </div>
        </section>
      ))}
      {overview.charts.byStatus.length > 0 && (
        <BarChart
          id="remediation-by-status"
          title="Actions by status"
          description="Every bar counts remediation actions you may see."
          noun="actions"
          labelHeader="Status"
          data={overview.charts.byStatus}
          empty="No remediation actions yet."
        />
      )}
    </>
  );
}