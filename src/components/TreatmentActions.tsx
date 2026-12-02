"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { progressTreatmentAction } from "@/app/(app)/actions";
import { Alert } from "@/components/ui";

type Action = "START" | "COMPLETE" | "VALIDATE" | "REJECT_COMPLETION" | "CANCEL" | "CHANGE_DUE_DATE";

const BUTTON: Record<Action, string> = {
  START: "Start work",
  COMPLETE: "Report complete",
  VALIDATE: "Validate completion",
  REJECT_COMPLETION: "Reject completion",
  CANCEL: "Cancel treatment",
  CHANGE_DUE_DATE: "Change due date",
};

const REASON_LABEL: Partial<Record<Action, string>> = {
  VALIDATE: "What you checked to confirm the work is done",
  REJECT_COMPLETION: "Why the work is not accepted as complete",
  CANCEL: "Why this treatment is being cancelled",
  CHANGE_DUE_DATE: "Why the due date is changing",
};

interface Props {
  treatmentId: string;
  treatmentNumber: string;
  riskNumber: string;
  rowVersion: number;
  /** Actions the server will accept from this user now. */
  allowed: Action[];
}

export function TreatmentActions({ treatmentId, treatmentNumber, riskNumber, rowVersion, allowed }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);
  const id = (name: string) => `${treatmentId}-${name}`;

  const send = (action: Action, fields: Record<string, unknown> = {}) =>
    startTransition(async () => {
      setError(null);
      const result = await progressTreatmentAction(treatmentId, riskNumber, { action, rowVersion, ...fields });
      if (!result.ok) {
        setError([result.message, ...result.issues.map((i) => i.message)].join(" "));
        return;
      }
      setOpen(null);
      router.refresh();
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
            <span className="sr-only"> {treatmentNumber}</span>
          </button>
        ))}
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {open && open !== "START" && (
        <form
          className="grid gap-2 rounded border border-line bg-surface-2 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            const data = Object.fromEntries(new FormData(e.currentTarget).entries());
            send(open, data);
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
                <p className="hint">This is your report. Someone else must validate it, and the risk rating changes only through a new approved assessment.</p>
              </div>
            </>
          )}
          {open === "CHANGE_DUE_DATE" && (
            <div>
              <label className="label" htmlFor={id("newDueDate")}>New due date</label>
              <input id={id("newDueDate")} name="newDueDate" type="date" className="input max-w-48" required />
              <p className="hint">The original due date is kept and every change is listed against the treatment.</p>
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
