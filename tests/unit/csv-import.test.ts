import { describe, expect, it } from "vitest";
import { CsvParseError, parseCsv } from "@/server/csv";
import {
  IMPORT_COLUMNS,
  MAX_IMPORT_ROWS,
  importTemplate,
  normalizeHeader,
  validateImportRows,
  type ImportReferences,
} from "@/server/domains/risk/import";

const NOW = new Date("2026-12-02T12:00:00Z");

const refs: ImportReferences = {
  categories: new Map([
    ["ransomware", ["cat-ransomware"]],
    ["phishing", ["cat-phishing-a", "cat-phishing-b"]],
  ]),
  legalEntities: new Map([["meridian events ltd", ["le-1"]]]),
  regions: new Map([["emea", ["reg-emea"]]]),
  businessUnits: new Map([["venues", ["bu-venues"]]]),
  people: new Map([
    ["carla.mendes@meridian.example", [{ id: "u-carla", roles: ["BUSINESS_RISK_OWNER"] }]],
    ["tomasz@meridian.example", [{ id: "u-tomasz", roles: ["RISK_ASSESSOR"] }]],
    ["dana@meridian.example", [{ id: "u-dana", roles: ["CISO"] }]],
  ]),
};

const HEADER = IMPORT_COLUMNS.map((c) => c.column);

/** A complete, valid row. Override individual columns by name; an empty string blanks the cell. */
function row(over: Record<string, string> = {}): string[] {
  const base: Record<string, string> = {
    title: "Ransomware of the ticketing platform",
    category: "Ransomware",
    threat_or_condition: "unpatched ticketing servers reachable from venue networks",
    risk_event: "ransomware encryption of the ticketing system",
    affected_asset_or_process: "ticket sales at venues",
    business_consequence: "lost ticket revenue",
    date_identified: "2026-11-01",
  };
  const merged = { ...base, ...over };
  return HEADER.map((c) => merged[c] ?? "");
}

