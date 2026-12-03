import { Client } from "pg";
import { beforeAll, describe, expect, it } from "vitest";
import { listAuditEvents } from "@/server/audit/query";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { CHANGE_HISTORY_RECORD_TYPES } from "@/server/domains/control/schemas";
import {
  addControlApplicability,
  addControlCompensation,
  createControl,
  exportControls,
  getControlDetail,
  listControls,
  reassignControlOwners,
  removeControlApplicability,
  removeControlCompensation,
  setControlDesignation,
  updateControl,
} from "@/server/domains/control/service";
import { createAsset, retireAsset } from "@/server/domains/inventory/service";
import { createRisk } from "@/server/domains/risk/service";
import { asMigrator, reapplyFrom, rollBackTo } from "./migrations";
import { createTestOrg, riskInput } from "./helpers";

type Org = Awaited<ReturnType<typeof createTestOrg>>;

let org: Org;
let other: Org;
let crm: RequestContext;
let ciso: RequestContext;
let controlOwner: RequestContext;
let compliance: RequestContext;
let auditor: RequestContext;
let reader: RequestContext;
let external: RequestContext;
let outsider: RequestContext;
let unitId: string;
let otherUnitId: string;

const RATIONALE = "Agreed in the quarterly control library review.";

async function expectError(promise: Promise<unknown>, code: string, message?: RegExp) {
  await expect(promise).rejects.toMatchObject({ code, ...(message ? { message: expect.stringMatching(message) } : {}) });
}

const asApp = async <T>(run: (client: Client) => Promise<T>): Promise<T> => {
  const client = new Client({ connectionString: process.env.TEST_DATABASE_URL });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
};

const control = (ctx: RequestContext, name: string, extra: Record<string, unknown> = {}) => createControl(ctx, { name, nature: "PREVENTIVE", ...extra });
const version = async (id: string) => (await getDb().control.findUniqueOrThrow({ where: { id } })).rowVersion;
const actions = async (id: string) =>
  (await getDb().auditEvent.findMany({ where: { recordType: "Control", recordId: id }, orderBy: { occurredAt: "asc" } })).map((e) => e.action);

beforeAll(async () => {
  org = await createTestOrg("Control Library Org");
  other = await createTestOrg("Other Control Org");
  crm = await org.user("crm", ["CYBER_RISK_MANAGER"]);
  ciso = await org.user("ciso", ["CISO"]);
  controlOwner = await org.user("control-owner", ["CONTROL_OWNER"]);
  compliance = await org.user("compliance", ["COMPLIANCE_MANAGER"]);
  auditor = await org.user("auditor", ["INTERNAL_AUDITOR"]);
  reader = await org.user("reader", ["READ_ONLY_USER"]);
  external = await org.user("external", ["EXTERNAL_AUDITOR"]);
  outsider = await other.user("outsider", ["CYBER_RISK_MANAGER"]);
  unitId = (await getDb().businessUnit.create({ data: { organizationId: org.organizationId, name: "Finance" } })).id;
  otherUnitId = (await getDb().businessUnit.create({ data: { organizationId: other.organizationId, name: "Finance" } })).id;
});

