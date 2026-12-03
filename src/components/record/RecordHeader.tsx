import clsx from "clsx";
import Link from "next/link";
import type { ReactNode } from "react";
import { currentTab, type RecordTab } from "@/lib/record-tabs";

/**
 * Shared record detail layout (G2, ADR-023): the header with identifier, badges, title and summary
 * fields, the record's actions, and the tab bar. Pages supply the content; the layout is the same
 * on every record.
 */

export function RecordHeader({
  identifier,
  badges,
  title,
  subtitle,
  summary,
  summaryColumns = 6,
  actions,
  sticky,
  testId,
}: {
  identifier: string;
  badges?: ReactNode;
  title: string;
  subtitle?: ReactNode;
  /** `SummaryItem` elements. */
  summary: ReactNode;
  summaryColumns?: 6 | 8;
  actions?: ReactNode;
  sticky?: boolean;
  testId?: string;
}) {
  return (
    <header className={clsx("panel mb-3 p-3", sticky && "sticky top-0 z-10")} data-testid={testId}>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs text-muted">{identifier}</span>
          {badges}
        </div>
        <h1 className="mt-1 text-lg font-semibold leading-tight">{title}</h1>
        {subtitle && <p className="mt-1 max-w-4xl text-muted">{subtitle}</p>}
      </div>
      <dl className={clsx("mt-3 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-line pt-3 md:grid-cols-4", summaryColumns === 8 ? "xl:grid-cols-8" : "xl:grid-cols-6")}>
        {summary}
      </dl>
      {actions && <div className="mt-3 border-t border-line pt-3 empty:hidden">{actions}</div>}
    </header>
  );
}

export function SummaryItem({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-[11px] uppercase tracking-wide text-muted">{name}</dt>
      <dd className="mt-0.5 font-medium">{children}</dd>
    </div>
  );
}

/** The record's tab bar. Tabs are links (`?tab=`), so every tab has an address and works without script. */
export function RecordTabs({ label, tabs, current, basePath }: { label: string; tabs: readonly RecordTab[]; current: string; basePath: string }) {
  const active = currentTab(tabs, current);
  return (
    <nav aria-label={label} className="mb-3 flex flex-wrap gap-1 border-b border-line">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={`${basePath}?tab=${t.key}`}
          aria-current={active === t.key ? "page" : undefined}
          className={clsx("-mb-px border-b-2 px-3 py-1.5", active === t.key ? "border-accent font-semibold text-fg" : "border-transparent text-muted hover:text-fg")}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
