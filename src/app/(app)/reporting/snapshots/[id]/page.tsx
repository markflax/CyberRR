import type { Metadata } from "next";
import Link from "next/link";
import { Alert, Badge, PageHeader, Panel } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { getReportSnapshot } from "@/server/domains/reporting/service";

export const metadata: Metadata = { title: "Reporting snapshot" };

export default async function ReportingSnapshotDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getContext();
  let data;
  try {
    data = await getReportSnapshot(ctx, id);
  } catch (error) {
    if (error instanceof AppError) return <Alert tone="error">{error.message}</Alert>;
    throw error;
  }
  const { snapshot, risks, exceptions, risksHidden, exceptionsHidden, currentMetricsVersion } = data;
  const sections = snapshot.sections;
  const capturedBy = snapshot.capturedBy?.name ?? "Scheduled capture";

  return (
    <>
      <PageHeader
        title={snapshot.label}
        description={`Captured ${fmtDateTime(snapshot.capturedAt)} by ${capturedBy}. Recorded as it was; never recalculated.`}
      />
      <p className="mb-3">
        <Link href="/reporting/snapshots" className="link">
          Back to reporting snapshots
        </Link>
      </p>
      {snapshot.metricsVersion !== currentMetricsVersion && (
        <Alert tone="warning">This snapshot was computed with earlier metric definitions ({snapshot.metricsVersion}). Comparisons subtract values only when definitions match.</Alert>
      )}
      {(risksHidden > 0 || exceptionsHidden > 0) && (
        <Alert tone="info">
          {risksHidden + exceptionsHidden} row{risksHidden + exceptionsHidden === 1 ? "" : "s"} hidden by your clearance. Figures above include every row in the snapshot; only rows you may see are listed below.
        </Alert>
      )}
      {sections.map((section) => {
        const metrics = section.metrics as Record<string, number>;
        const defs = section.definitions as { metrics: { key: string; label: string }[] };
        const keys = defs.metrics?.map((m) => m.key) ?? Object.keys(metrics);
        return (
          <Panel key={section.id} title={`${section.domainKey} metrics`} className="mb-3">
            <dl className="grid gap-2 px-3 py-3 sm:grid-cols-2">
              {keys.map((k) => {
                const label = defs.metrics?.find((m) => m.key === k)?.label ?? k;
                return (
                  <div key={k}>
                    <dt className="text-sm text-muted">{label}</dt>
                    <dd className="font-medium">{k in metrics ? metrics[k] : "Not captured"}</dd>
                  </div>
                );
              })}
            </dl>
          </Panel>
        );
      })}
      <Panel title={`Risks (${risks.length}${risksHidden ? ` shown; ${risksHidden} hidden` : ""})`} className="mb-3">
        <ul className="px-3 py-2 text-sm">
          {risks.map((r) => (
            <li key={r.riskNumber}>
              {r.riskNumber} · {r.title} · {r.classification}
            </li>
          ))}
        </ul>
      </Panel>
      <Panel title={`Exceptions (${exceptions.length}${exceptionsHidden ? ` shown; ${exceptionsHidden} hidden` : ""})`}>
        <ul className="px-3 py-2 text-sm">
          {exceptions.map((e) => (
            <li key={e.exceptionNumber}>
              {e.exceptionNumber} · {e.title} · {e.effectiveStatusAtCapture}
              {e.authorizedAtCapture ? <Badge className="ml-1 border-line bg-surface-2 text-fg">Authorized</Badge> : null}
            </li>
          ))}
        </ul>
      </Panel>
    </>
  );
}