describe("control_library_v2 migration", () => {
  it("keeps existing controls, their codes, fields and links through rollback and re-apply", async () => {
    const existing = await control(crm, "Existing firewall review", { objective: "Keep rules minimal", automation: "HYBRID", ownerId: controlOwner.userId });
    const risk = await createRisk(crm, riskInput(org.category("Ransomware").id, { title: "Risk relying on an existing control" }));
    await getDb().riskControl.create({ data: { organizationId: org.organizationId, riskId: risk.id, controlId: existing.id } });
    const OLD_COLUMNS = `"id", "controlCode", "name", "description", "objective", "nature", "automation", "implementationStatus", "ownerId", "organizationId", "createdAt"`;

    await asMigrator(async (client) => {
      await client.query("BEGIN");
      try {
        const row = async () => (await client.query(`SELECT ${OLD_COLUMNS} FROM "Control" WHERE "id" = $1`, [existing.id])).rows[0];
        const count = async (table: string) => (await client.query(`SELECT count(*)::int AS n FROM "${table}"`)).rows[0].n as number;
        const before = await row();
        const controls = await count("Control");
        const riskLinks = await count("RiskControl");
        const policyLinks = await count("PolicyControl");

        await rollBackTo(client, "20261212000000_control_library_v2");
        for (const table of ["ControlApplicability", "ControlCompensation"]) {
          expect((await client.query(`SELECT to_regclass($1) AS t`, [`"${table}"`])).rows[0].t).toBeNull();
        }
        expect((await client.query(`SELECT column_name FROM information_schema.columns WHERE table_name = 'Control' AND column_name IN ('domain', 'keyControl', 'soxRelevant', 'rowVersion')`)).rows).toEqual([]);
        expect(await row()).toEqual(before);
        expect(await count("Control")).toBe(controls);
        expect(await count("RiskControl")).toBe(riskLinks);

        await reapplyFrom(client, "20261212000000_control_library_v2");
        expect(await row()).toEqual(before);
        expect(await count("Control")).toBe(controls);
        expect(await count("RiskControl")).toBe(riskLinks);
        expect(await count("PolicyControl")).toBe(policyLinks);
        // Existing controls come back with every new field not recorded, never defaulted.
        const added = (await client.query(`SELECT "domain", "controlType", "frequency", "keyControl", "soxRelevant", "maturity", "operatorId", "rowVersion" FROM "Control" WHERE "id" = $1`, [existing.id])).rows[0];
        expect(added).toEqual({ domain: null, controlType: null, frequency: null, keyControl: null, soxRelevant: null, maturity: null, operatorId: null, rowVersion: 1 });
      } finally {
        await client.query("ROLLBACK");
      }
    });
    expect((await getControlDetail(reader, existing.controlCode)).risks.rows.map((r) => r.id)).toEqual([risk.id]);
  });
});

