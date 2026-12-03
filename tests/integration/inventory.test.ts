import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { RequestContext } from "@/server/authz/authorize";
import { toCsv } from "@/server/csv";
import { getDb } from "@/server/db";
import { createExceptionDraft, getExceptionByNumber, listExceptionsForAsset, saveExceptionDraft } from "@/server/domains/exception/service";
import { ASSET_IMPORT_COLUMNS, commitAssetImport, dryRunAssetImport } from "@/server/domains/inventory/import";
import {
  createAsset,
  createProcess,
  exportAssets,
  getAssetByNumber,
  getProcessByNumber,
  linkProcessAsset,
  linkRiskAsset,
  linkRiskProcess,
  listAssets,
  listAssetsForProcess,
  listProcesses,
  listRiskInventory,
  listRiskLinkChoices,
  listRisksForAsset,
  reactivateAsset,
  retireAsset,
  retireProcess,
  unlinkProcessAsset,
  unlinkRiskAsset,
  updateAsset,
  updateProcess,
} from "@/server/domains/inventory/service";
import { fingerprint } from "@/server/domains/risk/import";
import { createRisk } from "@/server/domains/risk/service";
import { loadUserScope, setUserScope } from "@/server/domains/user/service";
import { addComment, listRecordTimeline } from "@/server/platform/comments/service";
import { listRelatedRecords } from "@/server/platform/records/registry";
import { createTestOrg, riskInput } from "./helpers";
import { asMigrator, reapplyFrom, rollBackTo } from "./migrations";

type Org = Awaited<ReturnType<typeof createTestOrg>>;

let org: Org;
let other: Org;
let admin: RequestContext;
let manager: RequestContext;
let analyst: RequestContext;
let owner: RequestContext;
let stranger: RequestContext;
let reader: RequestContext;
let outsider: RequestContext;
let scoped: RequestContext;
let buVenues: { id: string };
let buFinance: { id: string };
let exceptionCategoryId: string;

const expectError = (promise: Promise<unknown>, code: string, pattern?: RegExp) =>
  expect(promise).rejects.toMatchObject({ code, ...(pattern ? { message: expect.stringMatching(pattern) } : {}) });
const RATIONALE = "No longer used after the platform migration.";

const asset = (ctx: RequestContext, name: string, extra: Record<string, unknown> = {}) => createAsset(ctx, { name, kind: "APPLICATION", ...extra });
const risk = (title: string, extra: Record<string, unknown> = {}) => createRisk(manager, riskInput(org.category("Ransomware").id, { title, ownerId: owner.userId, ...extra }));
const auditOf = (recordId: string, action: string) => getDb().auditEvent.findMany({ where: { recordId, action } });

beforeAll(async () => {
  org = await createTestOrg("Inventory Org");
  other = await createTestOrg("Other Inventory Org");
  admin = await org.user("admin", ["SYSTEM_ADMINISTRATOR"]);
  manager = await org.user("manager", ["CYBER_RISK_MANAGER"]);
  analyst = await org.user("analyst", ["SECURITY_ANALYST"]);
  owner = await org.user("owner", ["BUSINESS_RISK_OWNER"]);
  stranger = await org.user("stranger", ["BUSINESS_RISK_OWNER"]);
  reader = await org.user("reader", ["READ_ONLY_USER"]);
  outsider = await other.user("outsider", ["CISO", "CYBER_RISK_MANAGER"]);
  const db = getDb();
  buVenues = await db.businessUnit.create({ data: { organizationId: org.organizationId, name: "Venues" } });
  buFinance = await db.businessUnit.create({ data: { organizationId: org.organizationId, name: "Finance" } });
  const person = await org.user("scoped-analyst", ["SECURITY_ANALYST"]);
  await setUserScope(admin, person.userId, { businessUnitIds: [buVenues.id], legalEntityIds: [], regionIds: [], rationale: "Venue security lead from 1 December." });
  scoped = { ...person, scope: await loadUserScope(db, org.organizationId, person.userId) };
  exceptionCategoryId = (await db.exceptionCategory.findFirstOrThrow({ where: { organizationId: org.organizationId, code: "ENDPOINT" } })).id;
});

