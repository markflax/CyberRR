"use client";

import clsx from "clsx";
import { LogOut, Moon, PanelLeftClose, PanelLeftOpen, Search, Sun } from "lucide-react";
import { signOut } from "next-auth/react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useSyncExternalStore, type ReactNode } from "react";

interface NavGroup {
  label: string;
  items: { label: string; href: string }[];
}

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
  children,
}: {
  groups: NavGroup[];
  user: { name: string; roles: string };
  organization: string;
  isDemo: boolean;
  dark: boolean;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const collapsed = useSyncExternalStore(subscribe, readCollapsed, () => false);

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
                  {group.items.map((item) => {
                    const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                    return (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          aria-current={active ? "page" : undefined}
                          className={clsx(
                            "block border-l-2 px-3 py-1.5",
                            active ? "border-accent bg-surface-2 font-semibold text-fg" : "border-transparent text-muted hover:bg-surface-2 hover:text-fg",
                          )}
                        >
                          {item.label}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        )}
      </nav>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex h-11 items-center gap-3 border-b border-line bg-surface px-3">
          <form action="/risks" role="search" className="relative w-full max-w-sm">
            <Search size={14} className="pointer-events-none absolute left-2 top-2 text-muted" aria-hidden />
            <input name="q" type="search" aria-label="Search risks by identifier, title or statement" placeholder="Search risks…" className="input h-7 pl-7" />
          </form>
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden text-right leading-tight sm:block">
              <span className="block font-medium">{user.name}</span>
              <span className="block text-[11px] text-muted">
                {user.roles} · {organization}
              </span>
            </span>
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
