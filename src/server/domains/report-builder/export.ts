import ExcelJS from "exceljs";
import { csvCell, toCsv } from "@/server/csv";

export function reportRowsToCsv(header: string[], rows: Record<string, string | number | null>[], columnKeys: string[]): string {
  return toCsv(
    header,
    rows.map((row) => columnKeys.map((k) => row[k] ?? "")),
  );
}

/** Neutralize formula injection in Excel the same way as CSV (M9, exceljs MIT). */
function excelCellValue(value: string | number | null): string | number {
  if (value == null) return "";
  if (typeof value === "number") return value;
  const neutral = csvCell(value);
  return typeof neutral === "string" ? neutral : value;
}

export async function reportRowsToXlsx(
  header: string[],
  rows: Record<string, string | number | null>[],
  columnKeys: string[],
  sheetName: string,
): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  book.creator = "Cyber Risk Platform";
  const sheet = book.addWorksheet(sheetName.slice(0, 31));
  sheet.addRow(header);
  for (const row of rows) {
    sheet.addRow(columnKeys.map((k) => excelCellValue(row[k] ?? null)));
  }
  const data = await book.xlsx.writeBuffer();
  return Buffer.from(data);
}

export function reportHtmlDocument(input: {
  title: string;
  generatedAt: string;
  filters: Record<string, unknown>;
  header: string[];
  rows: Record<string, string | number | null>[];
  columnKeys: string[];
}): string {
  const filterLines = Object.entries(input.filters)
    .filter(([, v]) => v !== undefined && v !== "" && v !== null)
    .map(([k, v]) => `${escapeHtml(k)}: ${escapeHtml(String(v))}`)
    .join("; ");
  const head = input.header.map((h) => `<th scope="col">${escapeHtml(h)}</th>`).join("");
  const body = input.rows
    .map(
      (row) =>
        `<tr>${input.columnKeys.map((k) => `<td>${escapeHtml(row[k] == null ? "" : String(row[k]))}</td>`).join("")}</tr>`,
    )
    .join("");
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(input.title)}</title>
  <style>
    body { font-family: system-ui, sans-serif; font-size: 12px; margin: 1.5rem; }
    h1 { font-size: 1.25rem; }
    table { border-collapse: collapse; width: 100%; }
    th, td { border: 1px solid #ccc; padding: 0.25rem 0.35rem; text-align: left; vertical-align: top; }
    .meta { color: #444; margin-bottom: 1rem; }
  </style>
</head>
<body>
  <h1>${escapeHtml(input.title)}</h1>
  <p class="meta">Generated at ${escapeHtml(input.generatedAt)} UTC</p>
  ${filterLines ? `<p class="meta">Filters: ${filterLines}</p>` : ""}
  <table>
    <thead><tr>${head}</tr></thead>
    <tbody>${body}</tbody>
  </table>
</body>
</html>`;
}

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}