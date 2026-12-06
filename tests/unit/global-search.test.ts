import { describe, expect, it } from "vitest";
import { PERMISSIONS } from "@/server/authz/permissions";
import { RECORD_TYPES, type RecordSummary } from "@/server/platform/records/types";
import { groupSearchResults, inRankOrder, parseSearchQuery, SEARCH_MAX_TERM_LENGTH, SEARCH_MAX_TERMS } from "@/server/platform/search/query";
import { SEARCH_GROUPS } from "@/server/platform/search/service";

/** Only letters, digits, the prefix marker and AND reach `to_tsquery`. */
const SAFE_TSQUERY = /^[\p{L}\p{N}]+:\*( & [\p{L}\p{N}]+:\*)*$/u;

describe("parseSearchQuery", () => {
  it("splits an identifier into its parts as prefix terms, and keeps the whole query for an exact identifier match", () => {
    expect(parseSearchQuery("CYB-2026-0001")).toEqual({ tsquery: "CYB:* & 2026:* & 0001:*", terms: ["CYB", "2026", "0001"], identifier: "CYB-2026-0001" });
    expect(parseSearchQuery("  cyb-2026-0001 ")?.identifier).toBe("CYB-2026-0001");
    expect(parseSearchQuery("srv-db-01.meridian.local")?.terms).toEqual(["srv", "db", "01", "meridian", "local"]);
  });

  it("keeps letters in any script and folds compatibility forms", () => {
    expect(parseSearchQuery("café 東京")?.terms).toEqual(["café", "東京"]);
    expect(parseSearchQuery("ＣＹＢ－２０２６")?.terms).toEqual(["CYB", "2026"]);
  });

  it("drops repeated words regardless of case, and bounds the number and length of terms", () => {
    expect(parseSearchQuery("Ransom ransom RANSOM ware")?.terms).toEqual(["Ransom", "ware"]);
    const many = parseSearchQuery(Array.from({ length: 20 }, (_, i) => `w${i}`).join(" "));
    expect(many?.terms).toHaveLength(SEARCH_MAX_TERMS);
    expect(parseSearchQuery("a".repeat(150))?.terms[0]).toHaveLength(SEARCH_MAX_TERM_LENGTH);
  });

  it("is null when there is nothing to search for", () => {
    for (const q of ["", "   ", "--", "&|!", ":*", "<->", "'\"", "()", "\\\\"]) expect(parseSearchQuery(q), q).toBeNull();
  });

  it("never lets text-search operators, quotes, backslashes or SQL through", () => {
    const hostile = [
      `'); DROP TABLE "Risk"; --`,
      "a & b | !c <-> d <2> e",
      "ransom:*A & !(ware)",
      "x\\' OR 1=1 --",
      'quote" and \'single',
      "%_wild%",
      "tab\there\nnewline",
      "emoji 🔥 risk",
      "null\u0000byte",
    ];
    for (const q of hostile) {
      const parsed = parseSearchQuery(q);
      expect(parsed, q).not.toBeNull();
      expect(parsed?.tsquery, q).toMatch(SAFE_TSQUERY);
    }
    expect(parseSearchQuery(`'); DROP TABLE "Risk"; --`)?.terms).toEqual(["DROP", "TABLE", "Risk"]);
    expect(parseSearchQuery("a & b | !c <-> d <2> e")?.tsquery).toBe("a:* & b:* & c:* & d:* & 2:* & e:*");
  });
});

describe("result ordering and grouping", () => {
  const row = (type: RecordSummary["type"], id: string): RecordSummary => ({ type, id, label: id, title: id, href: `/${id}`, classification: "INTERNAL" });

  it("orders rows by rank and drops rows that were not ranked", () => {
    expect(inRankOrder([{ id: "b" }, { id: "x" }, { id: "a" }, { id: "c" }], ["c", "a", "b"])).toEqual([{ id: "c" }, { id: "a" }, { id: "b" }]);
    expect(inRankOrder([], ["a"])).toEqual([]);
  });

  it("groups results in the given order, leaves out empty groups and carries no counts", () => {
    const groups = groupSearchResults([row("ASSET", "a1"), row("RISK", "r1"), row("RISK", "r2")], SEARCH_GROUPS);
    expect(groups).toEqual([
      { type: "RISK", heading: "Risks", rows: [row("RISK", "r1"), row("RISK", "r2")] },
      { type: "ASSET", heading: "Assets", rows: [row("ASSET", "a1")] },
    ]);
    expect(groupSearchResults([], SEARCH_GROUPS)).toEqual([]);
  });

  it("searches every record type except those found through another record", () => {
    expect(SEARCH_GROUPS.map((g) => g.type).sort()).toEqual(
      RECORD_TYPES.filter(
        (t) => t !== "ASSESSMENT_CONTROL" && t !== "POLICY_VERSION" && t !== "ENGAGEMENT_ASSESSMENT" && t !== "AUDIT_REQUEST",
      ).sort(),
    );
  });

  it("adds no permission: what a search shows is decided by each record type's own view permission", () => {
    // 80 since G12, G13 and G14 added four permissions each; search added none.
    expect(PERMISSIONS).toHaveLength(104);
    expect(PERMISSIONS.some((p) => p.startsWith("search."))).toBe(false);
  });
});
