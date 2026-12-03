import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";
import { beforeAll, describe, expect, it } from "vitest";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { createExceptionDraft, linkExceptionRisk } from "@/server/domains/exception/service";
import { createRisk, listRisks } from "@/server/domains/risk/service";
import { createSavedView, deleteSavedView, listSavedViews } from "@/server/domains/savedview/service";
import { MAX_SAVED_VIEWS_PER_USER } from "@/server/domains/savedview/rules";
import { addComment, listComments, listRecordTimeline } from "@/server/platform/comments/service";
import { adapterFor, canViewRecord, findRecord, listRelatedRecords, searchRecords } from "@/server/platform/records/registry";
import { createTestOrg, riskInput } from "./helpers";

type Org = Awaited<ReturnType<typeof createTestOrg>>;

let org: Org;
let other: Org;
let manager: RequestContext;
let owner: RequestContext;
let stranger: RequestContext;
let analyst: RequestContext;
let reader: RequestContext;
let board: RequestContext;
let outsider: RequestContext;
let exceptionCategoryId: string;

const expectError = (promise: Promise<unknown>, code: string, pattern?: RegExp) =>
  expect(promise).rejects.toMatchObject({ code, ...(pattern ? { message: expect.stringMatching(pattern) } : {}) });

const risk = (title: string, overrides: Record<string, unknown> = {}) => createRisk(manager, riskInput(org.category("Ransomware").id, { title, ownerId: owner.userId, ...overrides }));
const onRisk = (id: string) => ({ type: "RISK" as const, id });
const onException = (id: string) => ({ type: "EXCEPTION" as const, id });

const migrator = async <T>(run: (client: Client) => Promise<T>): Promise<T> => {
  const client = new Client({ connectionString: process.env.TEST_MIGRATION_DATABASE_URL });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
};

beforeAll(async () => {
  org = await createTestOrg("Record Kit Org");
  other = await createTestOrg("Other Record Kit Org");
  manager = await org.user("manager", ["CYBER_RISK_MANAGER"]);
  owner = await org.user("owner", ["BUSINESS_RISK_OWNER"]);
  stranger = await org.user("stranger", ["BUSINESS_RISK_OWNER"]);
  analyst = await org.user("analyst", ["SECURITY_ANALYST"]);
  reader = await org.user("reader", ["READ_ONLY_USER"]);
  board = await org.user("board", ["BOARD_VIEWER"]);
  outsider = await other.user("outsider", ["CISO", "CYBER_RISK_MANAGER"]);
  exceptionCategoryId = (await getDb().exceptionCategory.findFirstOrThrow({ where: { organizationId: org.organizationId, code: "ENDPOINT" } })).id;
});

