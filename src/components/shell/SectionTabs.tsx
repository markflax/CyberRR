"use client";

import clsx from "clsx";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { navHrefActive, navItemInSection, type SectionTabLink } from "@/lib/navigation";

function CountBadge({ count }: { count: number }) {
  return (
    <span className="rounded bg-moderate-bg px-1 text-[10px] font-semibold text-moderate" data-testid="nav-count">
      {count}
      <span className="sr-only"> waiting</span>
    </span>
  );
}

export interface TabGroup {
  label: string;
  parentHref: string;
  tabs: SectionTabLink[];
}

/** In-page tabs for the current nav section (UX1). Driven from the same config as the sidebar. */
export function SectionTabs({ groups }: { groups: TabGroup[] }) {
  const pathname = usePathname();
  const group = groups.find((g) =>
    navItemInSection(pathname, {
      label: g.label,
      href: g.parentHref,
      enabled: true,
      children: g.tabs.map((t) => ({ label: t.label, href: t.href, enabled: true })),
    }),
  );
  if (!group || group.tabs.length === 0) return null;
  const { label, tabs } = group;

  const matches = tabs.filter((t) => navHrefActive(pathname, t.href)).sort((a, b) => b.href.length - a.href.length);
  const activeHref = matches[0]?.href ?? null;

  return (
    <nav aria-label={`${label} sections`} className="-mt-1 mb-3 border-b border-line">
      <ul className="flex flex-wrap gap-1">
        {tabs.map((tab) => {
          const active = tab.href === activeHref;
          return (
            <li key={tab.href}>
              <Link
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={clsx(
                  "inline-flex items-center gap-1 border-b-2 px-3 py-2 text-sm",
                  active ? "border-accent font-semibold text-fg" : "border-transparent text-muted hover:border-line hover:text-fg",
                )}
              >
                {tab.label}
                {tab.count ? <CountBadge count={tab.count} /> : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}