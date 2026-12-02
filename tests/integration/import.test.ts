import { beforeAll, describe, expect, it } from "vitest";
import type { RequestContext } from "@/server/authz/authorize";
import { getDashboard } from "@/server/domains/dashboard/metrics";
import { getDb } from "@/server/db";
import { MAX_IMPORT_BYTES } from "@/server/domains/risk/import";
import { commitImport, dryRunImport, fingerprint, IMPORT_COLUMNS, MAX_IMPORT_ROWS } from "@/server/domains/risk/import";
import { identifyRisk } from "@/server/domains/risk/service";
import { toCsv } from "@/server/csv";
import { createTestOrg } from "./helpers";

type Org = Awaited<ReturnType<typeof createTestOrg>>;

let org: Org;
let other: Org;
let manager: RequestContext;
let ciso: RequestContext;
let assessor: RequestContext;
let reader: RequestContext;
let owner: RequestContext;
let otherOwner: RequestContext;
let imported: ReturnType<typeof fileOf>;
let importedRiskNumbers: string[];
let importedBatchId: string;

const HEADER = IMPORT_COLUMNS.map((c) => c.column);
let counter = 0;

function rowOf(over: Record<string, string> = {}): Record<string, string> {
  counter += 1;
  return {
    title: `Ticketing outage scenario ${counter}`,
    category: "Ransomware",
    threat_or_condition: "unpatched ticketing servers reachable from venue networks",
    risk_event: "ransomware encryption of the ticketing system",
    affected_asset_or_process: "ticket sales at venues",
    business_consequence: "lost ticket revenue and customer complaints",
    date_identified: "2026-10-15",
    ...over,
  };
}

function fileOf(rows: Record<string, string>[], fileName = "risks.csv") {
  const content = toCsv(HEADER, rows.map((r) => HEADER.map((c) => r[c] ?? "")));
  return { fileName, content, sha256: fingerprint(content) };
}

const riskCount = () => getDb().risk.count({ where: { organizationId: org.organizationId } });
const batchCount = () => getDb().importBatch.count({ where: { organizationId: org.organizationId } });
const metric = async (ctx: RequestContext, key: string) => (await getDashboard(ctx)).metrics.find((m) => m.key === key)!.value;

async function expectError(promise: Promise<unknown>, code: string, pattern?: RegExp) {
  await expect(promise).rejects.toMatchObject({ code, ...(pattern ? { message: expect.stringMatching(pattern) } : {}) });
}

beforeAll(async () => {
  org = await createTestOrg("Import Org");
  other = await createTestOrg("Other Import Org");
  manager = await org.user("manager", ["CYBER_RISK_MANAGER"]);
  ciso = await org.user("ciso", ["CISO"]);
  assessor = await org.user("assessor", ["RISK_ASSESSOR"]);
  reader = await org.user("reader", ["READ_ONLY_USER"]);
  owner = await org.user("owner", ["BUSINESS_RISK_OWNER"]);
  otherOwner = await other.user("other-owner", ["BUSINESS_RISK_OWNER"]);
});

