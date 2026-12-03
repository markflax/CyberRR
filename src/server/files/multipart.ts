import { readBoundedBody } from "@/server/api";
import { MAX_FILE_BYTES, UPLOAD_OVERHEAD_BYTES } from "./policy";
import type { UploadedFile } from "./upload";
import { validation } from "@/server/errors";

/**
 * Reads a multipart upload of one file plus the named text fields, within the file size limit.
 * Only the named fields are read; anything else in the form is ignored.
 */
export async function parseUpload(request: Request, fieldNames: readonly string[]): Promise<{ fields: Record<string, string>; file?: UploadedFile }> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!/^multipart\/form-data;/i.test(contentType)) throw validation("Send the upload as multipart/form-data.");
  const body = await readBoundedBody(request, MAX_FILE_BYTES + UPLOAD_OVERHEAD_BYTES);
  let form: FormData;
  try {
    form = await new Response(new Uint8Array(body), { headers: { "content-type": contentType } }).formData();
  } catch {
    throw validation("The upload could not be read.");
  }
  const fields: Record<string, string> = {};
  for (const name of fieldNames) {
    const value = form.get(name);
    if (typeof value === "string") fields[name] = value;
  }
  const part = form.get("file");
  if (part instanceof File) return { fields, file: { fileName: part.name, bytes: Buffer.from(await part.arrayBuffer()) } };
  return { fields };
}
