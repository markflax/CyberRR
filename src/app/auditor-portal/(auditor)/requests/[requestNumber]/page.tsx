import { PageHeader, Panel } from "@/components/ui";
import { fmtDate, label } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { viewRequestWithEvidence } from "@/server/domains/audit-engagement/portal/service";
import { AppError } from "@/server/errors";
import { notFound } from "next/navigation";

type Props = { params: Promise<{ requestNumber: string }> };

export default async function AuditorRequestDetailPage({ params }: Props) {
  const { requestNumber } = await params;
  const ctx = await getContext();
  let data: Awaited<ReturnType<typeof viewRequestWithEvidence>>;
  try {
    data = await viewRequestWithEvidence(ctx, requestNumber);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }

  return (
    <>
      <PageHeader title={data.request.title} description={data.request.requestNumber} />
      <Panel title="Request">
        <p className="text-sm">{data.request.description}</p>
        <p className="text-muted mt-2 text-xs">
          Due {fmtDate(data.request.dueOn)} · {label(data.request.submissionStatus)}
        </p>
      </Panel>
      <Panel title="Evidence linked by the organization">
        {data.evidence.length === 0 ? <p className="text-muted text-sm">No evidence linked yet.</p> : null}
        <ul className="divide-y divide-line text-sm">
          {data.evidence.map((row) => (
            <li key={row.evidenceNumber} className="py-2">
              <span className="font-mono text-xs">{row.evidenceNumber}</span> {row.title}
              <span className="text-muted"> · {label(row.role)} · v{row.version}</span>
            </li>
          ))}
        </ul>
      </Panel>
    </>
  );
}