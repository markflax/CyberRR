"use client";

import Link from "next/link";
import { useActionState } from "react";
import { createExceptionAction, type FormState } from "@/app/(app)/actions";
import { Alert } from "@/components/ui";
import { label } from "@/lib/format";

const SOURCES = ["BUSINESS_REQUEST", "AUDIT_FINDING", "VULNERABILITY_MANAGEMENT", "RISK_ASSESSMENT", "INCIDENT", "PROJECT", "OTHER"];

export function ExceptionCreateForm({
  categories,
  risk,
  emergencyMaxHours,
}: {
  categories: { id: string; name: string; description: string | null }[];
  risk: { riskNumber: string; title: string } | null;
  emergencyMaxHours: number;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(createExceptionAction, null);
  const issue = (path: string) => state?.issues.find((i) => i.path === path)?.message;
  const error = (path: string) => issue(path) && <p id={`${path}-error`} className="hint text-critical">{issue(path)}</p>;

  return (
    <form action={action} className="grid gap-3 p-3 md:grid-cols-2">
      {state && <div className="md:col-span-2"><Alert tone="error">{state.message}</Alert></div>}
      {risk && (
        <div className="md:col-span-2">
          <input type="hidden" name="riskNumber" value={risk.riskNumber} />
          <Alert tone="info">
            Requested from risk <span className="font-mono">{risk.riskNumber}</span>: {risk.title}. The exception copies the risk&apos;s owner and organizational context and is linked to it. The risk&apos;s own rating does not change.
          </Alert>
        </div>
      )}
      <div className="md:col-span-2">
        <label className="label" htmlFor="title">Title</label>
        <input id="title" name="title" className="input" required minLength={5} maxLength={200} placeholder="Example: Legacy payroll server cannot receive OS patches until migration" aria-invalid={issue("title") ? true : undefined} aria-describedby={issue("title") ? "title-error" : undefined} />
        {error("title")}
      </div>
      <div>
        <label className="label" htmlFor="categoryId">Category</label>
        <select id="categoryId" name="categoryId" className="input" required defaultValue="" aria-invalid={issue("categoryId") ? true : undefined} aria-describedby={issue("categoryId") ? "categoryId-error" : undefined}>
          <option value="" disabled>Select a category</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        {error("categoryId")}
        <p className="hint">The category sets the evidence and scope the request must include, and may shorten the maximum duration.</p>
      </div>
      <div>
        <label className="label" htmlFor="requestSource">Where the request comes from</label>
        <select id="requestSource" name="requestSource" className="input" defaultValue={risk ? "RISK_ASSESSMENT" : "BUSINESS_REQUEST"}>
          {SOURCES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
        </select>
      </div>
      <div className="md:col-span-2">
        <label className="flex items-start gap-2">
          <input type="checkbox" name="emergency" className="mt-1" />
          <span>
            <span className="font-medium">Emergency exception</span>
            <span className="hint block">
              Only for an urgent operational need that cannot wait for normal review. Approved by the CISO alone for at most {emergencyMaxHours} hours, followed by a mandatory retrospective review, and never renewed.
            </span>
          </span>
        </label>
      </div>
      <div className="flex gap-2 md:col-span-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Creating…" : "Create draft and continue"}</button>
        <Link href={risk ? `/risks/${risk.riskNumber}` : "/exceptions/register"} className="btn">Cancel</Link>
      </div>
    </form>
  );
}
