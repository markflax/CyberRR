import { apiHandler, searchParamsObject } from "@/server/api";
import { toCsv } from "@/server/csv";
import { exportRemediation, parentRef, parentVisible } from "@/server/domains/remediation/service";
import { isoDay } from "@/server/validation";

export const dynamic = "force-dynamic";

const HEADER = [
  "Action ID", "Action", "Parent type", "Parent ID", "Status", "Owner", "Original due date", "Current due date",
  "Completion reported", "Validated", "Estimated cost (estimate)", "Estimated risk reduction (estimate)",
];

/**
 * CSV export of the filtered remediation register. Requires finding.export; audited. An action
 * listed to its owner whose parent the caller cannot see shows no parent identifier.
 */
export async function GET(request: Request) {
  return apiHandler(request, async (ctx) => {
    const rows = await exportRemediation(ctx, searchParamsObject(request));
    const day = (d: Date | null) => (d ? isoDay(d) : "");
    const csv = toCsv(
      HEADER,
      rows.map((r) => {
        const p = parentRef(r);
        const shown = p && parentVisible(ctx, r);
        return [
          r.actionNumber, r.title, p?.kind ?? "", shown ? p.number : "", r.status, r.owner.name, day(r.originalDueDate), day(r.currentDueDate),
          day(r.completedAt), day(r.validatedAt), r.estimatedCost === null ? "" : r.estimatedCost.toFixed(2), r.estimatedRiskReduction ?? "",
        ];
      }),
    );
    return new Response(`\uFEFF${csv}`, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="remediation-register-${isoDay(new Date())}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
