import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { Shell } from "@/components/shell/ShellClient";
import { label } from "@/lib/format";
import { NAVIGATION, type NavItem } from "@/lib/navigation";
import { getContext } from "@/server/auth/session";
import { can, type RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { countMyExceptionApprovals } from "@/server/domains/exception/service";
import { countMyUnreadNotifications } from "@/server/domains/notification/service";

const visible = (ctx: RequestContext, item: NavItem) =>
  item.enabled && (!item.permission || (Array.isArray(item.permission) ? item.permission.some((p) => can(ctx, p)) : can(ctx, item.permission)));

export default async function AppLayout({ children }: { children: ReactNode }) {
  const ctx = await getContext();
  const [organization, cookieStore] = await Promise.all([
    getDb().organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { name: true, isDemo: true } }),
    cookies(),
  ]);

  const [exceptionApprovals, unread] = await Promise.all([
    can(ctx, "exception.securityReview") || can(ctx, "exception.accept") ? countMyExceptionApprovals(ctx) : Promise.resolve(0),
    countMyUnreadNotifications(ctx),
  ]);
  const counts = { exceptionApprovals };

  // Navigation is filtered for convenience only. Every page and action re-checks authorization on the server.
  const groups = NAVIGATION.map((group) => ({
    label: group.label,
    items: group.items
      .filter((item) => visible(ctx, item))
      .map((item) => ({
        label: item.label,
        href: item.href,
        children: item.children
          ?.filter((child) => visible(ctx, child))
          .map((child) => ({ label: child.label, href: child.href, count: child.countKey ? counts[child.countKey] : undefined })),
      })),
  })).filter((group) => group.items.length > 0);

  return (
    <Shell
      groups={groups}
      user={{ name: ctx.name, roles: ctx.roles.map(label).join(", ") }}
      organization={organization.name}
      isDemo={organization.isDemo}
      dark={cookieStore.get("theme")?.value === "dark"}
      unread={unread}
    >
      {children}
    </Shell>
  );
}
