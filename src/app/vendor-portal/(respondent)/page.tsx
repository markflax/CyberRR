import type { Metadata } from "next";
import Link from "next/link";
import { VendorPortalFollowUpAnswerForm } from "@/components/VendorPortalForms";
import { Alert, PageHeader, Panel, StatusBadge } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { getVendorPortalHome } from "@/server/domains/vendor/portal/service";

export const metadata: Metadata = { title: "Vendor portal" };

export default async function VendorPortalHomePage() {
  const ctx = await getContext();
  const home = await getVendorPortalHome(ctx);

  return (
    <>
      <PageHeader
        title={home.vendor.legalName}
        description={`${home.assessment.assessmentNumber} · ${home.assessment.title}`}
        actions={<StatusBadge value={home.invitation.status} />}
      />
      <Alert tone="info">
        Every answer you save is shown to the organization as <strong>provided by vendor, not verified</strong>.
      </Alert>
      <Panel title="Your invitation">
        <dl className="grid gap-2 sm:grid-cols-2">
          <div>
            <dt className="text-muted text-xs">Expires</dt>
            <dd>{fmtDateTime(new Date(home.invitation.expiresAt))}</dd>
          </div>
          <div>
            <dt className="text-muted text-xs">Vendor-provided answers saved</dt>
            <dd>{home.vendorProvidedCount}</dd>
          </div>
          {home.invitation.submittedAt && (
            <div className="sm:col-span-2">
              <dt className="text-muted text-xs">Submitted to organization</dt>
              <dd>{fmtDateTime(new Date(home.invitation.submittedAt))}</dd>
            </div>
          )}
        </dl>
        {home.invitation.status !== "SUBMITTED" && (
          <Link className="btn btn-primary mt-4 inline-block" href="/vendor-portal/questionnaire">
            Open questionnaire
          </Link>
        )}
      </Panel>
      {home.followUps.length > 0 && (
        <Panel title="Follow-up requests">
          <ul className="stack">
            {home.followUps.map((f) => (
              <li key={f.id} className="rounded border border-border p-3">
                <p className="whitespace-pre-wrap">{f.message}</p>
                <p className="text-muted mt-1 text-xs">Status: {f.status}</p>
                {f.status === "OPEN" && (
                  <div className="mt-3">
                    <VendorPortalFollowUpAnswerForm followUpId={f.id} rowVersion={f.rowVersion} />
                  </div>
                )}
                {f.responseNote && (
                  <p className="mt-2 whitespace-pre-wrap text-sm">
                    <span className="text-muted">Your response: </span>
                    {f.responseNote}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}