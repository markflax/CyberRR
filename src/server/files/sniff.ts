import { MAX_FILE_BYTES } from "./policy";

/**
 * Decides what an uploaded file really is from its bytes, and whether it may be stored.
 * The client's declared type is never used. The file name must carry an allowed extension that
 * matches the detected content, so a renamed executable or script is refused.
 */

export type TypeId = "pdf" | "png" | "jpeg" | "docx" | "xlsx" | "pptx" | "text";

export interface DetectedType {
  id: TypeId;
  mediaType: string;
  label: string;
}

const TYPES: Record<TypeId, { label: string; mediaType: string }> = {
  pdf: { label: "PDF document", mediaType: "application/pdf" },
  png: { label: "PNG image", mediaType: "image/png" },
  jpeg: { label: "JPEG image", mediaType: "image/jpeg" },
  docx: { label: "Word document", mediaType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
  xlsx: { label: "Excel workbook", mediaType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
  pptx: { label: "PowerPoint presentation", mediaType: "application/vnd.openxmlformats-officedocument.presentationml.presentation" },
  text: { label: "text file", mediaType: "text/plain" },
};

const EXTENSIONS: Record<string, { type: TypeId; mediaType?: string }> = {
  pdf: { type: "pdf" },
  png: { type: "png" },
  jpg: { type: "jpeg" },
  jpeg: { type: "jpeg" },
  docx: { type: "docx" },
  xlsx: { type: "xlsx" },
  pptx: { type: "pptx" },
  txt: { type: "text" },
  log: { type: "text" },
  csv: { type: "text", mediaType: "text/csv" },
  md: { type: "text", mediaType: "text/markdown" },
  json: { type: "text", mediaType: "application/json" },
};

export const ALLOWED_EXTENSIONS = Object.keys(EXTENSIONS);

export type Inspection = { ok: true; type: DetectedType; fileName: string } | { ok: false; reason: string };

const refuse = (reason: string): Inspection => ({ ok: false, reason });

/** A safe display and download name: no path, no control or markup characters, with its extension kept. */
export function sanitizeFileName(raw: string): string | null {
  const base = raw.split(/[\\/]/).pop() ?? "";
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f\u0080-\u009f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/[<>:"|?*;`$&'%]/g, "_")
    .replace(/\s+/g, " ")
    .replace(/^[.\s]+/, "")
    .trim();
  if (cleaned.length === 0 || !cleaned.includes(".")) return null;
  if (cleaned.length <= 120) return cleaned;
  const dot = cleaned.lastIndexOf(".");
  const ext = cleaned.slice(dot);
  return ext.length > 12 ? null : `${cleaned.slice(0, 120 - ext.length)}${ext}`;
}

const startsWith = (b: Uint8Array, sig: number[]) => b.length >= sig.length && sig.every((v, i) => b[i] === v);

function zipEntryNames(b: Uint8Array): string[] | null {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const lowest = Math.max(0, b.length - 22 - 0xffff);
  let eocd = -1;
  for (let i = b.length - 22; i >= lowest; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const count = view.getUint16(eocd + 10, true);
  const size = view.getUint32(eocd + 12, true);
  const offset = view.getUint32(eocd + 16, true);
  if (count === 0 || count > 10_000 || offset + size > eocd) return null;
  const names: string[] = [];
  let p = offset;
  for (let n = 0; n < count; n++) {
    if (p + 46 > offset + size || view.getUint32(p, true) !== 0x02014b50) return null;
    const nameLength = view.getUint16(p + 28, true);
    const extraLength = view.getUint16(p + 30, true);
    const commentLength = view.getUint16(p + 32, true);
    if (p + 46 + nameLength > b.length) return null;
    names.push(new TextDecoder("utf-8").decode(b.subarray(p + 46, p + 46 + nameLength)));
    p += 46 + nameLength + extraLength + commentLength;
  }
  return names;
}

const OOXML_MAIN: Record<"docx" | "xlsx" | "pptx", string> = {
  docx: "word/document.xml",
  xlsx: "xl/workbook.xml",
  pptx: "ppt/presentation.xml",
};

function detectContainer(bytes: Uint8Array): TypeId | "macro" | null {
  const names = zipEntryNames(bytes);
  if (!names || !names.includes("[Content_Types].xml")) return null;
  if (names.some((n) => /(^|\/)vbaProject\.bin$/i.test(n))) return "macro";
  for (const id of ["docx", "xlsx", "pptx"] as const) if (names.includes(OOXML_MAIN[id])) return id;
  return null;
}

function isPlainText(bytes: Uint8Array): boolean {
  for (const byte of bytes) {
    if (byte === 0) return false;
    if (byte < 0x20 && byte !== 0x09 && byte !== 0x0a && byte !== 0x0d && byte !== 0x0c) return false;
  }
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

function detect(bytes: Uint8Array): TypeId | "macro" | null {
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return "pdf";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "png";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "jpeg";
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) return detectContainer(bytes);
  return isPlainText(bytes) ? "text" : null;
}

export function inspectUpload(rawName: string, bytes: Uint8Array): Inspection {
  const fileName = sanitizeFileName(rawName);
  if (!fileName) return refuse("The file needs a name with an extension, for example report.pdf.");
  if (bytes.length === 0) return refuse("The file is empty.");
  if (bytes.length > MAX_FILE_BYTES) return refuse(`The file is larger than ${MAX_FILE_BYTES / (1024 * 1024)} MB.`);

  const extension = fileName.slice(fileName.lastIndexOf(".") + 1).toLowerCase();
  const declared = EXTENSIONS[extension];
  if (!declared) return refuse(`.${extension} files are not accepted. Allowed: ${ALLOWED_EXTENSIONS.map((e) => `.${e}`).join(", ")}.`);

  const found = detect(bytes);
  if (found === "macro") return refuse("Office files that contain macros are not accepted.");
  if (found === null) return refuse("The content is not a recognised document, image or text file.");
  if (found !== declared.type) {
    return refuse(`The file name says .${extension}, but its content is a ${TYPES[found].label}. Rename it or upload the right file.`);
  }
  if (extension === "json") {
    try {
      JSON.parse(new TextDecoder("utf-8").decode(bytes));
    } catch {
      return refuse("The file is named .json but is not valid JSON.");
    }
  }
  const base = TYPES[found];
  return { ok: true, fileName, type: { id: found, label: base.label, mediaType: declared.mediaType ?? base.mediaType } };
}
