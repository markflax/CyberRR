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

export function AuditorPortalAcceptForm({
  grantId,
  token,
  defaultName,
  email,
}: {
  grantId: string;
  token: string;
  defaultName: string;
  email: string;
}) {
  const router = useRouter();
  const [name, setName] = useState(defaultName);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  return (
    <Panel title="Accept access">
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          setPending(true);
          setMessage(null);
          try {
            await postJson("/api/v1/auditor-portal/accept", { grantId, token, inviteeName: name });
            router.push(`/login?callbackUrl=${encodeURIComponent("/auditor-portal")}&email=${encodeURIComponent(email)}`);
          } catch (err) {
            setMessage(err instanceof Error ? err.message : "Could not accept the grant");
            setPending(false);
          }
        }}
      >
        <Field name="Your name">
          <input className="input w-full" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} data-testid="auditor-accept-name" />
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