"use client";

import clsx from "clsx";
import type { LucideIcon } from "lucide-react";
import {
  Bell,
  Building2,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Home,
  Landmark,
  LogOut,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Scale,
  Settings,
  Shield,
  Sparkles,
  Sun,
} from "lucide-react";
import type { NavSectionIcon } from "@/lib/navigation";
import { signOut } from "next-auth/react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useSyncExternalStore, type ReactNode } from "react";
import { navHrefActive, navItemInSection } from "@/lib/navigation";
import { CommandPalette } from "./CommandPalette";
import { SectionTabs, type TabGroup } from "./SectionTabs";
import type { PalettePage } from "@/lib/navigation";

interface NavLink {
  label: string;
  href: string;
  count?: number;
}
interface NavEntry extends NavLink {
  children?: never;
}

interface ShellSection {
  id: string;
  label: string;
  icon: NavSectionIcon;
  items: NavEntry[];
}

const SECTION_ICONS: Record<NavSectionIcon, LucideIcon> = {
  home: Home,
  shield: Shield,
  clipboard: ClipboardCheck,
  building: Building2,
  scale: Scale,
  landmark: Landmark,
  sparkles: Sparkles,
  settings: Settings,
};

const linkClass = (active: boolean) =>
  clsx("flex items-center gap-2 border-l-2 px-3 py-1.5", active ? "border-accent bg-surface-2 font-semibold text-fg" : "border-transparent text-muted hover:bg-surface-2 hover:text-fg");

const RAIL_KEY = "crip.sidebar.collapsed";
const sectionKey = (id: string) => `crip.nav.section.${id}.collapsed`;

const sidebarListeners = new Set<() => void>();
const subscribeSidebar = (fn: () => void) => {
  sidebarListeners.add(fn);
  return () => sidebarListeners.delete(fn);
};
const readCollapsed = () => (typeof window !== "undefined" ? window.localStorage.getItem(RAIL_KEY) === "1" : false);

function setRailCollapsed(value: boolean) {
  window.localStorage.setItem(RAIL_KEY, value ? "1" : "0");
  sidebarListeners.forEach((fn) => fn());
}

function useSectionCollapsed(sectionId: string, defaultExpanded: boolean) {
  const key = sectionKey(sectionId);
  const subscribe = (fn: () => void) => {
    const handler = () => fn();
    window.addEventListener("storage", handler);
    return () => window.removeEventListener("storage", handler);
  };
  const read = () => {
    const v = window.localStorage.getItem(key);
    if (v === null) return !defaultExpanded;
    return v === "1";
  };
  const collapsed = useSyncExternalStore(subscribe, read, () => !defaultExpanded);
  const set = (next: boolean) => {
    window.localStorage.setItem(key, next ? "1" : "0");
    window.dispatchEvent(new Event("storage"));
  };
  return [collapsed, set] as const;
}

export function Shell({
  sections,
  settings,
  tabGroups,
  palettePages,
  user,
  organization,
  isDemo,
  dark,
  unread,
  children,
}: {
  sections: ShellSection[];
  settings: ShellSection | null;
  tabGroups: TabGroup[];
  palettePages: PalettePage[];
  user: { name: string; roles: string };
  organization: string;
  isDemo: boolean;
  dark: boolean;
  unread: number;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const collapsed = useSyncExternalStore(subscribeSidebar, readCollapsed, () => false);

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
            onClick={() => setRailCollapsed(!collapsed)}
            aria-label={collapsed ? "Expand navigation" : "Collapse navigation"}
            aria-expanded={!collapsed}
          >
            {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
          </button>
        </div>
        <div className="flex flex-1 flex-col overflow-y-auto py-2">
          <div className="flex-1">
            {sections.map((section) => (
              <NavSectionBlock key={section.id} section={section} pathname={pathname} collapsedRail={collapsed} />
            ))}
          </div>
          {settings && settings.items.length > 0 && (
            <div className="mt-auto border-t border-line pt-2">
              <NavSectionBlock section={settings} pathname={pathname} collapsedRail={collapsed} />
            </div>
          )}
        </div>
      </nav>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex h-11 items-center gap-3 border-b border-line bg-surface px-3">
          <CommandPalette pages={palettePages} />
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
          {tabGroups.length > 0 && <SectionTabs groups={tabGroups} />}
          {children}
        </main>
      </div>
    </div>
  );
}

function CountBadge({ count }: { count: number }) {
  return (
    <span className="ml-auto rounded bg-moderate-bg px-1 text-[10px] font-semibold text-moderate" data-testid="nav-count">
      {count}
      <span className="sr-only"> waiting</span>
    </span>
  );
}

function NavSectionBlock({ section, pathname, collapsedRail }: { section: ShellSection; pathname: string; collapsedRail: boolean }) {
  const inSection = section.items.some((item) => navItemInSection(pathname, { label: item.label, href: item.href, enabled: true }));
  const [collapsed, setCollapsed] = useSectionCollapsed(section.id, inSection);
  const expanded = !collapsed;
  const SectionIcon = SECTION_ICONS[section.icon];
  const listId = `nav-section-${section.id}`;

  if (collapsedRail) {
    return (
      <ul className="mb-2 space-y-0.5">
        {section.items.map((item) => {
          const Icon = SectionIcon;
          const active = navHrefActive(pathname, item.href);
          return (
            <li key={item.href}>
              <Link href={item.href} title={item.label} aria-label={item.label} aria-current={active ? "page" : undefined} className={clsx("flex justify-center py-2", active ? "bg-surface-2 text-fg" : "text-muted hover:bg-surface-2 hover:text-fg")}>
                <Icon size={18} aria-hidden />
              </Link>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div className="mb-2">
      <button
        type="button"
        className="flex w-full items-center gap-1 px-3 py-1 text-left text-[10px] font-semibold uppercase tracking-wider text-muted hover:text-fg"
        aria-expanded={expanded}
        aria-controls={listId}
        onClick={() => setCollapsed(!collapsed)}
      >
        <SectionIcon size={12} aria-hidden />
        <span className="flex-1">{section.label}</span>
        {expanded ? <ChevronDown size={12} aria-hidden /> : <ChevronRight size={12} aria-hidden />}
      </button>
      {expanded && (
        <ul id={listId}>
          {section.items.map((item) => {
            const active = navHrefActive(pathname, item.href) || navItemInSection(pathname, { label: item.label, href: item.href, enabled: true });
            return (
              <li key={item.href}>
                <Link href={item.href} aria-current={active ? "page" : undefined} className={linkClass(active)}>
                  <span className="flex-1">{item.label}</span>
                  {item.count ? <CountBadge count={item.count} /> : null}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}