describe("authorization", () => {
  it("lets readers view the library and its records, but not change them", async () => {
    const c = await control(controlOwner, "Readable control");
    expect((await listControls(reader, { q: "Readable control" })).rows.map((r) => r.id)).toEqual([c.id]);
    expect((await getControlDetail(reader, c.controlCode)).can).toEqual({ manage: false, classify: false });
    await expectError(control(reader, "Not allowed"), "FORBIDDEN");
    await expectError(updateControl(reader, c.id, { name: "Renamed", nature: "PREVENTIVE", rowVersion: 1 }), "FORBIDDEN");
    await expectError(addControlApplicability(reader, c.id, { scopeType: "BUSINESS_UNIT", targetId: unitId }), "FORBIDDEN");
  });

  it("refuses external roles and other organizations, reporting another organization's control as not found", async () => {
    const c = await control(crm, "Private to this organization");
    await expectError(listControls(external), "FORBIDDEN");
    await expectError(getControlDetail(external, c.controlCode), "NOT_FOUND");
    await expectError(getControlDetail(outsider, c.controlCode), "NOT_FOUND");
    await expectError(updateControl(outsider, c.id, { name: "Taken over", nature: "PREVENTIVE", rowVersion: 1 }), "NOT_FOUND");
    expect((await listControls(outsider, { q: "Private to this organization" })).total).toBe(0);
  });

  it("lets control owners create and edit every library field, audited with the previous values", async () => {
    const c = await control(controlOwner, "Quarterly user access reviews", { domain: "IDENTITY_AND_ACCESS", frequency: "QUARTERLY", operatorId: crm.userId });
    expect(c).toMatchObject({ domain: "IDENTITY_AND_ACCESS", frequency: "QUARTERLY", controlType: null, keyControl: null, soxRelevant: null, createdById: controlOwner.userId, rowVersion: 1 });
    const updated = await updateControl(controlOwner, c.id, {
      name: "Quarterly user access reviews",
      nature: "DETECTIVE",
      domain: "IDENTITY_AND_ACCESS",
      controlType: "ADMINISTRATIVE",
      frequency: "QUARTERLY",
      testingFrequency: "ANNUALLY",
      maturity: "DEFINED",
      operatorId: crm.userId,
      businessOwnerId: ciso.userId,
      implementationDescription: "Managers attest to their team's access each quarter.",
      evidenceRequirements: "Signed review and removal tickets.",
      rowVersion: 1,
    });
    expect(updated).toMatchObject({ nature: "DETECTIVE", controlType: "ADMINISTRATIVE", maturity: "DEFINED", businessOwnerId: ciso.userId, rowVersion: 2 });
    expect(updated.updatedAt).not.toBeNull();
    const event = await getDb().auditEvent.findFirstOrThrow({ where: { recordId: c.id, action: "control.updated" } });
    expect(event.previousValues).toMatchObject({ nature: "PREVENTIVE", controlType: null });
    expect(event.newValues).toMatchObject({ nature: "DETECTIVE", controlType: "ADMINISTRATIVE" });
    expect(await actions(c.id)).toEqual(["control.created", "control.updated"]);
  });

  it("refuses a stale row version, a person from another organization and an unknown domain", async () => {
    const c = await control(crm, "Stale edit control");
    await updateControl(crm, c.id, { name: "Stale edit control", nature: "DETECTIVE", rowVersion: 1 });
    await expectError(updateControl(crm, c.id, { name: "Stale edit control", nature: "CORRECTIVE", rowVersion: 1 }), "CONFLICT");
    await expectError(updateControl(crm, c.id, { name: "Stale edit control", nature: "DETECTIVE", operatorId: outsider.userId, rowVersion: 2 }), "VALIDATION");
    await expectError(control(crm, "Bad domain", { domain: "NIST_CSF" }), "VALIDATION");
  });

  it("restricts key control and SOX designation to authorized roles, with a rationale", async () => {
    const c = await control(controlOwner, "Payment change call-back");
    await expectError(control(controlOwner, "Self-designated", { keyControl: "true" }), "VALIDATION", /designation/);
    await expectError(updateControl(controlOwner, c.id, { name: "Payment change call-back", nature: "PREVENTIVE", soxRelevant: "YES", rowVersion: 1 }), "VALIDATION", /designation/);
    await expectError(setControlDesignation(controlOwner, c.id, { keyControl: "YES", soxRelevant: "YES", rationale: RATIONALE, rowVersion: 1 }), "FORBIDDEN");
    await expectError(setControlDesignation(auditor, c.id, { keyControl: "YES", soxRelevant: "YES", rationale: RATIONALE, rowVersion: 1 }), "FORBIDDEN");
    await expectError(setControlDesignation(compliance, c.id, { keyControl: "YES", soxRelevant: "YES", rationale: "short", rowVersion: 1 }), "VALIDATION");

    const designated = await setControlDesignation(compliance, c.id, { keyControl: "YES", soxRelevant: "NO", rationale: RATIONALE, rowVersion: 1 });
    expect(designated).toMatchObject({ keyControl: true, soxRelevant: false, rowVersion: 2 });
    await expectError(setControlDesignation(ciso, c.id, { keyControl: "NOT_RECORDED", soxRelevant: "NO", rationale: RATIONALE, rowVersion: 1 }), "CONFLICT");
    await expectError(setControlDesignation(ciso, c.id, { keyControl: "YES", soxRelevant: "NO", rationale: RATIONALE, rowVersion: 2 }), "VALIDATION", /already/);
    const cleared = await setControlDesignation(ciso, c.id, { keyControl: "NOT_RECORDED", soxRelevant: "NO", rationale: RATIONALE, rowVersion: 2 });
    expect(cleared.keyControl).toBeNull();
    const events = await getDb().auditEvent.findMany({ where: { recordId: c.id, action: "control.designated" }, orderBy: { occurredAt: "asc" } });
    expect(events.map((e) => [e.rationale, e.newValues])).toEqual([
      [RATIONALE, { keyControl: true, soxRelevant: false }],
      [RATIONALE, { keyControl: null }],
    ]);
    expect((await listControls(reader, { keyControl: "NOT_RECORDED", q: "Payment change call-back" })).total).toBe(1);
    expect((await listControls(reader, { soxRelevant: "NO", q: "Payment change call-back" })).total).toBe(1);
  });

  it("keeps the control code, organization and creator fixed in the database", async () => {
    const c = await control(crm, "Immutable identity control");
    await expect(asApp((db) => db.query(`UPDATE "Control" SET "controlCode" = 'CTL-2026-9999' WHERE "id" = $1`, [c.id]))).rejects.toThrow();
    await expect(asApp((db) => db.query(`UPDATE "Control" SET "createdById" = $1 WHERE "id" = $2`, [ciso.userId, c.id]))).rejects.toThrow();
    await expect(asApp((db) => db.query(`UPDATE "Control" SET "operatorId" = $1 WHERE "id" = $2`, [outsider.userId, c.id]))).rejects.toThrow();
  });
});

