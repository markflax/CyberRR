import { Client } from "pg";
import { beforeAll, describe, expect, it } from "vitest";
import { riskVisibilityWhere, type RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { createControl } from "@/server/domains/control/service";
import { createEvidence } from "@/server/domains/evidence/service";
import { createExceptionDraft } from "@/server/domains/exception/service";
import { createAsset, createProcess } from "@/server/domains/inventory/service";
import { createPolicy } from "@/server/domains/policy/service";
import { createRisk, updateRisk } from "@/server/domains/risk/service";
import { searchRecords } from "@/server/platform/records/registry";
import { searchVisible } from "@/server/platform/search/match";
import { parseSearchQuery } from "@/server/platform/search/query";
import { globalSearch, RESULTS_PER_GROUP, SEARCH_GROUPS } from "@/server/platform/search/service";
import { createTestOrg, riskInput } from "./helpers";
import { asMigrator, reapplyFrom, rollBackTo } from "./migrations";

/**
 * Global search (G7, ADR-028): every record type through its own adapter and visibility. Hidden,
 * out-of-scope and other-organization records never appear and are never counted; the query is
 * parsed so nothing typed reaches the text-search syntax; the generated vectors follow the record.
 */

type Org = Awaited<ReturnType<typeof createTestOrg>>;

let org: Org;
let other: Org;
let manager: RequestContext;
let owner: RequestContext;
let analyst: RequestContext;
let reader: RequestContext;
let external: RequestContext;
let outsider: RequestContext;
let regional: RequestContext;
let categoryId: string;
let exceptionCategoryId: string;
let unitA: string;
let unitB: string;

const expectError = (promise: Promise<unknown>, code: string) => expect(promise).rejects.toMatchObject({ code });
const unique = (word: string) => `${word}${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const risk = (title: string, overrides: Record<string, unknown> = {}) => createRisk(manager, riskInput(categoryId, { title, ownerId: owner.userId, ...overrides }));
const ids = async (ctx: RequestContext, q: string) => (await searchRecords(ctx, q)).map((r) => r.id);

async function asApp<T>(run: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: process.env.TEST_DATABASE_URL });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}

beforeAll(async () => {
  org = await createTestOrg("Search Org");
  other = await createTestOrg("Other Search Org");
  const db = getDb();
  unitA = (await db.businessUnit.create({ data: { organizationId: org.organizationId, name: "Search Unit A" } })).id;
  unitB = (await db.businessUnit.create({ data: { organizationId: org.organizationId, name: "Search Unit B" } })).id;
  manager = await org.user("manager", ["CYBER_RISK_MANAGER"]);
  owner = await org.user("owner", ["BUSINESS_RISK_OWNER"]);
  analyst = await org.user("analyst", ["SECURITY_ANALYST"]);
  reader = await org.user("reader", ["READ_ONLY_USER"]);
  external = await org.user("external", ["EXTERNAL_AUDITOR"]);
  regional = await org.user("regional", ["SECURITY_ANALYST", "BUSINESS_RISK_OWNER"], { businessUnitIds: [unitA], legalEntityIds: [], regionIds: [] });
  outsider = await other.user("outsider", ["CISO", "CYBER_RISK_MANAGER"]);
  categoryId = org.category("Ransomware").id;
  exceptionCategoryId = (await db.exceptionCategory.findFirstOrThrow({ where: { organizationId: org.organizationId, code: "ENDPOINT" } })).id;
});

describe("finding records", () => {
  it("finds a risk by its full or partial identifier, a title word prefix and its description, with the exact identifier first", async () => {
    const word = unique("quasar");
    const r = await risk(`Ticketing ${word} outage`, { description: `Seen during the ${word}-season rehearsal.` });
    const near = await risk(`Another ${word} risk`);

    const exact = await searchRecords(manager, r.riskNumber);
    expect(exact[0]).toMatchObject({ type: "RISK", id: r.id, label: r.riskNumber, title: `Ticketing ${word} outage`, href: `/risks/${r.riskNumber}`, classification: "INTERNAL" });
    expect(await ids(manager, r.riskNumber.slice(0, -1))).toContain(r.id);
    expect(await ids(manager, r.riskNumber.toLowerCase())).toContain(r.id);
    expect(await ids(manager, word.slice(0, 7))).toEqual(expect.arrayContaining([r.id, near.id]));
    expect(await ids(manager, `ticketing ${word}`)).toEqual([r.id]);
    expect(await ids(manager, "rehearsal")).toContain(r.id);
    expect(await ids(manager, `${word} absentword`)).toEqual([]);
  });

  it("searches every record type through its own adapter, grouped in a fixed order", async () => {
    const word = unique("nebula");
    const r = await risk(`${word} risk`);
    const ex = await createExceptionDraft(analyst, { title: `${word} exception`, categoryId: exceptionCategoryId });
    const control = await createControl(manager, { name: `${word} control`, nature: "PREVENTIVE" });
    await createPolicy(manager, { title: `${word} standard`, documentType: "STANDARD", ownerId: owner.userId, classification: "INTERNAL" });
    await createEvidence(manager, { type: "CONTROL", id: control.id }, { role: "OPERATING_EVIDENCE", title: `${word} evidence`, contentKind: "NOTE", body: "Reviewed." });
    await createAsset(manager, { name: `${word} asset`, kind: "APPLICATION" });
    await createProcess(manager, { name: `${word} process` });

    const { groups } = await globalSearch(manager, { q: word });
    expect(groups.map((g) => g.heading)).toEqual(["Risks", "Exceptions", "Policies", "Controls", "Evidence", "Assets", "Business processes"]);
    for (const g of groups) {
      expect(g.rows).toHaveLength(1);
      expect(Object.keys(g).sort()).toEqual(["heading", "rows", "type"]);
      expect(Object.keys(g.rows[0] ?? {}).sort()).toEqual(["classification", "href", "id", "label", "title", "type"]);
    }
    expect(groups[0]?.rows[0]?.id).toBe(r.id);
    expect(groups[1]?.rows[0]).toMatchObject({ id: ex.id, href: `/exceptions/${ex.exceptionNumber}` });
    expect(groups[3]?.rows[0]).toMatchObject({ id: control.id, href: `/controls/${control.controlCode}` });
    expect(groups[4]?.rows[0]?.href).toMatch(/^\/evidence\/EVD-\d{4}-\d{4,}$/);
    expect(SEARCH_GROUPS.map((g) => g.type)).not.toContain("ASSESSMENT_CONTROL");
  });

  it("caps each group and follows a record's changes", async () => {
    const word = unique("pulsar");
    for (let i = 0; i < RESULTS_PER_GROUP + 2; i += 1) await risk(`${word} batch ${i}`);
    const { groups } = await globalSearch(manager, { q: word });
    expect(groups[0]?.rows).toHaveLength(RESULTS_PER_GROUP);

    const renamed = await risk(`${word} before rename`);
    const after = unique("renamed");
    await updateRisk(manager, renamed.id, { ...riskInput(categoryId, { title: `${after} title`, ownerId: owner.userId }), rowVersion: renamed.rowVersion });
    expect(await ids(manager, after)).toEqual([renamed.id]);
    expect(await ids(manager, `${word} before`)).toEqual([]);
  });
});

describe("what a search never shows", () => {
  it("leaves out records above the caller's clearance in every type, and does not count them", async () => {
    const word = unique("cobalt");
    const open = await risk(`${word} open risk`);
    for (let i = 0; i < 3; i += 1) await risk(`${word} confidential risk ${i}`, { classification: "CONFIDENTIAL" });
    await createPolicy(manager, { title: `${word} confidential standard`, documentType: "STANDARD", ownerId: manager.userId, classification: "CONFIDENTIAL" });
    await createAsset(manager, { name: `${word} confidential asset`, kind: "APPLICATION", classification: "CONFIDENTIAL" });

    const forManager = await globalSearch(manager, { q: word });
    expect(forManager.groups.find((g) => g.type === "RISK")?.rows).toHaveLength(4);
    const forReader = await globalSearch(reader, { q: word });
    expect(forReader.groups).toEqual([{ type: "RISK", heading: "Risks", rows: [expect.objectContaining({ id: open.id })] }]);
    expect(JSON.stringify(forReader)).not.toMatch(/confidential/i);
  });

  it("keeps looking past hidden candidates, so hidden records cannot crowd out visible ones", async () => {
    const word = unique("boron");
    const open = await risk(`${word} open risk`);
    for (let i = 0; i < 5; i += 1) await risk(`${word} confidential risk ${i}`, { classification: "CONFIDENTIAL" });
    const query = parseSearchQuery(word);
    if (!query) throw new Error("The test query must parse.");
    const visibleTo = (ctx: RequestContext) => (candidates: string[]) =>
      getDb().risk.findMany({ where: { AND: [riskVisibilityWhere(ctx), { id: { in: candidates } }] }, select: { id: true } });

    const forReader = await searchVisible("Risk", org.organizationId, query, 1, visibleTo(reader), 2);
    expect(forReader).toEqual([{ id: open.id }]);
    const forManager = await searchVisible("Risk", org.organizationId, query, 10, visibleTo(manager), 2);
    expect(forManager).toHaveLength(6);
    expect(forManager).toContainEqual({ id: open.id });
  });

  it("leaves out records outside the caller's business unit scope, except those they are named on", async () => {
    const word = unique("argon");
    const inScope = await risk(`${word} unit A risk`, { businessUnitId: unitA });
    const outOfScope = await risk(`${word} unit B risk`, { businessUnitId: unitB });
    const named = await createRisk(manager, riskInput(categoryId, { title: `${word} unit B owned risk`, ownerId: regional.userId, businessUnitId: unitB }));

    const found = await ids(regional, word);
    expect(found).toEqual(expect.arrayContaining([inScope.id, named.id]));
    expect(found).not.toContain(outOfScope.id);
    expect(await ids(analyst, word)).toEqual(expect.arrayContaining([inScope.id, outOfScope.id, named.id]));
  });

  it("never returns another organization's records, even for an identifier both organizations use", async () => {
    const word = unique("xenon");
    const mine = await risk(`${word} risk`);
    const theirs = await createRisk(outsider, riskInput(other.category("Ransomware").id, { title: `${word} risk`, ownerId: outsider.userId }));

    expect(await ids(outsider, word)).toEqual([theirs.id]);
    expect(await ids(manager, word)).toEqual([mine.id]);
    const byNumber = await searchRecords(outsider, mine.riskNumber);
    expect(byNumber.map((r) => r.id)).not.toContain(mine.id);
  });

  it("gives a person with no view permissions nothing", async () => {
    const word = unique("radon");
    await risk(`${word} risk`);
    expect(await globalSearch(external, { q: word })).toEqual({ groups: [] });
  });
});

describe("query handling", () => {
  it("treats operators, quotes and SQL as plain words, and refuses empty or oversized queries", async () => {
    const word = unique("krypton");
    // Every word of each hostile query is in the title, so each must find it as plain words.
    const r = await risk(`${word} probe: drop table risk or 1`);
    const hostile = [
      `'); DROP TABLE "Risk"; -- ${word}`,
      `${word} & | ! ( ) :* <-> <1>`,
      `${word}\\' OR 1=1 --`,
      `"${word}"`,
      `${word}:*P`,
      `%${word}%`,
    ];
    for (const q of hostile) expect(await ids(manager, q), q).toContain(r.id);
    for (const q of ["&&", "--", "' '", "!!", ":*", "<->"]) expect(await globalSearch(manager, { q })).toEqual({ groups: [] });
    expect(await getDb().risk.count({ where: { organizationId: org.organizationId } })).toBeGreaterThan(0);

    await expectError(globalSearch(manager, { q: "x" }), "VALIDATION");
    await expectError(globalSearch(manager, { q: "   " }), "VALIDATION");
    await expectError(globalSearch(manager, { q: "a".repeat(201) }), "VALIDATION");
    await expectError(globalSearch(manager, { q: 42 }), "VALIDATION");
    await expectError(globalSearch(manager, {}), "VALIDATION");
  });
});

