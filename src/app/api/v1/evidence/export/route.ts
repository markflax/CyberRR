import { apiHandler, searchParamsObject } from "@/server/api";
import { toCsv } from "@/server/csv";
import { exportEvidenceLibrary } from "@/server/domains/evidence/service";
import { isoDay } from "@/server/validation";

export const dynamic = "force-dynamic";

const HEADER = [
  "Evidence ID", "Title", "Type", "Classification", "Latest version", "Content", "Review", "Reviewed version", "Valid until", "Expiry",
  "Collected", "Collection method", "Source system", "Reporting period from", "Reporting period to", "Owner", "Uploaded by", "Linked records visible", "Superseded", "Created",
];

/** CSV export of the filtered evidence library. Requires evidence.export; the export itself is audited. File contents are not exported. */
export async function GET(request: Request) {
  return apiHandler(request, async (ctx) => {
    const rows = await exportEvidenceLibrary(ctx, searchParamsObject(request));
    const day = (d: Date | null) => (d ? isoDay(d) : "");
    const csv = toCsv(
      HEADER,
      rows.map((e) => [
        e.evidenceNumber, e.title, e.evidenceType ?? "NOT_RECORDED", e.classification ?? "", e.version === null ? "" : String(e.version), e.contentKind ?? "",
        e.reviewStatus ?? "NOT_REVIEWED", e.reviewedVersion === null ? "" : String(e.reviewedVersion), day(e.expiresOn), e.expiry,
        e.collectedAt ? e.collectedAt.toISOString() : "", e.collectionMethod ?? "NOT_RECORDED", e.sourceSystem ?? "", day(e.reportingPeriodStart), day(e.reportingPeriodEnd),
        e.owner?.name ?? "", e.createdBy.name, String(e.visibleLinks), e.supersededAt ? "yes" : "no", e.createdAt.toISOString(),
      ]),
    );
    return new Response(`\uFEFF${csv}`, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="evidence-library-${isoDay(new Date())}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
