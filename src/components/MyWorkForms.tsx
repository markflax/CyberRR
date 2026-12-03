"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition, type ChangeEvent } from "react";
import {
  acknowledgePolicyAction,
  closeAcknowledgementCampaignAction,
  createDelegationAction,
  launchAcknowledgementCampaignAction,
  markAllNotificationsReadAction,
  markNotificationReadAction,
  revokeDelegationAction,
  updateNotificationPreferencesAction,
  type ActionResult,
} from "@/app/(app)/actions";
import { Alert } from "@/components/ui";

const errorText = (r: { message: string; issues: { message: string }[] }) => [r.message, ...r.issues.map((i) => i.message)].join(" ");

/** Runs one server action and refreshes the page on success; the server authorizes, validates and audits. */
function useAction() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const perform = (fn: () => Promise<ActionResult<unknown>>, onDone?: () => void) =>
    startTransition(async () => {
      setError(null);
      const result = await fn();
      if (!result.ok) setError(errorText(result));
      else {
        onDone?.();
        router.refresh();
      }
    });
  return { pending, error, perform };
}

// ───────────────────────────── Notifications ─────────────────────────────

/** Opens a notification's record and marks the notification read. */
export function NotificationLink({ id, href, title, unread }: { id: string; href: string; title: string; unread: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Link
      href={href}
      className={unread ? "link font-semibold" : "link"}
      aria-busy={pending}
      onClick={(e) => {
        if (!unread) return;
        e.preventDefault();
        startTransition(async () => {
          await markNotificationReadAction(id);
          router.push(href);
        });
      }}
    >
      {title}
    </Link>
  );
}

export function MarkReadButton({ id, title }: { id: string; title: string }) {
  const { pending, error, perform } = useAction();
  return (
    <>
      <button type="button" className="btn h-7" disabled={pending} aria-label={`Mark "${title}" as read`} onClick={() => perform(() => markNotificationReadAction(id))}>
        {pending ? "Marking…" : "Mark read"}
      </button>
      {error && <Alert tone="error">{error}</Alert>}
    </>
  );
}

export function MarkAllReadButton({ count }: { count: number }) {
  const { pending, error, perform } = useAction();
  if (count === 0) return null;
  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" className="btn h-7" disabled={pending} onClick={() => perform(() => markAllNotificationsReadAction())}>
        {pending ? "Marking…" : `Mark all ${count} read`}
      </button>
      {error && <Alert tone="error">{error}</Alert>}
    </span>
  );
}

export interface PreferenceRow {
  key: string;
  label: string;
  description: string;
  inApp: boolean;
  email: boolean;
  teams: boolean;
}

