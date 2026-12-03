import { apiHandler, searchParamsObject } from "@/server/api";
import { toCsv } from "@/server/csv";
import { exportFindings } from "@/server/domains/finding/service";
import { isoDay } from "@/server/validation";

export const dynamic = "force-dynamic";

const HEADER = [
  "Finding ID", "Title", "Severity", "Status", "Kind", "Source", "Source reference", "Classification", "Owner",
  "Identified", "Target date", "Remediation actions", "Linked risks", "Description", "Root cause", "Business impact", "Recommendation",
];

/** CSV export of the filtered findings register. Requires finding.export; the export itself is audited. */
export async function GET(request: Request) {
  return apiHandler(request, async (ctx) => {
    const rows = await exportFindings(ctx, searchParamsObject(request));
    const csv = toCsv(
      HEADER,
      rows.map((r) => [
        r.findingNumber, r.title, r.severity, r.status, r.kind, r.source, r.sourceReference ?? "", r.classification, r.owner?.name ?? "",
        isoDay(r.identifiedOn), r.targetDate ? isoDay(r.targetDate) : "", r._count.remediation, r._count.links,
        r.description, r.rootCause ?? "", r.businessImpact ?? "", r.recommendation ?? "",
      ]),
    );
    return new Response(`\uFEFF${csv}`, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="findings-register-${isoDay(new Date())}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
