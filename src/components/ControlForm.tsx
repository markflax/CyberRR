"use client";

import { useActionState } from "react";
import { createControlAction, type FormState } from "@/app/(app)/actions";
import { Alert } from "@/components/ui";
import { label } from "@/lib/format";

export function ControlForm({ people }: { people: { id: string; name: string; title: string | null }[] }) {
  const [state, action, pending] = useActionState<FormState, FormData>(createControlAction, null);
  const issue = (path: string) => state?.issues.find((i) => i.path === path)?.message;
  const select = (name: string, text: string, options: string[]) => (
    <div>
      <label className="label" htmlFor={name}>{text}</label>
      <select id={name} name={name} className="input" defaultValue={options[0]}>
        {options.map((o) => <option key={o} value={o}>{label(o)}</option>)}
      </select>
    </div>
  );

  return (
    <form action={action} className="grid gap-3 p-3 md:grid-cols-4">
      {state && <div className="md:col-span-4"><Alert tone="error">{state.message}</Alert></div>}
      <div className="md:col-span-2">
        <label className="label" htmlFor="name">Control name</label>
        <input id="name" name="name" className="input" required minLength={3} maxLength={200} aria-invalid={issue("name") ? true : undefined} aria-describedby={issue("name") ? "name-error" : undefined} />
        {issue("name") && <p id="name-error" className="hint text-critical">{issue("name")}</p>}
      </div>
      <div className="md:col-span-2">
        <label className="label" htmlFor="ownerId">Control owner</label>
        <select id="ownerId" name="ownerId" className="input" defaultValue="">
          <option value="">Not assigned</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.title ? ` — ${p.title}` : ""}</option>)}
        </select>
        {issue("ownerId") && <p className="hint text-critical">{issue("ownerId")}</p>}
      </div>
      {select("nature", "Nature", ["PREVENTIVE", "DETECTIVE", "CORRECTIVE"])}
      {select("automation", "Automation", ["MANUAL", "AUTOMATED", "HYBRID"])}
      {select("implementationStatus", "Implementation status", ["IMPLEMENTED", "PARTIALLY_IMPLEMENTED", "PLANNED", "RETIRED"])}
      <div className="md:col-span-4">
        <label className="label" htmlFor="objective">Control objective</label>
        <input id="objective" name="objective" className="input" maxLength={2000} placeholder="What the control is meant to achieve" />
      </div>
      <div className="md:col-span-4">
        <label className="label" htmlFor="description">Description</label>
        <textarea id="description" name="description" rows={2} className="input" maxLength={4000} />
      </div>
      <div className="md:col-span-4">
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Add control"}</button>
      </div>
    </form>
  );
}
