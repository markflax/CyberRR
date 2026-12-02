"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { requestExceptionInformationAction, withdrawExceptionAction } from "@/app/(app)/actions";
import { Alert } from "@/components/ui";

interface Props {
  exceptionId: string;
  exceptionNumber: string;
  rowVersion: number;
  /** What the caller may do now, decided on the server. */
  can: { edit: boolean; withdraw: boolean; requestInformation: boolean };
  editLabel: string;
}

export function ExceptionActions({ exceptionId, exceptionNumber, rowVersion, can, editLabel }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<"withdraw" | "information" | null>(null);
  const [text, setText] = useState("");

  const act = (fn: () => Promise<{ ok: true } | { ok: false; message: string; issues: { message: string }[] }>) =>
    startTransition(async () => {
      setError(null);
      const result = await fn();
      if (!result.ok) setError([result.message, ...result.issues.map((i) => i.message)].join(" "));
      else {
        setOpen(null);
        setText("");
        router.refresh();
      }
    });
  const toggle = (which: "withdraw" | "information") => {
    setOpen(open === which ? null : which);
    setText("");
    setError(null);
  };

  if (!can.edit && !can.withdraw && !can.requestInformation) return null;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {can.edit && (
          <Link className="btn btn-primary" href={`/exceptions/${exceptionNumber}/edit`}>
            {editLabel}
          </Link>
        )}
        {can.requestInformation && (
          <button type="button" className="btn" aria-expanded={open === "information"} onClick={() => toggle("information")}>
            Request information
          </button>
        )}
        {can.withdraw && (
          <button type="button" className="btn" aria-expanded={open === "withdraw"} onClick={() => toggle("withdraw")}>
            Withdraw
          </button>
        )}
      </div>
      {open && (
        <div className="max-w-2xl space-y-2 rounded border border-line p-3">
          <label className="label" htmlFor="exception-action-text">
            {open === "withdraw" ? "Why is the request being withdrawn?" : "What information do you need from the requester?"}
          </label>
          <textarea id="exception-action-text" rows={3} className="input" value={text} onChange={(e) => setText(e.target.value)} />
          <p className="hint">
            {open === "withdraw"
              ? "Required, at least 10 characters. Withdrawal is final and cancels any pending approvals."
              : "Required, at least 10 characters. The request returns to the requester; if they change nothing material, review resumes where it stopped."}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              className="btn btn-primary"
              disabled={pending}
              onClick={() =>
                act(() =>
                  open === "withdraw"
                    ? withdrawExceptionAction(exceptionId, { rowVersion, rationale: text })
                    : requestExceptionInformationAction(exceptionId, { rowVersion, question: text }),
                )
              }
            >
              {pending ? "Saving…" : open === "withdraw" ? "Withdraw exception" : "Send request"}
            </button>
            <button type="button" className="btn" onClick={() => setOpen(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}
