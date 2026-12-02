import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { Alert, AppetiteBadge, PageHeader, Panel, RatingBadge, StatusBadge } from "@/components/ui";
import { fmtDateTime, label, type RatingKey } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { getSnapshot } from "@/server/domains/snapshot/service";

export const metadata: Metadata = { title: "Position snapshot" };

export default async function SnapshotPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getContext();
  let data;
  try {
    data = await getSnapshot(ctx, id);
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") notFound();
    if (error instanceof AppError && error.code === "FORBIDDEN") {
      return <Alert tone="error">You are not authorized to view position snapshots.</Alert>;
    }
    throw error;
  }
  const { snapshot, metricLabels, risks, risksShown, currentMetricsVersion } = data;
  const keys = [...Object.keys(metricLabels), ...Object.keys(snapshot.metrics).filter((k) => !(k in metricLabels))];

  return (
    <>
      <Breadcrumbs items={[{ label: "Position Snapshots", href: "/snapshots" }, { label: snapshot.label }]} />
      <PageHeader
        title={snapshot.label}
        description={`Captured ${fmtDateTime(snapshot.capturedAt)} by ${snapshot.capturedBy.name}. ${snapshot.riskCount} risks. Recorded as it was; never recalculated.`}
        actions={
          <Link href={`/snapshots/compare?from=${snapshot.id}&to=current`} className="btn">
            Compare with current register
          </Link>
        }
      />
      {snapshot.metricsVersion !== currentMetricsVersion && (
        <div className="mb-3">
          <Alert tone="warning">
            This snapshot was computed with metric definitions that have since changed. Its values are shown as recorded and are not subtracted from values computed with the current definitions.
          </Alert>
        </div>
      )}

      <Panel title="Dashboard figures at capture" className="mb-3">
        <dl className="grid grid-cols-2 gap-px bg-line md:grid-cols-4">
          {keys.map((k) => (
            <div key={k} className="bg-surface px-3 py-2" data-metric={k}>
              <dd className="text-xl font-semibold tabular-nums" data-metric-value>
                {k in snapshot.metrics ? snapshot.metrics[k] : "Not captured"}
              </dd>
              <dt className="text-xs text-muted">{metricLabels[k] ?? k}</dt>
            </div>
          ))}
        </dl>
      </Panel>

      <div className="panel">
        <div className="border-b border-line px-3 py-1.5 text-muted">
          {risksShown < snapshot.riskCount ? `First ${risksShown} of ${snapshot.riskCount} risks, by risk number` : `${snapshot.riskCount} risks`}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                {["Risk", "Title", "Category", "Lifecycle", "Residual", "Appetite", "Treatment"].map((h) => (
                  <th key={h} scope="col" className="th">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {risks.map((r) => (
                <tr key={r.id} className="align-top hover:bg-surface-2">
                  <td className="td whitespace-nowrap font-mono text-xs">{r.riskNumber}</td>
                  <td className="td">{r.title}</td>
                  <td className="td">{r.categoryName}</td>
                  <td className="td">
                    <StatusBadge value={r.lifecycleStatus} />
                  </td>
                  <td className="td">
                    <RatingBadge rating={r.residualRating as RatingKey | null} score={r.residualScore} />
                  </td>
                  <td className="td">
                    <AppetiteBadge status={r.appetiteStatus} />
                  </td>
                  <td className="td">{r.treatmentStrategy ? label(r.treatmentStrategy) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
