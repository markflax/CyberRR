import { Prisma } from "@/generated/prisma/client";
import { getDb } from "@/server/db";
import { inRankOrder, type SearchQuery } from "./query";

/**
 * Full-text matching for a domain's own table. The owning domain calls this from its search
 * function and then reads the candidates through its own visibility filter, so a record the caller
 * may not see is never returned, and nothing here counts or reports how many were left out.
 *
 * Table and identifier column names come only from this map, never from input; the query is a
 * bound parameter.
 */
const SEARCH_TABLES = {
  Risk: "riskNumber",
  Exception: "exceptionNumber",
  Control: "controlCode",
  PolicyDocument: "policyNumber",
  Evidence: "evidenceNumber",
  Asset: "assetNumber",
  BusinessProcess: "processNumber",
  Assessment: "assessmentNumber",
} as const;

export type SearchTable = keyof typeof SEARCH_TABLES;

/** Candidates read per round, and the most read for one search before it stops looking. */
export const CANDIDATE_PAGE = 200;
export const MAX_CANDIDATES = 1000;

/**
 * Ids of the organization's rows matching the query, best first: an exact identifier, then
 * text-search rank (identifier and title weigh more than description), then newest identifier.
 */
export async function rankedCandidates(table: SearchTable, organizationId: string, query: SearchQuery, offset: number, take: number): Promise<string[]> {
  const relation = Prisma.raw(`"${table}"`);
  const identifier = Prisma.raw(`"${SEARCH_TABLES[table]}"`);
  const rows = await getDb().$queryRaw<{ id: string }[]>`
    SELECT "id" FROM ${relation}
    WHERE "organizationId" = ${organizationId}
      AND "searchVector" @@ to_tsquery('simple', ${query.tsquery})
    ORDER BY (upper(${identifier}) = ${query.identifier}) DESC,
             ts_rank("searchVector", to_tsquery('simple', ${query.tsquery})) DESC,
             ${identifier} DESC
    OFFSET ${offset} LIMIT ${take}`;
  return rows.map((r) => r.id);
}

/**
 * Up to `limit` visible matches in rank order. `visible` reads the given ids through the owning
 * domain's visibility filter. Candidates are read in rounds until enough visible ones are found or
 * MAX_CANDIDATES have been looked at.
 */
export async function searchVisible<T extends { id: string }>(
  table: SearchTable,
  organizationId: string,
  query: SearchQuery,
  limit: number,
  visible: (ids: string[]) => Promise<T[]>,
  pageSize = CANDIDATE_PAGE,
): Promise<T[]> {
  const found: T[] = [];
  for (let offset = 0; offset < MAX_CANDIDATES && found.length < limit; offset += pageSize) {
    const ids = await rankedCandidates(table, organizationId, query, offset, pageSize);
    if (ids.length === 0) break;
    found.push(...inRankOrder(await visible(ids), ids));
    if (ids.length < pageSize) break;
  }
  return found.slice(0, limit);
}