describe("recording assets", () => {
  it("creates an asset with its own number, keeps unrecorded values unrecorded and audits it in the same change", async () => {
    const created = await asset(manager, "Ticketing platform", { crownJewel: "on", businessOwnerId: owner.userId, businessUnitId: buVenues.id });
    expect(created.assetNumber).toMatch(/^AST-\d{4}-\d{4,}$/);
    expect(created).toMatchObject({ crownJewel: true, dataClassification: null, classification: "INTERNAL", status: "ACTIVE", sourceSystem: null, verificationStatus: null });
    const [event] = await auditOf(created.id, "asset.created");
    expect(event).toMatchObject({ recordType: "Asset", recordLabel: created.assetNumber, actorId: manager.userId });
  });

  it("refuses a role without inventory.manage and references from another organization", async () => {
    await expectError(asset(reader, "Reader's asset"), "FORBIDDEN");
    const foreignUnit = await getDb().businessUnit.create({ data: { organizationId: other.organizationId, name: `Foreign ${randomUUID()}` } });
    await expectError(asset(manager, "Asset in a foreign unit", { businessUnitId: foreignUnit.id }), "VALIDATION");
    await expectError(asset(manager, "Asset with a foreign owner", { businessOwnerId: outsider.userId }), "VALIDATION");
  });

  it("lets owners change their own assets only, and refuses a stale version", async () => {
    const own = await asset(manager, "Owner's CRM", { businessOwnerId: owner.userId });
    const changed = await updateAsset(owner, own.id, { name: "Owner's CRM platform", kind: "APPLICATION", businessOwnerId: owner.userId, rowVersion: own.rowVersion });
    expect(changed.rowVersion).toBe(own.rowVersion + 1);
    await expectError(updateAsset(stranger, own.id, { name: "Hijacked", kind: "APPLICATION", rowVersion: changed.rowVersion }), "FORBIDDEN");
    await expectError(updateAsset(owner, own.id, { name: "Late edit", kind: "APPLICATION", businessOwnerId: owner.userId, rowVersion: own.rowVersion }), "CONFLICT");
    const [event] = await auditOf(own.id, "asset.updated");
    expect(event?.previousValues).toMatchObject({ name: "Owner's CRM" });
    expect(event?.newValues).toMatchObject({ name: "Owner's CRM platform" });
  });

  it("reports an asset in another organization as not found", async () => {
    const hidden = await asset(manager, "Other organization's view of this");
    await expectError(getAssetByNumber(outsider, hidden.assetNumber), "NOT_FOUND");
    await expectError(updateAsset(outsider, hidden.id, { name: "Cross-org", kind: "SYSTEM", rowVersion: 1 }), "NOT_FOUND");
    await expectError(retireAsset(outsider, hidden.id, { rationale: RATIONALE, rowVersion: 1 }), "NOT_FOUND");
  });

  it("retires and reactivates with a rationale, never deletes, and refuses edits while retired", async () => {
    const a = await asset(manager, "Legacy scheduling server");
    await expectError(retireAsset(manager, a.id, { rationale: "short", rowVersion: a.rowVersion }), "VALIDATION");
    const retired = await retireAsset(manager, a.id, { rationale: RATIONALE, rowVersion: a.rowVersion });
    expect(retired).toMatchObject({ status: "RETIRED", retiredById: manager.userId, retirementReason: RATIONALE });
    await expectError(updateAsset(manager, a.id, { name: "Edited", kind: "SYSTEM", rowVersion: retired.rowVersion }), "WORKFLOW", /Reactivate/);
    await expectError(retireAsset(manager, a.id, { rationale: RATIONALE, rowVersion: retired.rowVersion }), "WORKFLOW");
    const back = await reactivateAsset(manager, a.id, { rationale: "Back in use for the winter season.", rowVersion: retired.rowVersion });
    expect(back).toMatchObject({ status: "ACTIVE", retiredAt: null, retirementReason: null });
    expect((await auditOf(a.id, "asset.retired"))[0]?.rationale).toBe(RATIONALE);
    await expect(getDb().asset.delete({ where: { id: a.id } })).rejects.toThrow(/permission denied/);
  });
});

