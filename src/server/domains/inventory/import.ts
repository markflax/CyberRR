import { z } from "zod";
import { AssetKind, Classification, Confidence } from "@/generated/prisma/enums";
import { recordAudit } from "@/server/audit/audit";
import { requirePermission, type RequestContext } from "@/server/authz/authorize";
import { scopeWriteBlocker, type UserScope } from "@/server/authz/scope";
import { CsvParseError, parseCsv, toCsv, type CsvRecord } from "@/server/csv";
import { getDb, type Db } from "@/server/db";
import { fingerprint, normalizeHeader } from "@/server/domains/risk/import";
import { conflict, validation } from "@/server/errors";
import { isoDate, parse, toDate, todayUtc } from "@/server/validation";
import { assetInputSchema, type AssetInput } from "./schemas";
import { insertNewAsset } from "./service";

/**
 * CSV import of assets, on the risk import pattern (`risk/import.ts`):
 * 1. Check: parse and validate every row and report every problem with its line and column.
 *    Nothing is written.
 * 2. Import: re-check the same file (identified by its SHA-256), then create every asset in one
 *    transaction. A single problem means nothing is imported. The same file cannot be imported twice.
 *
 * Imported assets carry provenance: source `csv-import`, the row's source record id and observation
 * date if given, the import time, and verification status UNVERIFIED, because nobody has confirmed
 * the file's contents in the application. A source record id already imported is refused, so a
 * second file with the same rows does not create duplicates.
 */

export const MAX_ASSET_IMPORT_ROWS = 500;
export const MAX_ASSET_IMPORT_BYTES = 512 * 1024;
const MAX_REPORTED_ERRORS = 200;
const PREVIEW_ROWS = 25;
const SOURCE_SYSTEM = "csv-import";

export interface AssetImportColumn {
  column: string;
  required: boolean;
  help: string;
}

const KINDS: string[] = Object.values(AssetKind);
const CLASSIFICATIONS: string[] = Object.values(Classification);
const CONFIDENCES: string[] = Object.values(Confidence);

export const ASSET_IMPORT_COLUMNS: AssetImportColumn[] = [
  { column: "name", required: true, help: "2 to 200 characters." },
  { column: "kind", required: true, help: `One of ${KINDS.join(", ")}.` },
  { column: "description", required: false, help: "Up to 4,000 characters." },
  { column: "crown_jewel", required: false, help: "yes or no. Default no." },
  { column: "data_classification", required: false, help: "Classification of the data the asset holds: PUBLIC, INTERNAL, CONFIDENTIAL or RESTRICTED. Blank means not recorded." },
  { column: "classification", required: false, help: "Who may see this record: PUBLIC, INTERNAL, CONFIDENTIAL or RESTRICTED. Default INTERNAL." },
  { column: "business_owner_email", required: false, help: "Email of an active user. Optional." },
  { column: "technical_owner_email", required: false, help: "Email of an active user. Optional." },
  { column: "business_unit", required: false, help: "Exact name of a business unit." },
  { column: "legal_entity", required: false, help: "Exact name of a legal entity." },
  { column: "region", required: false, help: "Exact name of a region." },
  { column: "source_record_id", required: false, help: "The asset's identifier in the system the file came from. Each may be imported once." },
  { column: "observed_at", required: false, help: "YYYY-MM-DD: when the source last saw the asset. Not in the future." },
  { column: "confidence", required: false, help: "LOW, MEDIUM or HIGH: how much the source is trusted. Optional." },
];

const KNOWN_COLUMNS = new Set(ASSET_IMPORT_COLUMNS.map((c) => c.column));
const COLUMN_FOR_FIELD: Record<string, string> = {
  name: "name",
  kind: "kind",
  description: "description",
  crownJewel: "crown_jewel",
  dataClassification: "data_classification",
  classification: "classification",
  businessOwnerId: "business_owner_email",
  technicalOwnerId: "technical_owner_email",
  businessUnitId: "business_unit",
  legalEntityId: "legal_entity",
  regionId: "region",
};

