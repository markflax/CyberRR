import { createHash } from "node:crypto";
import { z } from "zod";
import { Classification, type RoleKey } from "@/generated/prisma/enums";
import { recordAudit } from "@/server/audit/audit";
import { requirePermission, type RequestContext } from "@/server/authz/authorize";
import { CsvParseError, parseCsv, toCsv, type CsvRecord } from "@/server/csv";
import { getDb, type Db } from "@/server/db";
import { conflict, validation } from "@/server/errors";
import { parse, toDate, todayUtc } from "@/server/validation";
import { OWNER_ELIGIBLE_ROLES, insertNewRisk } from "./service";
import { buildRiskStatement, riskInputSchema, type RiskInput } from "./schemas";

/**
 * CSV import of risks.
 *
 * Two steps, both on the server:
 * 1. Check: parse and validate every row and report every problem with its line and column.
 *    Nothing is written.
 * 2. Import: re-check the same file (identified by its SHA-256, so a changed file is refused),
 *    then create every risk in one transaction. A single problem means nothing is imported.
 *
 * Imported risks start as Draft and unassessed. Importing never sets an approved rating, and an
 * owner, if given, is only recorded. The same file cannot be imported twice.
 */

export const MAX_IMPORT_ROWS = 500;
export const MAX_IMPORT_BYTES = 512 * 1024;
const MAX_REPORTED_ERRORS = 200;
const PREVIEW_ROWS = 25;

export interface ImportColumn {
  column: string;
  field: keyof RiskInput;
  required: boolean;
  help: string;
}

export const IMPORT_COLUMNS: ImportColumn[] = [
  { column: "title", field: "title", required: true, help: "Short name, 5 to 200 characters." },
  { column: "category", field: "categoryId", required: true, help: "Exact name of an active risk category." },
  { column: "threat_or_condition", field: "threatOrCondition", required: true, help: "What makes the risk possible. Reads: Due to …" },
  { column: "risk_event", field: "riskEvent", required: true, help: "The event that could happen. Reads: there is a risk that …" },
  { column: "affected_asset_or_process", field: "affectedAssetOrProcess", required: true, help: "What would be affected." },
  { column: "business_consequence", field: "businessConsequence", required: true, help: "The consequence to the business." },
  { column: "date_identified", field: "dateIdentified", required: true, help: "YYYY-MM-DD. Not in the future." },
  { column: "classification", field: "classification", required: false, help: "PUBLIC, INTERNAL, CONFIDENTIAL or RESTRICTED. Default INTERNAL." },
  { column: "owner_email", field: "ownerId", required: false, help: "Email of an active Business Risk Owner, Executive or CISO. Optional." },
  { column: "business_unit", field: "businessUnitId", required: false, help: "Exact name of a business unit." },
  { column: "region", field: "regionId", required: false, help: "Exact name of a region." },
  { column: "legal_entity", field: "legalEntityId", required: false, help: "Exact name of a legal entity." },
  { column: "executive_summary", field: "executiveSummary", required: false, help: "Up to 2,000 characters." },
  { column: "description", field: "description", required: false, help: "Up to 8,000 characters." },
  { column: "risk_source", field: "riskSource", required: false, help: "Up to 300 characters." },
  { column: "threat_source", field: "threatSource", required: false, help: "Up to 300 characters." },
  { column: "vulnerability", field: "vulnerability", required: false, help: "Up to 2,000 characters." },
  { column: "root_cause", field: "rootCause", required: false, help: "Up to 2,000 characters." },
];

const KNOWN_COLUMNS = new Set(IMPORT_COLUMNS.map((c) => c.column));
const COLUMN_FOR_FIELD = new Map<string, string>(IMPORT_COLUMNS.map((c) => [c.field, c.column]));
const CLASSIFICATIONS: string[] = Object.values(Classification);

/** A one-row example that imports cleanly. */
export function importTemplate(): string {
  const example: Record<string, string> = {
    title: "Unpatched ticketing servers exposed to venue networks",
    category: "Ransomware",
    threat_or_condition: "unpatched ticketing servers reachable from venue networks",
    risk_event: "ransomware encryption of the venue ticketing system",
    affected_asset_or_process: "ticket sales and admission at venues",
    business_consequence: "lost ticket revenue and customer complaints",
    date_identified: "2026-11-01",
    classification: "INTERNAL",
  };
  return toCsv(
    IMPORT_COLUMNS.map((c) => c.column),
    [IMPORT_COLUMNS.map((c) => example[c.column] ?? "")],
  );
}

