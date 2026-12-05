import type { Metadata } from "next";
import Link from "next/link";
import { ReportSnapshotCaptureForm } from "@/components/ReportSnapshotCaptureForm";
import { Alert, Badge, EmptyState, PageHeader, Panel } from "@/components/ui";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { listReportSnapshots } from "@/server/domains/reporting/service";

export const metadata: Metadata = { title: "Reporting Snapshots" };

export default async function ReportingSnapshotsPage() {
  const ctx = await getContext();
  let data;
  try {
    data = await listReportSnapshots(ctx);
  } catch (error) {
    if (error instanceof AppError && error.code === "FORBIDDEN") {
      return <Alert tone="error">You are not authorized to view reporting snapshots.</Alert>;
    }
    throw error;
  }
  const { snapshots, currentMetricsVersion } = data;
  const canCapture = can(ctx, "reporting.snapshot.capture");

  return (
    <>
      <PageHeader
        title="Reporting Snapshots"
        description="Multi-domain positions captured for month, quarter and year comparisons. Metric definitions are stored with each snapshot; values are only subtracted when definitions match."
      />

      {canCapture && (
        <Panel title="Capture now" className="mb-3">
          <ReportSnapshotCaptureForm />
        </Panel>
      )}

      {snapshots.length >= 2 && (
        <Panel title="Compare periods" className="mb-3">
          <form action="/reporting/snapshots/compare" method="get" className="flex flex-wrap items-end gap-3 px-3 py-3" aria-label="Compare reporting snapshots">
            <div>
              <label htmlFor="compare-from" className="label">
                Earlier snapshot
              </label>
              <select id="compare-from" name="from" className="input" defaultValue={snapshots[1]!.id}>
                {snapshots.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label} ({fmtDateTime(s.capturedAt)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="compare-to" className="label">
                Later snapshot
              </label>
              <select id="compare-to" name="to" className="input" defaultValue={snapshots[0]!.id}>
                {snapshots.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label} ({fmtDateTime(s.capturedAt)})
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className="btn btn-primary">
              Compare
            </button>
          </form>
        </Panel>
      )}

      {snapshots.length === 0 ? (
        <EmptyState title="No reporting snapshots yet">
          {canCapture ? "Capture the current position across risk, exception and assessment metrics." : "A cyber risk manager or the CISO can capture reporting snapshots."}
        </EmptyState>
      ) : (
        <Panel title="Captured snapshots">
          <table className="table">
            <thead>
              <tr>
                <th>Label</th>
                <th>Captured</th>
                <th>Period</th>
                <th>Metrics version</th>
                <th>Risks</th>
                <th>Exceptions</th>
              </tr>
            </thead>
            <tbody>
              {snapshots.map((s) => (
                <tr key={s.id}>
                  <td>
                    <Link href={`/reporting/snapshots/${s.id}`} className="link">
                      {s.label}
                    </Link>
                  </td>
                  <td>{fmtDateTime(s.capturedAt)}</td>
                  <td>
                    {s.period}
                    {s.period !== "AD_HOC" ? ` · ends ${fmtDate(s.periodEnd)}` : ""}
                  </td>
                  <td>
                    {s.metricsVersion === currentMetricsVersion ? (
                      "Current"
                    ) : (
                      <Badge className="border-line bg-surface-2 text-fg" title="Comparisons do not subtract values across different definition versions.">
                        Earlier definitions
                      </Badge>
                    )}
                  </td>
                  <td>{s.riskCount}</td>
                  <td>{s.exceptionCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
    </>
  );
}