import Link from "next/link";
import { Alert, PageHeader, Panel } from "@/components/ui";
import { fmtDateTime, label } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { getAuditorHome } from "@/server/domains/audit-engagement/portal/service";
import { AppError } from "@/server/errors";

export default async function AuditorPortalHomePage() {
  const ctx = await getContext();
  let home: Awaited<ReturnType<typeof getAuditorHome>>;
  try {
    home = await getAuditorHome(ctx);
  } catch (e) {
    if (e instanceof AppError) {
      return (
        <>
          <PageHeader title="Auditor portal" />
          <Alert tone="warning">{e.message}</Alert>
        </>
      );
    }
    throw e;
  }

  return (
    <>
      <PageHeader title="Auditor home" description={home.engagement.name} />
      <Panel title="Engagement">
        <p className="font-mono text-sm">{home.engagement.engagementNumber}</p>
        <p className="text-muted text-sm">{home.engagement.auditorFirm}</p>
        <p className="mt-2 text-sm">
          Access valid until {fmtDateTime(home.grant.validUntil)} · {label(home.grant.status)}
        </p>
        <dl className="mt-4 grid gap-2 sm:grid-cols-2">
          <div>
            <dt className="text-muted text-xs">Open requests</dt>
            <dd className="tabular-nums text-lg">{home.counts.openRequests}</dd>
          </div>
          <div>
            <dt className="text-muted text-xs">Overdue requests</dt>
            <dd className="tabular-nums text-lg">{home.counts.overdueRequests}</dd>
          </div>
        </dl>
        <Link className="btn btn-primary mt-4 inline-block" href="/auditor-portal/requests">
          View requests
        </Link>
      </Panel>
    </>
  );
}