import { apiHandler, searchParamsObject } from "@/server/api";
import { toCsv } from "@/server/csv";
import { exportVendors } from "@/server/domains/vendor/service";
import { isoDay } from "@/server/validation";
import { vendorTierLabel } from "@/lib/vendors";
import { label } from "@/lib/format";

export const dynamic = "force-dynamic";

const HEADER = [
  "Vendor ID",
  "Legal name",
  "Trading name",
  "Status",
  "Category",
  "Recommended tier",
  "Confirmed tier",
  "Record confidentiality",
  "Business owner",
  "Relationship manager",
  "Headquarters",
  "Contract summary",
];

/** CSV export of the filtered vendor inventory. Requires vendor.export; the export itself is audited. */
export async function GET(request: Request) {
  return apiHandler(request, async (ctx) => {
    const rows = await exportVendors(ctx, searchParamsObject(request));
    const csv = toCsv(
      HEADER,
      rows.map((v) => [
        v.vendorNumber,
        v.legalName,
        v.tradingName ?? "",
        v.lifecycleStatus,
        v.category ? label(v.category) : "NOT_RECORDED",
        vendorTierLabel(v.recommendedTier),
        vendorTierLabel(v.confirmedTier),
        v.classification,
        v.businessOwner?.name ?? "",
        v.relationshipManager?.name ?? "",
        v.headquarters ?? "",
        v.contractSummary ?? "",
      ]),
    );
    return new Response(`\uFEFF${csv}`, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="vendor-inventory-${isoDay(new Date())}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  });
}