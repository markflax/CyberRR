"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition } from "react";
import { addRemediationAction, remediationAction, updateRemediationFormAction, type FormState } from "@/app/(app)/actions";
import { FormFrame, Section, useFields, type Values } from "@/components/InventoryForms";
import { Alert } from "@/components/ui";
import { ESTIMATE_NOTE } from "@/lib/findings";
import type { NamedOption } from "@/lib/inventory";

type Result = { ok: true; data: unknown } | { ok: false; message: string; issues: { message: string }[] };
const problem = (r: Result) => (r.ok ? null : [r.message, ...r.issues.map((i) => i.message)].join(" "));

type Parent = { findingId: string } | { exceptionId: string };

/** Adds a remediation action to a finding or to an exception's remediation plan. */
export function AddRemediationForm({ parent, people }: { parent: Parent; people: NamedOption[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!open) {
    return (
      <button type="button" className="btn btn-primary" onClick={() => setOpen(true)}>
        Add remediation action
      </button>
    );
  }
  return (
    <form
      className="grid gap-3 rounded border border-line bg-surface-2 p-3 md:grid-cols-3"
      aria-label="Add remediation action"
      onSubmit={(e) => {
        e.preventDefault();
        const input = Object.fromEntries(new FormData(e.currentTarget).entries());
        startTransition(async () => {
          setError(null);
          const result = await addRemediationAction(parent, input);
          setError(problem(result));
          if (result.ok) {
            setOpen(false);
            router.refresh();
          }
        });
      }}
    >
      <div className="md:col-span-2">
        <label className="label" htmlFor="remediation-title">
          Action <span className="text-critical">*</span>
        </label>
        <input id="remediation-title" name="title" className="input" required minLength={3} maxLength={200} />
      </div>
      <div>
        <label className="label" htmlFor="remediation-owner">
          Owner <span className="text-critical">*</span>
        </label>
        <select id="remediation-owner" name="ownerId" className="input" defaultValue="" required>
          <option value="">Choose…</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <p className="hint">The person who will do the work and report its completion.</p>
      </div>
      <div className="md:col-span-3">
        <label className="label" htmlFor="remediation-description">
          Description
        </label>
        <textarea id="remediation-description" name="description" rows={2} className="input" maxLength={4000} />
      </div>
      <div>
        <label className="label" htmlFor="remediation-due">
          Due date <span className="text-critical">*</span>
        </label>
        <input id="remediation-due" name="dueDate" type="date" className="input" required />
        <p className="hint">Kept as the original due date. Later changes are recorded with a reason.</p>
      </div>
      <div>
        <label className="label" htmlFor="remediation-cost">
          Estimated cost (estimate)
        </label>
        <input id="remediation-cost" name="estimatedCost" inputMode="decimal" className="input" />
      </div>
      <div>
        <label className="label" htmlFor="remediation-reduction">
          Estimated risk reduction (estimate)
        </label>
        <input id="remediation-reduction" name="estimatedRiskReduction" className="input" maxLength={500} />
      </div>
      <p className="hint md:col-span-3">{ESTIMATE_NOTE}</p>
      {error && (
        <div className="md:col-span-3">
          <Alert tone="error">{error}</Alert>
        </div>
      )}
      <div className="flex gap-2 md:col-span-3">
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? "Adding…" : "Add action"}
        </button>
        <button type="button" className="btn" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}

type Action = "START" | "COMPLETE" | "VALIDATE" | "REJECT_COMPLETION" | "CANCEL" | "CHANGE_DUE_DATE";

const BUTTON: Record<Action, string> = {
  START: "Start work",
  COMPLETE: "Report complete",
  VALIDATE: "Validate completion",
  REJECT_COMPLETION: "Reject completion",
  CANCEL: "Cancel action",
  CHANGE_DUE_DATE: "Change due date",
};

const REASON_LABEL: Partial<Record<Action, string>> = {
  VALIDATE: "What you checked to confirm the work is done",
  REJECT_COMPLETION: "Why the work is not accepted as complete",
  CANCEL: "Why this action is being cancelled",
  CHANGE_DUE_DATE: "Why the due date is changing",
};

/** The progress actions the server will accept from this user now, and their forms. */
export function RemediationProgress({ actionId, actionNumber, rowVersion, allowed }: { actionId: string; actionNumber: string; rowVersion: number; allowed: Action[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);
  const id = (name: string) => `${actionId}-${name}`;

  const send = (action: Action, fields: Record<string, unknown> = {}) =>
    startTransition(async () => {
      setError(null);
      const result = await remediationAction(actionId, "progress", { action, rowVersion, ...fields });
      setError(problem(result));
      if (result.ok) {
        setOpen(null);
        router.refresh();
      }
    });

  if (allowed.length === 0) return null;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {allowed.map((a) => (
          <button
            key={a}
            type="button"
            className={a === "COMPLETE" || a === "VALIDATE" ? "btn btn-primary h-7" : "btn h-7"}
            disabled={pending}
            aria-expanded={a === "START" ? undefined : open === a}
            onClick={() => (a === "START" ? send("START") : setOpen(open === a ? null : a))}
          >
            {BUTTON[a]}
            <span className="sr-only"> {actionNumber}</span>
          </button>
        ))}
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {open && open !== "START" && (
        <form
          className="grid gap-2 rounded border border-line bg-surface-2 p-3"
          aria-label={`${BUTTON[open]} ${actionNumber}`}
          onSubmit={(e) => {
            e.preventDefault();
            send(open, Object.fromEntries(new FormData(e.currentTarget).entries()));
          }}
        >
          {open === "COMPLETE" && (
            <>
              <div>
                <label className="label" htmlFor={id("summary")}>What was done</label>
                <textarea id={id("summary")} name="summary" rows={2} className="input" required minLength={20} maxLength={2000} />
              </div>
              <div>
                <label className="label" htmlFor={id("evidence")}>Evidence that it was done</label>
                <input id={id("evidence")} name="evidence" className="input" required minLength={3} maxLength={500} placeholder="Change record, report or ticket reference" />
                <p className="hint">This is your report. Someone other than you and the action owner must validate it.</p>
              </div>
            </>
          )}
          {open === "CHANGE_DUE_DATE" && (
            <div>
              <label className="label" htmlFor={id("newDueDate")}>New due date</label>
              <input id={id("newDueDate")} name="newDueDate" type="date" className="input max-w-48" required />
              <p className="hint">The original due date is kept and every change is listed against the action.</p>
            </div>
          )}
          {REASON_LABEL[open] && (
            <div>
              <label className="label" htmlFor={id("rationale")}>{REASON_LABEL[open]}</label>
              <textarea id={id("rationale")} name="rationale" rows={2} className="input" required minLength={10} maxLength={1000} />
            </div>
          )}
          <div className="flex gap-2">
            <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : `Confirm: ${BUTTON[open].toLowerCase()}`}</button>
            <button type="button" className="btn" onClick={() => setOpen(null)}>Cancel</button>
          </div>
        </form>
      )}
    </div>
  );
}