describe("record registry", () => {
  it("finds a record the caller can see and describes it the same way for every type", async () => {
    const r = await risk("Registry lookup of a ticketing risk");
    const found = await findRecord(getDb(), owner, onRisk(r.id));
    expect(found).toMatchObject({ type: "RISK", id: r.id, label: r.riskNumber, href: `/risks/${r.riskNumber}`, title: "Registry lookup of a ticketing risk", audit: { prefix: "risk", recordType: "Risk" } });
    expect(await canViewRecord(owner, onRisk(r.id))).toBe(true);

    const ex = await createExceptionDraft(analyst, { title: "Registry lookup of an exception", categoryId: exceptionCategoryId });
    expect(await findRecord(getDb(), analyst, onException(ex.id))).toMatchObject({ type: "EXCEPTION", id: ex.id, href: `/exceptions/${ex.exceptionNumber}` });
  });

  it("reports a record in another organization, above the caller's clearance, or of an unknown type as not found", async () => {
    const r = await risk("Restricted registry risk", { classification: "RESTRICTED" });
    await expectError(findRecord(getDb(), outsider, onRisk(r.id)), "NOT_FOUND");
    expect(await canViewRecord(outsider, onRisk(r.id))).toBe(false);
    await expectError(findRecord(getDb(), analyst, onRisk(r.id)), "NOT_FOUND");
    expect(await canViewRecord(analyst, onRisk(r.id))).toBe(false);
    expect(await canViewRecord(manager, onRisk(r.id))).toBe(true);

    await expectError(findRecord(getDb(), manager, { type: "ASSET", id: r.id }), "VALIDATION");
    expect(await canViewRecord(manager, { type: "ASSET", id: r.id })).toBe(false);
    expect(await canViewRecord(manager, { type: "RISK", id: "" })).toBe(false);
    expect(() => adapterFor("ASSET" as "RISK")).toThrow(/not found/i);
  });

  it("searches each type under its own visibility and never returns what the caller cannot see", async () => {
    const tag = `zephyr${Date.now()}`;
    const visible = await risk(`Open ${tag} risk`);
    const hidden = await risk(`Restricted ${tag} risk`, { classification: "RESTRICTED" });
    const ex = await createExceptionDraft(analyst, { title: `Exception for ${tag} scanners`, categoryId: exceptionCategoryId });

    const forManager = await searchRecords(manager, tag);
    expect(forManager.map((r) => r.id)).toEqual(expect.arrayContaining([visible.id, hidden.id, ex.id]));
    const forAnalyst = await searchRecords(analyst, tag);
    expect(forAnalyst.map((r) => r.id)).toContain(visible.id);
    expect(forAnalyst.map((r) => r.id)).not.toContain(hidden.id);
    expect(await searchRecords(analyst, tag, ["RISK"])).not.toContainEqual(expect.objectContaining({ type: "EXCEPTION" }));
    expect(await searchRecords(outsider, tag)).toEqual([]);
    await expectError(searchRecords(manager, "x"), "VALIDATION");
  });

  it("lists related records the caller may see and counts the rest without naming them", async () => {
    const open = await risk("Related risk that everyone can see");
    const restricted = await risk("Related risk that is restricted", { classification: "RESTRICTED" });
    const ex = await createExceptionDraft(analyst, { title: "Exception linked to two risks", categoryId: exceptionCategoryId });
    await linkExceptionRisk(manager, ex.id, { riskNumber: open.riskNumber, rationale: "The scanners sit within this risk." });
    await linkExceptionRisk(manager, ex.id, { riskNumber: restricted.riskNumber, rationale: "The scanners also sit within this risk." });

    const forManager = await listRelatedRecords(manager, onException(ex.id));
    expect(forManager.rows.map((r) => r.id)).toEqual([open.id, restricted.id]);
    expect(forManager.hidden).toBe(0);
    const forAnalyst = await listRelatedRecords(analyst, onException(ex.id));
    expect(forAnalyst.rows.map((r) => r.id)).toEqual([open.id]);
    expect(forAnalyst.rows[0]).toMatchObject({ type: "RISK", label: open.riskNumber, relationship: "Affects" });
    expect(forAnalyst.hidden).toBe(1);
    expect(JSON.stringify(forAnalyst)).not.toContain(restricted.riskNumber);

    const fromRisk = await listRelatedRecords(manager, onRisk(open.id));
    expect(fromRisk.rows.map((r) => r.id)).toEqual([ex.id]);
    await expectError(listRelatedRecords(outsider, onException(ex.id)), "NOT_FOUND");
  });
});