describe("bulk owner reassignment", () => {
  it("reassigns every selected control in one audited action, each with the reason", async () => {
    const a = await control(crm, "Bulk control A", { ownerId: crm.userId });
    const b = await control(crm, "Bulk control B");
    const same = await control(crm, "Bulk control already owned", { ownerId: controlOwner.userId });
    const result = await reassignControlOwners(crm, { selected: [`${a.id}:1`, `${b.id}:1`, `${same.id}:1`], ownerId: controlOwner.userId, reason: "Moved to the identity team." });
    expect(result).toEqual({ changed: 2, unchanged: 1 });
    for (const id of [a.id, b.id]) {
      const row = await getDb().control.findUniqueOrThrow({ where: { id } });
      expect(row).toMatchObject({ ownerId: controlOwner.userId, rowVersion: 2 });
      const event = await getDb().auditEvent.findFirstOrThrow({ where: { recordId: id, action: "control.owner_reassigned" } });
      expect(event).toMatchObject({ rationale: "Moved to the identity team.", newValues: { ownerId: controlOwner.userId, bulkCount: 3 } });
    }
    expect(await version(same.id)).toBe(1);
  });

  it("changes nothing when any selected control is stale", async () => {
    const a = await control(crm, "Bulk stale A", { ownerId: crm.userId });
    const b = await control(crm, "Bulk stale B", { ownerId: crm.userId });
    await updateControl(crm, b.id, { name: "Bulk stale B", nature: "DETECTIVE", ownerId: crm.userId, rowVersion: 1 });
    await expectError(reassignControlOwners(crm, { selected: [`${a.id}:1`, `${b.id}:1`], ownerId: controlOwner.userId, reason: "Moved to the identity team." }), "CONFLICT");
    expect((await getDb().control.findUniqueOrThrow({ where: { id: a.id } })).ownerId).toBe(crm.userId);
    expect(await version(a.id)).toBe(1);
  });

  it("refuses readers, duplicates, inactive or foreign owners and another organization's controls", async () => {
    const a = await control(crm, "Bulk refused A");
    const foreign = await control(outsider, "Foreign bulk control");
    const reason = "Moved to the identity team.";
    await expectError(reassignControlOwners(reader, { selected: [`${a.id}:1`], ownerId: controlOwner.userId, reason }), "FORBIDDEN");
    await expectError(reassignControlOwners(crm, { selected: [`${a.id}:1`, `${a.id}:2`], ownerId: controlOwner.userId, reason }), "VALIDATION", /twice/);
    await expectError(reassignControlOwners(crm, { selected: [`${a.id}:1`], ownerId: outsider.userId, reason }), "VALIDATION", /active person/);
    await expectError(reassignControlOwners(crm, { selected: [`${a.id}:1`, `${foreign.id}:1`], ownerId: controlOwner.userId, reason }), "VALIDATION", /not found/);
    await expectError(reassignControlOwners(crm, { selected: [`${a.id}:1`], ownerId: controlOwner.userId, reason: "short" }), "VALIDATION");
    expect(await version(a.id)).toBe(1);
    expect(await version(foreign.id)).toBe(1);
  });
});