/** A one-row example that imports cleanly in the demonstration organization. */
export function assetImportTemplate(): string {
  const example: Record<string, string> = {
    name: "Venue ticketing platform",
    kind: "APPLICATION",
    description: "Sells and scans tickets at every venue.",
    crown_jewel: "yes",
    data_classification: "CONFIDENTIAL",
    classification: "INTERNAL",
    source_record_id: "CMDB-001",
    observed_at: "2026-11-01",
    confidence: "MEDIUM",
  };
  return toCsv(
    ASSET_IMPORT_COLUMNS.map((c) => c.column),
    [ASSET_IMPORT_COLUMNS.map((c) => example[c.column] ?? "")],
  );
}

export interface AssetImportReferences {
  legalEntities: Map<string, string[]>;
  regions: Map<string, string[]>;
  businessUnits: Map<string, string[]>;
  /** Lower-cased email of an active user to that user's id. */
  people: Map<string, string[]>;
  /** Source record ids already imported from CSV, to the asset that holds each. */
  importedSourceIds: Map<string, string>;
}

const byName = (rows: { id: string; name: string }[]) => {
  const map = new Map<string, string[]>();
  for (const row of rows) {
    const key = row.name.trim().toLowerCase();
    map.set(key, [...(map.get(key) ?? []), row.id]);
  }
  return map;
};

export async function loadAssetImportReferences(db: Db, organizationId: string): Promise<AssetImportReferences> {
  const [legalEntities, regions, businessUnits, users, imported] = await Promise.all([
    db.legalEntity.findMany({ where: { organizationId }, select: { id: true, name: true } }),
    db.region.findMany({ where: { organizationId }, select: { id: true, name: true } }),
    db.businessUnit.findMany({ where: { organizationId }, select: { id: true, name: true } }),
    db.user.findMany({ where: { organizationId, isActive: true }, select: { id: true, email: true } }),
    db.asset.findMany({ where: { organizationId, sourceSystem: SOURCE_SYSTEM, sourceRecordId: { not: null } }, select: { assetNumber: true, sourceRecordId: true } }),
  ]);
  const people = new Map<string, string[]>();
  for (const u of users) {
    const key = u.email.trim().toLowerCase();
    people.set(key, [...(people.get(key) ?? []), u.id]);
  }
  const importedSourceIds = new Map<string, string>();
  for (const a of imported) if (a.sourceRecordId) importedSourceIds.set(a.sourceRecordId.toLowerCase(), a.assetNumber);
  return { legalEntities: byName(legalEntities), regions: byName(regions), businessUnits: byName(businessUnits), people, importedSourceIds };
}

export interface AssetImportRowError {
  line: number;
  column: string;
  message: string;
}

export interface AssetImportRow {
  line: number;
  input: AssetInput;
  sourceRecordId: string | null;
  observedAt: string | null;
  confidence: Confidence | null;
}

export interface AssetImportValidation {
  rows: AssetImportRow[];
  errors: AssetImportRowError[];
  dataRowCount: number;
}

const sourceIdSchema = z.string().max(200, "Keep this under 200 characters.");

/**
 * Checks the whole file. Pure apart from the reference data and the caller's scope, so every rule
 * can be tested without a database. Returns every problem found, not only the first.
 */
