"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { exceptionLifecycleAction, requestExceptionInformationAction, withdrawExceptionAction, type ExceptionLifecycleAction } from "@/app/(app)/actions";
import { Alert } from "@/components/ui";

/** What the caller may do now, decided on the server. The server checks each action again. */
export interface ExceptionActionGrants {
  edit: boolean;
  withdraw: boolean;
  requestInformation: boolean;
  startRenewal: boolean;
  withdrawRenewal: boolean;
  suspend: boolean;
  reinstate: boolean;
  revoke: boolean;
  requestClosure: boolean;
  validateClosure: boolean;
  review: boolean;
}

interface Props {
  exceptionId: string;
  exceptionNumber: string;
  rowVersion: number;
  can: ExceptionActionGrants;
  editLabel: string;
  /** Suggested next review date (YYYY-MM-DD) and the latest allowed, for the review form. */
  review?: { suggested: string; latest: string };
}

type Field =
  | { name: string; label: string; kind: "textarea"; hint: string }
  | { name: string; label: string; kind: "text"; hint: string }
  | { name: string; label: string; kind: "date"; hint: string; max?: string }
  | { name: string; label: string; kind: "select"; hint: string; options: { value: string; label: string }[] };

type FormKey = "withdraw" | "information" | ExceptionLifecycleAction;

interface FormSpec {
  button: string;
  submit: string;
  intro?: string;
  tone?: "warning";
  fields: Field[];
}

const REASON = (label: string, hint: string): Field => ({ name: "reason", label, kind: "textarea", hint: `Required, at least 10 characters. ${hint}` });

function formSpecs(review?: Props["review"]): Record<FormKey, FormSpec> {
  return {
    information: {
      button: "Request information",
      submit: "Send request",
      fields: [{ name: "question", label: "What information do you need from the requester?", kind: "textarea", hint: "Required, at least 10 characters. The request returns to the requester; if they change nothing material, review resumes where it stopped." }],
    },
    withdraw: {
      button: "Withdraw",
      submit: "Withdraw exception",
      fields: [{ name: "rationale", label: "Why is the request being withdrawn?", kind: "textarea", hint: "Required, at least 10 characters. Withdrawal is final and cancels any pending approvals." }],
    },
    startRenewal: {
      button: "Request renewal",
      submit: "Start renewal",
      intro: "A renewal is a new request for a further period. It is reviewed and approved like the original, the authorization is not extended while it is pending, and the original dates and cumulative age are kept.",
      fields: [
        { name: "justification", label: "Why is more time needed?", kind: "textarea", hint: "Required, at least 20 characters." },
        { name: "progressSummary", label: "Remediation progress since the last authorization", kind: "textarea", hint: "Required, at least 20 characters. Next, update the request in the wizard and propose the new expiration date." },
      ],
    },
    withdrawRenewal: {
      button: "Withdraw renewal",
      submit: "Withdraw renewal",
      fields: [REASON("Why is the renewal being withdrawn?", "The current authorization is unchanged.")],
    },
    suspend: {
      button: "Suspend",
      submit: "Suspend exception",
      tone: "warning",
      intro: "A suspended exception is not a valid authorization. Its expiration date does not change, so time suspended is not added back.",
      fields: [REASON("Why is the exception being suspended?", "Recorded in the audit history and shown on the exception.")],
    },
    reinstate: {
      button: "Reinstate",
      submit: "Reinstate exception",
      fields: [REASON("Why can the exception be reinstated?", "The authorization resumes until its unchanged expiration date.")],
    },
    revoke: {
      button: "Revoke",
      submit: "Revoke exception",
      tone: "warning",
      intro: "Revocation is final. The authorization ends today, every running or future authorization period is terminated, and any open renewal is cancelled.",
      fields: [REASON("Why is the exception being revoked?", "Recorded in the audit history and shown on the exception.")],
    },
    requestClosure: {
      button: "Request closure",
      submit: "Request closure",
      intro: "Closure confirms the deviation has been remediated. Someone independent of you, the requester and the exception owner validates it before the exception is closed.",
      fields: [
        { name: "summary", label: "What was done to remediate the deviation?", kind: "textarea", hint: "Required, at least 10 characters." },
        { name: "evidence", label: "Evidence of remediation", kind: "text", hint: "Required. A reference, ticket or document identifier the validator can check. Not verified by the platform." },
      ],
    },
    validateClosure: {
      button: "Validate closure",
      submit: "Record validation",
      fields: [
        {
          name: "decision",
          label: "Decision",
          kind: "select",
          hint: "Close ends the exception and terminates its authorization. Return sends the request back to the status it came from.",
          options: [
            { value: "", label: "Select" },
            { value: "CLOSE", label: "Close: remediation is verified" },
            { value: "RETURN", label: "Return: remediation is not verified" },
          ],
        },
        { name: "note", label: "Validation note", kind: "textarea", hint: "Required, at least 10 characters. Say what you checked." },
      ],
    },
    review: {
      button: "Record review",
      submit: "Record review",
      fields: [
        {
          name: "outcome",
          label: "Outcome",
          kind: "select",
          hint: "",
          options: [
            { value: "", label: "Select" },
            { value: "CONTINUE", label: "Continue: controls and remediation on track" },
            { value: "ACTION_REQUIRED", label: "Action required" },
            { value: "RECOMMEND_CLOSURE", label: "Recommend closure" },
            { value: "RECOMMEND_REVOCATION", label: "Recommend revocation" },
          ],
        },
        { name: "notes", label: "Review notes", kind: "textarea", hint: "Required, at least 10 characters." },
        {
          name: "nextReviewDate",
          label: "Next review date",
          kind: "date",
          max: review?.latest,
          hint: review ? `Leave blank for ${review.suggested}, the category's review frequency. No later than the expiration date, ${review.latest}.` : "",
        },
      ],
    },
  };
}

