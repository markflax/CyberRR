import type { Metadata } from "next";
import Link from "next/link";
import { Alert, PageHeader, Panel } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { compareReportSnapshots } from "@/server/domains/reporting/service";

export const metadata: Metadata = { title: "Compare reporting snapshots" };

export default async function CompareReportingSnapshotsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await getContext();
  const sp = await searchParams;
  const from = typeof sp.from === "string" ? sp.from : "";
  const to = typeof sp.to === "string" ? sp.to : "";
  if (!from || !to) {
    return <Alert tone="error">Choose two reporting snapshots to compare.</Alert>;
  }
  let data;
  try {
    data = await compareReportSnapshots(ctx, { from, to });
  } catch (error) {
    if (error instanceof AppError) return <Alert tone="error">{error.message}</Alert>;
    throw error;
  }

  return (
    <>
      <PageHeader
        title="Compare reporting snapshots"
        description={`${data.from.label} (${fmtDateTime(data.from.capturedAt)}) compared with ${data.to.label} (${fmtDateTime(data.to.capturedAt)}).`}
      />
      <p className="mb-3">
        <Link href="/reporting/snapshots" className="link">
          Back to reporting snapshots
        </Link>
      </p>
      {data.metricsNote && <Alert tone="warning">{data.metricsNote}</Alert>}
      {data.sections.map((section) => (
        <Panel key={section.domainKey} title={`${section.domainKey} domain`} className="mb-3">
          <table className="table">
            <thead>
              <tr>
                <th>Metric</th>
                <th>Earlier</th>
                <th>Later</th>
                <th>Change</th>
              </tr>
            </thead>
            <tbody>
              {section.metrics.map((m) => (
                <tr key={m.key}>
                  <td>{m.label}</td>
                  <td>{m.from ?? "—"}</td>
                  <td>{m.to ?? "—"}</td>
                  <td>{m.delta === null ? "—" : m.delta > 0 ? `+${m.delta}` : m.delta}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      ))}
    </>
  );
}