import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { Alert } from "@/components/ui";
import { getContext } from "@/server/auth/session";
import { auditorAccessEnabled } from "@/server/domains/audit-engagement/config";

export default async function AuditorPortalLayout({ children }: { children: ReactNode }) {
  if (!auditorAccessEnabled()) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        <Alert tone="warning">External auditor access is not enabled in this environment.</Alert>
      </div>
    );
  }
  const ctx = await getContext();
  if (!ctx.roles.includes("EXTERNAL_AUDITOR")) redirect("/login?callbackUrl=%2Fauditor-portal");

  return (
    <div className="min-h-screen bg-surface">
      <header className="border-b border-border bg-elevated px-4 py-3">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-4">
          <div>
            <p className="text-muted text-xs uppercase tracking-wide">External auditor portal</p>
            <p className="font-medium">{ctx.name}</p>
          </div>
          <nav className="flex gap-3 text-sm">
            <Link className="link" href="/auditor-portal">
              Home
            </Link>
            <Link className="link" href="/auditor-portal/requests">
              Requests
            </Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-4xl p-4 sm:p-6">{children}</main>
    </div>
  );
}