describe("who can see an asset", () => {
  it("applies clearance: a restricted asset is hidden from roles below it unless they are a named party", async () => {
    const restricted = await asset(manager, "Identity platform", { classification: "RESTRICTED", technicalOwnerId: analyst.userId });
    const other = await asset(manager, "Privileged vault", { classification: "RESTRICTED" });
    expect((await getAssetByNumber(analyst, restricted.assetNumber)).id).toBe(restricted.id);
    await expectError(getAssetByNumber(analyst, other.assetNumber), "NOT_FOUND");
    await expectError(getAssetByNumber(reader, restricted.assetNumber), "NOT_FOUND");
    const listed = await listAssets(analyst, { q: "Privileged vault" });
    expect(listed.total).toBe(0);
    const exported = await exportAssets(manager, { q: "Privileged vault" });
    expect(exported.map((r) => r.id)).toEqual([other.id]);
    expect(await getDb().auditEvent.count({ where: { organizationId: org.organizationId, action: "asset.exported" } })).toBeGreaterThan(0);
  });

  it("applies business unit scope to reading, creating and moving", async () => {
    const venue = await asset(manager, "Venue gate scanners", { businessUnitId: buVenues.id });
    const finance = await asset(manager, "Ledger", { businessUnitId: buFinance.id });
    expect((await getAssetByNumber(scoped, venue.assetNumber)).id).toBe(venue.id);
    await expectError(getAssetByNumber(scoped, finance.assetNumber), "NOT_FOUND");
    const listed = await listAssets(scoped, { pageSize: 100 });
    expect(listed.rows.every((r) => r.businessUnit?.id === buVenues.id)).toBe(true);

    await expectError(asset(scoped, "Finance asset from a venue analyst", { businessUnitId: buFinance.id }), "FORBIDDEN", /limited/);
    await expectError(asset(scoped, "Organization-wide asset from a venue analyst"), "FORBIDDEN", /limited/);
    const own = await asset(scoped, "Venue Wi-Fi controllers", { businessUnitId: buVenues.id });
    await expectError(updateAsset(scoped, own.id, { name: own.name, kind: "APPLICATION", businessUnitId: buFinance.id, rowVersion: own.rowVersion }), "FORBIDDEN", /limited/);
  });

  it("refuses an export to a role without inventory.export", async () => {
    await expectError(exportAssets(owner, {}), "FORBIDDEN");
  });
});

