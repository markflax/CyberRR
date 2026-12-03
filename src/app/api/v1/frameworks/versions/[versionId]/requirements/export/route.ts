import { apiHandler, searchParamsObject } from "@/server/api";
import { toCsv } from "@/server/csv";
import { CSV_COLUMNS } from "@/server/domains/framework/catalog";
import { exportFrameworkRequirements } from "@/server/domains/framework/service";

export const dynamic = "force-dynamic";

/** The import CSV columns, so an export can be re-imported; succession (`replaces`) is not exported. */
const HEADER = CSV_COLUMNS.filter((c) => c !== "replaces");

/**
 * CSV of one framework version's requirements, in the import CSV's columns. Requires
 * framework.export; audited. Customer-licensed text is left out unless `licensedText=include`.
 */
export async function GET(request: Request, { params }: { params: Promise<{ versionId: string }> }) {
  return apiHandler(request, async (ctx) => {
    const { versionId } = await params;
    const { version, includeText, rows } = await exportFrameworkRequirements(ctx, versionId, searchParamsObject(request));
    const csv = toCsv(
      HEADER,
      rows.map((r) => [r.identifier, r.title ?? "", r.description ?? "", r.parent ?? "", r.category ?? "", r.sourceReference ?? ""]),
    );
    const name = `${version.framework.key}-${version.label}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    return new Response(`\uFEFF${csv}`, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${name}${includeText ? "" : "-identifiers"}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
