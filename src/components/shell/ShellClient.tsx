"use client";

import clsx from "clsx";
import { Bell, ChevronDown, ChevronRight, LogOut, Moon, PanelLeftClose, PanelLeftOpen, Sun } from "lucide-react";
import { signOut } from "next-auth/react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { CommandPalette } from "./CommandPalette";

interface NavLink {
  label: string;
  href: string;
  count?: number;
}
interface NavEntry extends NavLink {
  children?: NavLink[];
}
interface NavGroup {
  label: string;
  items: NavEntry[];
}

const linkClass = (active: boolean) =>
  clsx("block border-l-2 px-3 py-1.5", active ? "border-accent bg-surface-2 font-semibold text-fg" : "border-transparent text-muted hover:bg-surface-2 hover:text-fg");

/** The first path segment under which a parent's sub-items live, e.g. "/exceptions". */
const sectionOf = (href: string) => `/${href.split("/")[1] ?? ""}`;

const KEY = "crip.sidebar.collapsed";
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const readCollapsed = () => window.localStorage.getItem(KEY) === "1";

function setCollapsed(value: boolean) {
  window.localStorage.setItem(KEY, value ? "1" : "0");
  listeners.forEach((fn) => fn());
}

export function Shell({
  groups,
  user,
  organization,
  isDemo,
  dark,
  unread,
  children,
}: {
  groups: NavGroup[];
  user: { name: string; roles: string };
  organization: string;
  isDemo: boolean;
  dark: boolean;
  /** Unread notifications for the signed-in person. */
  unread: number;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const collapsed = useSyncExternalStore(subscribe, readCollapsed, () => false);
  const pages = groups.flatMap((g) =>
    g.items.flatMap((item) => [{ label: item.label, href: item.href }, ...(item.children ?? []).map((c) => ({ label: `${item.label} › ${c.label}`, href: c.href }))]),
  ).filter((p, i, all) => all.findIndex((q) => q.href === p.href) === i);

  function toggleTheme() {
    const next = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", next);
    document.cookie = `theme=${next ? "dark" : "light"}; path=/; max-age=31536000; samesite=lax`;
    router.refresh();
  }

  return (
    <div className="flex min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:bg-surface focus:p-2">
        Skip to content
      </a>
      <nav
        aria-label="Primary"
        className={clsx("sticky top-0 flex h-screen shrink-0 flex-col border-r border-line bg-surface", collapsed ? "w-12" : "w-56")}
      >
        <div className="flex h-11 items-center justify-between border-b border-line px-2">
          {!collapsed && <span className="truncate px-1 text-[13px] font-semibold">Cyber Risk Platform</span>}
          <button
            type="button"
            className="btn h-7 w-7 px-0"
            onClick={() => setCollapsed(!collapsed)}
            aria-label={collapsed ? "Expand navigation" : "Collapse navigation"}
            aria-expanded={!collapsed}
          >
            {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
          </button>
        </div>
        {!collapsed && (
          <div className="flex-1 overflow-y-auto py-2">
            {groups.map((group) => (
              <div key={group.label} className="mb-2">
                <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted">{group.label}</div>
                <ul>
                  {group.items.map((item) =>
                    item.children && item.children.length > 0 ? (
                      <NavParent key={item.href} item={item as NavEntry & { children: NavLink[] }} pathname={pathname} />
                    ) : (
                      <li key={item.href}>
                        <Link href={item.href} aria-current={isActive(pathname, item.href) ? "page" : undefined} className={linkClass(isActive(pathname, item.href))}>
                          {item.label}
                        </Link>
                      </li>
                    ),
                  )}
                </ul>
              </div>
            ))}
          </div>
        )}
      </nav>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex h-11 items-center gap-3 border-b border-line bg-surface px-3">
          <CommandPalette pages={pages} />
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden text-right leading-tight sm:block">
              <span className="block font-medium">{user.name}</span>
              <span className="block text-[11px] text-muted">
                {user.roles} · {organization}
              </span>
            </span>
            <Link
              href="/notifications"
              className="btn relative h-7 w-7 px-0"
              aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications, none unread"}
              data-testid="notification-bell"
            >
              <Bell size={15} aria-hidden />
              {unread > 0 && (
                <span className="absolute -right-1.5 -top-1.5 rounded-full border border-critical/40 bg-critical-bg px-1 text-[10px] font-semibold leading-4 text-critical" data-testid="notification-badge">
                  {unread > 99 ? "99+" : unread}
                </span>
              )}
            </Link>
            <button type="button" className="btn h-7 w-7 px-0" onClick={toggleTheme} aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}>
              {dark ? <Sun size={15} /> : <Moon size={15} />}
            </button>
            <button type="button" className="btn h-7" onClick={() => signOut({ callbackUrl: "/login" })}>
              <LogOut size={14} aria-hidden /> Sign out
            </button>
          </div>
        </header>
        {isDemo && (
          <div role="note" className="border-b border-moderate/40 bg-moderate-bg px-3 py-1 text-xs font-medium text-moderate">
            Demonstration organization. All risks, people, controls and findings shown are fictional and are not actual organizational findings.
          </div>
        )}
        <main id="main" className="min-w-0 flex-1 p-4">
          {children}
        </main>
      </div>
    </div>
  );
}

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * A parent item with one level of sub-items. Expanded while the current page is in its section,
 * otherwise toggled by the person. Within the section, a page that matches no sub-item (an
 * individual record) highlights the parent's default sub-item.
 */
function CountBadge({ count }: { count: number }) {
  return (
    <span className="rounded bg-moderate-bg px-1 text-[10px] font-semibold text-moderate" data-testid="nav-count">
      {count}
      <span className="sr-only"> waiting</span>
    </span>
  );
}

function NavParent({ item, pathname }: { item: NavEntry & { children: NavLink[] }; pathname: string }) {
  // A blade's tabs can live in several sections (for example /controls, /policies and /evidence).
  const inSection = [item.href, ...item.children.map((c) => c.href)].some((href) => isActive(pathname, sectionOf(href)));
  const [open, setOpen] = useState(false);
  const expanded = inSection || open;
  const matches = item.children.filter((c) => isActive(pathname, c.href)).sort((a, b) => b.href.length - a.href.length);
  const activeHref = matches[0]?.href ?? (inSection ? item.href : null);
  const listId = `nav-${item.href.replaceAll("/", "-")}`;
  const waiting = item.children.reduce((sum, c) => sum + (c.count ?? 0), 0);
  return (
    <li>
      <button
        type="button"
        className={clsx("flex w-full items-center gap-1 border-l-2 px-3 py-1.5 text-left", inSection ? "border-transparent font-semibold text-fg" : "border-transparent text-muted hover:bg-surface-2 hover:text-fg")}
        aria-expanded={expanded}
        aria-controls={listId}
        onClick={() => setOpen(!open)}
        disabled={inSection}
      >
        <span className="flex-1">{item.label}</span>
        {!expanded && waiting > 0 && <CountBadge count={waiting} />}
        {expanded ? <ChevronDown size={13} aria-hidden /> : <ChevronRight size={13} aria-hidden />}
      </button>
      {expanded && (
        <ul id={listId} aria-label={item.label}>
          {item.children.map((child) => {
            const active = child.href === activeHref;
            return (
              <li key={child.href}>
                <Link href={child.href} aria-current={active ? "page" : undefined} className={clsx(linkClass(active), "flex items-center gap-2 pl-6")}>
                  <span className="flex-1">{child.label}</span>
                  {child.count ? <CountBadge count={child.count} /> : null}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}
