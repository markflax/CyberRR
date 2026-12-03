import { apiHandler, searchParamsObject } from "@/server/api";
import { exportSoaCsv } from "@/server/domains/soa/service";

export const dynamic = "force-dynamic";

/**
 * CSV export of a Statement of Applicability: a published version (`?version=n`) or the working
 * copy, labelled as a draft that is not approved. Requires soa.view and soa.export; audited. Risks
 * and evidence the caller cannot see are counted, not named; licensed text is left out unless a
 * licence is attested.
 */
export async function GET(request: Request, { params }: { params: Promise<{ soaId: string }> }) {
  const { soaId } = await params;
  return apiHandler(request, async (ctx) => {
    const { csv, filename } = await exportSoaCsv(ctx, soaId, searchParamsObject(request));
    return new Response(`\uFEFF${csv}`, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