describe("comments on risks", () => {
  it("lets a named owner and a manager comment, audits each comment and merges comments into the timeline", async () => {
    const r = await risk("Risk with a discussion");
    const first = await addComment(owner, onRisk(r.id), { body: "  The vendor patch is scheduled for the next window.  " });
    expect(first).toMatchObject({ type: "RISK", id: r.id, label: r.riskNumber, href: `/risks/${r.riskNumber}` });
    const correction = await addComment(manager, onRisk(r.id), { body: "Correction: the window moved a week.", correctsId: first.commentId });

    const comments = await listComments(reader, onRisk(r.id));
    expect(comments.map((c) => c.id)).toEqual([correction.commentId, first.commentId]);
    expect(comments[1]).toMatchObject({ body: "The vendor patch is scheduled for the next window.", riskId: r.id, exceptionId: null, author: { id: owner.userId } });
    expect(comments[0]?.correctsId).toBe(first.commentId);

    const events = await getDb().auditEvent.findMany({ where: { recordId: r.id, action: "risk.comment_added" }, orderBy: { occurredAt: "asc" } });
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ recordType: "Risk", recordLabel: r.riskNumber, actorId: owner.userId, newValues: { commentId: first.commentId, characters: 50, correctsId: null } });
    expect(JSON.stringify(events[0]?.newValues)).not.toContain("vendor patch");

    const timeline = await listRecordTimeline(owner, onRisk(r.id));
    expect(timeline.canComment).toBe(true);
    expect(timeline.entries.filter((e) => e.kind === "comment").map((e) => e.id)).toEqual([correction.commentId, first.commentId]);
    expect(timeline.entries.some((e) => e.kind === "event" && e.event.action === "risk.created")).toBe(true);
    expect((await listRecordTimeline(reader, onRisk(r.id))).canComment).toBe(false);
  });

  it("refuses roles without the permission, people who are not a named party, other organizations and hidden risks", async () => {
    const r = await risk("Risk that not everyone may discuss");
    await expectError(addComment(reader, onRisk(r.id), { body: "Readers can see but not comment." }), "FORBIDDEN");
    await expectError(addComment(board, onRisk(r.id), { body: "Board viewers cannot comment." }), "FORBIDDEN");
    await expectError(addComment(stranger, onRisk(r.id), { body: "Not my risk." }), "FORBIDDEN");
    await expectError(addComment(outsider, onRisk(r.id), { body: "From another organization." }), "NOT_FOUND");
    await expectError(listComments(outsider, onRisk(r.id)), "NOT_FOUND");

    const restricted = await risk("Restricted risk under discussion", { classification: "RESTRICTED" });
    await addComment(manager, onRisk(restricted.id), { body: "Only cleared people can see this." });
    await expectError(listComments(analyst, onRisk(restricted.id)), "NOT_FOUND");
    await expectError(addComment(analyst, onRisk(restricted.id), { body: "Cannot see it." }), "NOT_FOUND");
    expect(await getDb().comment.count({ where: { riskId: r.id } })).toBe(0);
  });

  it("refuses an empty or oversized comment and a correction of a comment on another record", async () => {
    const r = await risk("Risk with careful comments");
    const elsewhere = await risk("Another risk");
    const there = await addComment(manager, onRisk(elsewhere.id), { body: "On the other risk." });
    const ex = await createExceptionDraft(analyst, { title: "Exception with a comment", categoryId: exceptionCategoryId });
    const onEx = await addComment(analyst, onException(ex.id), { body: "On an exception." });

    await expectError(addComment(manager, onRisk(r.id), { body: "   " }), "VALIDATION");
    await expectError(addComment(manager, onRisk(r.id), { body: "x".repeat(4001) }), "VALIDATION");
    await expectError(addComment(manager, onRisk(r.id), { body: "Correcting another risk.", correctsId: there.commentId }), "VALIDATION", /correcting/);
    await expectError(addComment(manager, onRisk(r.id), { body: "Correcting an exception comment.", correctsId: onEx.commentId }), "VALIDATION", /correcting/);
    await expectError(addComment(manager, { type: "RISK" }, { body: "No id." }), "VALIDATION");
    expect(await getDb().comment.count({ where: { riskId: r.id } })).toBe(0);
  });
});