function file(rows: string[][], header: string[] = HEADER): string {
  const lines = [header, ...rows].map((cells) => cells.map((c) => (/[",\r\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(","));
  return lines.join("\r\n") + "\r\n";
}

const check = (text: string, now = NOW) => validateImportRows(parseCsv(text), refs, now);

describe("CSV parsing", () => {
  it("reads LF, CRLF and CR line endings and ignores a trailing newline", () => {
    for (const eol of ["\n", "\r\n", "\r"]) {
      expect(parseCsv(`a,b${eol}1,2${eol}`).map((r) => r.cells)).toEqual([
        ["a", "b"],
        ["1", "2"],
      ]);
    }
  });

  it("keeps commas, doubled quotes and line breaks inside quoted fields", () => {
    const records = parseCsv('title,note\r\n"Phishing, bulk",\"said ""no""\r\nand\r\nmoved on"\r\n');
    expect(records[1]!.cells).toEqual(["Phishing, bulk", 'said "no"\r\nand\r\nmoved on']);
  });

  it("reports the line on which each record starts, including after a multi-line field", () => {
    const records = parseCsv('a,b\n"one\ntwo",x\nlast,y\n');
    expect(records.map((r) => r.line)).toEqual([1, 2, 4]);
  });

  it("strips a leading byte order mark and skips blank records", () => {
    const records = parseCsv("\uFEFFa,b\n\n,\n1,2\n");
    expect(records.map((r) => r.cells)).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });

  it("keeps a quote that appears inside an unquoted field as written", () => {
    expect(parseCsv('a,5" screen\n')[0]!.cells).toEqual(["a", '5" screen']);
  });

  it("refuses a quoted field that is never closed, and says where it opened", () => {
    expect(() => parseCsv('a,b\n"open,1\n2,3\n')).toThrow(CsvParseError);
    try {
      parseCsv('a,b\n"open,1\n2,3\n');
    } catch (error) {
      expect((error as CsvParseError).line).toBe(2);
    }
  });

  it("normalizes header names", () => {
    expect(normalizeHeader("  Threat-Or Condition ")).toBe("threat_or_condition");
  });
});

describe("import validation", () => {
  it("accepts the downloadable template as it stands", () => {
    const result = check(importTemplate());
    expect(result.errors).toEqual([]);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]!.input).toMatchObject({ categoryId: "cat-ransomware", classification: "INTERNAL" });
  });

  it("turns a valid row into the same input the risk form would submit", () => {
    const result = check(file([row({ title: "  Ransomware of the ticketing platform  ", classification: "confidential", owner_email: "Carla.Mendes@Meridian.example", business_unit: "Venues", region: "EMEA", legal_entity: "Meridian Events Ltd", description: "Long form text" })]));
    expect(result.errors).toEqual([]);
    expect(result.rows[0]).toMatchObject({
      line: 2,
      categoryName: "Ransomware",
      ownerEmail: "Carla.Mendes@Meridian.example",
      input: {
        title: "Ransomware of the ticketing platform",
        categoryId: "cat-ransomware",
        classification: "CONFIDENTIAL",
        ownerId: "u-carla",
        businessUnitId: "bu-venues",
        regionId: "reg-emea",
        legalEntityId: "le-1",
        description: "Long form text",
        dateIdentified: "2026-11-01",
      },
    });
  });

  it("leaves owner and classification to the defaults when they are blank", () => {
    const { rows, errors } = check(file([row({ owner_email: "", classification: "" })]));
    expect(errors).toEqual([]);
    expect(rows[0]!.input.ownerId).toBeUndefined();
    expect(rows[0]!.input.classification).toBe("INTERNAL");
    expect(rows[0]!.ownerEmail).toBeNull();
  });

  it("reports every problem in the file at once, each with its line and column", () => {
    const { rows, errors } = check(
      file([
        row({ title: "x" }),
        row({ category: "Unknown category" }),
        row({ date_identified: "01/11/2026" }),
        row({ date_identified: "2026-12-03" }),
        row({ owner_email: "nobody@meridian.example" }),
        row({ owner_email: "tomasz@meridian.example" }),
        row({ classification: "SECRET" }),
        row({ threat_or_condition: "" }),
      ]),
    );
    expect(rows).toHaveLength(0);
    const at = (line: number, column: string) => errors.find((e) => e.line === line && e.column === column)?.message;
    expect(at(2, "title")).toMatch(/at least 5/);
    expect(at(3, "category")).toMatch(/is not an active risk category/);
    expect(at(4, "date_identified")).toMatch(/YYYY-MM-DD/);
    expect(at(5, "date_identified")).toMatch(/cannot be in the future/);
    expect(at(6, "owner_email")).toMatch(/not an active user/);
    expect(at(7, "owner_email")).toMatch(/Business Risk Owner, Executive or CISO/);
    expect(at(8, "classification")).toMatch(/PUBLIC, INTERNAL, CONFIDENTIAL or RESTRICTED/);
    expect(at(9, "threat_or_condition")).toMatch(/required/);
  });

  it("refuses a category name that matches more than one category", () => {
    const { errors } = check(file([row({ category: "Phishing" })]));
    expect(errors).toEqual([expect.objectContaining({ line: 2, column: "category", message: expect.stringMatching(/more than one/) })]);
  });

  it("does not report a field twice when its lookup has already failed", () => {
    const { errors } = check(file([row({ category: "Nope" })]));
    expect(errors.filter((e) => e.column === "category")).toHaveLength(1);
  });

  it("reports a missing required column without reading the rows", () => {
    const { rows, errors } = check(file([row()], HEADER.filter((h) => h !== "risk_event")));
    expect(rows).toEqual([]);
    expect(errors).toEqual([{ line: 1, column: "header", message: 'Missing required column "risk_event".' }]);
  });

  it("refuses unknown and duplicate columns rather than silently ignoring them", () => {
    const unknown = check(file([row()], [...HEADER, "favourite_colour"]));
    expect(unknown.errors[0]!.message).toMatch(/Unknown column "favourite_colour"/);
    const duplicate = check(file([row()], [...HEADER, "Title"]));
    expect(duplicate.errors[0]!.message).toMatch(/"title" appears more than once/);
  });

  it("accepts column names in any case and with spaces or hyphens", () => {
    const header = HEADER.map((h, i) => (i % 2 ? h.toUpperCase() : h.replace(/_/g, " ")));
    expect(check(file([row()], header)).errors).toEqual([]);
  });

  it("refuses a value under a blank heading instead of dropping it", () => {
    const { errors } = check(file([[...row(), "stray"]], [...HEADER, ""]));
    expect(errors).toEqual([expect.objectContaining({ line: 2, column: "column 19", message: expect.stringMatching(/no column heading/) })]);
  });

  it("accepts an empty trailing heading when no value sits under it", () => {
    expect(check(file([row()], [...HEADER, ""])).errors).toEqual([]);
  });

  it("refuses an empty file and a file with a heading but no risks", () => {
    expect(validateImportRows([], refs, NOW).errors[0]!.message).toMatch(/empty/);
    expect(check(file([])).errors[0]!.message).toMatch(/no risks/);
  });

  it("refuses more than the row limit and says how to proceed", () => {
    const rows = Array.from({ length: MAX_IMPORT_ROWS + 1 }, () => row());
    const { errors, rows: ready, dataRowCount } = check(file(rows));
    expect(ready).toEqual([]);
    expect(dataRowCount).toBe(MAX_IMPORT_ROWS + 1);
    expect(errors[0]!.message).toMatch(/split the file/);
  });

  it("refuses a row with more values than there are columns", () => {
    const { errors } = check(file([[...row(), "extra"]]));
    expect(errors).toEqual([expect.objectContaining({ line: 2, column: "column 19" })]);
  });

  it("separates the good rows from the bad, and leaves refusing the whole file to the import step", () => {
    const { rows, errors } = check(file([row(), row({ title: "x" })]));
    expect(errors).toHaveLength(1);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.line).toBe(2);
  });
});
