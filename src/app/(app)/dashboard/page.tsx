import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CollapsibleGlobalFilters } from "@/components/dashboard/CollapsibleGlobalFilters";
import { HeatMapStageToggle } from "@/components/dashboard/HeatMapStageToggle";
import { HeatMap } from "@/components/HeatMap";
import { MetricTile } from "@/components/MetricTile";
import { Alert, PageHeader, Panel } from "@/components/ui";
import { fmtDateTime, qs, type RatingKey } from "@/lib/format";
import { flatParams, type SearchParams } from "@/lib/register";
import { getContext } from "@/server/auth/session";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { METRICS, METRICS_VERSION, UNAVAILABLE_METRICS, getDashboard, type HeatStage } from "@/server/domains/dashboard/metrics";
import { riskMetricDomain } from "@/server/domains/risk/metrics";
import { getRiskFormOptions } from "@/server/domains/risk/service";
import { ratingForScore } from "@/server/domains/scoring/engine";
import { getActiveScoringDefinition } from "@/server/domains/scoring/repository";
import { AppError } from "@/server/errors";
import { globalParams, notAppliedAnywhere, resolveDateRange } from "@/server/platform/metrics/global-filters";
import { todayUtc } from "@/server/validation";

export const metadata: Metadata = { title: "Risk Posture" };

const RATING_COLUMNS: (RatingKey | "UNASSESSED")[] = ["CRITICAL", "HIGH", "MODERATE", "LOW", "UNASSESSED"];

const HEADLINE_KEYS = ["activeRisks", "criticalResidual", "highResidual", "outsideTolerance", "outsideAppetite", "breachWithoutTreatment"] as const;

const ATTENTION: { key: string; label: string }[] = [
  { key: "treatmentOverdue", label: "Overdue treatments" },
  { key: "reviewOverdue", label: "Overdue assessments" },
  { key: "pendingApproval", label: "Awaiting approval" },
  { key: "unassessed", label: "No approved assessment" },
  { key: "noOwner", label: "Without an owner" },
  { key: "treatmentAwaitingValidation", label: "Treatments awaiting validation" },
];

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

