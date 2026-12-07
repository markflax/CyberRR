import { isRecordTypeEnabled } from "@/lib/modules";
import { z } from "zod";
import type { RequestContext } from "@/server/authz/authorize";
import { searchRecords } from "@/server/platform/records/registry";
import type { RecordType } from "@/server/platform/records/types";
import { parse } from "@/server/validation";
import { groupSearchResults, SEARCH_MAX_LENGTH, SEARCH_MIN_LENGTH, type SearchGroup } from "./query";

/**
 * Global search (GRC platform plan, section 5.8; ADR-028). Fans out to the record registry, so
 * each record type is searched by its owning domain under that domain's visibility: organization,
 * permission, clearance, named-party access and business unit, legal entity and region scope.
 *
 * Searches change nothing and are not audited, consistent with reading a register. The query text
 * is never logged or stored.
 */

/** Searched record types, in the order their groups are shown. Assessed controls and policy versions are found through their risk and policy. */
export const SEARCH_GROUPS: readonly { type: RecordType; heading: string }[] = [
  { type: "RISK", heading: "Risks" },
  { type: "EXCEPTION", heading: "Exceptions" },
  { type: "POLICY_DOCUMENT", heading: "Policies" },
  { type: "CONTROL", heading: "Controls" },
  { type: "EVIDENCE", heading: "Evidence" },
  { type: "ASSET", heading: "Assets" },
  { type: "BUSINESS_PROCESS", heading: "Business processes" },
  { type: "VENDOR", heading: "Vendors" },
];

export const RESULTS_PER_GROUP = 5;

const globalSearchSchema = z.object({ q: z.string().trim().min(SEARCH_MIN_LENGTH).max(SEARCH_MAX_LENGTH) });

export interface GlobalSearchResult {
  groups: SearchGroup[];
}

export function enabledSearchGroups(): typeof SEARCH_GROUPS {
  return SEARCH_GROUPS.filter((g) => isRecordTypeEnabled(g.type));
}

export async function globalSearch(ctx: RequestContext, raw: unknown): Promise<GlobalSearchResult> {
  const { q } = parse(globalSearchSchema, raw);
  const groups = enabledSearchGroups();
  const rows = await searchRecords(
    ctx,
    q,
    groups.map((g) => g.type),
    RESULTS_PER_GROUP,
  );
  return { groups: groupSearchResults(rows, groups) };
}
