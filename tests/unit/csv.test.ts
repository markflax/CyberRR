import { describe, expect, it } from "vitest";
import { csvCell, toCsv } from "@/server/csv";

describe("CSV export encoding", () => {
  it("neutralises text a spreadsheet would treat as a formula", () => {
    for (const payload of ["=HYPERLINK(\"http://x\")", "+1+1", "-2+3", "@SUM(A1)", "\tcmd", "\rcmd"]) {
      expect(csvCell(payload).replace(/^"/, "").startsWith("'")).toBe(true);
    }
  });

  it("leaves ordinary text and numbers unchanged", () => {
    expect(csvCell("Ransomware outage")).toBe("Ransomware outage");
    expect(csvCell(12)).toBe("12");
    expect(csvCell(-3)).toBe("-3");
    expect(csvCell("CYB-2026-0001")).toBe("CYB-2026-0001");
  });

  it("writes empty cells for null and undefined, never the words", () => {
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
  });

  it("quotes commas, quotes and line breaks", () => {
    expect(csvCell('a "quoted", value')).toBe('"a ""quoted"", value"');
    expect(csvCell("line one\nline two")).toBe('"line one\nline two"');
  });

  it("builds rows with CRLF line endings and a trailing newline", () => {
    expect(toCsv(["Risk ID", "Title"], [["CYB-2026-0001", "=1+1"]])).toBe("Risk ID,Title\r\nCYB-2026-0001,'=1+1\r\n");
  });
});
