import { apiHandler } from "@/server/api";
import { getReportRunDownload } from "@/server/domains/report-builder/service";
import { z } from "zod";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  format: z.enum(["csv", "xlsx"]).default("csv"),
});

/** Download a completed scheduled report run for the signed-in recipient. */
export async function GET(request: Request, context: { params: Promise<{ runId: string }> }) {
  const { runId } = await context.params;
  return apiHandler(request, async (ctx) => {
    const { searchParams } = new URL(request.url);
    const { format } = querySchema.parse({ format: searchParams.get("format") ?? "csv" });
    const file = await getReportRunDownload(ctx, runId, format);
    return new Response(typeof file.body === "string" ? file.body : new Uint8Array(file.body), {
      headers: {
        "Content-Type": file.contentType,
        "Content-Disposition": `attachment; filename="${file.filename}"`,
        "Cache-Control": "no-store",
      },
    });
  });
}