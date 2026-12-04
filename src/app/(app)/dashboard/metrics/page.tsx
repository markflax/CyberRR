import type { Metadata } from "next";
import Link from "next/link";
import { GlobalFilterBar } from "@/components/GlobalFilterBar";
import { HeatMap } from "@/components/HeatMap";
import { MetricTile } from "@/components/MetricTile";
import { Alert, PageHeader, Panel } from "@/components/ui";
import { fmtDateTime, qs, type RatingKey } from "@/lib/format";
import { flatParams, type SearchParams } from "@/lib/register";
import { getContext } from "@/server/auth/session";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { METRICS_VERSION, UNAVAILABLE_METRICS, getDashboard } from "@/server/domains/dashboard/metrics";
import { riskMetricDomain } from "@/server/domains/risk/metrics";
import { getRiskFormOptions } from "@/server/domains/risk/service";
import { ratingForScore } from "@/server/domains/scoring/engine";
import { getActiveScoringDefinition } from "@/server/domains/scoring/repository";
import { AppError } from "@/server/errors";
import { globalParams, notAppliedAnywhere, resolveDateRange } from "@/server/platform/metrics/global-filters";
import { todayUtc } from "@/server/validation";

export const metadata: Metadata = { title: "Risk metrics" };

const RATING_COLUMNS: (RatingKey | "UNASSESSED")[] = ["CRITICAL", "HIGH", "MODERATE", "LOW", "UNASSESSED"];

async function loadDashboard(ctx: RequestContext, now: Date, requested: Record<string, string>) {
  try {
    return { dashboard: await getDashboard(ctx, now, requested), filterError: null };
  } catch (e) {
    if (!(e instanceof AppError && e.code === "VALIDATION")) throw e;
    return {
      dashboard: await getDashboard(ctx, now, {}),
      filterError: "One of the dashboard filters in the address is not valid, so no filters are applied. Clear the filters or choose them again.",
    };
  }
}

export default async function DashboardMetricsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await getContext();
  const now = new Date();
  const requested = globalParams(flatParams(await searchParams));
  const [{ dashboard, filterError }, definition, options] = await Promise.all([
    loadDashboard(ctx, now, requested),
    getActiveScoringDefinition(getDb(), ctx.organizationId),
    getRiskFormOptions(ctx),
  ]);
  const ratingFor = (l: number, i: number) => ratingForScore(definition, l * i);
  const updated = fmtDateTime(dashboard.generatedAt);
  const baseQuery = dashboard.base.filters;
  const pageNotApplied = notAppliedAnywhere(dashboard.metrics.map((m) => m.notApplied));

  const heatMeta = {
    inherent: { title: "Inherent risk", note: "Approved assessment of exposure before controls." },
    residual: { title: "Residual risk", note: "Approved assessment of current exposure after existing controls." },
    target: { title: "Target risk", note: "Estimate of exposure after planned treatment. Not an observed position." },
  } as const;

  return (
    <>
      <PageHeader
        title="Risk metrics"
        description={`Full risk register metric set for analysts. Calculated from persisted records at ${updated}; definitions ${METRICS_VERSION}.`}
        actions={
          <Link className="btn" href="/dashboard">
            Executive overview
          </Link>
        }
      />

      <GlobalFilterBar
        action="/dashboard/metrics"
        global={dashboard.global}
        dimensions={riskMetricDomain.barDimensions}
        options={{ businessUnits: options.businessUnits, legalEntities: options.legalEntities, regions: options.regions, riskCategories: options.categories, owners: options.ownerCandidates }}
        range={resolveDateRange(dashboard.global, todayUtc(now))}
        notApplied={pageNotApplied}
      />
      {filterError && (
        <div className="mb-3">
          <Alert tone="error">{filterError}</Alert>
        </div>
      )}

      {dashboard.hiddenByAccess > 0 && (
        <div className="mb-3">
          <Alert tone="warning">
            {dashboard.hiddenByAccess} {dashboard.hiddenByAccess === 1 ? "risk is" : "risks are"} excluded from every figure on this page because of
            restrictions on your access: confidentiality, or the business units, legal entities and regions you are limited to. These totals do not represent the whole enterprise.
          </Alert>
        </div>
      )}

      <section aria-label="Key metrics" className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-7">
        {dashboard.metrics.map((m) => (
          <MetricTile key={m.key} metric={m} noun="Risk register" updated={updated} version={METRICS_VERSION} />
        ))}
      </section>

      <div className="mb-3 grid gap-3 xl:grid-cols-3">
        {dashboard.heatMaps.map((h) => (
          <HeatMap
            key={h.stage}
            stage={h.stage}
            title={heatMeta[h.stage].title}
            note={heatMeta[h.stage].note}
            cells={h.cells}
            assessed={h.assessed}
            likelihoodLevels={definition.likelihoodLevels}
            impactLevels={definition.impactLevels}
            ratingFor={ratingFor}
            baseQuery={baseQuery}
          />
        ))}
      </div>

      <div id="categories" className="grid gap-3 xl:grid-cols-3">
        <Panel title="Residual risk by category" className="xl:col-span-2">
          {dashboard.categoryDistribution.length === 0 ? (
            <p className="px-3 py-6 text-center text-muted">No risks have been recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr>
                    <th scope="col" className="th">
                      Category
                    </th>
                    {RATING_COLUMNS.map((r) => (
                      <th key={r} scope="col" className="th text-right">
                        {r === "UNASSESSED" ? "Unassessed" : r.charAt(0) + r.slice(1).toLowerCase()}
                      </th>
                    ))}
                    <th scope="col" className="th text-right">
                      Total
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {dashboard.categoryDistribution.map((c) => (
                    <tr key={c.categoryId}>
                      <th scope="row" className="td text-left font-normal">
                        <Link className="link" href={`/risks${qs({ ...baseQuery, categoryId: c.categoryId })}`}>
                          {c.name}
                        </Link>
                      </th>
                      {RATING_COLUMNS.map((r) => (
                        <td key={r} className="td text-right tabular-nums">
                          {c.ratings[r] > 0 ? (
                            <Link className="link" href={`/risks${qs({ ...baseQuery, categoryId: c.categoryId, residualRating: r })}`}>
                              {c.ratings[r]}
                            </Link>
                          ) : (
                            <span className="text-muted">0</span>
                          )}
                        </td>
                      ))}
                      <td className="td text-right font-semibold tabular-nums">{c.total}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel title="Not yet available">
          <ul className="divide-y divide-line" data-unavailable-metrics>
            {UNAVAILABLE_METRICS.map((u) => (
              <li key={u.label} className="px-3 py-1.5">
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