describe("applicability", () => {
  it("records where a control applies, audited, and filters the register by it", async () => {
    const c = await control(crm, "Finance change approval");
    const row = await addControlApplicability(crm, c.id, { scopeType: "BUSINESS_UNIT", targetId: unitId });
    await expectError(addControlApplicability(crm, c.id, { scopeType: "BUSINESS_UNIT", targetId: unitId }), "CONFLICT");
    await expectError(addControlApplicability(crm, c.id, { scopeType: "BUSINESS_UNIT", targetId: otherUnitId }), "VALIDATION");
    await expectError(addControlApplicability(crm, c.id, { scopeType: "REGION", targetId: unitId }), "VALIDATION");
    expect((await listControls(reader, { businessUnitId: unitId })).rows.map((r) => r.id)).toContain(c.id);
    expect((await getControlDetail(reader, c.controlCode)).applicability.rows.map((s) => s.businessUnit?.name)).toEqual(["Finance"]);

    await removeControlApplicability(crm, c.id, { applicabilityId: row.id });
    await expectError(removeControlApplicability(crm, c.id, { applicabilityId: row.id }), "CONFLICT");
    expect((await getControlDetail(reader, c.controlCode)).applicability.rows).toEqual([]);
    expect(await actions(c.id)).toEqual(["control.created", "control.applicability_added", "control.applicability_removed"]);
  });

  it("names only active assets the caller can see", async () => {
    const c = await control(crm, "Asset scoped control");
    const asset = await createAsset(crm, { name: "Ticketing platform", kind: "APPLICATION", classification: "RESTRICTED" });
    await addControlApplicability(crm, c.id, { scopeType: "ASSET", targetId: asset.id });
    const retired = await createAsset(crm, { name: "Legacy kiosk", kind: "SYSTEM" });
    await retireAsset(crm, retired.id, { rationale: "Replaced by the new kiosks.", rowVersion: retired.rowVersion });
    await expectError(addControlApplicability(crm, c.id, { scopeType: "ASSET", targetId: retired.id }), "VALIDATION", /retired/);
    // The asset is above a control owner's clearance, so its row is counted, never described.
    const detail = await getControlDetail(controlOwner, c.controlCode);
    expect(detail.applicability).toMatchObject({ rows: [], hidden: 1 });
    await expectError(addControlApplicability(controlOwner, c.id, { scopeType: "ASSET", targetId: asset.id }), "VALIDATION");
  });

  it("is kept consistent by the database", async () => {
    const c = await control(crm, "Database applicability control");
    await expect(
      asApp((db) =>
        db.query(`INSERT INTO "ControlApplicability" ("id", "organizationId", "controlId", "scopeType", "businessUnitId", "createdById") VALUES ('ca-foreign', $1, $2, 'BUSINESS_UNIT', $3, $4)`, [
          org.organizationId,
          c.id,
          otherUnitId,
          crm.userId,
        ]),
      ),
    ).rejects.toThrow();
    await expect(
      asApp((db) =>
        db.query(`INSERT INTO "ControlApplicability" ("id", "organizationId", "controlId", "scopeType", "regionId", "createdById") VALUES ('ca-mismatch', $1, $2, 'BUSINESS_UNIT', NULL, $3)`, [
          org.organizationId,
          c.id,
          crm.userId,
        ]),
      ),
    ).rejects.toThrow(/ControlApplicability_target_matches_type/);
  });
});

