import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { Shell } from "@/components/shell/ShellClient";
import { label } from "@/lib/format";
import {
  activeNavSections,
  activeSettingsSection,
  commandPalettePages,
  tabItems,
  type NavItem,
  type NavSection,
} from "@/lib/navigation";
import { isNavHrefEnabled } from "@/lib/modules";
import { getContext } from "@/server/auth/session";
import { can, type RequestContext } from "@/server/authz/authorize";
import { EXTERNAL_ROLES } from "@/server/authz/permissions";
import { getDb } from "@/server/db";
import { countMyExceptionApprovals } from "@/server/domains/exception/service";
import { countMyUnreadNotifications } from "@/server/domains/notification/service";
import { countMyWorkApprovalsToDecide } from "@/server/domains/workspace/service";

type NavCounts = Record<"workApprovals" | "navApprovals" | "exceptionApprovals", number>;

const visible = (ctx: RequestContext, item: NavItem) =>
  isNavHrefEnabled(item.href, item.enabled) &&
  (!item.permission || (Array.isArray(item.permission) ? item.permission.some((p) => can(ctx, p)) : can(ctx, item.permission)));

function mapItem(ctx: RequestContext, item: NavItem, counts: NavCounts) {
  const children = item.children?.filter((child) => visible(ctx, child));
  if (item.children?.length) {
    if (!children?.length) return null;
  } else if (!visible(ctx, item)) {
    return null;
  }
  return {
    label: item.label,
    href: item.href,
    count: item.countKey ? counts[item.countKey] : undefined,
    children,
    tabGroup:
      children && children.length > 0
        ? {
            label: item.label,
            parentHref: item.href,
            tabs: tabItems(item)
              .filter((c) => visible(ctx, c))
              .map((c) => ({
                label: c.label,
                href: c.href,
                count: c.countKey ? counts[c.countKey] : undefined,
              })),
          }
        : undefined,
  };
}

function filterSection(ctx: RequestContext, section: NavSection, counts: NavCounts) {
  const items = section.items.map((item) => mapItem(ctx, item, counts)).filter((i): i is NonNullable<typeof i> => !!i);
  return items.length > 0 ? { id: section.id, label: section.label, icon: section.icon, items } : null;
}

export default async function AppLayout({ children }: { children: ReactNode }) {
  const ctx = await getContext();
  if (ctx.roles.length > 0 && ctx.roles.every((r) => EXTERNAL_ROLES.includes(r))) {
    if (ctx.roles.includes("EXTERNAL_AUDITOR") && !ctx.roles.includes("VENDOR_RESPONDENT")) {
      redirect("/auditor-portal");
    }
    redirect("/vendor-portal");
  }
  const [organization, cookieStore, workApprovals, exceptionApprovals, unread] = await Promise.all([
    getDb().organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { name: true, isDemo: true } }),
    cookies(),
    countMyWorkApprovalsToDecide(ctx),
    can(ctx, "exception.securityReview") || can(ctx, "exception.accept") ? countMyExceptionApprovals(ctx) : Promise.resolve(0),
    countMyUnreadNotifications(ctx),
  ]);
  const counts: NavCounts = {
    workApprovals,
    navApprovals: workApprovals,
    exceptionApprovals,
  };

  const navSections = activeNavSections();
  const settingsSection = activeSettingsSection();
  const visibleSections = navSections.map((s) => filterSection(ctx, s, counts)).filter((s): s is NonNullable<typeof s> => !!s);
  const settings = filterSection(ctx, settingsSection, counts);

  const tabGroups = [...visibleSections, ...(settings ? [settings] : [])].flatMap((s) => s.items.map((i) => i.tabGroup).filter((g): g is NonNullable<typeof g> => !!g));

  const paletteSource: NavSection[] = [...visibleSections, ...(settings ? [settings] : [])].map((s) => ({
    id: s.id,
    label: s.label,
    icon: s.icon,
    items: s.items.map((item) => ({
      label: item.label,
      href: item.href,
      enabled: true,
      children: item.children?.map((c) => ({ label: c.label, href: c.href, enabled: true, permission: c.permission })),
    })),
  }));

  return (
    <Shell
      sections={visibleSections.map(({ id, label: sectionLabel, icon, items }) => ({
        id,
        label: sectionLabel,
        icon,
        items: items.map(({ label: itemLabel, href, count }) => ({ label: itemLabel, href, count })),
      }))}
      settings={
        settings
          ? {
              id: settings.id,
              label: settings.label,
              icon: settings.icon,
              items: settings.items.map(({ label: itemLabel, href, count }) => ({ label: itemLabel, href, count })),
            }
          : null
      }
      tabGroups={tabGroups}
      palettePages={commandPalettePages(paletteSource)}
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