describe("saved views per register", () => {
  it("keeps exception views apart from risk views, with their own filters, columns and audit", async () => {
    const view = await createSavedView(analyst, {
      module: "exceptions",
      name: "Active emergencies",
      query: { status: "ACTIVE", emergency: "true", page: "3" },
      columns: ["status", "title"],
    });
    expect(view).toMatchObject({ module: "exceptions", query: { emergency: "1", status: "ACTIVE" }, columns: ["exceptionNumber", "title", "status"] });
    await createSavedView(analyst, { name: "Active emergencies", query: { residualRating: "HIGH" } });

    const exceptionViews = await listSavedViews(analyst, "exceptions");
    expect(exceptionViews.map((v) => [v.name, v.module])).toEqual([["Active emergencies", "exceptions"]]);
    expect(exceptionViews[0]?.columns).toEqual(["exceptionNumber", "title", "status"]);
    expect((await listSavedViews(analyst)).map((v) => [v.name, v.module])).toEqual([["Active emergencies", "risks"]]);

    await expectError(createSavedView(analyst, { module: "exceptions", name: "ACTIVE EMERGENCIES", query: {} }), "CONFLICT", /on this register/);
    const audit = await getDb().auditEvent.findFirstOrThrow({ where: { recordId: view.id, action: "saved_view.created" } });
    expect(audit.newValues).toMatchObject({ module: "exceptions", columns: ["exceptionNumber", "title", "status"] });

    await deleteSavedView(analyst, view.id);
    expect(await listSavedViews(analyst, "exceptions")).toEqual([]);
    expect(await getDb().auditEvent.count({ where: { recordId: view.id, action: "saved_view.deleted" } })).toBe(1);
  });

  it("needs the register's own view permission and refuses unknown registers, filters and columns", async () => {
    // Every internal role can view both registers; an external role can view neither.
    const external = await org.user("external-auditor", ["EXTERNAL_AUDITOR"]);
    await expectError(createSavedView(external, { module: "exceptions", name: "Not mine to see", query: {} }), "FORBIDDEN");
    await expectError(listSavedViews(external, "exceptions"), "FORBIDDEN");
    await expectError(deleteSavedView(external, "any-id"), "FORBIDDEN");
    await expectError(createSavedView(manager, { module: "assets", name: "Unknown register", query: {} }), "VALIDATION");
    await expectError(listSavedViews(manager, "assets"), "VALIDATION");
    await expectError(createSavedView(manager, { module: "exceptions", name: "Risk status", query: { status: "MONITORING" } }), "VALIDATION");
    await expectError(createSavedView(manager, { module: "exceptions", name: "Risk column", query: {}, columns: ["inherent"] }), "VALIDATION");
    await expectError(createSavedView(manager, { name: "Bad column", query: {}, columns: "title" }), "VALIDATION");
  });

  it("counts the limit per register", async () => {
    const person = await org.user("collector", ["CYBER_RISK_MANAGER"]);
    for (let i = 1; i <= MAX_SAVED_VIEWS_PER_USER; i++) await createSavedView(person, { name: `Risk view ${i}`, query: { q: `term ${i}` } });
    await expectError(createSavedView(person, { name: "One too many", query: {} }), "WORKFLOW", /of this register/);
    await createSavedView(person, { module: "exceptions", name: "Exception view", query: {} });
  });

  it("never grants access: a view applied by its owner shows only what the owner may see", async () => {
    const hidden = await risk("Restricted risk a view cannot reveal", { classification: "RESTRICTED" });
    const view = await createSavedView(analyst, { name: "Everything restricted", query: { q: hidden.riskNumber } });
    const listed = (await listSavedViews(analyst)).find((v) => v.id === view.id);
    expect(listed?.query).toEqual({ q: hidden.riskNumber });
    expect((await listRisks(analyst, listed?.query ?? {})).rows.map((r) => r.id)).not.toContain(hidden.id);
  });

  it("shows a stored view whose columns no longer pass validation as not usable rather than guessing", async () => {
    const view = await createSavedView(manager, { name: "Will be damaged", query: {}, columns: ["title"] });
    await migrator((client) => client.query(`UPDATE "SavedView" SET "columns" = ARRAY['retired-column'] WHERE "id" = $1`, [view.id]));
    const listed = (await listSavedViews(manager)).find((v) => v.id === view.id);
    expect(listed).toMatchObject({ query: null, columns: [] });
  });
});

describe("what the database enforces", () => {
  it("keeps every comment on exactly one record of its own organization, and corrections on the same record", async () => {
    const r = await risk("Risk for database rules");
    const elsewhere = await risk("Second risk for database rules");
    const ex = await createExceptionDraft(analyst, { title: "Exception for database rules", categoryId: exceptionCategoryId });
    const foreign = await createRisk(outsider, riskInput(other.category("Ransomware").id, { title: "Risk in another organization" }));
    const first = await addComment(manager, onRisk(r.id), { body: "First comment on the risk." });

    await migrator(async (client) => {
      const insert = (riskId: string | null, exceptionId: string | null, correctsId: string | null = null, organizationId = org.organizationId) =>
        client.query(`INSERT INTO "Comment" ("id","organizationId","riskId","exceptionId","correctsId","body","authorId") VALUES ($1,$2,$3,$4,$5,'text',$6)`, [
          `cm-${Math.random()}`,
          organizationId,
          riskId,
          exceptionId,
          correctsId,
          manager.userId,
        ]);
      await expect(insert(r.id, ex.id)).rejects.toThrow(/exactly_one_subject/);
      await expect(insert(null, null)).rejects.toThrow(/exactly_one_subject/);
      await expect(insert(foreign.id, null)).rejects.toThrow(/same organization/);
      await expect(insert(r.id, null, null, other.organizationId)).rejects.toThrow(/same organization/);
      await expect(insert(elsewhere.id, null, first.commentId)).rejects.toThrow(/same record/);
      await expect(insert(null, ex.id, first.commentId)).rejects.toThrow(/same record/);
      await insert(r.id, null, first.commentId);
    });

    const view = await createSavedView(manager, { name: "Checked by the database", query: {} });
    await migrator(async (client) => {
      await expect(client.query(`UPDATE "SavedView" SET "module" = 'Not A Module' WHERE "id" = $1`, [view.id])).rejects.toThrow(/SavedView_module_format/);
      await expect(client.query(`UPDATE "SavedView" SET "columns" = NULL WHERE "id" = $1`, [view.id])).rejects.toThrow(/SavedView_columns_valid/);
      await expect(client.query(`UPDATE "SavedView" SET "columns" = ARRAY['a', NULL] WHERE "id" = $1`, [view.id])).rejects.toThrow(/SavedView_columns_valid/);
    });
  });

  it("does not let the runtime role change or remove a risk comment", async () => {
    const r = await risk("Risk with a permanent comment");
    const comment = await addComment(manager, onRisk(r.id), { body: "This stays." });
    const db = getDb();
    await expect(db.comment.update({ where: { id: comment.commentId }, data: { body: "edited" } })).rejects.toThrow(/permission denied/);
    await expect(db.comment.delete({ where: { id: comment.commentId } })).rejects.toThrow(/permission denied/);
  });
});

