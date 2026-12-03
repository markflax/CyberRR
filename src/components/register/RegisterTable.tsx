import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import type { RegisterColumn } from "@/lib/register";

/**
 * The shared register results panel (G2, ADR-023): count, page, sortable column headers for the
 * visible columns, rows and pagination. Sorting and paging are links, so the address is always the
 * whole state of the register.
 */
export function RegisterTable<R>({
  noun,
  total,
  page,
  totalPages,
  columns,
  sort,
  dir,
  hrefFor,
  rows,
  rowKey,
  cell,
  empty,
  select,
}: {
  /** Singular and plural nouns for the count, e.g. ["risk", "risks"]. */
  noun: readonly [string, string];
  total: number;
  page: number;
  totalPages: number;
  /** The visible columns, in order. */
  columns: readonly RegisterColumn[];
  sort: string;
  dir: "asc" | "desc";
  /** The register's address with the given parameters changed. */
  hrefFor: (overrides: Record<string, string | number | undefined>) => string;
  rows: readonly R[];
  rowKey: (row: R) => string;
  /** The `<td>` for one column of one row. */
  cell: (row: R, key: string) => ReactNode;
  /** Shown when nothing matches. */
  empty: ReactNode;
  /** Row checkboxes for a bulk action. They join the form with id `form` and submit `name=value(row)`. */
  select?: { form: string; name: string; value: (row: R) => string; label: (row: R) => string };
}) {
  return (
    <div className="panel">
      <div className="flex items-center justify-between border-b border-line px-3 py-1.5 text-muted">
        <span data-testid="result-count">
          {total} {total === 1 ? noun[0] : noun[1]}
        </span>
        <span>
          Page {page} of {totalPages}
        </span>
      </div>
      {total === 0 ? (
        empty
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                {select && (
                  <th scope="col" className="th w-8">
                    <span className="sr-only">Select</span>
                  </th>
                )}
                {columns.map((c) => (
                  <SortHeader key={c.key} column={c} sort={sort} dir={dir} hrefFor={hrefFor} />
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={rowKey(row)} className="hover:bg-surface-2">
                  {select && (
                    <td className="td w-8">
                      <input type="checkbox" form={select.form} name={select.name} value={select.value(row)} aria-label={select.label(row)} />
                    </td>
                  )}
                  {columns.map((c) => (
                    <Fragment key={c.key}>{cell(row, c.key)}</Fragment>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination page={page} totalPages={totalPages} hrefFor={(p) => hrefFor({ page: p })} />
    </div>
  );
}

export function SortHeader({
  column,
  sort,
  dir,
  hrefFor,
}: {
  column: RegisterColumn;
  sort: string;
  dir: "asc" | "desc";
  hrefFor: (overrides: Record<string, string | number | undefined>) => string;
}) {
  const active = !!column.sort && sort === column.sort;
  const next = active ? (dir === "desc" ? "asc" : "desc") : (column.firstDir ?? "desc");
  return (
    <th scope="col" className="th" aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : undefined}>
      {column.sort ? (
        <Link href={hrefFor({ sort: column.sort, dir: next, page: undefined })} className="hover:text-fg">
          {column.label}
          {active && <span aria-hidden> {dir === "asc" ? "▲" : "▼"}</span>}
        </Link>
      ) : (
        column.label
      )}
    </th>
  );
}

export function Pagination({ page, totalPages, hrefFor }: { page: number; totalPages: number; hrefFor: (page: number) => string }) {
  if (totalPages <= 1) return null;
  return (
    <nav aria-label="Pagination" className="flex items-center justify-end gap-2 px-3 py-2">
      {page > 1 ? (
        <Link className="btn h-7" href={hrefFor(page - 1)}>
          Previous
        </Link>
      ) : (
        <span className="btn h-7 opacity-50" aria-disabled>
          Previous
        </span>
      )}
      {page < totalPages ? (
        <Link className="btn h-7" href={hrefFor(page + 1)}>
          Next
        </Link>
      ) : (
        <span className="btn h-7 opacity-50" aria-disabled>
          Next
        </span>
      )}
    </nav>
  );
}
