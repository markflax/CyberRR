import type { Metadata } from "next";
import Link from "next/link";
import { MetricTile } from "@/components/MetricTile";
import { EmptyState, PageHeader, Panel } from "@/components/ui";
import { allModulesEnabled } from "@/lib/modules";
import { getContext } from "@/server/auth/session";
import { getHomeSummary } from "@/server/domains/home/service";
import { exceptionMetricDomain } from "@/server/domains/exception/metrics";
import { riskMetricDomain } from "@/server/domains/risk/metrics";
import { fmtDateTime } from "@/lib/format";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "Home" };

export default async function HomePage() {
  if (allModulesEnabled()) redirect("/");
  const ctx = await getContext();
  const summary = await getHomeSummary(ctx);

  return (
    <>
      <PageHeader
        title="Risk and exception position"
        description={`A concise view of open risks and exceptions. Figures use the same definitions as the registers. Read ${fmtDateTime(summary.generatedAt)}.`}
        actions={
          <>
            <Link className="btn" href="/risks">
              Risk register
            </Link>
            <Link className="btn" href="/exceptions/register">
              Exception register
            </Link>
          </>
        }
      />

      <div className="grid gap-3 lg:grid-cols-2">
        <Panel title="Risks">
          {summary.risks ? (
            <div className="grid gap-2 p-3 sm:grid-cols-2">
              {summary.risks.map((m) => (
                <MetricTile key={m.key} metric={m} noun={riskMetricDomain.noun} updated={fmtDateTime(summary.generatedAt)} version={riskMetricDomain.version} compact />
              ))}
            </div>
          ) : (
            <EmptyState title="Risk figures are not available for your account." />
          )}
        </Panel>
        <Panel title="Exceptions">
          {summary.exceptions ? (
            <div className="grid gap-2 p-3 sm:grid-cols-2">
              {summary.exceptions.map((m) => (
                <MetricTile key={m.key} metric={m} noun={exceptionMetricDomain.noun} updated={fmtDateTime(summary.generatedAt)} version={exceptionMetricDomain.version} compact />
              ))}
            </div>
          ) : (
            <EmptyState title="Exception figures are not available for your account." />
          )}
        </Panel>
      </div>

      <p className="mt-3 text-sm text-muted">
        Use <Link className="link" href="/workspace">My Work</Link> for approvals and deadlines assigned to you.
      </p>
    </>
  );
}