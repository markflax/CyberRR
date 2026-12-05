"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Field, Panel } from "@/components/ui";

async function postJson(path: string, body: unknown) {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as { data?: unknown; error?: { message?: string } };
  if (!res.ok) throw new Error(json.error?.message ?? "Request failed");
  return json.data;
}

export function VendorPortalAcceptForm({
  invitationId,
  token,
  defaultName,
  email,
}: {
  invitationId: string;
  token: string;
  defaultName: string;
  email: string;
}) {
  const router = useRouter();
  const [name, setName] = useState(defaultName);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  return (
    <Panel title="Accept invitation">
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          setPending(true);
          setMessage(null);
          try {
            await postJson("/api/v1/vendor-portal/accept", { invitationId, token, inviteeName: name });
            router.push(`/login?callbackUrl=${encodeURIComponent("/vendor-portal")}&email=${encodeURIComponent(email)}`);
          } catch (err) {
            setMessage(err instanceof Error ? err.message : "Could not accept invitation");
            setPending(false);
          }
        }}
      >
        <Field name="Your name">
          <input className="input w-full" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} data-testid="portal-accept-name" />
        </Field>
        <p className="text-muted text-sm">You will sign in as {email} after accepting.</p>
        {message && <p className="text-danger">{message}</p>}
        <button className="btn btn-primary" type="submit" disabled={pending}>
          Accept and continue to sign-in
        </button>
      </form>
    </Panel>
  );
}

type Section = {
  title: string;
  questions: {
    questionKey: string;
    prompt: string;
    questionType: string;
    required: boolean;
    value: unknown;
    rowVersion?: number;
    providedByVendorNotVerified: boolean;
  }[];
};

export function VendorPortalQuestionnaire({
  sections,
  invitationRowVersion,
  submitted,
}: {
  sections: Section[];
  invitationRowVersion: number;
  submitted: boolean;
}) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const s of sections) {
      for (const q of s.questions) {
        if (q.value !== null && q.value !== undefined) initial[q.questionKey] = String(q.value);
      }
    }
    return initial;
  });

  if (submitted) {
    return <p className="text-muted">You submitted this questionnaire. The organization will review your responses.</p>;
  }

  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        setMessage(null);
        try {
          await postJson("/api/v1/vendor-portal/submit", { rowVersion: invitationRowVersion });
          router.refresh();
        } catch (err) {
          setMessage(err instanceof Error ? err.message : "Could not submit");
        }
      }}
    >
      {sections.map((section) => (
        <Panel key={section.title} title={section.title}>
          <ul className="stack">
            {section.questions.map((q) => (
              <li key={q.questionKey}>
                <Field name={q.prompt}>
                  {q.questionType === "BOOLEAN" ? (
                    <select
                      className="input w-full"
                      value={values[q.questionKey] ?? ""}
                      required={q.required}
                      onChange={async (e) => {
                        const value = e.target.value === "true";
                        setValues((v) => ({ ...v, [q.questionKey]: String(value) }));
                        await postJson("/api/v1/vendor-portal/responses", {
                          questionKey: q.questionKey,
                          value,
                          ...(q.rowVersion != null ? { rowVersion: q.rowVersion } : {}),
                        });
                        router.refresh();
                      }}
                      data-testid={`portal-q-${q.questionKey}`}
                    >
                      <option value="">Select…</option>
                      <option value="true">Yes</option>
                      <option value="false">No</option>
                    </select>
                  ) : (
                    <textarea
                      className="input w-full min-h-24"
                      value={values[q.questionKey] ?? ""}
                      required={q.required}
                      onBlur={async (e) => {
                        const value = e.target.value;
                        await postJson("/api/v1/vendor-portal/responses", {
                          questionKey: q.questionKey,
                          value,
                          ...(q.rowVersion != null ? { rowVersion: q.rowVersion } : {}),
                        });
                        router.refresh();
                      }}
                      onChange={(e) => setValues((v) => ({ ...v, [q.questionKey]: e.target.value }))}
                      data-testid={`portal-q-${q.questionKey}`}
                    />
                  )}
                </Field>
                {q.providedByVendorNotVerified && <p className="text-muted text-xs">Provided by vendor, not verified</p>}
              </li>
            ))}
          </ul>
        </Panel>
      ))}
      {message && <p className="text-danger">{message}</p>}
      <button className="btn btn-primary" type="submit" data-testid="portal-submit">
        Submit questionnaire to organization
      </button>
    </form>
  );
}

export function VendorPortalFollowUpAnswerForm({ followUpId, rowVersion }: { followUpId: string; rowVersion: number }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        setMessage(null);
        try {
          await postJson("/api/v1/vendor-portal/follow-ups/answer", { followUpId, responseNote: note, rowVersion });
          router.refresh();
        } catch (err) {
          setMessage(err instanceof Error ? err.message : "Could not save");
        }
      }}
    >
      <Field name="Your response">
        <textarea className="input w-full min-h-20" value={note} onChange={(e) => setNote(e.target.value)} required minLength={10} />
      </Field>
      {message && <p className="text-danger">{message}</p>}
      <button className="btn btn-secondary" type="submit">
        Send response
      </button>
    </form>
  );
}