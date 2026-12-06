"use client";

import { useActionState } from "react";
import type { FormState } from "@/app/(app)/actions";
import {
  createAuditEngagementAction,
  createAuditRequestAction,
  createAuditorAccessGrantAction,
  fulfillAuditRequestAction,
} from "@/app/(app)/actions";
import { Alert, Field } from "@/components/ui";

const empty: FormState = null;

const AUDIT_TYPES = [
  ["INTERNAL", "Internal"],
  ["EXTERNAL", "External"],
  ["REGULATORY", "Regulatory"],
  ["SOC", "SOC"],
  ["ISO", "ISO"],
  ["OTHER", "Other"],
] as const;

export function AuditEngagementCreateForm({
  ownerId,
  people,
  periodStart,
  periodEnd,
}: {
  ownerId: string;
  people: { id: string; name: string }[];
  periodStart: string;
  periodEnd: string;
}) {
  const [state, action, pending] = useActionState(createAuditEngagementAction, empty);
  return (
    <form action={action} className="stack max-w-xl">
      {state?.message && <Alert tone="error">{state.message}</Alert>}
      <Field name="Name">
        <input className="input w-full" name="name" required minLength={3} maxLength={200} />
      </Field>
      <Field name="Audit type">
        <select className="input w-full" name="auditType" required defaultValue="EXTERNAL">
          {AUDIT_TYPES.map(([v, t]) => (
            <option key={v} value={v}>
              {t}
            </option>
          ))}
        </select>
      </Field>
      <Field name="Scope description">
        <textarea className="input w-full" name="scopeDescription" required minLength={10} rows={4} />
      </Field>
      <Field name="Auditor firm">
        <input className="input w-full" name="auditorFirm" required minLength={2} />
      </Field>
      <Field name="Auditor lead (optional)">
        <input className="input w-full" name="auditorLeadName" />
      </Field>
      <Field name="Internal owner">
        <select className="input w-full" name="ownerId" required defaultValue={ownerId}>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field name="Period start">
          <input className="input w-full" type="date" name="periodStart" required defaultValue={periodStart} />
        </Field>
        <Field name="Period end">
          <input className="input w-full" type="date" name="periodEnd" required defaultValue={periodEnd} />
        </Field>
      </div>
      <Field name="Status">
        <select className="input w-full" name="status" defaultValue="PLANNED">
          <option value="PLANNED">Planned</option>
          <option value="IN_PROGRESS">In progress</option>
        </select>
      </Field>
      <button className="btn btn-primary" type="submit" disabled={pending}>
        Create engagement
      </button>
    </form>
  );
}

export function AuditRequestCreateForm({
  engagementNumber,
  ownerId,
  people,
}: {
  engagementNumber: string;
  ownerId: string;
  people: { id: string; name: string }[];
}) {
  const [state, action, pending] = useActionState(createAuditRequestAction, empty);
  return (
    <form action={action} className="stack mt-4 border-t border-line pt-4 max-w-xl">
      {state?.message && <Alert tone="error">{state.message}</Alert>}
      <input type="hidden" name="engagementNumber" value={engagementNumber} />
      <Field name="Request title">
        <input className="input w-full" name="title" required minLength={3} />
      </Field>
      <Field name="Description">
        <textarea className="input w-full" name="description" required minLength={10} rows={3} />
      </Field>
      <Field name="Owner">
        <select className="input w-full" name="ownerId" required defaultValue={ownerId}>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </Field>
      <Field name="Due date">
        <input className="input w-full" type="date" name="dueOn" required />
      </Field>
      <button className="btn btn-primary" type="submit" disabled={pending}>
        Add request
      </button>
    </form>
  );
}

export function AuditorGrantCreateForm({ engagementNumber }: { engagementNumber: string }) {
  const [state, action, pending] = useActionState(createAuditorAccessGrantAction, empty);
  return (
    <form action={action} className="stack max-w-md">
      {state?.message && <Alert tone={state.issues.length ? "error" : "info"}>{state.message}</Alert>}
      <input type="hidden" name="engagementNumber" value={engagementNumber} />
      <Field name="Auditor email">
        <input className="input w-full" name="inviteeEmail" type="email" required />
      </Field>
      <Field name="Access ends">
        <input className="input w-full" type="date" name="validUntil" required />
      </Field>
      <button className="btn" type="submit" disabled={pending}>
        Issue access grant
      </button>
    </form>
  );
}

export function FulfillAuditRequestForm({ requestNumber }: { requestNumber: string }) {
  const [state, action, pending] = useActionState(fulfillAuditRequestAction, empty);
  return (
    <form action={action} className="stack mt-4 border-t border-line pt-4 max-w-md">
      {state?.message && <Alert tone="error">{state.message}</Alert>}
      <input type="hidden" name="requestNumber" value={requestNumber} />
      <Field name="Evidence number">
        <input className="input w-full" name="evidenceNumber" required placeholder="EVD-2026-0001" />
      </Field>
      <Field name="Role">
        <select className="input w-full" name="role" defaultValue="PROVIDED_BY_CLIENT">
          <option value="PROVIDED_BY_CLIENT">Provided by client</option>
          <option value="SUPPORTING">Supporting</option>
          <option value="SUPPLEMENTAL">Supplemental</option>
        </select>
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="required" value="true" />
        Required for submission
      </label>
      <button className="btn btn-primary" type="submit" disabled={pending}>
        Link evidence
      </button>
    </form>
  );
}