describe("business processes", () => {
  it("records stated recovery objectives and links the assets the process depends on", async () => {
    const proc = await createProcess(manager, { name: "Live event delivery", criticality: "CRITICAL", rtoMinutes: "60", rpoMinutes: "15", ownerId: owner.userId });
    expect(proc).toMatchObject({ processNumber: expect.stringMatching(/^BPR-\d{4}-\d{4,}$/), rtoMinutes: 60, rpoMinutes: 15 });
    const unstated = await createProcess(manager, { name: "Crew logistics" });
    expect(unstated).toMatchObject({ criticality: null, rtoMinutes: null, rpoMinutes: null });

    const a = await asset(manager, "Navigator scheduling");
    await linkProcessAsset(owner, proc.id, { targetId: a.id });
    await expectError(linkProcessAsset(owner, proc.id, { targetId: a.id }), "CONFLICT");
    expect((await listAssetsForProcess(reader, proc.id)).rows.map((r) => r.id)).toEqual([a.id]);
    expect((await auditOf(proc.id, "business_process.asset_linked"))[0]?.newValues).toEqual({ assetId: a.id });

    await expectError(linkProcessAsset(stranger, proc.id, { targetId: a.id }), "FORBIDDEN");
    await unlinkProcessAsset(owner, proc.id, a.id);
    expect((await listAssetsForProcess(owner, proc.id)).rows).toEqual([]);
    await expectError(unlinkProcessAsset(owner, proc.id, a.id), "NOT_FOUND");
  });

  it("refuses a stale version and a negative recovery objective", async () => {
    const proc = await createProcess(manager, { name: "Supplier payments" });
    await updateProcess(manager, proc.id, { name: "Supplier payment runs", rowVersion: proc.rowVersion });
    await expectError(updateProcess(manager, proc.id, { name: "Late", rowVersion: proc.rowVersion }), "CONFLICT");
    await expectError(createProcess(manager, { name: "Broken", rtoMinutes: "-5" }), "VALIDATION");
    await expectError(getProcessByNumber(outsider, proc.processNumber), "NOT_FOUND");
    expect((await listProcesses(reader, { q: "Supplier payment runs" })).total).toBe(1);
  });
});

describe("linking risks to inventory", () => {
  it("needs edit access to the risk and view access to the asset", async () => {
    const r = await risk("Ransomware on the ticketing platform");
    const a = await asset(manager, "Ticket scanners");
    const hidden = await asset(manager, "Restricted HSM", { classification: "RESTRICTED" });

    await linkRiskAsset(owner, r.id, { targetId: a.id });
    const [event] = await auditOf(r.id, "risk.asset_linked");
    expect(event).toMatchObject({ recordType: "Risk", newValues: { assetId: a.id } });

    await expectError(linkRiskAsset(owner, r.id, { targetId: hidden.id }), "NOT_FOUND");
    await expectError(linkRiskAsset(reader, r.id, { targetId: a.id }), "FORBIDDEN");
    await expectError(linkRiskAsset(stranger, r.id, { targetId: a.id }), "FORBIDDEN");
    await expectError(linkRiskAsset(outsider, r.id, { targetId: a.id }), "NOT_FOUND");
    await expectError(linkRiskAsset(owner, r.id, { targetId: a.id }), "CONFLICT");

    const restrictedRisk = await risk("Restricted insider risk", { classification: "RESTRICTED" });
    await expectError(linkRiskAsset(analyst, restrictedRisk.id, { targetId: a.id }), "NOT_FOUND");
  });

  it("shows each side only what the caller can see and counts the rest", async () => {
    const r = await risk("Data theft from the identity platform");
    const visible = await asset(manager, "Mail gateway");
    const restricted = await asset(manager, "Entra ID tenant", { classification: "RESTRICTED" });
    await linkRiskAsset(manager, r.id, { targetId: visible.id });
    await linkRiskAsset(manager, r.id, { targetId: restricted.id });
    const proc = await createProcess(manager, { name: "Identity administration" });
    await linkRiskProcess(manager, r.id, { targetId: proc.id });

    const forOwner = await listRiskInventory(owner, r.id);
    expect(forOwner.assets.rows.map((x) => x.id)).toEqual([visible.id]);
    expect(forOwner.assets.hidden).toBe(1);
    expect(forOwner.processes.rows.map((x) => x.id)).toEqual([proc.id]);
    expect(forOwner.canEdit).toBe(true);
    expect((await listRiskInventory(reader, r.id)).canEdit).toBe(false);

    const related = await listRelatedRecords(owner, { type: "RISK", id: r.id });
    expect(related.rows.filter((x) => x.relationship === "Affected asset").map((x) => x.id)).toEqual([visible.id]);

    const restrictedRisk = await risk("Restricted fraud case", { classification: "RESTRICTED" });
    await linkRiskAsset(manager, restrictedRisk.id, { targetId: visible.id });
    const fromAsset = await listRisksForAsset(analyst, visible.id);
    expect(fromAsset.rows.map((x) => x.id)).toEqual([r.id]);
    expect(fromAsset.hidden).toBe(1);

    const choices = await listRiskLinkChoices(owner, r.id);
    expect(choices.assets.map((x) => x.id)).not.toContain(visible.id);
    expect(choices.assets.map((x) => x.id)).not.toContain(restricted.id);
    await expectError(listRiskLinkChoices(analyst, restrictedRisk.id), "NOT_FOUND");
  });

  it("refuses links to retired records and on closed risks, and keeps links made earlier", async () => {
    const r = await risk("Outage of the legacy booking system");
    const a = await asset(manager, "Legacy booking system");
    await linkRiskAsset(manager, r.id, { targetId: a.id });
    const retired = await retireAsset(manager, a.id, { rationale: RATIONALE, rowVersion: a.rowVersion });
    const other = await risk("Second risk on the legacy booking system");
    await expectError(linkRiskAsset(manager, other.id, { targetId: a.id }), "WORKFLOW", /retired/);
    expect((await listRiskInventory(manager, r.id)).assets.rows.map((x) => x.id)).toEqual([a.id]);

    const proc = await createProcess(manager, { name: "Retired process" });
    await retireProcess(manager, proc.id, { rationale: RATIONALE, rowVersion: proc.rowVersion });
    await expectError(linkRiskProcess(manager, other.id, { targetId: proc.id }), "WORKFLOW", /retired/);
    expect(retired.status).toBe("RETIRED");

    await unlinkRiskAsset(manager, r.id, a.id);
    expect((await auditOf(r.id, "risk.asset_unlinked"))[0]?.previousValues).toEqual({ assetId: a.id });
  });

  it("refuses links on a closed risk", async () => {
    const db = getDb();
    const r = await risk("Risk that will be closed");
    await db.risk.update({ where: { id: r.id }, data: { lifecycleStatus: "CLOSED" } });
    const a = await asset(manager, "Asset for a closed risk");
    await expectError(linkRiskAsset(manager, r.id, { targetId: a.id }), "WORKFLOW", /Closed or archived/);
  });
});

