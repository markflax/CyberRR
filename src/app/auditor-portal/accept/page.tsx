import type { Metadata } from "next";
import Link from "next/link";
import { AuditorPortalAcceptForm } from "@/components/AuditorPortalForms";
import { Alert, PageHeader, Panel } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { auditorAccessEnabled } from "@/server/domains/audit-engagement/config";
import { peekGrantForAccept } from "@/server/domains/audit-engagement/portal/service";

export const metadata: Metadata = { title: "Accept auditor access" };

export default async function AuditorPortalAcceptPage({
  searchParams,
}: {
  searchParams: Promise<{ grant?: string; token?: string }>;
}) {
  const { grant: grantId, token } = await searchParams;
  if (!auditorAccessEnabled()) {
    return (
      <>
        <PageHeader title="Auditor portal" description="External auditor access is not enabled in this environment." />
        <Alert tone="warning">An operator must set AUDITOR_ACCESS_ENABLED to true after security review (M8).</Alert>
      </>
    );
  }
  if (!grantId || !token) {
    return (
      <>
        <PageHeader title="Access link incomplete" description="Use the full link from your organization." />
        <Alert tone="warning">This page needs both grant and token parameters.</Alert>
        <p className="mt-4">
          <Link className="link" href="/login">
            Sign in
          </Link>
        </p>
      </>
    );
  }

  const grantResult = await peekGrantForAccept(grantId, token).then(
    (grant) => ({ ok: true as const, grant }),
    () => ({ ok: false as const }),
  );

  if (!grantResult.ok) {
    return (
      <>
        <PageHeader title="Access grant not found" description="The link may be invalid, expired or revoked." />
        <Alert tone="error">Contact the organization that sent the grant for a new link.</Alert>
      </>
    );
  }

  const grant = grantResult.grant;
  if (grant.acceptedAt) {
    return (
      <>
        <PageHeader title="Access already accepted" description="Sign in to view the engagement." />
        <Panel title="Next step">
          <p>
            Sign in with <strong>{grant.inviteeEmail}</strong> to open the auditor portal.
          </p>
          <Link className="btn btn-primary mt-3 inline-block" href={`/login?callbackUrl=${encodeURIComponent("/auditor-portal")}`}>
            Sign in
          </Link>
        </Panel>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="External auditor access"
        description={`${grant.organization.name} invited you to review engagement ${grant.engagement.name}.`}
      />
      <Alert tone="info">You can only view evidence and records linked to this engagement while your grant is active.</Alert>
      <Panel title="Engagement">
        <dl className="grid gap-2 sm:grid-cols-2">
          <div>
            <dt className="text-muted text-xs">Engagement</dt>
            <dd>{grant.engagement.engagementNumber}</dd>
          </div>
          <div>
            <dt className="text-muted text-xs">Access ends</dt>
            <dd>{fmtDateTime(grant.validUntil)}</dd>
          </div>
        </dl>
      </Panel>
      <AuditorPortalAcceptForm grantId={grantId} token={token} defaultName="" email={grant.inviteeEmail} />
    </>
  );
}