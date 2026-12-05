"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  createVendorPortalFollowUpAction,
  createVendorPortalInvitationAction,
  revokeVendorPortalInvitationAction,
} from "@/app/(app)/actions";
import { Field, Panel } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";

type InvitationRow = {
  id: string;
  inviteeEmail: string;
  status: string;
  expiresAt: Date;
  acceptedAt: Date | null;
  submittedAt: Date | null;
  rowVersion: number;
  followUps: { id: string; message: string; status: string }[];
};

export function VendorPortalStaffPanel({
  assessmentNumber,
  invitations,
  portalEnabled,
}: {
  assessmentNumber: string;
  invitations: InvitationRow[];
  portalEnabled: boolean;
}) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [acceptUrl, setAcceptUrl] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [followUpMessage, setFollowUpMessage] = useState("");
  const [activeInvite, setActiveInvite] = useState(invitations.find((i) => i.status === "ACTIVE" || i.status === "PENDING")?.id ?? "");

  if (!portalEnabled) {
    return (
      <Panel title="Vendor respondent portal (G26)">
        <p className="text-muted text-sm">
          Portal invitations are disabled until <code>VENDOR_PORTAL_ENABLED</code> is true. Staff can still record answers on the vendor&apos;s behalf.
        </p>
      </Panel>
    );
  }

  return (
    <Panel title="Vendor respondent portal">
      <p className="text-muted mb-3 text-sm">
        Send a time-boxed invitation link. Vendor answers are labelled <strong>provided by vendor, not verified</strong>.
      </p>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          setMessage(null);
          const r = await createVendorPortalInvitationAction({ assessmentNumber, inviteeEmail: email });
          if (r.ok) {
            setAcceptUrl(r.data.acceptUrl);
            setEmail("");
            router.refresh();
          } else setMessage(r.message);
        }}
      >
        <Field name="Vendor contact email">
          <input className="input w-full" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required data-testid="portal-invite-email" />
        </Field>
        {message && <p className="text-danger">{message}</p>}
        {acceptUrl && (
          <p className="text-sm">
            Invitation link (share securely; shown once): <code className="break-all">{acceptUrl}</code>
          </p>
        )}
        <button className="btn btn-secondary" type="submit">
          Create invitation
        </button>
      </form>
      {invitations.length > 0 && (
        <div className="mt-4">
          <h3 className="font-medium">Invitations</h3>
          <ul className="mt-2 stack text-sm">
            {invitations.map((inv) => (
              <li key={inv.id} className="rounded border border-border p-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {inv.inviteeEmail} · {inv.status} · expires {fmtDateTime(inv.expiresAt)}
                  </span>
                  {["PENDING", "ACTIVE"].includes(inv.status) && (
                    <button
                      type="button"
                      className="btn btn-ghost text-xs"
                      onClick={async () => {
                        const r = await revokeVendorPortalInvitationAction({ invitationId: inv.id, rowVersion: inv.rowVersion });
                        if (r.ok) router.refresh();
                        else setMessage(r.message);
                      }}
                    >
                      Revoke
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {invitations.some((i) => ["ACTIVE", "SUBMITTED"].includes(i.status)) && (
        <form
          className="mt-4 stack"
          onSubmit={async (e) => {
            e.preventDefault();
            const r = await createVendorPortalFollowUpAction({ invitationId: activeInvite, message: followUpMessage });
            if (r.ok) {
              setFollowUpMessage("");
              router.refresh();
            } else setMessage(r.message);
          }}
        >
          <Field name="Follow-up request">
            <select className="input w-full" value={activeInvite} onChange={(e) => setActiveInvite(e.target.value)}>
              {invitations
                .filter((i) => ["ACTIVE", "SUBMITTED"].includes(i.status))
                .map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.inviteeEmail} ({i.status})
                  </option>
                ))}
            </select>
            <textarea className="input mt-2 w-full min-h-20" value={followUpMessage} onChange={(e) => setFollowUpMessage(e.target.value)} required minLength={10} />
          </Field>
          <button className="btn btn-secondary" type="submit">
            Send follow-up
          </button>
        </form>
      )}
    </Panel>
  );
}