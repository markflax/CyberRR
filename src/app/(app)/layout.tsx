import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { Shell } from "@/components/shell/ShellClient";
import { label } from "@/lib/format";
import { NAVIGATION } from "@/lib/navigation";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { getDb } from "@/server/db";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const ctx = await getContext();
  const [organization, cookieStore] = await Promise.all([
    getDb().organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { name: true, isDemo: true } }),
    cookies(),
  ]);

  // Navigation is filtered for convenience only. Every page and action re-checks authorization on the server.
  const groups = NAVIGATION.map((group) => ({
    label: group.label,
    items: group.items
      .filter((item) => item.enabled && (!item.permission || can(ctx, item.permission)))
      .map(({ label: itemLabel, href }) => ({ label: itemLabel, href })),
  })).filter((group) => group.items.length > 0);

  return (
    <Shell
      groups={groups}
      user={{ name: ctx.name, roles: ctx.roles.map(label).join(", ") }}
      organization={organization.name}
      isDemo={organization.isDemo}
      dark={cookieStore.get("theme")?.value === "dark"}
    >
      {children}
    </Shell>
  );
}
