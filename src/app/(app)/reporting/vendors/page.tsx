import type { Metadata } from "next";
import Link from "next/link";
import { BarChart } from "@/components/charts/BarChart";
import { GlobalFilterBar } from "@/components/GlobalFilterBar";
import { MetricTile } from "@/components/MetricTile";
import { Alert, PageHeader, Panel } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { flatParams, type SearchParams } from "@/lib/register";
import { getContext } from "@/server/auth/session";
import { getExceptionFormOptions } from "@/server/domains/exception/service";
import { VENDOR_METRIC_GROUPS, getVendorReporting, vendorMetricDomain } from "@/server/domains/vendor/metrics";
import { AppError } from "@/server/errors";
import { globalParams, notAppliedAnywhere } from "@/server/platform/metrics/global-filters";

export const metadata: Metadata = { title: "Third-party risk dashboard" };

export default async function VendorReportingPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await getContext();
  const requested = globalParams(flatParams(await searchParams));
  let overview: Awaited<ReturnType<typeof getVendorReporting>>;
  let filterError: string | null = null;
  try {
    overview = await getVendorReporting(ctx, requested);
  } catch (e) {
    if (e instanceof AppError && e.code === "FORBIDDEN") return <Alert tone="error">You are not authorized to view vendors.</Alert>;
    if (e instanceof AppError && e.code === "VALIDATION") {
      filterError = "One of the filters in the address is not valid, so no filters are applied.";
      overview = await getVendorReporting(ctx, {});
    } else throw e;
  }
  const options = await getExceptionFormOptions(ctx);
  const updated = fmtDateTime(overview.generatedAt);
  const byKey = new Map(overview.metrics.map((m) => [m.key, m]));

  return (
    <>
      <PageHeader
        title="Third-party risk dashboard"
        description={`Vendor inventory tiers and concentration. Calculated at ${updated}; metric definitions ${overview.version}.`}
        actions={
          <Link className="btn" href="/vendors/inventory">
            Vendor inventory
          </Link>
        }
      />
      <GlobalFilterBar
        action="/reporting/vendors"
        global={overview.global}
        dimensions={vendorMetricDomain.barDimensions}
        options={{ businessUnits: options.businessUnits, legalEntities: options.legalEntities, regions: options.regions, owners: options.people }}
        range={overview.range}
        notApplied={notAppliedAnywhere(overview.metrics.map((m) => m.notApplied))}
      />
      {filterError && (
        <div className="mb-3">
          <Alert tone="error">{filterError}</Alert>
        </div>
      )}
      {VENDOR_METRIC_GROUPS.map((g) => (
        <section key={g.title} aria-label={g.title} className="mb-3">
          <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{g.title}</h2>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {g.keys.map((k) => {
              const m = byKey.get(k);
              if (!m) return null;
              return <MetricTile key={k} metric={m} noun={vendorMetricDomain.noun} updated={updated} version={overview.version} />;
            })}
          </div>
        </section>
      ))}
      <Panel className="mb-3">
        <h2 className="text-base font-semibold">Fourth-party concentration</h2>
        <p className="mt-2 text-3xl font-semibold tabular-nums">{overview.charts.concentrationFlags}</p>
        <p className="text-sm text-muted">Flags from dependency analysis</p>
        <Link className="link mt-2 inline-block text-sm" href="/vendors/fourth-party">
          Fourth-party risk
        </Link>
      </Panel>
      {overview.charts.byTier.length > 0 && (
        <BarChart
          id="vendors-by-tier"
          title="Active vendors by tier"
          description="Effective tier after confirmation or recommendation."
          noun="vendors"
          labelHeader="Tier"
          data={overview.charts.byTier}
          empty="No tiered vendors."
        />
      )}
      {overview.charts.byBusinessUnit.length > 0 && (
        <BarChart
          id="vendors-by-unit"
          title="Vendors by business unit"
          description="Vendors linked to each business unit."
          noun="vendors"
          labelHeader="Business unit"
          data={overview.charts.byBusinessUnit}
          empty="No vendors in scope."
        />
      )}
    </>
  );
}