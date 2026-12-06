import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CollapsibleGlobalFilters } from "@/components/dashboard/CollapsibleGlobalFilters";
import { MetricTile } from "@/components/MetricTile";
import { Alert, PageHeader, Panel } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { flatParams, type SearchParams } from "@/lib/register";
import { getContext } from "@/server/auth/session";
import {
  EXECUTIVE_ATTENTION,
  EXECUTIVE_HEADLINE_DOMAIN,
  getExecutiveReporting,
} from "@/server/domains/reporting/executive";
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
  const attentionLabels = new Map(EXECUTIVE_ATTENTION.map((a) => [a.key, a.label]));

  return (
    <>
      <PageHeader
        title="Executive Overview"
        description={`Cross-domain headline figures as of ${updated}. Open a reporting tab for depth on risk, exceptions, remediation, controls and vendors.`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link className="btn" href="/dashboard">
              Risk posture
            </Link>
            <Link className="btn" href="/reporting/remediation">
              Remediation
            </Link>
            <Link className="btn" href="/reporting/vendors">
              Third-party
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

      <section aria-label="Headline metrics" className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
        {report.headlines.map((m) => {
          const domainKey = EXECUTIVE_HEADLINE_DOMAIN[m.key as keyof typeof EXECUTIVE_HEADLINE_DOMAIN];
          const domain = METRIC_DOMAINS[domainKey];
          return <MetricTile key={m.key} metric={m} noun={domain.noun} updated={updated} version={domain.version} compact />;
        })}
      </section>

      <Panel title="Needs attention">
        {report.attention.length === 0 ? (
          <p className="px-3 py-4 text-sm text-muted">No cross-domain attention items right now.</p>
        ) : (
          <ul className="divide-y divide-line">
            {report.attention.map((m) => (
              <li key={m.key} className="flex items-center justify-between px-3 py-2">
                <Link className="link" href={m.href}>
                  {attentionLabels.get(m.key as (typeof EXECUTIVE_ATTENTION)[number]["key"]) ?? m.label}
                </Link>
                <span className="font-semibold tabular-nums">{m.value}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <details className="panel mt-3 p-3 text-sm">
        <summary className="cursor-pointer font-semibold">About these figures</summary>
        <p className="mt-2 text-muted">
          Every count links to the register view that produced it. Period-over-period comparison uses Reporting Snapshots. Filters apply per domain; tiles show when a dimension does not apply.
        </p>
        {report.unavailable.length > 0 && (
          <div className="mt-3">
            <p className="font-medium text-fg">Not yet available on this overview</p>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-muted">
              {report.unavailable.map((u) => (
                <li key={u.key}>
                  {u.label}: {u.reason}
                </li>
              ))}
            </ul>
          </div>
        )}
      </details>
    </>
  );
}