const ORDER: FormKey[] = ["information", "withdraw", "startRenewal", "withdrawRenewal", "review", "requestClosure", "validateClosure", "suspend", "reinstate", "revoke"];
const GRANT: Record<FormKey, keyof ExceptionActionGrants> = {
  information: "requestInformation",
  withdraw: "withdraw",
  startRenewal: "startRenewal",
  withdrawRenewal: "withdrawRenewal",
  suspend: "suspend",
  reinstate: "reinstate",
  revoke: "revoke",
  requestClosure: "requestClosure",
  validateClosure: "validateClosure",
  review: "review",
};

export function ExceptionActions({ exceptionId, exceptionNumber, rowVersion, can, editLabel, review }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<FormKey | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const specs = formSpecs(review);
  const available = ORDER.filter((k) => can[GRANT[k]]);

  const toggle = (which: FormKey) => {
    setOpen(open === which ? null : which);
    setValues({});
    setError(null);
  };

  const submit = (key: FormKey) =>
    startTransition(async () => {
      setError(null);
      const input = { rowVersion, ...values };
      const result =
        key === "withdraw"
          ? await withdrawExceptionAction(exceptionId, input)
          : key === "information"
            ? await requestExceptionInformationAction(exceptionId, input)
            : await exceptionLifecycleAction(key, exceptionId, input);
      if (!result.ok) {
        setError([result.message, ...result.issues.map((i) => i.message)].join(" "));
        return;
      }
      setOpen(null);
      setValues({});
      if (key === "startRenewal") router.push(`/exceptions/${exceptionNumber}/edit`);
      else router.refresh();
    });

  if (!can.edit && available.length === 0) return null;
  const spec = open ? specs[open] : null;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {can.edit && (
          <Link className="btn btn-primary" href={`/exceptions/${exceptionNumber}/edit`}>
            {editLabel}
          </Link>
        )}
        {available.map((k) => (
          <button key={k} type="button" className="btn" aria-expanded={open === k} onClick={() => toggle(k)}>
            {specs[k].button}
          </button>
        ))}
      </div>
      {open && spec && (
        <form
          className="max-w-2xl space-y-2 rounded border border-line p-3"
          aria-label={spec.button}
          onSubmit={(e) => {
            e.preventDefault();
            submit(open);
          }}
        >
          {spec.intro && <Alert tone={spec.tone ?? "info"}>{spec.intro}</Alert>}
          {spec.fields.map((f) => {
            const id = `exception-action-${f.name}`;
            const value = values[f.name] ?? "";
            const set = (v: string) => setValues((prev) => ({ ...prev, [f.name]: v }));
            return (
              <div key={f.name}>
                <label className="label" htmlFor={id}>{f.label}</label>
                {f.kind === "textarea" && <textarea id={id} rows={3} className="input" value={value} onChange={(e) => set(e.target.value)} />}
                {f.kind === "text" && <input id={id} className="input" value={value} onChange={(e) => set(e.target.value)} />}
                {f.kind === "date" && <input id={id} type="date" className="input" value={value} max={f.max} onChange={(e) => set(e.target.value)} />}
                {f.kind === "select" && (
                  <select id={id} className="input" value={value} onChange={(e) => set(e.target.value)}>
                    {f.options.map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                )}
                {f.hint && <p className="hint">{f.hint}</p>}
              </div>
            );
          })}
          <div className="flex gap-2">
            <button type="submit" className="btn btn-primary" disabled={pending}>
              {pending ? "Saving…" : spec.submit}
            </button>
            <button type="button" className="btn" onClick={() => setOpen(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}