describe("exceptions that name an asset in scope", () => {
  it("stores the asset on a scope item when the requester can see it and it is active", async () => {
    const a = await asset(manager, "Legacy scanner fleet");
    const hidden = await asset(manager, "Restricted scanner", { classification: "RESTRICTED" });
    const retired = await asset(manager, "Retired scanner");
    await retireAsset(manager, retired.id, { rationale: RATIONALE, rowVersion: retired.rowVersion });

    const ex = await createExceptionDraft(analyst, { title: "Scanners cannot run EDR", categoryId: exceptionCategoryId });
    const saved = await saveExceptionDraft(analyst, ex.id, { rowVersion: 1, scopeItems: [{ kind: "ASSET", identifier: "Scanner fleet", assetId: a.id }] });
    const detail = await getExceptionByNumber(analyst, saved.exceptionNumber);
    expect(detail.scopeItems.map((i) => i.assetId)).toEqual([a.id]);

    await expectError(saveExceptionDraft(analyst, ex.id, { rowVersion: saved.rowVersion, scopeItems: [{ kind: "ASSET", identifier: "Hidden", assetId: hidden.id }] }), "VALIDATION");
    await expectError(saveExceptionDraft(analyst, ex.id, { rowVersion: saved.rowVersion, scopeItems: [{ kind: "ASSET", identifier: "Retired", assetId: retired.id }] }), "VALIDATION");

    const fromAsset = await listExceptionsForAsset(manager, a.id);
    expect(fromAsset.rows.map((r) => r.exception.id)).toEqual([ex.id]);
    expect(fromAsset.rows[0]?.excluded).toBe(false);
    const related = await listRelatedRecords(manager, { type: "ASSET", id: a.id });
    expect(related.rows.map((x) => x.id)).toContain(ex.id);
  });
});

