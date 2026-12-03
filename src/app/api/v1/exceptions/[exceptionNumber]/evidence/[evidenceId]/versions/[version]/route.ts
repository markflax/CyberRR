import { apiHandler } from "@/server/api";
import { readEvidenceFile } from "@/server/domains/evidence/service";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ exceptionNumber: string; evidenceId: string; version: string }> };

/** RFC 5987 encoding of a file name for Content-Disposition, with a plain ASCII fallback. */
function disposition(fileName: string): string {
  const ascii = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
}

/**
 * Downloads one file version. Always an attachment, with the type the server detected from the
 * content (never the one the uploader declared), and an isolating Content-Security-Policy.
 */
export async function GET(request: Request, { params }: Context) {
  const { exceptionNumber, evidenceId, version } = await params;
  return apiHandler(request, async (ctx) => {
    const file = await readEvidenceFile(ctx, { scope: { type: "EXCEPTION", label: exceptionNumber }, evidenceId, version });
    const text = file.mediaType.startsWith("text/") || file.mediaType === "application/json";
    return new Response(new Uint8Array(file.bytes), {
      headers: {
        "Content-Type": text ? `${file.mediaType}; charset=utf-8` : file.mediaType,
        "Content-Disposition": disposition(file.fileName),
        "Content-Length": String(file.bytes.length),
        "Content-Security-Policy": "sandbox; default-src 'none'",
        "X-Content-Type-Options": "nosniff",
        "X-Evidence-Sha256": file.sha256,
        "X-Evidence-Scan-Status": file.scanStatus,
        "Cache-Control": "no-store",
      },
    });
  });
}