export function validateAssetImportRows(records: CsvRecord[], refs: AssetImportReferences, scope: UserScope | null, now: Date = new Date()): AssetImportValidation {
  const fail = (errors: AssetImportRowError[], dataRowCount = 0): AssetImportValidation => ({ rows: [], errors, dataRowCount });
  if (records.length === 0) return fail([{ line: 1, column: "file", message: "The file is empty." }]);

  const first = records[0]!;
  const header = first.cells.map(normalizeHeader);
  const headerErrors: string[] = [];
  const columnIndex = new Map<string, number>();
  header.forEach((name, i) => {
    if (name === "") return;
    if (!KNOWN_COLUMNS.has(name)) headerErrors.push(`Unknown column "${(first.cells[i] ?? "").trim()}". Column names are listed on this page.`);
    else if (columnIndex.has(name)) headerErrors.push(`Column "${name}" appears more than once.`);
    else columnIndex.set(name, i);
  });
  for (const col of ASSET_IMPORT_COLUMNS) if (col.required && !columnIndex.has(col.column)) headerErrors.push(`Missing required column "${col.column}".`);
  if (headerErrors.length > 0) return fail(headerErrors.map((message) => ({ line: first.line, column: "header", message })));

  const data = records.slice(1);
  if (data.length === 0) return fail([{ line: first.line, column: "file", message: "The file has a heading row but no assets." }]);
  if (data.length > MAX_ASSET_IMPORT_ROWS) {
    return fail([{ line: first.line, column: "file", message: `This file has ${data.length} assets. Import at most ${MAX_ASSET_IMPORT_ROWS} at a time; split the file.` }], data.length);
  }

  const rows: AssetImportRow[] = [];
  const errors: AssetImportRowError[] = [];
  const seenSourceIds = new Map<string, number>();
  for (const record of data) {
    const result = validateRecord(record, header, columnIndex, refs, scope, now, seenSourceIds);
    errors.push(...result.errors);
    if (result.row && result.errors.length === 0) rows.push(result.row);
  }
  return { rows, errors, dataRowCount: data.length };
}

function validateRecord(
  record: CsvRecord,
  header: string[],
  columnIndex: Map<string, number>,
  refs: AssetImportReferences,
  scope: UserScope | null,
  now: Date,
  seenSourceIds: Map<string, number>,
): { row?: AssetImportRow; errors: AssetImportRowError[] } {
  const { line, cells } = record;
  const errors: AssetImportRowError[] = [];
  const value = (column: string): string | undefined => {
    const i = columnIndex.get(column);
    if (i === undefined) return undefined;
    const v = (cells[i] ?? "").trim();
    return v === "" ? undefined : v;
  };
  cells.forEach((cell, i) => {
    if (!header[i] && cell.trim() !== "") errors.push({ line, column: `column ${i + 1}`, message: "This value has no column heading, so it cannot be imported." });
  });

  const reported = new Set<string>();
  const candidate: Record<string, unknown> = { name: value("name"), description: value("description") };

  const kind = value("kind")?.toUpperCase().replace(/[\s-]+/g, "_");
  if (kind && !KINDS.includes(kind)) {
    reported.add("kind");
    errors.push({ line, column: "kind", message: `Use one of ${KINDS.join(", ")}.` });
  } else {
    candidate.kind = kind;
  }

  const crown = value("crown_jewel")?.toLowerCase();
  if (crown && !["yes", "no", "true", "false", "y", "n"].includes(crown)) {
    reported.add("crownJewel");
    errors.push({ line, column: "crown_jewel", message: "Use yes or no." });
  } else {
    candidate.crownJewel = crown === "yes" || crown === "true" || crown === "y";
  }

  const enumCell = (column: string, field: string, allowed: string[]) => {
    const v = value(column)?.toUpperCase();
    if (v && !allowed.includes(v)) {
      reported.add(field);
      errors.push({ line, column, message: `Use ${allowed.join(", ")}.` });
      return undefined;
    }
    return v;
  };
  candidate.dataClassification = enumCell("data_classification", "dataClassification", CLASSIFICATIONS);
  candidate.classification = enumCell("classification", "classification", CLASSIFICATIONS);
  const confidence = enumCell("confidence", "confidence", CONFIDENCES) as Confidence | undefined;

  const lookup = (column: string, field: string, map: Map<string, string[]>, what: string): string | undefined => {
    const v = value(column);
    if (!v) return undefined;
    const hits = map.get(v.toLowerCase()) ?? [];
    if (hits.length === 1) return hits[0];
    reported.add(field);
    errors.push({ line, column, message: hits.length === 0 ? `"${v}" is not ${what}.` : `"${v}" matches more than one ${what}.` });
    return undefined;
  };
  candidate.businessUnitId = lookup("business_unit", "businessUnitId", refs.businessUnits, "a business unit in this organization");
  candidate.legalEntityId = lookup("legal_entity", "legalEntityId", refs.legalEntities, "a legal entity in this organization");
  candidate.regionId = lookup("region", "regionId", refs.regions, "a region in this organization");
  candidate.businessOwnerId = lookup("business_owner_email", "businessOwnerId", refs.people, "an active user in this organization");
  candidate.technicalOwnerId = lookup("technical_owner_email", "technicalOwnerId", refs.people, "an active user in this organization");

  const sourceRecordId = value("source_record_id") ?? null;
  if (sourceRecordId) {
    const key = sourceRecordId.toLowerCase();
    const parsedId = sourceIdSchema.safeParse(sourceRecordId);
    const existing = refs.importedSourceIds.get(key);
    const earlier = seenSourceIds.get(key);
    if (!parsedId.success) errors.push({ line, column: "source_record_id", message: parsedId.error.issues[0]?.message ?? "Not a valid identifier." });
    else if (existing) errors.push({ line, column: "source_record_id", message: `"${sourceRecordId}" was already imported as ${existing}.` });
    else if (earlier !== undefined) errors.push({ line, column: "source_record_id", message: `"${sourceRecordId}" also appears on line ${earlier}.` });
    else seenSourceIds.set(key, line);
  }

  const observed = value("observed_at") ?? null;
  if (observed) {
    const d = isoDate.safeParse(observed);
    if (!d.success) errors.push({ line, column: "observed_at", message: d.error.issues[0]?.message ?? "Use the format YYYY-MM-DD." });
    else if (toDate(d.data) > todayUtc(now)) errors.push({ line, column: "observed_at", message: "The observation date cannot be in the future." });
  }

  const parsed = assetInputSchema.safeParse(candidate);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = String(issue.path[0] ?? "");
      if (reported.has(field)) continue;
      errors.push({ line, column: COLUMN_FOR_FIELD[field] ?? field, message: issue.message });
    }
    return { errors };
  }
  const blocker = scopeWriteBlocker(scope, {
    businessUnitId: parsed.data.businessUnitId ?? null,
    legalEntityId: parsed.data.legalEntityId ?? null,
    regionId: parsed.data.regionId ?? null,
  });
  if (blocker) errors.push({ line, column: "business_unit", message: blocker });
  if (errors.length > 0) return { errors };
  return { row: { line, input: parsed.data, sourceRecordId, observedAt: observed, confidence: confidence ?? null }, errors };
}

