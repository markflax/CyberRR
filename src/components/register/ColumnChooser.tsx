import Link from "next/link";
import { qs } from "@/lib/format";
import { COLUMNS_PARAM, type RegisterColumn } from "@/lib/register";

/**
 * Chooses the register's visible columns. A GET form, so the choice is part of the address and of
 * any view saved from it. The record identifier column is always shown. Hiding a column changes
 * what is displayed only; it filters nothing and the CSV export keeps every column.
 */
export function ColumnChooser({
  action,
  columns,
  visible,
  params,
}: {
  action: string;
  columns: readonly RegisterColumn[];
  /** Keys of the columns shown now. */
  visible: readonly string[];
  /** The register's other parameters, kept when the columns change. Paging restarts. */
  params: Record<string, string>;
}) {
  const { page: _page, ...keep } = params;
  const customised = visible.length !== columns.length;
  return (
    <details className="panel mb-3" data-testid="column-chooser">
      <summary className="cursor-pointer px-3 py-2 text-sm font-medium">
        Columns{customised && <span className="ml-1 text-muted">({visible.length} of {columns.length} shown)</span>}
      </summary>
      <form method="get" action={action} className="flex flex-wrap items-end gap-3 border-t border-line px-3 py-2" aria-label="Choose columns">
        {Object.entries(keep).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <fieldset className="flex flex-wrap gap-3">
          <legend className="sr-only">Visible columns</legend>
          {columns.map((c) => (
            <label key={c.key} className="flex items-center gap-1">
              {c.required ? (
                <>
                  <input type="checkbox" checked disabled readOnly />
                  <input type="hidden" name={COLUMNS_PARAM} value={c.key} />
                </>
              ) : (
                <input type="checkbox" name={COLUMNS_PARAM} value={c.key} defaultChecked={visible.includes(c.key)} />
              )}
              {c.label}
            </label>
          ))}
        </fieldset>
        <button type="submit" className="btn h-7">
          Show columns
        </button>
        {customised && (
          <Link className="link" href={`${action}${qs(keep)}`}>
            Default columns
          </Link>
        )}
      </form>
    </details>
  );
}
