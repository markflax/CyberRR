import { apiHandler } from "@/server/api";
import { exportAdHocReport } from "@/server/domains/report-builder/service";

export const dynamic = "force-dynamic";

/** Ad-hoc report export (CSV, XLSX or printable HTML). Audited with generation time and filters. */
export async function POST(request: Request) {
  return apiHandler(request, async (ctx) => {
    const body = await request.json();
    const file = await exportAdHocReport(ctx, body);
    const headers: Record<string, string> = {
      "Content-Type": file.contentType,
      "Content-Disposition": `attachment; filename="${file.filename}"`,
      "Cache-Control": "no-store",
    };
    if (typeof file.body === "string") return new Response(file.body, { headers });
    return new Response(new Uint8Array(file.body), { headers });
  });
}