import type { Metadata } from "next";
import Link from "next/link";
import { GlobalFilterBar } from "@/components/GlobalFilterBar";
import { MetricTile } from "@/components/MetricTile";
import { Alert, PageHeader } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { flatParams, type SearchParams } from "@/lib/register";
import { getContext } from "@/server/auth/session";
import { getExceptionFormOptions } from "@/server/domains/exception/service";
import {
  AUDIT_ENGAGEMENT_METRIC_GROUPS,
  auditEngagementMetricDomain,
  getAuditEngagementOverview,
} from "@/server/domains/audit-engagement/metrics";
import { AppError } from "@/server/errors";
import { globalParams, notAppliedAnywhere } from "@/server/platform/metrics/global-filters";

export const metadata: Metadata = { title: "Audit readiness dashboard" };

export default async function AuditReadinessReportingPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await getContext();
  const requested = globalParams(flatParams(await searchParams));
  let overview: Awaited<ReturnType<typeof getAuditEngagementOverview>>;
  let filterError: string | null = null;
  try {
    overview = await getAuditEngagementOverview(ctx, requested);
  } catch (e) {
    if (e instanceof AppError && e.code === "FORBIDDEN") {
      return <Alert tone="error">You are not authorized to view audit engagements.</Alert>;
    }
    if (e instanceof AppError && e.code === "VALIDATION") {
      filterError = "One of the filters in the address is not valid, so no filters are applied.";
      overview = await getAuditEngagementOverview(ctx, {});
    } else throw e;
  }
  const options = await getExceptionFormOptions(ctx);
  const updated = fmtDateTime(overview.generatedAt);
  const byKey = new Map(overview.metrics.map((m) => [m.key, m]));

  return (
    <>
      <PageHeader
        title="Audit readiness dashboard"
        description={`Provided-by-client requests and audit-sourced findings. Calculated at ${updated}; metric definitions ${overview.version}.`}
        actions={
          <Link className="btn" href="/audits">
            Open the register
          </Link>
        }
      />
      <GlobalFilterBar
        action="/reporting/audits"
        global={overview.global}
        dimensions={auditEngagementMetricDomain.barDimensions}
        options={{ businessUnits: options.businessUnits, legalEntities: options.legalEntities, regions: options.regions, owners: options.people }}
        range={overview.range}
        notApplied={notAppliedAnywhere(overview.metrics.map((m) => m.notApplied))}
      />
      {filterError && (
        <div className="mb-3">
          <Alert tone="error">{filterError}</Alert>
        </div>
      )}
      {AUDIT_ENGAGEMENT_METRIC_GROUPS.map((g) => (
        <section key={g.title} aria-label={g.title} className="mb-3">
          <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{g.title}</h2>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {g.keys.map((k) => {
              const m = byKey.get(k);
              if (!m) return null;
              return (
                <MetricTile key={k} metric={m} noun={auditEngagementMetricDomain.noun} updated={updated} version={overview.version} />
              );
            })}
          </div>
        </section>
      ))}
    </>
  );
}