/** Adds "this action depends on that one". The server refuses a dependency that would form a cycle. */
export function DependencyForm({ actionId }: { actionId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [dependsOn, setDependsOn] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="flex flex-wrap items-end gap-2 p-3"
      aria-label="Add a dependency"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          setError(null);
          const result = await remediationAction(actionId, "addDependency", { dependsOn });
          setError(problem(result));
          if (result.ok) {
            setDependsOn("");
            router.refresh();
          }
        });
      }}
    >
      <div>
        <label className="label" htmlFor="dependency-action">
          Depends on action
        </label>
        <input id="dependency-action" className="input font-mono" value={dependsOn} onChange={(e) => setDependsOn(e.target.value)} placeholder="RMD-2026-0001" />
      </div>
      <button type="submit" className="btn" disabled={pending || dependsOn.trim().length === 0}>
        {pending ? "Adding…" : "Add dependency"}
      </button>
      {error && <Alert tone="error">{error}</Alert>}
    </form>
  );
}

export function RemoveDependencyButton({ actionId, dependencyId, name }: { actionId: string; dependencyId: string; name: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        className="link text-xs"
        aria-label={`Remove dependency on ${name}`}
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setError(null);
            const result = await remediationAction(actionId, "removeDependency", { dependencyId });
            setError(problem(result));
            if (result.ok) router.refresh();
          })
        }
      >
        {pending ? "Removing…" : "Remove"}
      </button>
      {error && <span className="error ml-2">{error}</span>}
    </>
  );
}

export interface RemediationEditValues extends Values {
  title: string;
  description: string;
  ownerId: string;
  estimatedCost: string;
  estimatedRiskReduction: string;
}

/** Edits a planned or in-progress action. The due date changes only through Change due date. */
export function RemediationEditForm({ action, initial, people }: { action: { id: string; actionNumber: string; rowVersion: number }; initial: RemediationEditValues; people: NamedOption[] }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(updateRemediationFormAction.bind(null, action.id), null);
  const { text, select } = useFields(initial, state);
  return (
    <FormFrame state={state} rowVersion={action.rowVersion} pending={pending} submitLabel="Save changes" cancelHref={`/remediation/${action.actionNumber}`} formAction={formAction}>
      <Section title="Action">
        <div className="md:col-span-2">{text("title", "Action", { required: true })}</div>
        {select("ownerId", "Owner", people, { required: true })}
        <div className="md:col-span-3">{text("description", "Description", { rows: 3 })}</div>
        {text("estimatedCost", "Estimated cost (estimate)", { inputMode: "numeric" })}
        <div className="md:col-span-2">{text("estimatedRiskReduction", "Estimated risk reduction (estimate)", { hint: ESTIMATE_NOTE })}</div>
      </Section>
    </FormFrame>
  );
}
