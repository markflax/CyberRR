import type { Metadata } from "next";
import Link from "next/link";
import { TrendLine } from "@/components/charts/TrendLine";
import { BarChart } from "@/components/charts/BarChart";
import { MetricTile } from "@/components/MetricTile";
import { Alert, PageHeader, Panel } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { MAPPING_DISCLAIMER } from "@/lib/frameworks";
import { flatParams, type SearchParams } from "@/lib/register";
import { getContext } from "@/server/auth/session";
import {
  FRAMEWORK_COMPLIANCE_GROUPS,
  frameworkComplianceMetricDomain,
  getFrameworkComplianceDashboard,
} from "@/server/domains/framework/compliance-metrics";
import { AppError } from "@/server/errors";
import { globalParams } from "@/server/platform/metrics/global-filters";

export const metadata: Metadata = { title: "Framework compliance dashboard" };

export default async function FrameworkCompliancePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await getContext();
  const flat = flatParams(await searchParams);
  const requested = globalParams(flat);
  const { framework, posture, q, ...globalOnly } = flat;
  let dashboard: Awaited<ReturnType<typeof getFrameworkComplianceDashboard>>;
  let filterError: string | null = null;
  try {
    dashboard = await getFrameworkComplianceDashboard(ctx, requested, { framework, posture, q });
  } catch (e) {
    if (e instanceof AppError && e.code === "FORBIDDEN") return <Alert tone="error">You are not authorized to view framework compliance.</Alert>;
    if (e instanceof AppError && e.code === "VALIDATION") {
      filterError = "One of the filters in the address is not valid, so they were cleared.";
      dashboard = await getFrameworkComplianceDashboard(ctx, {}, {});
    } else throw e;
  }
  const updated = fmtDateTime(dashboard.generatedAt);
  const byKey = new Map(dashboard.metrics.map((m) => [m.key, m]));
  const action = "/reporting/frameworks";

  return (
    <>
      <PageHeader
        title="Framework compliance dashboard"
        description={`Requirements on active framework versions, counted separately. ${MAPPING_DISCLAIMER} Calculated at ${updated}; metric definitions ${dashboard.version}.`}
        actions={
          <Link className="btn" href="/frameworks/mapping">
            Framework mapping
          </Link>
        }
      />
      <p className="mb-3 text-sm text-muted">{MAPPING_DISCLAIMER} Coverage is not certification.</p>
      <form className="mb-3 flex flex-wrap items-end gap-2" action={action} method="get">
        {Object.entries(globalOnly).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <div>
          <label className="label" htmlFor="fw-framework">
            Framework key
          </label>
          <input id="fw-framework" name="framework" className="input" defaultValue={framework ?? ""} placeholder="nist-csf-2" />
        </div>
        {posture && <input type="hidden" name="posture" value={posture} />}
        <button type="submit" className="btn">
          Apply
        </button>
        {(framework || posture) && (
          <Link className="btn" href={action}>
            Clear scope
          </Link>
        )}
      </form>
      {filterError && (
        <div className="mb-3">
          <Alert tone="error">{filterError}</Alert>
        </div>
      )}
      {FRAMEWORK_COMPLIANCE_GROUPS.map((g) => (
        <section key={g.title} aria-label={g.title} className="mb-3">
          <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{g.title}</h2>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {g.keys.map((k) => {
              const m = byKey.get(k);
              if (!m) return null;
              return <MetricTile key={k} metric={m} noun={frameworkComplianceMetricDomain.noun} updated={updated} version={dashboard.version} />;
            })}
          </div>
        </section>
      ))}
      {dashboard.summary.frameworks.length > 0 && (
        <BarChart
          id="compliance-gaps-by-framework"
          title="Compliance gaps by framework"
          description="Applicable requirements with no validated coverage (full, partial or supporting mapping)."
          noun="requirements"
          labelHeader="Framework"
          data={dashboard.summary.frameworks
            .filter((f) => f.counts.gap > 0)
            .map((f) => ({
              label: f.frameworkName,
              value: f.counts.gap,
              href: `${action}?posture=gap&framework=${encodeURIComponent(f.frameworkKey)}`,
            }))}
          empty="No compliance gaps in scope."
        />
      )}
      {dashboard.charts.gapTrend && (
        <TrendLine
          id="compliance-gap-trend"
          title="Compliance gaps over time"
          description="From reporting snapshots with the same metric definitions."
          noun="requirements"
          labelHeader="Period"
          data={dashboard.charts.gapTrend}
          empty="Not enough comparable snapshots yet."
        />
      )}
      {dashboard.unavailable.length > 0 && (
        <Panel className="mb-3" title="Unavailable figures">
          <ul className="list-disc px-5 py-2 text-sm text-muted">
            {dashboard.unavailable.map((u) => (
              <li key={u.key}>
                <span className="font-medium text-fg">{u.label}</span>: {u.reason}
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {dashboard.list && (
        <Panel title={`Requirements (${dashboard.list.total})`} className="mt-3">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                {["Framework", "Identifier", "Title"].map((h) => (
                  <th key={h} scope="col" className="th">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {dashboard.list.rows.slice(0, 50).map((r) => (
                <tr key={r.id}>
                  <td className="td text-sm">{r.frameworkName}</td>
                  <td className="td font-mono text-xs">
                    <Link className="link" href={`/frameworks/${r.frameworkKey}/requirements/${r.id}`}>
                      {r.identifier}
                    </Link>
                  </td>
                  <td className="td text-sm">{r.title ?? <span className="text-muted">No title held</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {dashboard.list.total > 50 && <p className="px-3 py-2 text-sm text-muted">Showing 50 of {dashboard.list.total}. Narrow with a framework key or search.</p>}
        </Panel>
      )}
    </>
  );
}