import Link from "next/link";
import type { ReactNode } from "react";

export interface FilterChip {
  text: string;
  /** The register's address with this filter removed. */
  remove: string;
}

/**
 * The shared register filter panel (G2, ADR-023): a GET form, so filters live in the address and
 * every filtered register can be bookmarked, shared and saved as a view. Filters without a form
 * control (drill-downs, sort order, the column selection) are carried as hidden fields and shown
 * as removable chips.
 */
export function FilterPanel({
  action,
  label,
  search,
  hidden,
  chips,
  children,
}: {
  action: string;
  /** Accessible name of the form, e.g. "Filter risks". */
  label: string;
  search: { value: string | undefined; placeholder: string };
  hidden: Record<string, string | undefined>;
  chips: FilterChip[];
  /** The register's filter controls. */
  children: ReactNode;
}) {
  return (
    <form method="get" action={action} className="panel mb-3 grid grid-cols-2 gap-2 p-3 md:grid-cols-4 xl:grid-cols-8" aria-label={label}>
      <div className="col-span-2">
        <label className="label" htmlFor="q">
          Search
        </label>
        <input id="q" name="q" type="search" defaultValue={search.value ?? ""} placeholder={search.placeholder} className="input" />
      </div>
      {children}
      {Object.entries(hidden).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      <div className="col-span-2 flex flex-wrap items-end gap-2 md:col-span-4 xl:col-span-8">
        <button type="submit" className="btn btn-primary">
          Apply filters
        </button>
        <Link href={action} className="btn">
          Clear all
        </Link>
        <FilterChips chips={chips} />
      </div>
    </form>
  );
}

export function FilterChips({ chips }: { chips: FilterChip[] }) {
  return chips.map((chip) => (
    <Link key={chip.text} href={chip.remove} className="btn h-7 border-accent text-accent" aria-label={`Remove filter: ${chip.text}`}>
      {chip.text} ×
    </Link>
  ));
}
