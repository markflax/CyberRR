import type { Metadata } from "next";
import Link from "next/link";
import { BoardRecordPreparePanel } from "@/components/BoardRecordPreparePanel";
import { Alert, EmptyState, PageHeader, Panel, StatusBadge } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { listBoardRecords, listSnapshotsForBoardPrepare } from "@/server/domains/board/service";

export const metadata: Metadata = { title: "Board Dashboard" };

const STATUS_LABEL: Record<string, string> = {
  DRAFT: "Draft",
  IN_REVIEW: "In review",
  PUBLISHED: "Published",
};

export default async function BoardDashboardPage() {
  const ctx = await getContext();
  let data;
  try {
    data = await listBoardRecords(ctx);
  } catch (error) {
    if (error instanceof AppError && error.code === "FORBIDDEN") {
      return <Alert tone="error">You are not authorized to view board reporting records.</Alert>;
    }
    throw error;
  }

  const canPrepare = can(ctx, "reporting.board.prepare");
  const snapshotChoices = canPrepare ? (await listSnapshotsForBoardPrepare(ctx)).snapshots : [];

  return (
    <>
      <PageHeader
        title="Board Dashboard"
        description="Simplified board topics drawn from approved reporting snapshots only. Live operational dashboards are not shown here."
      />

      {canPrepare && (
        <Panel title="Prepare a board record" className="mb-3">
          <BoardRecordPreparePanel snapshots={snapshotChoices.map((s) => ({ id: s.id, label: s.label, capturedAt: s.capturedAt.toISOString() }))} />
        </Panel>
      )}

      {data.records.length === 0 ? (
        <EmptyState title="No board records yet">
          {canPrepare
            ? "Capture a reporting snapshot, then prepare and approve a board record from it."
            : "Published board records will appear here after they are approved."}
        </EmptyState>
      ) : (
        <Panel title="Board records">
          <table className="table">
            <thead>
              <tr>
                <th>Record</th>
                <th>Snapshot</th>
                <th>Status</th>
                <th>Published</th>
              </tr>
            </thead>
            <tbody>
              {data.records.map((r) => (
                <tr key={r.boardNumber}>
                  <td>
                    <Link className="link font-medium" href={`/reporting/board/${r.boardNumber}`}>
                      {r.boardNumber}
                    </Link>
                    <div className="text-sm text-muted">{r.title}</div>
                  </td>
                  <td className="text-sm">
                    {r.reportSnapshot.label}
                    <div className="text-muted">{fmtDateTime(r.reportSnapshot.capturedAt)}</div>
                  </td>
                  <td>
                    <StatusBadge value={STATUS_LABEL[r.status] ?? r.status} />
                  </td>
                  <td className="text-sm text-muted">
                    {r.publications[0] ? fmtDateTime(r.publications[0].publishedAt) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
    </>
  );
}