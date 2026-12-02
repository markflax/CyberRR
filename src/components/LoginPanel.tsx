"use client";

import { signIn } from "next-auth/react";
import { useState } from "react";
import { Alert } from "@/components/ui";

interface Persona {
  email: string;
  name: string;
  title: string | null;
  roles: string;
}

export function LoginPanel({
  entra,
  dev,
  personas,
  callbackUrl,
  error,
}: {
  entra: boolean;
  dev: boolean;
  personas: Persona[];
  callbackUrl: string;
  error?: string;
}) {
  const [email, setEmail] = useState(personas[0]?.email ?? "");
  const [pending, setPending] = useState(false);

  return (
    <div className="panel space-y-4 p-4">
      {error && (
        <Alert tone="error">
          Sign-in failed. Your account may not be provisioned in this platform, or it may be inactive. Contact a system administrator.
        </Alert>
      )}

      {entra && (
        <button type="button" className="btn btn-primary w-full" disabled={pending} onClick={() => signIn("azure-ad", { callbackUrl })}>
          Sign in with Microsoft
        </button>
      )}

      {dev && (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            setPending(true);
            void signIn("dev", { email, callbackUrl });
          }}
        >
          <Alert tone="warning">Development sign-in is enabled. It is refused when the application runs in production mode.</Alert>
          <label className="label" htmlFor="persona">
            Sign in as demonstration persona
          </label>
          {personas.length === 0 ? (
            <p className="text-muted">
              No demonstration users exist. Run <code className="font-mono">npm run db:seed</code>.
            </p>
          ) : (
            <>
              <select id="persona" className="input" value={email} onChange={(e) => setEmail(e.target.value)}>
                {personas.map((p) => (
                  <option key={p.email} value={p.email}>
                    {p.name} — {p.roles}
                  </option>
                ))}
              </select>
              <button type="submit" className="btn btn-primary w-full" disabled={pending || !email}>
                {pending ? "Signing in…" : "Sign in"}
              </button>
            </>
          )}
        </form>
      )}

      {!entra && !dev && <Alert tone="error">No sign-in method is configured. Set the Microsoft Entra ID environment variables.</Alert>}
    </div>
  );
}