describe("comments and history on assets", () => {
  it("lets parties and the risk office comment, and shows the comment in the asset's history", async () => {
    const a = await asset(manager, "Commented asset", { businessOwnerId: owner.userId });
    const comment = await addComment(owner, { type: "ASSET", id: a.id }, { body: "Owner confirms the platform is still in use." });
    await expectError(addComment(stranger, { type: "ASSET", id: a.id }, { body: "Not my asset to comment on." }), "FORBIDDEN");
    await expectError(addComment(reader, { type: "ASSET", id: a.id }, { body: "Read-only users do not comment." }), "FORBIDDEN");
    await expectError(addComment(outsider, { type: "ASSET", id: a.id }, { body: "From another organization." }), "NOT_FOUND");
    const timeline = await listRecordTimeline(owner, { type: "ASSET", id: a.id });
    expect(timeline.entries.some((e) => e.kind === "comment" && e.id === comment.commentId)).toBe(true);
    expect(timeline.entries.some((e) => e.kind === "event" && e.event.action === "asset.created")).toBe(true);
    expect((await auditOf(a.id, "asset.comment_added")).length).toBe(1);
  });
});

describe("asset CSV import", () => {
  const csv = (rows: Record<string, string>[]) =>
    toCsv(
      ASSET_IMPORT_COLUMNS.map((c) => c.column),
      rows.map((r) => ASSET_IMPORT_COLUMNS.map((c) => r[c.column] ?? "")),
    );

  it("imports nothing when any row has a problem, then everything in one change when the file is clean", async () => {
    const tag = randomUUID().slice(0, 8);
    const bad = csv([
      { name: `Imported A ${tag}`, kind: "APPLICATION", business_unit: "Venues", source_record_id: `CMDB-A-${tag}` },
      { name: `Imported B ${tag}`, kind: "NOT_A_KIND" },
    ]);
    const report = await dryRunAssetImport(manager, { fileName: "assets.csv", content: bad });
    expect(report).toMatchObject({ dataRowCount: 2, readyCount: 1, errorCount: 1 });
    await expectError(commitAssetImport(manager, { fileName: "assets.csv", content: bad, sha256: report.sha256 }), "VALIDATION", /Nothing was imported/);
    expect(await getDb().asset.count({ where: { organizationId: org.organizationId, name: { contains: tag } } })).toBe(0);

    const good = csv([
      { name: `Imported A ${tag}`, kind: "APPLICATION", business_unit: "Venues", source_record_id: `CMDB-A-${tag}`, observed_at: "2026-11-01", confidence: "HIGH" },
      { name: `Imported B ${tag}`, kind: "SYSTEM", crown_jewel: "yes" },
    ]);
    await expectError(commitAssetImport(manager, { fileName: "assets.csv", content: good, sha256: report.sha256 }), "CONFLICT", /changed since it was checked/);
    const result = await commitAssetImport(manager, { fileName: "assets.csv", content: good, sha256: fingerprint(good) });
    expect(result.assetNumbers).toHaveLength(2);
    const imported = await getDb().asset.findMany({ where: { organizationId: org.organizationId, name: { contains: tag } }, orderBy: { assetNumber: "asc" } });
    expect(imported.map((a) => [a.sourceSystem, a.verificationStatus])).toEqual([
      ["csv-import", "UNVERIFIED"],
      ["csv-import", "UNVERIFIED"],
    ]);
    expect(imported[0]).toMatchObject({ sourceRecordId: `CMDB-A-${tag}`, confidence: "HIGH", businessUnitId: buVenues.id });
    expect(imported[0]?.retrievedAt).toBeInstanceOf(Date);
    const batch = await getDb().importBatch.findUniqueOrThrow({ where: { id: result.batchId } });
    expect(batch).toMatchObject({ module: "assets", rowCount: 2 });
    expect((await auditOf(result.batchId, "import.committed"))[0]?.newValues).toMatchObject({ module: "assets", rowCount: 2 });

    await expectError(commitAssetImport(manager, { fileName: "assets.csv", content: good, sha256: fingerprint(good) }), "CONFLICT", /already imported/);
    const again = csv([{ name: `Imported C ${tag}`, kind: "SYSTEM", source_record_id: `cmdb-a-${tag}` }]);
    const second = await dryRunAssetImport(manager, { fileName: "again.csv", content: again });
    expect(second.errors[0]?.message).toMatch(/already imported/);
  });

  it("refuses roles without import rights and rows outside a scoped importer's units", async () => {
    const content = csv([{ name: "Scoped import", kind: "SYSTEM", business_unit: "Finance" }]);
    await expectError(dryRunAssetImport(analyst, { fileName: "a.csv", content }), "FORBIDDEN");
    await expectError(dryRunAssetImport(reader, { fileName: "a.csv", content }), "FORBIDDEN");
    const scopedManager = { ...(await org.user("scoped-manager", ["CYBER_RISK_MANAGER"])), scope: scoped.scope };
    const report = await dryRunAssetImport(scopedManager, { fileName: "a.csv", content });
    expect(report.errors.map((e) => e.column)).toEqual(["business_unit"]);
  });
});

