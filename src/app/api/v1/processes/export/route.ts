import { apiHandler, searchParamsObject } from "@/server/api";
import { toCsv } from "@/server/csv";
import { exportProcesses } from "@/server/domains/inventory/service";
import { isoDay } from "@/server/validation";

export const dynamic = "force-dynamic";

const HEADER = [
  "Process ID", "Name", "Status", "Criticality", "Stated RTO (minutes)", "Stated RPO (minutes)", "Crown jewel", "Data classification",
  "Record confidentiality", "Description", "Owner", "Business unit", "Legal entity", "Region", "Linked assets", "Source system", "Verification",
];

/** CSV export of the filtered business process register. Requires inventory.export; the export itself is audited. */
export async function GET(request: Request) {
  return apiHandler(request, async (ctx) => {
    const rows = await exportProcesses(ctx, searchParamsObject(request));
    const csv = toCsv(
      HEADER,
      rows.map((p) => [
        p.processNumber, p.name, p.status, p.criticality ?? "NOT_RECORDED", p.rtoMinutes ?? "", p.rpoMinutes ?? "", p.crownJewel ? "yes" : "no", p.dataClassification ?? "NOT_RECORDED",
        p.classification, p.description ?? "", p.owner?.name ?? "", p.businessUnit?.name ?? "", p.legalEntity?.name ?? "", p.region?.name ?? "", p._count.assets,
        p.sourceSystem ?? "", p.verificationStatus ?? "",
      ]),
    );
    return new Response(`\uFEFF${csv}`, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="business-processes-${isoDay(new Date())}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
