import type { RecordSummary, RecordType } from "@/server/platform/records/types";

/**
 * Global search query parsing and result ordering (GRC platform plan, section 5.8). Pure, so it is
 * unit tested without a database.
 *
 * The database side is a generated `tsvector` per searchable table, built by the
 * `search_document` function: punctuation becomes a space, then the 'simple' parser splits words.
 * A query is split the same way here, and each word becomes a prefix term. Only letters and digits
 * survive, so no text-search operator, quote or backslash typed by the person can reach
 * `to_tsquery`; the query string is passed to the database as a parameter as well.
 */

export const SEARCH_MIN_LENGTH = 2;
export const SEARCH_MAX_LENGTH = 200;
export const SEARCH_MAX_TERMS = 8;
export const SEARCH_MAX_TERM_LENGTH = 64;

export interface SearchQuery {
  /** Every word as a prefix term, all required: `cyb:* & 2026:* & 0001:*`. */
  tsquery: string;
  /** The words, in the order typed, without repeats. */
  terms: string[];
  /** The whole query in upper case, compared with record identifiers so an exact identifier ranks first. */
  identifier: string;
}

/** The query as words and a text-search query, or null when it holds no letters or digits. */
export function parseSearchQuery(raw: string): SearchQuery | null {
  const text = raw.normalize("NFKC").trim().slice(0, SEARCH_MAX_LENGTH);
  const terms: string[] = [];
  for (const word of text.split(/[^\p{L}\p{N}]+/u)) {
    if (word === "") continue;
    const term = word.slice(0, SEARCH_MAX_TERM_LENGTH);
    if (!terms.some((t) => t.toLowerCase() === term.toLowerCase())) terms.push(term);
    if (terms.length === SEARCH_MAX_TERMS) break;
  }
  if (terms.length === 0) return null;
  return { tsquery: terms.map((t) => `${t}:*`).join(" & "), terms, identifier: text.toUpperCase() };
}

/** Rows in the order of the ranked ids. Rows whose id is not ranked are dropped. */
export function inRankOrder<T extends { id: string }>(rows: readonly T[], rankedIds: readonly string[]): T[] {
  const rank = new Map(rankedIds.map((id, i) => [id, i]));
  return rows.filter((r) => rank.has(r.id)).sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
}

export interface SearchGroup {
  type: RecordType;
  /** Plural heading, for example "Risks". */
  heading: string;
  rows: RecordSummary[];
}

/**
 * Results grouped by record type in the order the types are given, leaving out types with no
 * result. A group carries only the rows the caller may see: no total, and nothing about records
 * left out.
 */
export function groupSearchResults(rows: readonly RecordSummary[], order: readonly { type: RecordType; heading: string }[]): SearchGroup[] {
  return order
    .map(({ type, heading }) => ({ type, heading, rows: rows.filter((r) => r.type === type) }))
    .filter((g) => g.rows.length > 0);
}