describe("database protections for the inventory", () => {
  it("refuses simulated records outside a demonstration organization, in the service and in the database", async () => {
    await expectError(createAsset(manager, { name: "Simulated", kind: "SYSTEM" }, { sourceSystem: "demo-seed", verificationStatus: "SIMULATED" }), "FORBIDDEN", /demonstration/);
    await expectError(createAsset(manager, { name: "AI draft", kind: "SYSTEM" }, { sourceSystem: "assistant", verificationStatus: "AI_DRAFT" }), "FORBIDDEN");
    const a = await asset(manager, "Real asset");
    await asMigrator(async (client) => {
      await expect(client.query(`UPDATE "Asset" SET "sourceSystem" = 'x', "verificationStatus" = 'SIMULATED' WHERE "id" = $1`, [a.id])).rejects.toThrow(/demonstration/i);
      await expect(client.query(`UPDATE "Asset" SET "verificationStatus" = 'UNVERIFIED' WHERE "id" = $1`, [a.id])).rejects.toThrow(/provenance_complete/);
      await expect(client.query(`UPDATE "Asset" SET "status" = 'RETIRED' WHERE "id" = $1`, [a.id])).rejects.toThrow(/retirement_recorded/);
      await expect(client.query(`UPDATE "Asset" SET "name" = '  ' WHERE "id" = $1`, [a.id])).rejects.toThrow(/name_not_blank/);
    });
  });

  it("refuses links and placements across organizations", async () => {
    const a = await asset(manager, "Local asset");
    const foreignRisk = await createRisk(outsider, riskInput(other.category("Ransomware").id, { title: "Foreign risk" }));
    const foreignUnit = await getDb().businessUnit.create({ data: { organizationId: other.organizationId, name: `Foreign BU ${randomUUID()}` } });
    await asMigrator(async (client) => {
      await expect(
        client.query(`INSERT INTO "RiskAsset" ("id","organizationId","riskId","assetId","createdById") VALUES ($1,$2,$3,$4,$5)`, [randomUUID(), org.organizationId, foreignRisk.id, a.id, manager.userId]),
      ).rejects.toThrow(/same organization/);
      await expect(client.query(`UPDATE "Asset" SET "businessUnitId" = $1 WHERE "id" = $2`, [foreignUnit.id, a.id])).rejects.toThrow(/same organization/);
    });
    await expectError(linkRiskAsset(outsider, foreignRisk.id, { targetId: a.id }), "NOT_FOUND");
  });
});

