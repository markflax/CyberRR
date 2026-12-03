import { apiHandler, searchParamsObject } from "@/server/api";
import { toCsv } from "@/server/csv";
import { exportDeficiencies } from "@/server/domains/finding/deficiency";
import { isoDay } from "@/server/validation";

export const dynamic = "force-dynamic";

const HEADER = [
  "Deficiency ID", "Title", "Control ID", "Test ID", "Severity", "Status", "Proposed classification", "Final classification", "Retest required", "Retest passed by",
  "Owner", "Identified", "Target date", "Root cause", "Impact",
];

/** CSV export of the filtered control deficiency register. Requires finding.export; the export itself is audited. */
export async function GET(request: Request) {
  return apiHandler(request, async (ctx) => {
    const rows = await exportDeficiencies(ctx, searchParamsObject(request));
    const csv = toCsv(
      HEADER,
      rows.map((d) => [
        d.findingNumber, d.title, d.deficiency?.control.controlCode ?? "", d.deficiency?.test.testNumber ?? "", d.severity, d.status,
        d.deficiency?.proposedClassification ?? "", d.deficiency?.finalClassification ?? "NOT_FINALIZED", d.deficiency?.retestRequired ? "yes" : "no",
        d.deficiency?.retestTest?.testNumber ?? "", d.owner?.name ?? "", isoDay(d.identifiedOn), d.targetDate ? isoDay(d.targetDate) : "", d.rootCause ?? "", d.businessImpact ?? "",
      ]),
    );
    return new Response(`\uFEFF${csv}`, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="control-deficiencies-${isoDay(new Date())}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