describe("migration 20261206000000_record_kit", () => {
  it("rolls back and re-applies without losing exception comments or risk views", async () => {
    const r = await risk("Risk whose comment the rollback removes");
    const ex = await createExceptionDraft(analyst, { title: "Exception whose comment survives", categoryId: exceptionCategoryId });
    const kept = await addComment(analyst, onException(ex.id), { body: "Kept through the rollback." });
    await addComment(manager, onRisk(r.id), { body: "Removed by the rollback." });
    const riskView = await createSavedView(reader, { name: "Kept view", query: { residualRating: "HIGH" } });

    const root = process.cwd();
    const statements = (file: string) =>
      readFileSync(join(root, file), "utf8")
        .split("\n")
        .filter((line) => !/^\s*(BEGIN|COMMIT);\s*$/.test(line))
        .join("\n");
    const rollback = statements("prisma/rollback/20261206000000_record_kit.sql");
    const migration = statements("prisma/migrations/20261206000000_record_kit/migration.sql");

    await migrator(async (client) => {
      await client.query("BEGIN");
      try {
        const before = (await client.query(`SELECT count(*)::int AS n FROM "Comment" WHERE "exceptionId" IS NOT NULL`)).rows[0].n as number;
        const views = (await client.query(`SELECT count(*)::int AS n FROM "SavedView" WHERE "module" = 'risks'`)).rows[0].n as number;

        await client.query(rollback);
        const columns = await client.query(`SELECT column_name FROM information_schema.columns WHERE table_name IN ('Comment','SavedView') AND column_name IN ('riskId','module','columns')`);
        expect(columns.rows).toEqual([]);
        expect((await client.query(`SELECT count(*)::int AS n FROM "Comment" WHERE "exceptionId" IS NOT NULL`)).rows[0].n).toBe(before);
        expect((await client.query(`SELECT count(*)::int AS n FROM "SavedView"`)).rows[0].n).toBe(views);
        expect((await client.query(`SELECT "body" FROM "Comment" WHERE "id" = $1`, [kept.commentId])).rows[0]?.body).toBe("Kept through the rollback.");

        await client.query(migration);
        const view = await client.query(`SELECT "module", "columns", "query" FROM "SavedView" WHERE "id" = $1`, [riskView.id]);
        expect(view.rows[0]).toMatchObject({ module: "risks", columns: [], query: { residualRating: "HIGH" } });
        expect((await client.query(`SELECT count(*)::int AS n FROM "Comment" WHERE "exceptionId" IS NOT NULL`)).rows[0].n).toBe(before);
        const checks = await client.query(`SELECT conname FROM pg_constraint WHERE conname IN ('Comment_exactly_one_subject','SavedView_module_format','SavedView_columns_valid') AND convalidated`);
        expect(checks.rows).toHaveLength(3);
      } finally {
        await client.query("ROLLBACK");
      }
    });
    expect((await listComments(analyst, onException(ex.id))).map((c) => c.id)).toContain(kept.commentId);
    expect((await listComments(manager, onRisk(r.id))).length).toBe(1);
  });
});
