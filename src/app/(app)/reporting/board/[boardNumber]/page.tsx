import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BoardRecordDetail } from "@/components/BoardRecordDetail";
import { Alert, PageHeader, StatusBadge } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { boardContentSha256 } from "@/server/domains/board/rules";
import { getBoardRecord } from "@/server/domains/board/service";

export async function generateMetadata({ params }: { params: Promise<{ boardNumber: string }> }): Promise<Metadata> {
  const { boardNumber } = await params;
  return { title: `Board record ${boardNumber}` };
}

export default async function BoardRecordPage({ params }: { params: Promise<{ boardNumber: string }> }) {
  const { boardNumber } = await params;
  const ctx = await getContext();
  let data;
  try {
    data = await getBoardRecord(ctx, boardNumber);
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") notFound();
    if (error instanceof AppError && error.code === "FORBIDDEN") {
      return <Alert tone="error">You are not authorized to view this board record.</Alert>;
    }
    throw error;
  }

  const previewSha = data.preview ? boardContentSha256(data.preview) : null;
  const pending = data.workflow?.steps.find((s) => s.status === "PENDING") ?? null;

  return (
    <>
      <PageHeader
        title={`${data.record.boardNumber} — ${data.record.title}`}
        description={
          data.publicationMeta
            ? `Published ${fmtDateTime(data.publicationMeta.publishedAt)} by ${data.publicationMeta.publishedBy}. Content hash ${data.publicationMeta.contentSha256.slice(0, 12)}…`
            : `Status ${data.record.status}. Snapshot ${data.record.reportSnapshot.label}.`
        }
        actions={<StatusBadge value={data.record.status} />}
      />
      <BoardRecordDetail
        boardNumber={data.record.boardNumber}
        status={data.record.status}
        rowVersion={data.record.rowVersion}
        managementActions={data.record.managementActions}
        decisionsRequiringAttention={data.record.decisionsRequiringAttention}
        preview={data.preview}
        published={data.published}
        submitContentSha256={previewSha}
        canPrepare={data.canPrepare}
        canApprove={can(ctx, "reporting.board.approve")}
        pendingStep={pending}
      />
    </>
  );
}