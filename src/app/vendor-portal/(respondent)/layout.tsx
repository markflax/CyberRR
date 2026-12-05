import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { Alert } from "@/components/ui";
import { getContext } from "@/server/auth/session";
import { vendorPortalEnabled } from "@/server/domains/vendor/portal/config";

export default async function VendorRespondentLayout({ children }: { children: ReactNode }) {
  if (!vendorPortalEnabled()) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        <Alert tone="warning">The vendor respondent portal is not enabled in this environment.</Alert>
      </div>
    );
  }
  const ctx = await getContext();
  if (!ctx.roles.includes("VENDOR_RESPONDENT")) redirect("/login?callbackUrl=%2Fvendor-portal");

  return (
    <div className="min-h-screen bg-surface">
      <header className="border-b border-border bg-elevated px-4 py-3">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-4">
          <div>
            <p className="text-muted text-xs uppercase tracking-wide">Vendor respondent portal</p>
            <p className="font-medium">{ctx.name}</p>
          </div>
          <nav className="flex gap-3 text-sm">
            <Link className="link" href="/vendor-portal">
              Home
            </Link>
            <Link className="link" href="/vendor-portal/questionnaire">
              Questionnaire
            </Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-4xl p-4 sm:p-6">{children}</main>
    </div>
  );
}