import { describe, expect, it } from "vitest";
import { MAX_FILE_BYTES } from "@/server/files/policy";
import { inspectUpload, sanitizeFileName } from "@/server/files/sniff";

const bytes = (...values: number[]) => Uint8Array.from(values);
const ascii = (text: string) => new TextEncoder().encode(text);

/** A minimal zip: only the central directory is read by the inspector, so entries carry no data. */
function zipWith(names: string[]): Uint8Array {
  const parts: number[] = [0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0];
  const centralStart = parts.length;
  const encoded = names.map((n) => ascii(n));
  const central: number[] = [];
  for (const name of encoded) {
    const header = new Uint8Array(46);
    const view = new DataView(header.buffer);
    view.setUint32(0, 0x02014b50, true);
    view.setUint16(28, name.length, true);
    central.push(...header, ...name);
  }
  const eocd = new Uint8Array(22);
  const view = new DataView(eocd.buffer);
  view.setUint32(0, 0x06054b50, true);
  view.setUint16(10, names.length, true);
  view.setUint32(12, central.length, true);
  view.setUint32(16, centralStart, true);
  return Uint8Array.from([...parts, ...central, ...eocd]);
}

describe("file name sanitising", () => {
  it("keeps the extension and drops the path", () => {
    expect(sanitizeFileName("C:\\Users\\me\\Report 2026.pdf")).toBe("Report 2026.pdf");
    expect(sanitizeFileName("../../etc/passwd.txt")).toBe("passwd.txt");
  });
  it("removes control characters and markup characters", () => {
    expect(sanitizeFileName("a<b>\u0000c.txt")).toBe("a_b_c.txt");
    expect(sanitizeFileName("x\u202Egnp.txt")).toBe("xgnp.txt");
  });
  it("refuses names with no extension or only dots", () => {
    expect(sanitizeFileName("README")).toBeNull();
    expect(sanitizeFileName("...")).toBeNull();
    expect(sanitizeFileName("")).toBeNull();
  });
  it("shortens a long name but keeps its extension", () => {
    const name = sanitizeFileName(`${"a".repeat(300)}.pdf`);
    expect(name?.length).toBe(120);
    expect(name?.endsWith(".pdf")).toBe(true);
  });
});

describe("upload inspection from content", () => {
  const pdf = ascii("%PDF-1.7\n1 0 obj\n");
  const png = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3);
  const jpeg = bytes(0xff, 0xd8, 0xff, 0xe0, 1, 2);

  it("accepts each allowed type when name and content agree, and chooses the media type itself", () => {
    expect(inspectUpload("a.pdf", pdf)).toMatchObject({ ok: true, type: { mediaType: "application/pdf" } });
    expect(inspectUpload("a.png", png)).toMatchObject({ ok: true, type: { mediaType: "image/png" } });
    expect(inspectUpload("a.jpg", jpeg)).toMatchObject({ ok: true, type: { mediaType: "image/jpeg" } });
    expect(inspectUpload("a.jpeg", jpeg)).toMatchObject({ ok: true });
    expect(inspectUpload("a.txt", ascii("hello"))).toMatchObject({ ok: true, type: { mediaType: "text/plain" } });
    expect(inspectUpload("a.csv", ascii("a,b\n1,2\n"))).toMatchObject({ ok: true, type: { mediaType: "text/csv" } });
    expect(inspectUpload("a.json", ascii('{"a":1}'))).toMatchObject({ ok: true, type: { mediaType: "application/json" } });
  });

  it("recognises Office containers by their main part", () => {
    expect(inspectUpload("a.docx", zipWith(["[Content_Types].xml", "word/document.xml"]))).toMatchObject({ ok: true, type: { id: "docx" } });
    expect(inspectUpload("a.xlsx", zipWith(["[Content_Types].xml", "xl/workbook.xml"]))).toMatchObject({ ok: true, type: { id: "xlsx" } });
    expect(inspectUpload("a.pptx", zipWith(["[Content_Types].xml", "ppt/presentation.xml"]))).toMatchObject({ ok: true, type: { id: "pptx" } });
  });

  it("refuses Office files with macros", () => {
    const result = inspectUpload("a.docx", zipWith(["[Content_Types].xml", "word/document.xml", "word/vbaProject.bin"]));
    expect(result).toMatchObject({ ok: false });
  });

  it("refuses a name that disagrees with the content", () => {
    expect(inspectUpload("report.pdf", png)).toMatchObject({ ok: false });
    expect(inspectUpload("notes.txt", pdf)).toMatchObject({ ok: false });
    expect(inspectUpload("a.docx", zipWith(["[Content_Types].xml", "xl/workbook.xml"]))).toMatchObject({ ok: false });
  });

  it("refuses types that are not on the allowlist, however they are named", () => {
    expect(inspectUpload("run.exe", bytes(0x4d, 0x5a, 0x90, 0))).toMatchObject({ ok: false });
    expect(inspectUpload("page.html", ascii("<html></html>"))).toMatchObject({ ok: false });
    expect(inspectUpload("script.sh", ascii("#!/bin/sh"))).toMatchObject({ ok: false });
    expect(inspectUpload("notes.txt", bytes(0x4d, 0x5a, 0x90, 0, 3, 0))).toMatchObject({ ok: false });
  });

  it("refuses empty files, oversized files and invalid JSON", () => {
    expect(inspectUpload("a.txt", new Uint8Array(0))).toMatchObject({ ok: false });
    expect(inspectUpload("a.txt", new Uint8Array(MAX_FILE_BYTES + 1).fill(0x61))).toMatchObject({ ok: false });
    expect(inspectUpload("a.json", ascii("{not json"))).toMatchObject({ ok: false });
  });

  it("returns the sanitised name", () => {
    expect(inspectUpload("..\\x\\a b.txt", ascii("hi"))).toMatchObject({ ok: true, fileName: "a b.txt" });
  });
});