describe("compensating controls", () => {
  it("records a compensating control with its rationale, shown on both controls, and removes it", async () => {
    const weak = await control(crm, "Pipeline security checks", { implementationStatus: "PARTIALLY_IMPLEMENTED" });
    const backup = await control(crm, "Monthly vulnerability scanning");
    const row = await addControlCompensation(crm, weak.id, { compensatingControlId: backup.id, rationale: RATIONALE });
    expect((await getControlDetail(reader, weak.controlCode)).compensatedBy.map((c) => [c.compensatingControl.id, c.rationale])).toEqual([[backup.id, RATIONALE]]);
    expect((await getControlDetail(reader, backup.controlCode)).compensates.map((c) => c.control.id)).toEqual([weak.id]);

    await expectError(addControlCompensation(crm, weak.id, { compensatingControlId: backup.id, rationale: RATIONALE }), "VALIDATION", /already/);
    await expectError(addControlCompensation(crm, backup.id, { compensatingControlId: weak.id, rationale: RATIONALE }), "VALIDATION", /each other/);
    await expectError(addControlCompensation(crm, weak.id, { compensatingControlId: weak.id, rationale: RATIONALE }), "VALIDATION", /itself/);
    await expectError(addControlCompensation(reader, weak.id, { compensatingControlId: backup.id, rationale: RATIONALE }), "FORBIDDEN");

    await removeControlCompensation(crm, weak.id, { compensationId: row.id });
    expect((await getControlDetail(reader, weak.controlCode)).compensatedBy).toEqual([]);
    expect(await actions(weak.id)).toEqual(["control.created", "control.compensation_added", "control.compensation_removed"]);
  });

  it("refuses retired and foreign controls, and the database refuses self-compensation and other organizations", async () => {
    const c = await control(crm, "Compensated control");
    const retired = await control(crm, "Retired control", { implementationStatus: "RETIRED" });
    const foreign = await control(outsider, "Foreign compensating control");
    await expectError(addControlCompensation(crm, c.id, { compensatingControlId: retired.id, rationale: RATIONALE }), "VALIDATION", /retired/);
    await expectError(addControlCompensation(crm, c.id, { compensatingControlId: foreign.id, rationale: RATIONALE }), "VALIDATION");
    await expectError(addControlCompensation(crm, c.id, { compensatingControlId: retired.id, rationale: "short" }), "VALIDATION");
    const insert = (id: string, compensating: string, rationale = RATIONALE) =>
      asApp((db) =>
        db.query(`INSERT INTO "ControlCompensation" ("id", "organizationId", "controlId", "compensatingControlId", "rationale", "createdById") VALUES ($1, $2, $3, $4, $5, $6)`, [
          id,
          org.organizationId,
          c.id,
          compensating,
          rationale,
          crm.userId,
        ]),
      );
    await expect(insert("cc-self", c.id)).rejects.toThrow(/ControlCompensation_not_self/);
    await expect(insert("cc-foreign", foreign.id)).rejects.toThrow();
    await expect(insert("cc-short", retired.id, "short")).rejects.toThrow(/ControlCompensation_rationale_valid/);
  });
});

describe("export and change history", () => {
  it("exports through the register filter, audited, for export holders only", async () => {
    const c = await control(crm, "Exported privacy control", { domain: "PRIVACY" });
    await expectError(exportControls(controlOwner, {}), "FORBIDDEN");
    await expectError(exportControls(reader, {}), "FORBIDDEN");
    const rows = await exportControls(auditor, { domain: "PRIVACY" });
    expect(rows.map((r) => r.id)).toEqual([c.id]);
    const event = await getDb().auditEvent.findFirstOrThrow({ where: { organizationId: org.organizationId, action: "control.exported" }, orderBy: { occurredAt: "desc" } });
    expect(event).toMatchObject({ recordType: "ControlLibrary", actorId: auditor.userId, newValues: { format: "csv", rowCount: 1, filters: { domain: "PRIVACY" } } });
    expect((await exportControls(outsider, { domain: "PRIVACY" })).map((r) => r.id)).not.toContain(c.id);
  });

  it("limits the blade's change history to policy, control and evidence records", async () => {
    await control(crm, "History control");
    await createRisk(crm, riskInput(org.category("Ransomware").id, { title: "History risk" }));
    const history = await listAuditEvents(ciso, { pageSize: 100 }, CHANGE_HISTORY_RECORD_TYPES);
    expect(history.rows.length).toBeGreaterThan(0);
    expect(new Set(history.rows.map((e) => e.recordType)).size).toBeGreaterThan(0);
    for (const e of history.rows) expect(CHANGE_HISTORY_RECORD_TYPES as readonly string[]).toContain(e.recordType);
    expect((await listAuditEvents(ciso, { recordType: "Risk" }, CHANGE_HISTORY_RECORD_TYPES)).total).toBe(0);
    expect((await listAuditEvents(ciso, { recordType: "Risk" })).total).toBeGreaterThan(0);
    const controlsOnly = await listAuditEvents(ciso, { recordType: "Control", pageSize: 100 }, CHANGE_HISTORY_RECORD_TYPES);
    expect(controlsOnly.total).toBeGreaterThan(0);
    expect(controlsOnly.rows.every((e) => e.recordType === "Control")).toBe(true);
    await expectError(listAuditEvents(controlOwner, {}, CHANGE_HISTORY_RECORD_TYPES), "FORBIDDEN");
  });
});
