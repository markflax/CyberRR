import { apiHandler, searchParamsObject } from "@/server/api";
import { toCsv } from "@/server/csv";
import { exportExceptions } from "@/server/domains/exception/service";
import { isoDay } from "@/server/validation";

export const dynamic = "force-dynamic";

const HEADER = [
  "Exception ID", "Title", "Classification", "Category", "Policy reference", "Status (as of today)", "Valid authorization",
  "Requester", "Exception owner", "Risk owner", "Business unit", "Region",
  "Inherent score", "Inherent rating", "Residual score", "Residual rating", "Appetite status",
  "Requested effective", "Requested expiration", "Approved effective", "Original expiration", "Current expiration",
  "Renewals", "Linked risks", "Created", "Submitted", "Emergency", "Next review", "Review overdue",
];

/** CSV export of the filtered exception register. Requires exception.export; the export itself is audited. */
export async function GET(request: Request) {
  return apiHandler(request, async (ctx) => {
    const rows = await exportExceptions(ctx, searchParamsObject(request));
    const day = (d: Date | null) => (d ? isoDay(d) : "");
    const csv = toCsv(
      HEADER,
      rows.map((r) => [
        r.exceptionNumber, r.title, r.classification, r.category.name, r.policyReference ?? "", r.effectiveStatus, r.valid ? "Yes" : "No",
        r.requester.name, r.exceptionOwner?.name ?? "", r.riskOwner?.name ?? "", r.businessUnit?.name ?? "", r.region?.name ?? "",
        r.assessment?.inherentScore ?? null, r.assessment?.inherentRating ?? "UNASSESSED", r.assessment?.residualScore ?? null, r.assessment?.residualRating ?? "UNASSESSED",
        r.assessment?.appetiteStatus ?? "NOT_EVALUATED",
        day(r.requestedEffectiveDate), day(r.requestedExpirationDate), day(r.approvedEffectiveDate), day(r.originalExpirationDate), day(r.currentExpirationDate),
        r.renewalCount, r._count.riskLinks, day(r.createdAt), day(r.submittedAt), r.emergency ? "Yes" : "No", day(r.nextReviewDate), r.reviewOverdue ? "Yes" : "No",
      ]),
    );
    return new Response(`\uFEFF${csv}`, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="exception-register-${isoDay(new Date())}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
