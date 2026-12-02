import { z } from "zod";
import { riskFilterSchema, SORT_FIELDS } from "@/server/domains/risk/schemas";
import { text } from "@/server/validation";

/**
 * Saved register views. Pure rules, so they are unit tested without a database.
 *
 * A view stores the register's filters and sort order as URL parameter strings. It stores no
 * identifiers of records and no access: applying a view runs the register query again under the
 * caller's own authorization.
 */

export const MAX_SAVED_VIEWS_PER_USER = 25;

export const viewNameSchema = text(2, 80);

const blank = (v: unknown) => (v === "" || v == null ? undefined : v);

const DEFAULT_SORT = "residualScore";
const DEFAULT_DIR = "desc";

/** Everything the register accepts except paging. Unknown keys, including page and pageSize, are dropped. */
const viewShape = riskFilterSchema.extend({
  sort: z.preprocess(blank, z.enum(SORT_FIELDS).optional()),
  dir: z.preprocess(blank, z.enum(["asc", "desc"]).optional()),
});

export type ViewQuery = Record<string, string>;

/**
 * Canonical URL-parameter form of a register query: only keys that carry a value, flags as "1",
 * the register's default sort left out, keys in alphabetical order. Two queries that show the
 * same register therefore compare equal.
 */
function canonical(parsed: z.infer<typeof viewShape>): ViewQuery {
  const out: ViewQuery = {};
  for (const key of Object.keys(parsed).sort()) {
    const value = (parsed as Record<string, unknown>)[key];
    if (value === undefined || value === null || value === false) continue;
    const text = value === true ? "1" : String(value);
    if (key === "sort" && text === DEFAULT_SORT) continue;
    if (key === "dir" && text === DEFAULT_DIR) continue;
    out[key] = text;
  }
  return out;
}

/** Validates a register query and returns its canonical form. A missing query is the unfiltered register. */
export const viewQuerySchema = z.preprocess((v) => v ?? {}, viewShape.transform(canonical));

export const createViewSchema = z.object({
  name: viewNameSchema,
  query: viewQuerySchema,
});

export const viewIdSchema = z.string().min(1).max(64);

export function sameQuery(a: ViewQuery, b: ViewQuery): boolean {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
}

/** Canonical form of the query in the address bar, or null when it is not a valid register query. */
export function currentViewQuery(params: Record<string, string>): ViewQuery | null {
  const result = viewQuerySchema.safeParse(params);
  return result.success ? (result.data as ViewQuery) : null;
}
