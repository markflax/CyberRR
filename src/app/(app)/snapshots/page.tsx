import type { Metadata } from "next";
import Link from "next/link";
import { SnapshotCaptureForm } from "@/components/SnapshotCaptureForm";
import { Alert, Badge, EmptyState, PageHeader, Panel } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { CURRENT, listSnapshots } from "@/server/domains/snapshot/service";

export const metadata: Metadata = { title: "Position Snapshots" };

export default async function SnapshotsPage() {
  const ctx = await getContext();
  let data;
  try {
    data = await listSnapshots(ctx);
  } catch (error) {
    if (error instanceof AppError && error.code === "FORBIDDEN") {
      return <Alert tone="error">You are not authorized to view position snapshots.</Alert>;
    }
    throw error;
  }
  const { snapshots, currentMetricsVersion } = data;
  const canCapture = can(ctx, "snapshot.capture");

  return (
    <>
      <PageHeader
        title="Position Snapshots"
        description="Recorded positions of the register and the dashboard figures at a point in time. A snapshot is never recalculated, edited or deleted, so a later comparison shows what the register said then, not what it would say now."
      />

      {canCapture && (
        <Panel title="Capture the current position" className="mb-3">
          <SnapshotCaptureForm />
        </Panel>
      )}

      {snapshots.length >= 1 && (
        <Panel title="Compare two positions" className="mb-3">
          <form action="/snapshots/compare" method="get" className="flex flex-wrap items-end gap-3 px-3 py-3" aria-label="Compare two positions">
            <div>
              <label htmlFor="compare-from" className="label">
                Earlier position
              </label>
              <select id="compare-from" name="from" className="input" defaultValue={snapshots.length > 1 ? snapshots[1]!.id : snapshots[0]!.id}>
                {snapshots.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label} ({fmtDateTime(s.capturedAt)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="compare-to" className="label">
                Later position
              </label>
              <select id="compare-to" name="to" className="input" defaultValue={snapshots.length > 1 ? snapshots[0]!.id : CURRENT}>
                <option value={CURRENT}>Current register (not recorded)</option>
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
        <EmptyState title="No snapshots captured yet">
          {canCapture
            ? "Capture the current position to start a record that later positions can be compared with."
            : "A cyber risk manager or the CISO can capture the current position."}
        </EmptyState>
      ) : (
        <div className="panel">
          <div className="border-b border-line px-3 py-1.5 text-muted">{snapshots.length} snapshots, newest first</div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  {["Label", "Captured", "Captured by", "Risks", "Metric definitions"].map((h) => (
                    <th key={h} scope="col" className="th">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {snapshots.map((s) => (
                  <tr key={s.id} className="align-top hover:bg-surface-2" data-snapshot={s.label}>
                    <td className="td">
                      <Link className="text-accent" href={`/snapshots/${s.id}`}>
                        {s.label}
                      </Link>
                    </td>
                    <td className="td whitespace-nowrap">{fmtDateTime(s.capturedAt)}</td>
                    <td className="td">{s.capturedBy.name}</td>
                    <td className="td tabular-nums">{s.riskCount}</td>
                    <td className="td">
                      {s.metricsVersion === currentMetricsVersion ? (
                        "Current"
                      ) : (
                        <Badge className="border-line bg-surface-2 text-fg" title="Metric values from this snapshot are not subtracted from values computed with the current definitions.">
                          Superseded definitions
                        </Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
