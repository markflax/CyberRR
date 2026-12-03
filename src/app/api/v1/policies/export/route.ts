import { apiHandler, searchParamsObject } from "@/server/api";
import { toCsv } from "@/server/csv";
import { exportPolicies } from "@/server/domains/policy/service";
import { isoDay } from "@/server/validation";

export const dynamic = "force-dynamic";

const HEADER = [
  "Policy ID", "Title", "Type", "Classification", "Owner", "Version in force", "Effective", "Next review", "Review overdue", "Open version", "Open version status", "Updated",
];

/** CSV export of the filtered Policy Library. Requires policy.export; the export itself is audited. Policy text is not exported. */
export async function GET(request: Request) {
  return apiHandler(request, async (ctx) => {
    const rows = await exportPolicies(ctx, searchParamsObject(request));
    const csv = toCsv(
      HEADER,
      rows.map((p) => [
        p.policyNumber, p.title, p.documentType, p.classification, p.owner.name,
        p.published ? String(p.published.versionNumber) : "", p.published?.effectiveDate ? isoDay(p.published.effectiveDate) : "",
        p.published?.reviewDate ? isoDay(p.published.reviewDate) : "", p.reviewOverdue ? "yes" : "no",
        p.open ? String(p.open.versionNumber) : "", p.open?.status ?? "", p.updatedAt.toISOString(),
      ]),
    );
    return new Response(`\uFEFF${csv}`, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="policy-library-${isoDay(new Date())}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
