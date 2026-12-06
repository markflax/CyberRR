import Link from "next/link";
import { PageHeader, Panel } from "@/components/ui";
import { fmtDate, label } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { listEngagementRequestsForAuditor } from "@/server/domains/audit-engagement/portal/service";
import { AppError } from "@/server/errors";

export default async function AuditorRequestsPage() {
  const ctx = await getContext();
  let rows: Awaited<ReturnType<typeof listEngagementRequestsForAuditor>>;
  try {
    rows = await listEngagementRequestsForAuditor(ctx);
  } catch (e) {
    if (e instanceof AppError) {
      return (
        <>
          <PageHeader title="Requests" />
          <p className="text-danger">{e.message}</p>
        </>
      );
    }
    throw e;
  }

  return (
    <>
      <PageHeader title="Engagement requests" description="Provided-by-client items shared with you for this engagement." />
      <Panel>
        <ul className="divide-y divide-line">
          {rows.map((r) => (
            <li key={r.id} className="py-3">
              <Link className="link font-mono text-xs" href={`/auditor-portal/requests/${r.requestNumber}`}>
                {r.requestNumber}
              </Link>
              <p className="font-medium">{r.title}</p>
              <p className="text-muted text-xs">
                Due {fmtDate(r.dueOn)} · {label(r.submissionStatus)} · {r._count.evidenceLinks} linked
              </p>
            </li>
          ))}
        </ul>
      </Panel>
    </>
  );
}