function parseStage(raw: string | undefined): HeatStage {
  if (raw === "inherent" || raw === "target") return raw;
  return "residual";
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await getContext();
  const now = new Date();
  const flat = flatParams(await searchParams);
  const stage = parseStage(flat.stage);
  const requested = globalParams(flat);
  const [{ dashboard, filterError }, definition, options] = await Promise.all([
    loadDashboard(ctx, now, requested),
    getActiveScoringDefinition(getDb(), ctx.organizationId),
    getRiskFormOptions(ctx),
  ]);
  const ratingFor = (l: number, i: number) => ratingForScore(definition, l * i);
  const updated = fmtDateTime(dashboard.generatedAt);
  const baseQuery = dashboard.base.filters;
  const pageNotApplied = notAppliedAnywhere(dashboard.metrics.map((m) => m.notApplied));
  const byKey = new Map(dashboard.metrics.map((m) => [m.key, m]));
  const heat = dashboard.heatMaps.find((h) => h.stage === stage)!;

  const heatMeta = {
    inherent: { title: "Inherent risk", note: "Approved assessment of exposure before controls." },
    residual: { title: "Residual risk", note: "Approved assessment of current exposure after existing controls." },
    target: { title: "Target risk", note: "Estimate of exposure after planned treatment. Not an observed position." },
  } as const;

  const topCategories = dashboard.categoryDistribution.slice(0, 5);

  return (
    <>
      <PageHeader
        title="Risk Posture"
        description={`Headline residual risk as of ${updated}. For exceptions, remediation, controls and vendors see Executive Overview under Reporting.`}
        actions={
          <Link className="btn" href="/dashboard/metrics">
            All metrics
          </Link>
        }
      />

      <details className="panel mb-3 px-3 py-2 text-sm">
        <summary className="cursor-pointer font-medium">About these figures</summary>
        <div className="mt-2 space-y-2 text-muted">
          <p>
            Calculated from persisted records using {definition.modelName} v{definition.version}; metric definitions {METRICS_VERSION}.
          </p>
          <ul className="list-disc space-y-1 pl-5">
            {METRICS.map((m) => (
              <li key={m.key}>
                <span className="font-medium text-fg">{m.label}.</span> {m.definition}
              </li>
            ))}
          </ul>
          <div>
            <p className="font-medium text-fg">Not yet available on this overview</p>
            <ul className="list-disc space-y-1 pl-5">
              {UNAVAILABLE_METRICS.map((u) => (
                <li key={u.key}>
                  {u.label}: {u.reason}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </details>

      <CollapsibleGlobalFilters
        action="/dashboard"
        global={dashboard.global}
        dimensions={riskMetricDomain.barDimensions}
        options={{ businessUnits: options.businessUnits, legalEntities: options.legalEntities, regions: options.regions, riskCategories: options.categories, owners: options.ownerCandidates }}
        range={resolveDateRange(dashboard.global, todayUtc(now))}
        notApplied={pageNotApplied}
        filterError={filterError}
      />
      {filterError && (
        <div className="mb-3">
          <Alert tone="error">{filterError}</Alert>
        </div>
      )}

      {dashboard.hiddenByAccess > 0 && (
        <div className="mb-3">
          <Alert tone="warning">
            {dashboard.hiddenByAccess} {dashboard.hiddenByAccess === 1 ? "risk is" : "risks are"} excluded from these figures because of access limits (confidentiality, business unit, legal entity or region scope).
          </Alert>
        </div>
      )}

      <section aria-label="Headline metrics" className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
        {HEADLINE_KEYS.map((key) => {
          const m = byKey.get(key);
          return m ? <MetricTile key={key} metric={m} noun="Risk register" updated={updated} version={METRICS_VERSION} compact /> : null;
        })}
      </section>

      <div className="mb-3 grid gap-3 xl:grid-cols-3">
        <Panel
          title={heatMeta[stage].title}
          className="xl:col-span-2"
          actions={
            <Suspense fallback={null}>
              <HeatMapStageToggle stage={stage} />
            </Suspense>
          }
        >
          <p className="px-3 text-xs text-muted">{heatMeta[stage].note}</p>
          <HeatMap
            stage={stage}
            title={heatMeta[stage].title}
            note={heatMeta[stage].note}
            cells={heat.cells}
            assessed={heat.assessed}
            likelihoodLevels={definition.likelihoodLevels}
            impactLevels={definition.impactLevels}
            ratingFor={ratingFor}
            baseQuery={baseQuery}
          />
        </Panel>

        <Panel title="Residual risk by category" actions={dashboard.categoryDistribution.length > 5 ? <Link className="link text-sm" href="/dashboard/metrics#categories">View all</Link> : undefined}>
          {topCategories.length === 0 ? (
            <p className="px-3 py-6 text-center text-muted">No risks have been recorded yet.</p>
          ) : (
            <CategoryTable rows={topCategories} baseQuery={baseQuery} />
          )}
        </Panel>
      </div>

      <Panel title="Needs attention">
        <ul className="divide-y divide-line">
          {ATTENTION.map(({ key, label: rowLabel }) => {
            const m = byKey.get(key);
            if (!m || m.value === 0) return null;
            return (
              <li key={key} className="flex items-center justify-between px-3 py-2">
                <Link className="link" href={m.href}>
                  {rowLabel}
                </Link>
                <span className="font-semibold tabular-nums">{m.value}</span>
              </li>
            );
          })}
        </ul>
      </Panel>
    </>
  );
}

function CategoryTable({
  rows,
  baseQuery,
}: {
  rows: Awaited<ReturnType<typeof getDashboard>>["categoryDistribution"];
  baseQuery: Record<string, string | number | boolean>;
}) {
  return (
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
          {rows.map((c) => (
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
  );
}
