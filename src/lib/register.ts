/**
 * Pure helpers shared by every register: column definitions and selection, and reading the
 * address bar. Filters, sorting, paging and the column selection all live in the URL.
 */

export interface RegisterColumn<S extends string = string> {
  key: string;
  label: string;
  /** The sort field the column header sorts by, when it sorts. */
  sort?: S;
  /** Direction used the first time the column is sorted. */
  firstDir?: "asc" | "desc";
  /** Always shown: the record's identifier. */
  required?: boolean;
}

export type SearchParams = Record<string, string | string[] | undefined>;

/** The URL parameter that carries the column selection, as a comma-separated list. */
export const COLUMNS_PARAM = "columns";

/** Reads a column selection from the address: `columns=a,b` or repeated `columns=a&columns=b`. */
export function columnsFromParam(raw: string | string[] | undefined): string[] {
  const values = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return values.flatMap((v) => v.split(",")).map((v) => v.trim()).filter(Boolean);
}

/**
 * The canonical form of a column selection: known keys only, the required columns added, in the
 * register's order, no duplicates. The register's full default set is stored as an empty list.
 * Returns null when a key is not one of the register's columns.
 */
export function canonicalColumns(defs: readonly RegisterColumn[], selected: readonly string[]): string[] | null {
  if (selected.length === 0) return [];
  const known = new Set(defs.map((d) => d.key));
  if (selected.some((k) => !known.has(k))) return null;
  const chosen = new Set(selected);
  const keys = defs.filter((d) => d.required || chosen.has(d.key)).map((d) => d.key);
  return keys.length === defs.length ? [] : keys;
}

/** The columns to show for a selection. Unknown keys are ignored; an empty or unusable selection shows every column. */
export function visibleColumns<C extends RegisterColumn>(defs: readonly C[], selected: readonly string[]): C[] {
  const known = selected.filter((k) => defs.some((d) => d.key === k));
  const canonical = canonicalColumns(defs, known);
  if (!canonical || canonical.length === 0) return [...defs];
  return defs.filter((d) => canonical.includes(d.key));
}

/** The first value of every parameter, dropping empty ones and the column selection. */
export function flatParams(raw: SearchParams, skip: readonly string[] = []): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (key === COLUMNS_PARAM || skip.includes(key)) continue;
    const first = Array.isArray(value) ? value[0] : value;
    if (first) out[key] = first;
  }
  return out;
}

/** The selection as a URL value, or undefined for the default columns. */
export function columnsParam(keys: readonly string[]): string | undefined {
  return keys.length > 0 ? keys.join(",") : undefined;
}
