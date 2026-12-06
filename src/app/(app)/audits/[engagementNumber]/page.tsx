import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { AuditRequestCreateForm, AuditorGrantCreateForm } from "@/components/AuditEngagementForms";
import { Alert, PageHeader, Panel, StatusBadge } from "@/components/ui";
import { fmtDate, fmtDateTime, label } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { auditorAccessEnabled } from "@/server/domains/audit-engagement/config";
import {
  getAuditEngagement,
  listAuditorAccessGrants,
  listEngagementRequests,
} from "@/server/domains/audit-engagement/service";
import { getExceptionFormOptions } from "@/server/domains/exception/service";
import { AppError } from "@/server/errors";
type Props = { params: Promise<{ engagementNumber: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { engagementNumber } = await params;
  return { title: engagementNumber };
}

export default async function AuditEngagementDetailPage({ params }: Props) {
  const { engagementNumber } = await params;
  const ctx = await getContext();
  if (!can(ctx, "audit.engagement.view")) {
    return <Alert tone="error">Your role does not include viewing audit engagements.</Alert>;
  }
  let engagement: Awaited<ReturnType<typeof getAuditEngagement>>;
  try {
    engagement = await getAuditEngagement(ctx, engagementNumber);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const [requests, grants, options] = await Promise.all([
    listEngagementRequests(ctx, engagementNumber),
    can(ctx, "audit.engagement.grant") ? listAuditorAccessGrants(ctx, engagementNumber) : Promise.resolve([]),
    getExceptionFormOptions(ctx),
  ]);
  const canManage = can(ctx, "audit.engagement.manage");
  const canGrant = can(ctx, "audit.engagement.grant") && auditorAccessEnabled();

  return (
    <>
      <Breadcrumbs items={[{ label: "Audit engagements", href: "/audits" }, { label: engagementNumber }]} />
      <PageHeader title={engagement.name} description={`${engagement.auditorFirm} · ${label(engagement.auditType)}`} />
      <Panel title="Summary">
        <dl className="grid gap-2 sm:grid-cols-2">
          <div>
            <dt className="text-muted text-xs">Status</dt>
            <dd>
              <StatusBadge value={engagement.status} />
            </dd>
          </div>
          <div>
            <dt className="text-muted text-xs">Internal owner</dt>
            <dd>{options.people.find((p) => p.id === engagement.ownerId)?.name ?? "Unknown"}</dd>
          </div>
          <div>
            <dt className="text-muted text-xs">Period</dt>
            <dd>
              {fmtDate(engagement.periodStart)} – {fmtDate(engagement.periodEnd)}
            </dd>
          </div>
          <div>
            <dt className="text-muted text-xs">Scope</dt>
            <dd className="text-sm">{engagement.scopeDescription}</dd>
          </div>
        </dl>
      </Panel>
      <Panel title="Provided-by-client requests">
        {requests.length === 0 ? <p className="text-muted text-sm">No requests yet.</p> : null}
        <ul className="divide-y divide-line">
          {requests.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div>
                <Link className="link font-mono text-xs" href={`/audits/requests/${r.requestNumber}`}>
                  {r.requestNumber}
                </Link>
                <p className="font-medium">{r.title}</p>
                <p className="text-muted text-xs">
                  Due {fmtDate(r.dueOn)} · {label(r.submissionStatus)} · {r._count.evidenceLinks} linked
                </p>
              </div>
            </li>
          ))}
        </ul>
        {canManage && (
          <AuditRequestCreateForm engagementNumber={engagementNumber} ownerId={ctx.userId} people={options.people} />
        )}
      </Panel>
      {can(ctx, "audit.engagement.grant") && (
        <Panel title="External auditor access">
          {!auditorAccessEnabled() && (
            <Alert tone="warning">External auditor access is disabled. Set AUDITOR_ACCESS_ENABLED to true after security review (M8).</Alert>
          )}
          {grants.length > 0 && (
            <ul className="mb-3 divide-y divide-line text-sm">
              {grants.map((g) => (
                <li key={g.id} className="py-2">
                  <strong>{g.inviteeEmail}</strong> · {label(g.status)} · until {fmtDateTime(g.validUntil)}
                </li>
              ))}
            </ul>
          )}
          {canGrant && (
            <>
              <AuditorGrantCreateForm engagementNumber={engagementNumber} />
              <p className="text-muted mt-2 text-xs">Copy the accept link after issuance; invitation email is behind M10.</p>
            </>
          )}
        </Panel>
      )}
    </>
  );
}