// ───────────────────────────── Service ─────────────────────────────

const fileSchema = z.object({
  fileName: z.string().trim().min(1, "Choose a file.").max(200).regex(/\.csv$/i, "Choose a file ending in .csv."),
  content: z.string().min(1, "The file is empty."),
});
const commitSchema = fileSchema.extend({ sha256: z.string().regex(/^[a-f0-9]{64}$/, "Check the file again before importing.") });

export interface AssetImportReport {
  fileName: string;
  sha256: string;
  dataRowCount: number;
  readyCount: number;
  errorCount: number;
  errors: AssetImportRowError[];
  errorsTruncated: boolean;
  previousImport: { batchId: string; importedOn: string } | null;
  preview: { line: number; name: string; kind: string; crownJewel: boolean; classification: string; sourceRecordId: string | null }[];
}

async function analyse(ctx: RequestContext, raw: { fileName: string; content: string }) {
  requirePermission(ctx, "inventory.import");
  requirePermission(ctx, "inventory.manage");
  const input = parse(fileSchema, raw);
  if (Buffer.byteLength(input.content, "utf8") > MAX_ASSET_IMPORT_BYTES) throw validation(`The file is larger than ${MAX_ASSET_IMPORT_BYTES / 1024} KB. Split it into smaller files.`);
  const sha256 = fingerprint(input.content);
  let records: CsvRecord[];
  try {
    records = parseCsv(input.content);
  } catch (error) {
    if (error instanceof CsvParseError) throw validation(error.message, [{ path: `line ${error.line}`, message: error.message }]);
    throw error;
  }
  const db = getDb();
  const [refs, previous] = await Promise.all([
    loadAssetImportReferences(db, ctx.organizationId),
    db.importBatch.findUnique({ where: { organizationId_fileSha256: { organizationId: ctx.organizationId, fileSha256: sha256 } }, select: { id: true, createdAt: true } }),
  ]);
  return { fileName: input.fileName, sha256, result: validateAssetImportRows(records, refs, ctx.scope), previous };
}

