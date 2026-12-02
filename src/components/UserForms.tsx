"use client";

import { useActionState } from "react";
import { createUserAction, setUserActiveAction, setUserRolesAction, type FormState } from "@/app/(app)/actions";
import { Alert } from "@/components/ui";
import { label } from "@/lib/format";
import { ROLE_SUMMARIES } from "@/lib/roles";

const issueOf = (state: FormState, path: string) => state?.issues.find((i) => i.path === path)?.message;

function RoleChecklist({ selected, error }: { selected: string[]; error?: string }) {
  return (
    <fieldset aria-describedby={error ? "roles-error" : undefined}>
      <legend className="label">Roles</legend>
      <div className="grid gap-x-4 gap-y-1 md:grid-cols-2">
        {ROLE_SUMMARIES.map((r) => (
          <label key={r.key} className="flex items-start gap-2 py-0.5">
            <input type="checkbox" name="roles" value={r.key} defaultChecked={selected.includes(r.key)} className="mt-1" />
            <span>
              <span className="font-medium">{label(r.key)}</span>
              <span className="block text-xs text-muted">{r.summary}</span>
            </span>
          </label>
        ))}
      </div>
      {error && <p id="roles-error" className="hint text-critical">{error}</p>}
    </fieldset>
  );
}

function Rationale({ id, state, hint }: { id: string; state: FormState; hint: string }) {
  const error = issueOf(state, "rationale");
  return (
    <div>
      <label className="label" htmlFor={id}>Reason for this change</label>
      <textarea id={id} name="rationale" rows={2} className="input" required minLength={10} maxLength={1000} aria-invalid={error ? true : undefined} aria-describedby={`${id}-hint`} />
      <p id={`${id}-hint`} className={error ? "hint text-critical" : "hint"}>{error ?? hint}</p>
    </div>
  );
}

export function UserCreateForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(createUserAction, null);
  const field = (name: string, text: string, type: string, required: boolean, max: number) => (
    <div>
      <label className="label" htmlFor={name}>{text}</label>
      <input id={name} name={name} type={type} className="input" required={required} maxLength={max} aria-invalid={issueOf(state, name) ? true : undefined} aria-describedby={issueOf(state, name) ? `${name}-error` : undefined} />
      {issueOf(state, name) && <p id={`${name}-error`} className="hint text-critical">{issueOf(state, name)}</p>}
    </div>
  );
  return (
    <form action={action} className="grid gap-3 p-3">
      {state && <Alert tone="error">{state.message}</Alert>}
      <div className="grid gap-3 md:grid-cols-3">
        {field("name", "Full name", "text", true, 120)}
        {field("email", "Email address", "email", true, 254)}
        {field("title", "Job title", "text", false, 120)}
      </div>
      <RoleChecklist selected={[]} error={issueOf(state, "roles")} />
      <div>
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Add user"}</button>
      </div>
    </form>
  );
}

export function UserRolesForm({ userId, roles }: { userId: string; roles: string[] }) {
  const [state, action, pending] = useActionState<FormState, FormData>(setUserRolesAction.bind(null, userId), null);
  return (
    <form action={action} className="grid gap-3 p-3">
      {state && <Alert tone="error">{state.message}</Alert>}
      <RoleChecklist selected={roles} error={issueOf(state, "roles")} />
      <Rationale id="roles-rationale" state={state} hint="Recorded in audit history with the previous and new roles." />
      <div>
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Save roles"}</button>
      </div>
    </form>
  );
}

export function UserStatusForm({ userId, isActive }: { userId: string; isActive: boolean }) {
  const [state, action, pending] = useActionState<FormState, FormData>(setUserActiveAction.bind(null, userId, !isActive), null);
  return (
    <form action={action} className="grid gap-3 p-3">
      {state && <Alert tone="error">{state.message}</Alert>}
      <Rationale
        id="status-rationale"
        state={state}
        hint={isActive ? "Deactivation ends the user's access on their next request. Their history is kept." : "Reactivation restores access with the roles currently assigned."}
      />
      <div>
        <button type="submit" className={isActive ? "btn" : "btn btn-primary"} disabled={pending}>
          {pending ? "Saving…" : isActive ? "Deactivate user" : "Reactivate user"}
        </button>
      </div>
    </form>
  );
}
