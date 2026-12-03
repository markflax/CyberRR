import { apiHandler, searchParamsObject } from "@/server/api";

export const dynamic = "force-dynamic";

/** CSV export of the filtered engagement assessments register. Requires engagement.export; audited in the service. */
export async function GET(request: Request) {
  return apiHandler(request, async (ctx) => {
    const { exportEngagementCsv } = await import("@/server/domains/engagement/service");
    const { filename, csv } = await exportEngagementCsv(ctx, searchParamsObject(request));
    return new Response(`\uFEFF${csv}`, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  });
}