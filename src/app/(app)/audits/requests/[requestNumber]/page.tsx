import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { FulfillAuditRequestForm } from "@/components/AuditEngagementForms";
import { Alert, PageHeader, Panel, StatusBadge } from "@/components/ui";
import { fmtDate, label } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { getAuditRequest } from "@/server/domains/audit-engagement/service";
import { AppError } from "@/server/errors";
type Props = { params: Promise<{ requestNumber: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { requestNumber } = await params;
  return { title: requestNumber };
}

export default async function AuditRequestDetailPage({ params }: Props) {
  const { requestNumber } = await params;
  const ctx = await getContext();
  if (!can(ctx, "audit.engagement.view")) {
    return <Alert tone="error">Your role does not include viewing audit requests.</Alert>;
  }
  let request: Awaited<ReturnType<typeof getAuditRequest>>;
  try {
    request = await getAuditRequest(ctx, requestNumber);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const evidenceLinks = await getDb().evidenceLink.findMany({
    where: { organizationId: ctx.organizationId, auditRequestId: request.id },
    orderBy: { createdAt: "desc" },
    include: { evidence: { select: { evidenceNumber: true, title: true } } },
  });
  const canManage = can(ctx, "audit.engagement.manage");

  return (
    <>
      <Breadcrumbs
        items={[
          { label: "Audit engagements", href: "/audits" },
          { label: request.engagement.engagementNumber, href: `/audits/${request.engagement.engagementNumber}` },
          { label: requestNumber },
        ]}
      />
      <PageHeader title={request.title} description={request.engagement.name} />
      <Panel title="Request status">
        <dl className="grid gap-2 sm:grid-cols-2">
          <div>
            <dt className="text-muted text-xs">Submission</dt>
            <dd>
              <StatusBadge value={request.submissionStatus} />
            </dd>
          </div>
          <div>
            <dt className="text-muted text-xs">Review</dt>
            <dd>{label(request.reviewStatus)}</dd>
          </div>
          <div>
            <dt className="text-muted text-xs">Due date</dt>
            <dd>{fmtDate(request.dueOn)}</dd>
          </div>
          <div>
            <dt className="text-muted text-xs">Owner</dt>
            <dd>{request.owner.name}</dd>
          </div>
        </dl>
        <p className="mt-3 text-sm">{request.description}</p>
      </Panel>
      <Panel title="Linked evidence">
        {evidenceLinks.length === 0 ? <p className="text-muted text-sm">No evidence linked yet.</p> : null}
        <ul className="divide-y divide-line text-sm">
          {evidenceLinks.map((link) => (
            <li key={link.id} className="py-2">
              <Link className="link font-mono text-xs" href={`/evidence/${link.evidence.evidenceNumber}`}>
                {link.evidence.evidenceNumber}
              </Link>{" "}
              {link.evidence.title} <span className="text-muted">({label(link.role)})</span>
            </li>
          ))}
        </ul>
        {canManage && <FulfillAuditRequestForm requestNumber={requestNumber} />}
      </Panel>
    </>
  );
}