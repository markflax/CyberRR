import type { Metadata } from "next";
import Link from "next/link";
import { VendorPortalAcceptForm } from "@/components/VendorPortalForms";
import { Alert, PageHeader, Panel } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { vendorPortalEnabled } from "@/server/domains/vendor/portal/config";
import { peekInvitationForAccept } from "@/server/domains/vendor/portal/service";

export const metadata: Metadata = { title: "Accept vendor portal invitation" };

export default async function VendorPortalAcceptPage({
  searchParams,
}: {
  searchParams: Promise<{ invitation?: string; token?: string }>;
}) {
  const { invitation: invitationId, token } = await searchParams;
  if (!vendorPortalEnabled()) {
    return (
      <>
        <PageHeader title="Vendor portal" description="The vendor respondent portal is not enabled in this environment." />
        <Alert tone="warning">An operator must set VENDOR_PORTAL_ENABLED to true after security review (M8).</Alert>
      </>
    );
  }
  if (!invitationId || !token) {
    return (
      <>
        <PageHeader title="Invitation link incomplete" description="Use the full link from your organization." />
        <Alert tone="warning">This page needs both invitation and token parameters.</Alert>
        <p className="mt-4">
          <Link className="link" href="/login">
            Sign in
          </Link>
        </p>
      </>
    );
  }

  const inviteResult = await peekInvitationForAccept(invitationId, token).then(
    (invite) => ({ ok: true as const, invite }),
    () => ({ ok: false as const }),
  );

  if (!inviteResult.ok) {
    return (
      <>
        <PageHeader title="Invitation not found" description="The link may be invalid, expired or revoked." />
        <Alert tone="error">Contact the organization that sent the invitation for a new link.</Alert>
      </>
    );
  }

  const invite = inviteResult.invite;
  if (invite.acceptedAt) {
    return (
      <>
        <PageHeader title="Invitation already accepted" description="Sign in to continue your questionnaire." />
        <Panel title="Next step">
          <p>
            Sign in with <strong>{invite.inviteeEmail}</strong> to open the vendor portal.
          </p>
          <Link className="btn btn-primary mt-3 inline-block" href={`/login?callbackUrl=${encodeURIComponent("/vendor-portal")}`}>
            Sign in
          </Link>
        </Panel>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Vendor questionnaire invitation"
        description={`${invite.organization.name} invited you to complete due diligence for ${invite.vendor.legalName}.`}
      />
      <Alert tone="info">
        Answers you provide are labelled <strong>provided by vendor, not verified</strong> until the organization reviews them.
      </Alert>
      <Panel title="Assessment">
        <dl className="grid gap-2 sm:grid-cols-2">
          <div>
            <dt className="text-muted text-xs">Questionnaire</dt>
            <dd>{invite.engagementAssessment.title}</dd>
          </div>
          <div>
            <dt className="text-muted text-xs">Reference</dt>
            <dd>{invite.engagementAssessment.assessmentNumber}</dd>
          </div>
          <div>
            <dt className="text-muted text-xs">Invitation expires</dt>
            <dd>{fmtDateTime(invite.expiresAt)}</dd>
          </div>
        </dl>
      </Panel>
      <VendorPortalAcceptForm invitationId={invitationId} token={token} defaultName={invite.inviteeName ?? ""} email={invite.inviteeEmail} />
    </>
  );
}