describe("migration 20261207000100_inventory", () => {
  it("rolls back and re-applies, keeping risks, exceptions, their comments, scope items and risk imports", async () => {
    const r = await risk("Risk that survives the inventory rollback");
    const a = await asset(manager, "Asset removed by the rollback");
    await linkRiskAsset(manager, r.id, { targetId: a.id });
    await addComment(manager, { type: "ASSET", id: a.id }, { body: "Removed with the asset." });
    const riskComment = await addComment(manager, { type: "RISK", id: r.id }, { body: "Kept through the inventory rollback." });
    const ex = await createExceptionDraft(analyst, { title: "Exception that keeps its scope", categoryId: exceptionCategoryId });
    await saveExceptionDraft(analyst, ex.id, { rowVersion: 1, scopeItems: [{ kind: "ASSET", identifier: "Kept identifier", assetId: a.id }] });
    const riskBatch = await getDb().importBatch.create({ data: { organizationId: org.organizationId, fileName: "risks.csv", fileSha256: fingerprint(randomUUID()), rowCount: 1, createdById: manager.userId } });

    await asMigrator(async (client) => {
      await client.query("BEGIN");
      try {
        const count = async (sql: string, params: unknown[] = []) => (await client.query(sql, params)).rows[0].n as number;
        const risks = await count(`SELECT count(*)::int AS n FROM "Risk"`);
        const riskComments = await count(`SELECT count(*)::int AS n FROM "Comment" WHERE "riskId" IS NOT NULL`);
        const scopeItems = await count(`SELECT count(*)::int AS n FROM "ExceptionScopeItem"`);

        await rollBackTo(client, "20261207000100_inventory");
        const tables = await client.query(`SELECT table_name FROM information_schema.tables WHERE table_name IN ('Asset','BusinessProcess','RiskAsset','RiskProcess','ProcessAsset')`);
        expect(tables.rows).toEqual([]);
        expect(await count(`SELECT count(*)::int AS n FROM "Risk"`)).toBe(risks);
        expect(await count(`SELECT count(*)::int AS n FROM "Comment" WHERE "riskId" IS NOT NULL`)).toBe(riskComments);
        expect(await count(`SELECT count(*)::int AS n FROM "ExceptionScopeItem"`)).toBe(scopeItems);
        expect((await client.query(`SELECT "identifier" FROM "ExceptionScopeItem" WHERE "exceptionId" = $1`, [ex.id])).rows).toEqual([{ identifier: "Kept identifier" }]);
        expect((await client.query(`SELECT "body" FROM "Comment" WHERE "id" = $1`, [riskComment.commentId])).rows[0]?.body).toBe("Kept through the inventory rollback.");
        expect(await count(`SELECT count(*)::int AS n FROM "ImportBatch" WHERE "id" = $1`, [riskBatch.id])).toBe(1);

        await reapplyFrom(client, "20261207000100_inventory");
        expect((await client.query(`SELECT "module" FROM "ImportBatch" WHERE "id" = $1`, [riskBatch.id])).rows[0]?.module).toBe("risks");
        const checks = await client.query(
          `SELECT conname FROM pg_constraint WHERE conname IN ('Comment_exactly_one_subject','Asset_provenance_complete','BusinessProcess_recovery_objectives_valid','ImportBatch_module_format') AND convalidated`,
        );
        expect(checks.rows).toHaveLength(4);
        const triggers = await client.query(`SELECT tgname FROM pg_trigger WHERE tgname IN ('asset_integrity','risk_asset_same_organization','exception_scope_asset_same_organization')`);
        expect(triggers.rows).toHaveLength(3);
      } finally {
        await client.query("ROLLBACK");
      }
    });
    expect((await listRiskInventory(manager, r.id)).assets.rows.map((x) => x.id)).toEqual([a.id]);
  });
});
