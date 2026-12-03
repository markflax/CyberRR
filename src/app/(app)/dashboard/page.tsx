import clsx from "clsx";
import type { Metadata } from "next";
import Link from "next/link";
import { HeatMap } from "@/components/HeatMap";
import { Alert, PageHeader, Panel } from "@/components/ui";
import { fmtDateTime, qs, type RatingKey } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { UNAVAILABLE_METRICS, getDashboard, type MetricTone } from "@/server/domains/dashboard/metrics";
import { ratingForScore } from "@/server/domains/scoring/engine";
import { getActiveScoringDefinition } from "@/server/domains/scoring/repository";

export const metadata: Metadata = { title: "Executive Dashboard" };

const TONE: Record<MetricTone, string> = {
  neutral: "text-fg",
  critical: "text-critical",
  high: "text-high",
  warning: "text-moderate",
  good: "text-low",
};

const RATING_COLUMNS: (RatingKey | "UNASSESSED")[] = ["CRITICAL", "HIGH", "MODERATE", "LOW", "UNASSESSED"];

export default async function DashboardPage() {
  const ctx = await getContext();
  const [dashboard, definition] = await Promise.all([getDashboard(ctx), getActiveScoringDefinition(getDb(), ctx.organizationId)]);
  const ratingFor = (l: number, i: number) => ratingForScore(definition, l * i);
  const updated = fmtDateTime(dashboard.generatedAt);

  const heatMeta = {
    inherent: { title: "Inherent risk", note: "Approved assessment of exposure before controls." },
    residual: { title: "Residual risk", note: "Approved assessment of current exposure after existing controls." },
    target: { title: "Target risk", note: "Estimate of exposure after planned treatment. Not an observed position." },
  } as const;

  return (
    <>
      <PageHeader
        title="Executive Dashboard"
        description={`Current position from approved assessments. Calculated from persisted records at ${updated} using ${definition.modelName} v${definition.version}.`}
      />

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
          <div key={m.key} className="panel flex flex-col">
            <Link href={`/risks${qs(m.filters as Record<string, string | number | boolean>)}`} className="block flex-1 px-3 pt-2 hover:bg-surface-2" data-metric={m.key}>
              <div className={clsx("text-2xl font-semibold tabular-nums leading-tight", m.value > 0 ? TONE[m.tone] : "text-fg")} data-metric-value>
                {m.value}
              </div>
              <div className="pb-1 text-xs text-muted">{m.label}</div>
            </Link>
            <details className="border-t border-line px-3 py-1 text-[11px] text-muted">
              <summary className="cursor-pointer select-none">How this is calculated</summary>
              <dl className="mt-1 space-y-1 pb-1">
                <div>
                  <dt className="inline font-semibold">Definition: </dt>
                  <dd className="inline">{m.definition}</dd>
                </div>
                <div>
                  <dt className="inline font-semibold">Calculation: </dt>
                  <dd className="inline">{m.calculation}</dd>
                </div>
                <div>
                  <dt className="inline font-semibold">Source: </dt>
                  <dd className="inline">{m.source}</dd>
                </div>
                <div>
                  <dt className="inline font-semibold">Period: </dt>
                  <dd className="inline">{m.period}</dd>
                </div>
                <div>
                  <dt className="inline font-semibold">Type: </dt>
                  <dd className="inline">Actual value · updated {updated}</dd>
                </div>
              </dl>
            </details>
          </div>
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
          />
        ))}
      </div>

      <div className="grid gap-3 xl:grid-cols-3">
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
                        <Link className="link" href={`/risks${qs({ categoryId: c.categoryId })}`}>
                          {c.name}
                        </Link>
                      </th>
                      {RATING_COLUMNS.map((r) => (
                        <td key={r} className="td text-right tabular-nums">
                          {c.ratings[r] > 0 ? (
                            <Link className="link" href={`/risks${qs({ categoryId: c.categoryId, residualRating: r })}`}>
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
          <ul className="divide-y divide-line">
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
