import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CollapsibleGlobalFilters } from "@/components/dashboard/CollapsibleGlobalFilters";
import { MetricTile } from "@/components/MetricTile";
import { Alert, PageHeader, Panel } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { flatParams, type SearchParams } from "@/lib/register";
import { getContext } from "@/server/auth/session";
import { getExecutiveReporting, EXECUTIVE_HEADLINE_KEYS } from "@/server/domains/reporting/executive";
import { getRiskFormOptions } from "@/server/domains/risk/service";
import { riskMetricDomain } from "@/server/domains/risk/metrics";
import { AppError } from "@/server/errors";
import { globalParams } from "@/server/platform/metrics/global-filters";
import { METRIC_DOMAINS } from "@/server/platform/metrics/registry";

export const metadata: Metadata = { title: "Executive Overview" };

export default async function ExecutiveReportingPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await getContext();
  const flat = flatParams(await searchParams);
  const requested = globalParams(flat);
  let report: Awaited<ReturnType<typeof getExecutiveReporting>>;
  let filterError: string | null = null;
  try {
    report = await getExecutiveReporting(ctx, requested);
  } catch (e) {
    if (e instanceof AppError && e.code === "FORBIDDEN") return <Alert tone="error">You are not authorized to view the executive dashboard.</Alert>;
    if (e instanceof AppError && e.code === "VALIDATION") {
      filterError = "One of the filters in the address is not valid, so no filters are applied.";
      report = await getExecutiveReporting(ctx, {});
    } else throw e;
  }
  const options = await getRiskFormOptions(ctx);
  const updated = fmtDateTime(report.generatedAt);
  const byKey = new Map<string, import("@/server/platform/metrics/domain").EvaluatedMetric & { measure: "count" }>();
  for (const m of report.riskPosture?.metrics ?? []) if (m.measure === "count") byKey.set(m.key, m);
  for (const section of report.sections) for (const m of section.metrics) if (m.measure === "count") byKey.set(m.key, m);

  return (
    <>
      <PageHeader
        title="Executive Overview"
        description={`Cross-domain figures for cyber risk posture, exceptions, remediation, controls, vendors and obligations. Calculated at ${updated}; combined metric definitions ${report.metricsVersion}. Quantified exposure is shown per approved analysis, never summed across correlated risks.`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link className="btn" href="/dashboard">
              Risk posture
            </Link>
            <Link className="btn" href="/reporting/snapshots">
              Reporting snapshots
            </Link>
          </div>
        }
      />

      <Suspense fallback={null}>
        <CollapsibleGlobalFilters
          action="/reporting"
          global={report.global}
          dimensions={riskMetricDomain.barDimensions}
          options={{ businessUnits: options.businessUnits, legalEntities: options.legalEntities, regions: options.regions, owners: options.people, riskCategories: options.categories }}
          range={null}
          notApplied={report.pageNotApplied}
          filterError={filterError}
        />
      </Suspense>

      {report.riskPosture && report.riskPosture.hiddenByAccess > 0 && (
        <div className="mb-3">
          <Alert tone="warning">
            {report.riskPosture.hiddenByAccess} open risk{report.riskPosture.hiddenByAccess === 1 ? " is" : "s are"} hidden by your access level and are not included in these figures.
          </Alert>
        </div>
      )}

      {report.periodChanges && (
        <Panel title={report.periodChanges.label} className="mb-3">
          <p className="mb-2 text-sm text-muted">
            Comparing {report.periodChanges.fromLabel} to {report.periodChanges.toLabel} (matching metric definitions).
          </p>
          <ul className="space-y-1 text-sm">
            {report.periodChanges.changes.map((c) => (
              <li key={c.key}>
                <span className="font-medium">{c.label}:</span> {c.from ?? "—"} → {c.to ?? "—"}
                {c.delta !== null && c.delta !== 0 && (
                  <span className={c.delta > 0 ? "text-critical" : "text-low"}> ({c.delta > 0 ? "+" : ""}{c.delta})</span>
                )}
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <section aria-label="Headline metrics" className="mb-3">
        <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Headline metrics</h2>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-6">
          {EXECUTIVE_HEADLINE_KEYS.map((key) => {
            const m = byKey.get(key);
            if (!m || m.measure !== "count") return null;
            return <MetricTile key={key} metric={m} noun="risks" updated={updated} version={METRIC_DOMAINS.risk.version} compact />;
          })}
        </div>
      </section>

      {report.sections.map((section) => (
        <section key={section.domainKey} aria-label={section.title} className="mb-3">
          <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{section.title}</h2>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-6">
            {section.metrics.map((m) => (
              <MetricTile key={m.key} metric={m} noun={METRIC_DOMAINS[section.domainKey].noun} updated={updated} version={METRIC_DOMAINS[section.domainKey].version} compact />
            ))}
          </div>
        </section>
      ))}

      {report.unavailable.length > 0 && (
        <Panel title="Unavailable on this overview" className="mb-3">
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
            {report.unavailable.map((u) => (
              <li key={u.key}>
                <span className="font-medium text-fg">{u.label}</span>: {u.reason}
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <details className="panel p-3 text-sm">
        <summary className="cursor-pointer font-semibold">About these figures</summary>
        <p className="mt-2 text-muted">
          Every count links to the register view that produced it. Filters apply per domain: a dimension a domain does not map is not applied, with the reason shown on each tile.
        </p>
      </details>
    </>
  );
}