export function normalizeHeader(cell: string): string {
  return cell.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

export interface ImportReferences {
  /** Lower-cased name to matching ids. Lists of one are unambiguous. */
  categories: Map<string, string[]>;
  legalEntities: Map<string, string[]>;
  regions: Map<string, string[]>;
  businessUnits: Map<string, string[]>;
  /** Lower-cased email of an active user to that user. */
  people: Map<string, { id: string; roles: RoleKey[] }[]>;
}

const byName = (rows: { id: string; name: string }[]) => {
  const map = new Map<string, string[]>();
  for (const row of rows) {
    const key = row.name.trim().toLowerCase();
    map.set(key, [...(map.get(key) ?? []), row.id]);
  }
  return map;
};

export async function loadImportReferences(db: Db, organizationId: string): Promise<ImportReferences> {
  const [categories, legalEntities, regions, businessUnits, users] = await Promise.all([
    db.riskCategory.findMany({ where: { organizationId, status: "ACTIVE" }, select: { id: true, name: true } }),
    db.legalEntity.findMany({ where: { organizationId }, select: { id: true, name: true } }),
    db.region.findMany({ where: { organizationId }, select: { id: true, name: true } }),
    db.businessUnit.findMany({ where: { organizationId }, select: { id: true, name: true } }),
    db.user.findMany({
      where: { organizationId, isActive: true },
      select: { id: true, email: true, roles: { select: { role: true } } },
    }),
  ]);
  const people = new Map<string, { id: string; roles: RoleKey[] }[]>();
  for (const u of users) {
    const key = u.email.trim().toLowerCase();
    people.set(key, [...(people.get(key) ?? []), { id: u.id, roles: u.roles.map((r) => r.role) }]);
  }
  return {
    categories: byName(categories),
    legalEntities: byName(legalEntities),
    regions: byName(regions),
    businessUnits: byName(businessUnits),
    people,
  };
}

export interface ImportRowError {
  line: number;
  column: string;
  message: string;
}

export interface ImportRow {
  line: number;
  input: RiskInput;
  categoryName: string;
  ownerEmail: string | null;
}

export interface ImportValidation {
  rows: ImportRow[];
  errors: ImportRowError[];
  dataRowCount: number;
}

/**
 * Checks the whole file. Pure apart from the reference data it is given, so every rule can be
 * tested without a database. Returns every problem found, not only the first.
 */
export function validateImportRows(records: CsvRecord[], refs: ImportReferences, now: Date = new Date()): ImportValidation {
  const fail = (errors: ImportRowError[], dataRowCount = 0): ImportValidation => ({ rows: [], errors, dataRowCount });
  if (records.length === 0) return fail([{ line: 1, column: "file", message: "The file is empty." }]);

  const headerLine = records[0]!.line;
  const header = records[0]!.cells.map(normalizeHeader);
  const headerErrors: string[] = [];
  const columnIndex = new Map<string, number>();
  header.forEach((name, i) => {
    if (name === "") return; // Blank headings are ignored; a value under one is reported per row.
    if (!KNOWN_COLUMNS.has(name)) {
      headerErrors.push(`Unknown column "${records[0]!.cells[i]!.trim()}". Column names are listed on this page.`);
    } else if (columnIndex.has(name)) {
      headerErrors.push(`Column "${name}" appears more than once.`);
    } else {
      columnIndex.set(name, i);
    }
  });
  for (const col of IMPORT_COLUMNS) {
    if (col.required && !columnIndex.has(col.column)) headerErrors.push(`Missing required column "${col.column}".`);
  }
  if (headerErrors.length > 0) return fail(headerErrors.map((message) => ({ line: headerLine, column: "header", message })));

  const data = records.slice(1);
  if (data.length === 0) return fail([{ line: headerLine, column: "file", message: "The file has a heading row but no risks." }]);
  if (data.length > MAX_IMPORT_ROWS) {
    return fail(
      [{ line: headerLine, column: "file", message: `This file has ${data.length} risks. Import at most ${MAX_IMPORT_ROWS} at a time; split the file.` }],
      data.length,
    );
  }

  const rows: ImportRow[] = [];
  const errors: ImportRowError[] = [];
  for (const record of data) {
    const result = validateRecord(record, header, columnIndex, refs, now);
    errors.push(...result.errors);
    if (result.row && result.errors.length === 0) rows.push(result.row);
  }
  return { rows, errors, dataRowCount: data.length };
}

function validateRecord(
  record: CsvRecord,
  header: string[],
  columnIndex: Map<string, number>,
  refs: ImportReferences,
  now: Date,
): { row?: ImportRow; errors: ImportRowError[] } {
  const { line, cells } = record;
  const errors: ImportRowError[] = [];
  const value = (column: string): string | undefined => {
    const i = columnIndex.get(column);
    if (i === undefined) return undefined;
    const v = (cells[i] ?? "").trim();
    return v === "" ? undefined : v;
  };
  cells.forEach((cell, i) => {
    if (!header[i] && cell.trim() !== "") {
      errors.push({ line, column: `column ${i + 1}`, message: "This value has no column heading, so it cannot be imported." });
    }
  });

  const candidate: Record<string, unknown> = {
    title: value("title"),
    threatOrCondition: value("threat_or_condition"),
    riskEvent: value("risk_event"),
    affectedAssetOrProcess: value("affected_asset_or_process"),
    businessConsequence: value("business_consequence"),
    dateIdentified: value("date_identified"),
    executiveSummary: value("executive_summary"),
    description: value("description"),
    riskSource: value("risk_source"),
    threatSource: value("threat_source"),
    vulnerability: value("vulnerability"),
    rootCause: value("root_cause"),
  };
  // Fields whose problem is already reported in plain words, so the schema's message is skipped.
  const reported = new Set<string>();

  const lookup = (column: string, field: keyof RiskInput, map: Map<string, string[]>, what: string): string | undefined => {
    const v = value(column);
    if (!v) return undefined;
    const hits = map.get(v.toLowerCase()) ?? [];
    if (hits.length === 1) return hits[0];
    reported.add(field);
    errors.push({ line, column, message: hits.length === 0 ? `"${v}" is not ${what}.` : `"${v}" matches more than one ${what}.` });
    return undefined;
  };
  candidate.categoryId = lookup("category", "categoryId", refs.categories, "an active risk category in this organization");
  candidate.businessUnitId = lookup("business_unit", "businessUnitId", refs.businessUnits, "a business unit in this organization");
  candidate.regionId = lookup("region", "regionId", refs.regions, "a region in this organization");
  candidate.legalEntityId = lookup("legal_entity", "legalEntityId", refs.legalEntities, "a legal entity in this organization");

  const classification = value("classification")?.toUpperCase();
  if (classification && !CLASSIFICATIONS.includes(classification)) {
    reported.add("classification");
    errors.push({ line, column: "classification", message: "Use PUBLIC, INTERNAL, CONFIDENTIAL or RESTRICTED." });
  } else {
    candidate.classification = classification;
  }

  const ownerEmail = value("owner_email");
  if (ownerEmail) {
    const hits = refs.people.get(ownerEmail.toLowerCase()) ?? [];
    if (hits.length !== 1) {
      reported.add("ownerId");
      errors.push({ line, column: "owner_email", message: `"${ownerEmail}" is not an active user in this organization.` });
    } else if (!hits[0]!.roles.some((r) => OWNER_ELIGIBLE_ROLES.includes(r))) {
      reported.add("ownerId");
      errors.push({ line, column: "owner_email", message: "This person does not hold a Business Risk Owner, Executive or CISO role." });
    } else {
      candidate.ownerId = hits[0]!.id;
    }
  }

  const parsed = riskInputSchema.safeParse(candidate);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = String(issue.path[0] ?? "");
      if (reported.has(field)) continue;
      errors.push({ line, column: COLUMN_FOR_FIELD.get(field) ?? field, message: issue.message });
    }
  } else if (toDate(parsed.data.dateIdentified) > todayUtc(now)) {
    errors.push({ line, column: "date_identified", message: "The date identified cannot be in the future." });
  }

  if (!parsed.success || errors.length > 0) return { errors };
  return {
    row: {
      line,
      input: parsed.data,
      categoryName: value("category") ?? "",
      ownerEmail: ownerEmail ?? null,
    },
    errors,
  };
}

