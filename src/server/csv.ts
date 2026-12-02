/**
 * CSV cell encoding (RFC 4180 quoting). Text that a spreadsheet would interpret as a formula
 * is prefixed with an apostrophe so exported content cannot execute when the file is opened.
 * Numbers are written as numbers, so a negative score is not altered.
 */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let s = value instanceof Date ? value.toISOString() : String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: unknown[][]): string {
  return [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export interface CsvRecord {
  /** Line on which the record starts, counting from 1, so that errors can be found in a spreadsheet. */
  line: number;
  cells: string[];
}

export class CsvParseError extends Error {
  constructor(
    message: string,
    public readonly line: number,
  ) {
    super(message);
    this.name = "CsvParseError";
  }
}

/**
 * Parses CSV with RFC 4180 quoting. Accepts LF, CRLF or CR line endings and a leading byte order
 * mark. A quoted field may contain commas, quotes (doubled) and line breaks. A quote inside an
 * unquoted field is kept as written. Records in which every cell is blank are skipped.
 * The content is data only: nothing is evaluated.
 */
export function parseCsv(text: string): CsvRecord[] {
  const src = text.startsWith("\uFEFF") ? text.slice(1) : text;
  const records: CsvRecord[] = [];
  let cells: string[] = [];
  let field = "";
  let atFieldStart = true;
  let inQuotes = false;
  let line = 1;
  let recordLine = 1;
  let quoteLine = 1;

  const endField = () => {
    cells.push(field);
    field = "";
    atFieldStart = true;
  };
  const endRecord = () => {
    endField();
    if (cells.some((c) => c.trim() !== "")) records.push({ line: recordLine, cells });
    cells = [];
  };

  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        if (ch === "\n") line++;
        field += ch;
      }
      continue;
    }
    if (ch === '"' && atFieldStart) {
      inQuotes = true;
      quoteLine = line;
      atFieldStart = false;
      continue;
    }
    if (ch === ",") {
      endField();
      continue;
    }
    if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      endRecord();
      line++;
      recordLine = line;
      continue;
    }
    field += ch;
    atFieldStart = false;
  }
  if (inQuotes) throw new CsvParseError(`A quotation mark opened on line ${quoteLine} is never closed.`, quoteLine);
  endRecord();
  return records;
}
