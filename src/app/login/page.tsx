import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginPanel } from "@/components/LoginPanel";
import { roleLabel } from "@/lib/roles";
import { devLoginEnabled, entraConfig } from "@/server/auth/config";
import { getOptionalContext } from "@/server/auth/session";
import { allModulesEnabled } from "@/lib/modules";
import { getDb } from "@/server/db";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

/** Only same-origin relative paths are accepted as a post-sign-in destination. */
function safeCallback(value: string | undefined): string {
  const fallback = allModulesEnabled() ? "/dashboard" : "/home";
  return value && value.startsWith("/") && !value.startsWith("//") && !value.includes("\\") ? value : fallback;
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ callbackUrl?: string; error?: string }> }) {
  const params = await searchParams;
  const callbackUrl = safeCallback(params.callbackUrl);
  if (await getOptionalContext()) redirect(callbackUrl);

  const dev = devLoginEnabled();
  // Personas are listed only for development sign-in, which is unavailable in production.
  const personas = dev
    ? (
        await getDb().user.findMany({
          where: { isActive: true, organization: { isDemo: true } },
          orderBy: { name: "asc" },
          select: { email: true, name: true, title: true, roles: { select: { role: true } } },
        })
      ).map((u) => ({ email: u.email, name: u.name, title: u.title, roles: u.roles.map((r) => roleLabel(r.role)).join(", ") }))
    : [];

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center p-6">
      <h1 className="text-xl font-semibold">Cyber Risk Platform</h1>
      <p className="mb-4 mt-1 text-muted">Enterprise cyber risk intelligence and governance</p>
      <LoginPanel entra={!!entraConfig()} dev={dev} personas={personas} callbackUrl={callbackUrl} error={params.error} />
    </main>
  );
}
