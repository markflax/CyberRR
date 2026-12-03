import { apiHandler, searchParamsObject } from "@/server/api";
import { toCsv } from "@/server/csv";
import { exportAssets } from "@/server/domains/inventory/service";
import { isoDay } from "@/server/validation";

export const dynamic = "force-dynamic";

const HEADER = [
  "Asset ID", "Name", "Kind", "Status", "Crown jewel", "Data classification", "Record confidentiality", "Description",
  "Business owner", "Technical owner", "Business unit", "Legal entity", "Region",
  "Source system", "Source record", "Observed at source", "Retrieved", "Verification", "Confidence",
];

/** CSV export of the filtered asset inventory. Requires inventory.export; the export itself is audited. */
export async function GET(request: Request) {
  return apiHandler(request, async (ctx) => {
    const rows = await exportAssets(ctx, searchParamsObject(request));
    const day = (d: Date | null) => (d ? isoDay(d) : "");
    const csv = toCsv(
      HEADER,
      rows.map((a) => [
        a.assetNumber, a.name, a.kind, a.status, a.crownJewel ? "yes" : "no", a.dataClassification ?? "NOT_RECORDED", a.classification, a.description ?? "",
        a.businessOwner?.name ?? "", a.technicalOwner?.name ?? "", a.businessUnit?.name ?? "", a.legalEntity?.name ?? "", a.region?.name ?? "",
        a.sourceSystem ?? "", a.sourceRecordId ?? "", day(a.observedAt), a.retrievedAt ? a.retrievedAt.toISOString() : "", a.verificationStatus ?? "", a.confidence ?? "",
      ]),
    );
    return new Response(`\uFEFF${csv}`, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="asset-inventory-${isoDay(new Date())}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