describe("the search vectors in the database", () => {
  it("cannot be written by the runtime role", async () => {
    const r = await risk(unique("helium"));
    await asApp(async (client) => {
      await expect(client.query(`UPDATE "Risk" SET "searchVector" = to_tsvector('simple', 'forged') WHERE "id" = $1`, [r.id])).rejects.toThrow(/generated|DEFAULT/i);
    });
  });

  it("rolls back and re-applies, rebuilding the vectors of existing records", async () => {
    const word = unique("neon");
    const r = await risk(`${word} rollback risk`);
    await asMigrator(async (client) => {
      await client.query("BEGIN");
      try {
        await rollBackTo(client, "20261211000000_search_vectors");
        const gone = await client.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'Risk' AND column_name = 'searchVector'`);
        expect(gone.rowCount).toBe(0);
        const fn = await client.query(`SELECT 1 FROM pg_proc WHERE proname = 'search_document'`);
        expect(fn.rowCount).toBe(0);
        expect((await client.query(`SELECT "title" FROM "Risk" WHERE "id" = $1`, [r.id])).rows[0]).toEqual({ title: `${word} rollback risk` });

        await reapplyFrom(client, "20261211000000_search_vectors");
        const found = await client.query(`SELECT "id" FROM "Risk" WHERE "searchVector" @@ to_tsquery('simple', $1)`, [`${word}:*`]);
        expect(found.rows).toEqual([{ id: r.id }]);
        const indexes = await client.query(`SELECT indexname FROM pg_indexes WHERE indexname LIKE '%_searchVector_idx' ORDER BY indexname`);
        expect(indexes.rows.map((i) => i.indexname)).toEqual([
          "Assessment_searchVector_idx",
          "Asset_searchVector_idx",
          "BusinessProcess_searchVector_idx",
          "Control_searchVector_idx",
          "Evidence_searchVector_idx",
          "Exception_searchVector_idx",
          "PolicyDocument_searchVector_idx",
          "Risk_searchVector_idx",
        ]);
      } finally {
        await client.query("ROLLBACK");
      }
    });
  });
});