// ───────────────────────────── Service ─────────────────────────────

const fileSchema = z.object({
  fileName: z
    .string()
    .trim()
    .min(1, "Choose a file.")
    .max(200)
    .regex(/\.csv$/i, "Choose a file ending in .csv."),
  content: z.string().min(1, "The file is empty."),
});
const commitSchema = fileSchema.extend({ sha256: z.string().regex(/^[a-f0-9]{64}$/, "Check the file again before importing.") });

export function fingerprint(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

export interface ImportReport {
  fileName: string;
  sha256: string;
  dataRowCount: number;
  readyCount: number;
  errorCount: number;
  errors: ImportRowError[];
  errorsTruncated: boolean;
  previousImport: { batchId: string; importedOn: string } | null;
  preview: { line: number; title: string; category: string; owner: string | null; classification: string; riskStatement: string }[];
}

async function analyse(ctx: RequestContext, raw: { fileName: string; content: string }) {
  requirePermission(ctx, "risk.import");
  requirePermission(ctx, "risk.create");
  requirePermission(ctx, "risk.assignOwner");
  const input = parse(fileSchema, raw);
  if (Buffer.byteLength(input.content, "utf8") > MAX_IMPORT_BYTES) {
    throw validation(`The file is larger than ${MAX_IMPORT_BYTES / 1024} KB. Split it into smaller files.`);
  }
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
    loadImportReferences(db, ctx.organizationId),
    db.importBatch.findUnique({
      where: { organizationId_fileSha256: { organizationId: ctx.organizationId, fileSha256: sha256 } },
      select: { id: true, createdAt: true },
    }),
  ]);
  return { fileName: input.fileName, content: input.content, sha256, result: validateImportRows(records, refs), previous };
}