export function NotificationPreferencesForm({ rules, channels }: { rules: PreferenceRow[]; channels: { email: boolean; teams: boolean } }) {
  const [state, formAction, pending] = useActionState(updateNotificationPreferencesAction, null);
  return (
    <form action={formAction} className="space-y-3" aria-label="Notification preferences">
      {state && <Alert tone="error">{errorText(state)}</Alert>}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th scope="col" className="th">Reminder</th>
              <th scope="col" className="th">In the platform</th>
              {channels.email && <th scope="col" className="th">Email</th>}
              {channels.teams && <th scope="col" className="th">Teams</th>}
            </tr>
          </thead>
          <tbody>
            {rules.map((r) => (
              <tr key={r.key} className="hover:bg-surface-2">
                <td className="td min-w-72">
                  <span className="font-medium">{r.label}</span>
                  <span className="block text-muted">{r.description}</span>
                </td>
                <td className="td">
                  <input type="checkbox" name={`${r.key}:inApp`} defaultChecked={r.inApp} aria-label={`${r.label} in the platform`} />
                </td>
                {channels.email && (
                  <td className="td">
                    <input type="checkbox" name={`${r.key}:email`} defaultChecked={r.email} aria-label={`${r.label} by email`} />
                  </td>
                )}
                {channels.teams && (
                  <td className="td">
                    <input type="checkbox" name={`${r.key}:teams`} defaultChecked={r.teams} aria-label={`${r.label} in Teams`} />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? "Saving…" : "Save preferences"}
      </button>
    </form>
  );
}

// ───────────────────────────── Delegation ─────────────────────────────

export function DelegationForm({ candidates, today }: { candidates: { id: string; name: string; title: string | null }[]; today: string }) {
  const [state, formAction, pending] = useActionState(createDelegationAction, null);
  const issue = (key: string) => state?.issues.find((i) => i.path === key)?.message;
  const [v, setV] = useState({ delegateId: "", startsOn: today, endsOn: "", reason: "" });
  const set = (key: keyof typeof v) => (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setV((prev) => ({ ...prev, [key]: e.target.value }));
  return (
    <form action={formAction} className="grid gap-3 p-3 md:grid-cols-2" aria-label="Delegate my policy approvals">
      {state && (
        <div className="md:col-span-2">
          <Alert tone="error">{state.message}</Alert>
        </div>
      )}
      <div>
        <label className="label" htmlFor="delegateId">Delegate to<span className="text-critical"> *</span></label>
        <select id="delegateId" name="delegateId" className="input" value={v.delegateId} onChange={set("delegateId")} aria-invalid={!!issue("delegateId")} aria-describedby="delegateId-msg">
          <option value="">Choose a person</option>
          {candidates.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
              {c.title ? `, ${c.title}` : ""}
            </option>
          ))}
        </select>
        <p id="delegateId-msg" className={issue("delegateId") ? "error" : "hint"}>{issue("delegateId") ?? "Only people who can approve policies themselves are listed."}</p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="startsOn">First day<span className="text-critical"> *</span></label>
          <input id="startsOn" name="startsOn" type="date" min={today} value={v.startsOn} onChange={set("startsOn")} className="input" aria-invalid={!!issue("startsOn")} />
        </div>
        <div>
          <label className="label" htmlFor="endsOn">Last day<span className="text-critical"> *</span></label>
          <input id="endsOn" name="endsOn" type="date" min={today} value={v.endsOn} onChange={set("endsOn")} className="input" aria-invalid={!!issue("endsOn")} aria-describedby="endsOn-msg" />
          <p id="endsOn-msg" className={issue("endsOn") ? "error" : "hint"}>{issue("endsOn") ?? "At most 90 days, in UTC."}</p>
        </div>
      </div>
      <div className="md:col-span-2">
        <label className="label" htmlFor="reason">Reason<span className="text-critical"> *</span></label>
        <textarea id="reason" name="reason" rows={2} className="input" value={v.reason} onChange={set("reason")} aria-invalid={!!issue("reason")} aria-describedby="reason-msg" />
        <p id="reason-msg" className={issue("reason") ? "error" : "hint"}>{issue("reason") ?? "For example, annual leave. At least 10 characters. Recorded in the audit history."}</p>
      </div>
      <div className="md:col-span-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? "Saving…" : "Delegate policy approvals"}
        </button>
      </div>
    </form>
  );
}

export function RevokeDelegationForm({ id, who }: { id: string; who: string }) {
  const { pending, error, perform } = useAction();
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button type="button" className="btn h-7" onClick={() => setOpen(true)}>
        Revoke
      </button>
    );
  }
  return (
    <form
      className="space-y-2"
      aria-label={`Revoke the delegation with ${who}`}
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => revokeDelegationAction({ delegationId: id, reason }));
      }}
    >
      <label className="label" htmlFor={`revoke-${id}`}>Reason for revoking</label>
      <textarea id={`revoke-${id}`} rows={2} className="input" value={reason} onChange={(e) => setReason(e.target.value)} />
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex gap-2">
        <button type="submit" className="btn btn-primary h-7" disabled={pending}>
          {pending ? "Revoking…" : "Revoke delegation"}
        </button>
        <button type="button" className="btn h-7" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}

// ───────────────────────────── Policy acknowledgement ─────────────────────────────

