import type { Metadata } from "next";
import Link from "next/link";
import { BarChart } from "@/components/charts/BarChart";
import { TrendLine } from "@/components/charts/TrendLine";
import { GlobalFilterBar } from "@/components/GlobalFilterBar";
import { MetricTile } from "@/components/MetricTile";
import { Alert, PageHeader, Panel } from "@/components/ui";
import { ROLLUP_NOTE } from "@/lib/controltests";
import { fmtDateTime } from "@/lib/format";
import { flatParams, type SearchParams } from "@/lib/register";
import { getContext } from "@/server/auth/session";
import { getExceptionFormOptions } from "@/server/domains/exception/service";
import {
  CONTROL_EFFECTIVENESS_GROUPS,
  controlTestMetricDomain,
  deficiencyMetricDomain,
  getControlEffectivenessReporting,
} from "@/server/domains/controltest/metrics";
import { AppError } from "@/server/errors";
import { globalParams, notAppliedAnywhere } from "@/server/platform/metrics/global-filters";

export const metadata: Metadata = { title: "Control effectiveness dashboard" };

export default async function ControlEffectivenessPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await getContext();
  const requested = globalParams(flatParams(await searchParams));
  let report: Awaited<ReturnType<typeof getControlEffectivenessReporting>>;
  let filterError: string | null = null;
  try {
    report = await getControlEffectivenessReporting(ctx, requested);
  } catch (e) {
    if (e instanceof AppError && e.code === "FORBIDDEN") return <Alert tone="error">You are not authorized to view control testing.</Alert>;
    if (e instanceof AppError && e.code === "VALIDATION") {
      filterError = "One of the filters in the address is not valid, so no filters are applied.";
      report = await getControlEffectivenessReporting(ctx, {});
    } else throw e;
  }
  const options = await getExceptionFormOptions(ctx);
  const updated = fmtDateTime(report.generatedAt);

  return (
    <>
      <PageHeader
        title="Control effectiveness dashboard"
        description={`Independently reviewed test results and open deficiencies. Calculated at ${updated}.`}
        actions={
          <Link className="btn" href="/controls/overview">
            Controls overview
          </Link>
        }
      />
      <p className="mb-3 text-xs text-muted">{ROLLUP_NOTE}</p>
      <GlobalFilterBar
        action="/reporting/controls"
        global={report.global}
        dimensions={controlTestMetricDomain.barDimensions}
        options={{ businessUnits: options.businessUnits, legalEntities: options.legalEntities, regions: options.regions, owners: options.people }}
        range={report.range}
        notApplied={notAppliedAnywhere(report.metrics.map((m) => m.notApplied))}
      />
      {filterError && (
        <div className="mb-3">
          <Alert tone="error">{filterError}</Alert>
        </div>
      )}
      {CONTROL_EFFECTIVENESS_GROUPS.map((g) => (
        <section key={g.title} aria-label={g.title} className="mb-3">
          <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{g.title}</h2>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {g.keys.map((k) => {
              const m = report.metrics.find((x) => x.key === k);
              if (!m) return null;
              const domain = k === "openDeficiencies" || k === "retestPending" ? deficiencyMetricDomain : controlTestMetricDomain;
              const version = k === "openDeficiencies" || k === "retestPending" ? report.versions.deficiency : report.versions.controltest;
              return <MetricTile key={k} metric={m} noun={domain.noun} updated={updated} version={version} />;
            })}
          </div>
        </section>
      ))}
      {report.charts.overallDesign.length > 0 && (
        <BarChart
          id="design-effectiveness"
          title="Design effectiveness (newest reviewed test)"
          description="Organization-wide position from the controls overview register."
          noun="controls"
          labelHeader="Result"
          data={report.charts.overallDesign}
          empty="No reviewed design conclusions."
        />
      )}
      {report.charts.failedTrend && (
        <TrendLine
          id="failed-tests-trend"
          title="Failed reviewed tests over time"
          description="From reporting snapshots with matching definitions."
          noun="tests"
          labelHeader="Period"
          data={report.charts.failedTrend}
          empty="Not enough comparable snapshots."
        />
      )}
      {report.charts.deficiencyTrend && (
        <TrendLine
          id="deficiency-trend"
          title="Open deficiencies over time"
          description="From reporting snapshots with matching definitions."
          noun="deficiencies"
          labelHeader="Period"
          data={report.charts.deficiencyTrend}
          empty="Not enough comparable snapshots."
        />
      )}
      {!report.charts.failedTrend && !report.charts.deficiencyTrend && (
        <Panel className="mb-3" title="Historical trends">
          <p className="px-3 py-2 text-sm text-muted">
            Capture reporting snapshots to compare control effectiveness and deficiencies across periods.{" "}
            <Link className="link" href="/reporting/snapshots">
              Reporting snapshots
            </Link>
          </p>
        </Panel>
      )}
    </>
  );
}