/** Checks a file and reports every problem. Writes nothing. */
export async function dryRunImport(ctx: RequestContext, raw: { fileName: string; content: string }): Promise<ImportReport> {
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
      title: row.input.title,
      category: row.categoryName,
      owner: row.ownerEmail,
      classification: row.input.classification,
      riskStatement: buildRiskStatement(row.input),
    })),
  };
}

/**
 * Imports the file as checked. Refused if the file differs from the one checked, if any row has
 * a problem, or if this exact file was imported before. All risks are created in one transaction.
 */
export async function commitImport(ctx: RequestContext, raw: { fileName: string; content: string; sha256: string }) {
  const input = parse(commitSchema, raw);
  const { fileName, sha256, result, previous } = await analyse(ctx, input);
  if (input.sha256 !== sha256) {
    throw conflict("The file has changed since it was checked. Check it again before importing.");
  }
  if (previous) {
    throw conflict(`This exact file was already imported on ${previous.createdAt.toISOString().slice(0, 10)}. Import a corrected file instead.`);
  }
  if (result.errors.length > 0) {
    throw validation(
      `The file has ${result.errors.length} ${result.errors.length === 1 ? "problem" : "problems"}. Nothing was imported. Fix them and check the file again.`,
      result.errors.slice(0, MAX_REPORTED_ERRORS).map((e) => ({ path: `line ${e.line}, ${e.column}`, message: e.message })),
    );
  }
  if (result.rows.length === 0) throw validation("There are no risks to import.");

  const db = getDb();
  try {
    return await db.$transaction(
      async (tx) => {
        const batch = await tx.importBatch.create({
          data: { organizationId: ctx.organizationId, fileName, fileSha256: sha256, rowCount: result.rows.length, createdById: ctx.userId },
        });
        const riskNumbers: string[] = [];
        for (const row of result.rows) {
          const risk = await insertNewRisk(tx, ctx, row.input, { sourceSystem: "csv-import", importBatchId: batch.id });
          riskNumbers.push(risk.riskNumber);
        }
        await recordAudit(tx, ctx, {
          action: "import.committed",
          recordType: "ImportBatch",
          recordId: batch.id,
          recordLabel: fileName,
          newValues: { fileSha256: sha256, rowCount: result.rows.length, riskNumbers, lifecycleStatus: "DRAFT" },
          sourceSystem: "csv-import",
        });
        return { batchId: batch.id, riskNumbers };
      },
      { timeout: 60_000, maxWait: 10_000 },
    );
  } catch (error) {
    // Two imports of the same file raced; the unique batch hash let only one through.
    if (typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2002") {
      throw conflict("This exact file was imported a moment ago. Nothing was imported again.");
    }
    throw error;
  }
}