export function AcknowledgeButton({ acknowledgementId, reference }: { acknowledgementId: string; reference: string }) {
  const { pending, error, perform } = useAction();
  return (
    <span className="inline-flex flex-col gap-1">
      <button type="button" className="btn btn-primary h-7" disabled={pending} aria-label={`Acknowledge ${reference}`} onClick={() => perform(() => acknowledgePolicyAction(acknowledgementId))}>
        {pending ? "Recording…" : "I have read and acknowledge it"}
      </button>
      {error && <Alert tone="error">{error}</Alert>}
    </span>
  );
}

export function LaunchCampaignForm({ policyNumber, roles, today }: { policyNumber: string; roles: { id: string; name: string }[]; today: string }) {
  const [state, formAction, pending] = useActionState(launchAcknowledgementCampaignAction.bind(null, policyNumber), null);
  const issue = (key: string) => state?.issues.find((i) => i.path === key)?.message;
  const [audience, setAudience] = useState<string[]>([]);
  const [dueOn, setDueOn] = useState("");
  const [message, setMessage] = useState("");
  return (
    <form action={formAction} className="space-y-3 p-3" aria-label="Request acknowledgement">
      {state && <Alert tone="error">{state.message}</Alert>}
      <fieldset>
        <legend className="label">Audience</legend>
        <p className="hint">Leave every role unticked to ask everyone who can see this policy. People who cannot see it are never asked.</p>
        <div className="mt-1 grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
          {roles.map((r) => (
            <label key={r.id} className="flex items-center gap-2">
              <input
                type="checkbox"
                name="audienceRoles"
                value={r.id}
                checked={audience.includes(r.id)}
                onChange={(e) => setAudience((prev) => (e.target.checked ? [...prev, r.id] : prev.filter((x) => x !== r.id)))}
              />
              {r.name}
            </label>
          ))}
        </div>
        {issue("audienceRoles") && <p className="error">{issue("audienceRoles")}</p>}
      </fieldset>
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <label className="label" htmlFor="dueOn">Due date<span className="text-critical"> *</span></label>
          <input id="dueOn" name="dueOn" type="date" min={today} value={dueOn} onChange={(e) => setDueOn(e.target.value)} className="input" aria-invalid={!!issue("dueOn")} aria-describedby="dueOn-msg" />
          <p id="dueOn-msg" className={issue("dueOn") ? "error" : "hint"}>{issue("dueOn") ?? "After today and within a year."}</p>
        </div>
        <div>
          <label className="label" htmlFor="message">Message</label>
          <textarea id="message" name="message" rows={2} className="input" value={message} onChange={(e) => setMessage(e.target.value)} />
          <p className="hint">Optional. Shown with the request in My Work; not sent anywhere else.</p>
        </div>
      </div>
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? "Launching…" : "Request acknowledgement"}
      </button>
    </form>
  );
}

export function CloseCampaignForm({ policyNumber, campaignId, rowVersion }: { policyNumber: string; campaignId: string; rowVersion: number }) {
  const { pending, error, perform } = useAction();
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button type="button" className="btn h-7" onClick={() => setOpen(true)}>
        Close campaign
      </button>
    );
  }
  return (
    <form
      className="space-y-2"
      aria-label="Close the acknowledgement campaign"
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => closeAcknowledgementCampaignAction(policyNumber, { campaignId, rowVersion, reason }));
      }}
    >
      <label className="label" htmlFor={`close-${campaignId}`}>Reason for closing</label>
      <textarea id={`close-${campaignId}`} rows={2} className="input" value={reason} onChange={(e) => setReason(e.target.value)} />
      <p className="hint">People who have not acknowledged yet are no longer asked. Their outstanding requests stay on record.</p>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex gap-2">
        <button type="submit" className="btn btn-primary h-7" disabled={pending}>
          {pending ? "Closing…" : "Close campaign"}
        </button>
        <button type="button" className="btn h-7" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}