/** Checks a file and reports every problem. Writes nothing. */
export async function dryRunAssetImport(ctx: RequestContext, raw: { fileName: string; content: string }): Promise<AssetImportReport> {
  const { fileName, sha256, result, previous } = await analyse(ctx, raw);
  const errors = result.errors.slice(0, MAX_REPORTED_ERRORS);
  return {
    fileName,
    sha256,
    dataRowCount: result.dataRowCount,
    readyCount: result.rows.length,
    errorCount: result.errors.length,
    errors,
    errorsTruncated: result.errors.length > errors.length,
    previousImport: previous ? { batchId: previous.id, importedOn: previous.createdAt.toISOString().slice(0, 10) } : null,
    preview: result.rows.slice(0, PREVIEW_ROWS).map((row) => ({
      line: row.line,
      name: row.input.name,
      kind: row.input.kind,
      crownJewel: row.input.crownJewel,
      classification: row.input.classification,
      sourceRecordId: row.sourceRecordId,
    })),
  };
}

/**
 * Imports the file as checked. Refused if the file differs from the one checked, if any row has a
 * problem, or if this exact file was imported before. All assets are created in one transaction.
 */
export async function commitAssetImport(ctx: RequestContext, raw: { fileName: string; content: string; sha256: string }) {
  const input = parse(commitSchema, raw);
  const { fileName, sha256, result, previous } = await analyse(ctx, input);
  if (input.sha256 !== sha256) throw conflict("The file has changed since it was checked. Check it again before importing.");
  if (previous) throw conflict(`This exact file was already imported on ${previous.createdAt.toISOString().slice(0, 10)}. Import a corrected file instead.`);
  if (result.errors.length > 0) {
    throw validation(
      `The file has ${result.errors.length} ${result.errors.length === 1 ? "problem" : "problems"}. Nothing was imported. Fix them and check the file again.`,
      result.errors.slice(0, MAX_REPORTED_ERRORS).map((e) => ({ path: `line ${e.line}, ${e.column}`, message: e.message })),
    );
  }
  if (result.rows.length === 0) throw validation("There are no assets to import.");

  const db = getDb();
  try {
    return await db.$transaction(
      async (tx) => {
        const retrievedAt = new Date();
        const batch = await tx.importBatch.create({
          data: { organizationId: ctx.organizationId, module: "assets", fileName, fileSha256: sha256, rowCount: result.rows.length, createdById: ctx.userId },
        });
        const assetNumbers: string[] = [];
        for (const row of result.rows) {
          const asset = await insertNewAsset(tx, ctx, row.input, {
            sourceSystem: SOURCE_SYSTEM,
            sourceRecordId: row.sourceRecordId,
            observedAt: row.observedAt ? toDate(row.observedAt) : null,
            retrievedAt,
            verificationStatus: "UNVERIFIED",
            confidence: row.confidence,
          });
          assetNumbers.push(asset.assetNumber);
        }
        await recordAudit(tx, ctx, {
          action: "import.committed",
          recordType: "ImportBatch",
          recordId: batch.id,
          recordLabel: fileName,
          newValues: { module: "assets", fileSha256: sha256, rowCount: result.rows.length, assetNumbers },
          sourceSystem: SOURCE_SYSTEM,
        });
        return { batchId: batch.id, assetNumbers };
      },
      { timeout: 60_000, maxWait: 10_000 },
    );
  } catch (error) {
    if (typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2002") throw conflict("This exact file was imported a moment ago. Nothing was imported again.");
    throw error;
  }
}
