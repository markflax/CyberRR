import { apiHandler, searchParamsObject } from "@/server/api";
import { exportTemplateCsv } from "@/server/domains/template/service";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ templateId: string }> }) {
  const { templateId } = await params;
  return apiHandler(request, async (ctx) => {
    const { csv, filename } = await exportTemplateCsv(ctx, templateId, searchParamsObject(request));
    return new Response(`\uFEFF${csv}`, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  });
}