describe("CSV risk import", () => {
  it("is limited to people who can create risks, assign owners and import", async () => {
    const f = fileOf([rowOf()]);
    await expectError(dryRunImport(assessor, f), "FORBIDDEN");
    await expectError(dryRunImport(reader, f), "FORBIDDEN");
    await expectError(commitImport(assessor, f), "FORBIDDEN");
    await expectError(commitImport(owner, f), "FORBIDDEN");
    expect((await dryRunImport(manager, f)).readyCount).toBe(1);
    expect((await dryRunImport(ciso, f)).readyCount).toBe(1);
  });

  it("reports every problem with its line and column, and writes nothing", async () => {
    const before = await riskCount();
    const f = fileOf([rowOf(), rowOf({ category: "Nope" }), rowOf({ owner_email: owner.email }), rowOf({ date_identified: "2999-01-01" })]);
    const report = await dryRunImport(manager, f);
    expect(report).toMatchObject({ dataRowCount: 4, readyCount: 2, errorCount: 2, previousImport: null });
    expect(report.errors.map((e) => [e.line, e.column])).toEqual([
      [3, "category"],
      [5, "date_identified"],
    ]);
    expect(report.preview.map((p) => p.line)).toEqual([2, 4]);
    expect(report.preview[1]!.owner).toBe(owner.email);
    expect(await riskCount()).toBe(before);
    expect(await batchCount()).toBe(0);
  });

  it("refuses to import a file with any problem, and creates nothing", async () => {
    const before = await riskCount();
    const f = fileOf([rowOf(), rowOf({ category: "Nope" })]);
    await expectError(commitImport(manager, f), "VALIDATION", /Nothing was imported/);
    await expect(commitImport(manager, f)).rejects.toMatchObject({ issues: [expect.objectContaining({ path: "line 3, category" })] });
    expect(await riskCount()).toBe(before);
    expect(await batchCount()).toBe(0);
  });

  it("refuses a file that has changed since it was checked", async () => {
    const f = fileOf([rowOf()]);
    await expectError(commitImport(manager, { ...f, sha256: fingerprint("a different file") }), "CONFLICT", /changed since it was checked/);
  });

  it("refuses a file that is not CSV, is empty, or does not parse", async () => {
    await expect(dryRunImport(manager, { fileName: "risks.xlsx", content: toCsv(HEADER, []) })).rejects.toMatchObject({
      code: "VALIDATION",
      issues: [expect.objectContaining({ message: expect.stringMatching(/ending in \.csv/) })],
    });
    await expect(dryRunImport(manager, { fileName: "risks.csv", content: "" })).rejects.toMatchObject({
      code: "VALIDATION",
      issues: [expect.objectContaining({ message: "The file is empty." })],
    });
    const broken = await dryRunImport(manager, { fileName: "risks.csv", content: `${HEADER.join(",")}\n"open` }).catch((e) => e);
    expect(broken).toMatchObject({ code: "VALIDATION", issues: [expect.objectContaining({ path: "line 2" })] });
  });

  it("refuses more rows than the limit and files larger than the size limit", async () => {
    const many = await dryRunImport(manager, fileOf(Array.from({ length: MAX_IMPORT_ROWS + 1 }, () => rowOf())));
    expect(many.readyCount).toBe(0);
    expect(many.errors[0]!.message).toMatch(/split the file/);
    await expectError(dryRunImport(manager, { fileName: "big.csv", content: "x".repeat(MAX_IMPORT_BYTES + 1) }), "VALIDATION", /larger than/);
  });

  it("checks owners against active users of this organization and their roles", async () => {
    const report = await dryRunImport(
      manager,
      fileOf([rowOf({ owner_email: otherOwner.email }), rowOf({ owner_email: assessor.email }), rowOf({ owner_email: "nobody@example.test" })]),
    );
    expect(report.errors.map((e) => e.column)).toEqual(["owner_email", "owner_email", "owner_email"]);
    expect(report.errors[0]!.message).toMatch(/not an active user/);
    expect(report.errors[1]!.message).toMatch(/Business Risk Owner, Executive or CISO/);
  });

  it("imports a clean file as Draft, unassessed risks, with audit history and a batch record", async () => {
    const before = { unassessed: await metric(manager, "unassessed"), active: await metric(manager, "activeRisks") };
    imported = fileOf([
      rowOf({ owner_email: owner.email, classification: "confidential", description: "Ticketing is shared across all venues." }),
      rowOf({ category: "ransomware", title: "  Unowned ticketing scenario  " }),
    ]);

    const result = await commitImport(manager, imported);
    importedRiskNumbers = result.riskNumbers;
    importedBatchId = result.batchId;
    expect(result.riskNumbers).toHaveLength(2);

    const risks = await getDb().risk.findMany({ where: { organizationId: org.organizationId, riskNumber: { in: result.riskNumbers } }, orderBy: { riskNumber: "asc" } });
    expect(risks).toHaveLength(2);
    const [owned, unowned] = risks as [(typeof risks)[number], (typeof risks)[number]];
    expect(owned).toMatchObject({
      lifecycleStatus: "DRAFT",
      assessmentState: "UNASSESSED",
      residualRating: null,
      ownerId: owner.userId,
      classification: "CONFIDENTIAL",
      identifiedById: manager.userId,
      createdById: manager.userId,
      description: "Ticketing is shared across all venues.",
    });
    expect(owned.riskStatement).toBe(
      "Due to unpatched ticketing servers reachable from venue networks, there is a risk that ransomware encryption of the ticketing system may occur, affecting ticket sales at venues, resulting in lost ticket revenue and customer complaints.",
    );
    expect(unowned).toMatchObject({ lifecycleStatus: "DRAFT", ownerId: null, title: "Unowned ticketing scenario" });

    const batch = await getDb().importBatch.findUniqueOrThrow({ where: { id: result.batchId } });
    expect(batch).toMatchObject({ organizationId: org.organizationId, fileName: "risks.csv", fileSha256: imported.sha256, rowCount: 2, createdById: manager.userId });

    const created = await getDb().auditEvent.findMany({ where: { organizationId: org.organizationId, action: "risk.created", recordId: { in: risks.map((r) => r.id) } } });
    expect(created).toHaveLength(2);
    for (const event of created) {
      expect(event).toMatchObject({ sourceSystem: "csv-import", actorId: manager.userId });
      expect(event.newValues).toMatchObject({ importBatchId: result.batchId, lifecycleStatus: "DRAFT" });
    }

    const [committed] = await getDb().auditEvent.findMany({ where: { organizationId: org.organizationId, action: "import.committed", recordId: result.batchId } });
    expect(committed).toMatchObject({ recordType: "ImportBatch", sourceSystem: "csv-import", actorId: manager.userId, recordLabel: "risks.csv" });
    expect(committed!.newValues).toMatchObject({ fileSha256: imported.sha256, rowCount: 2, riskNumbers: result.riskNumbers });

    // Imported risks are unassessed, so they are not counted as low.
    expect(await metric(manager, "unassessed")).toBe(before.unassessed + 2);
    expect(await metric(manager, "activeRisks")).toBe(before.active + 2);
  });

  it("refuses the same file again, at the check and at the import", async () => {
    const before = await riskCount();
    const report = await dryRunImport(manager, imported);
    expect(report.previousImport).toMatchObject({ batchId: importedBatchId });
    expect(report.readyCount).toBe(2);
    await expectError(commitImport(manager, imported), "CONFLICT", /already imported/);
    expect(await riskCount()).toBe(before);
  });

  it("keeps one batch per file at the database as well", async () => {
    await expect(
      getDb().importBatch.create({
        data: { organizationId: org.organizationId, fileName: "copy.csv", fileSha256: imported.sha256, rowCount: 1, createdById: manager.userId },
      }),
    ).rejects.toThrow();
  });

  it("lets an imported risk take the normal path once it has an owner", async () => {
    const owned = await getDb().risk.findFirstOrThrow({ where: { organizationId: org.organizationId, riskNumber: importedRiskNumbers[0] } });
    const unowned = await getDb().risk.findFirstOrThrow({ where: { organizationId: org.organizationId, riskNumber: importedRiskNumbers[1] } });
    await expectError(identifyRisk(manager, unowned.id), "WORKFLOW", /owner/);
    const identified = await identifyRisk(manager, owned.id);
    expect(identified.lifecycleStatus).toBe("IDENTIFIED");
  });

  it("does not let one organization's file see or import another's people", async () => {
    const otherManager = await other.user("other-manager", ["CYBER_RISK_MANAGER"]);
    const report = await dryRunImport(otherManager, fileOf([rowOf({ owner_email: owner.email })]));
    expect(report.errors[0]!.message).toMatch(/not an active user/);
  });
});
