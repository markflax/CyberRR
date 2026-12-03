import { apiHandler, searchParamsObject } from "@/server/api";
import { toCsv } from "@/server/csv";
import { exportRisks } from "@/server/domains/risk/service";
import { isoDay } from "@/server/validation";

export const dynamic = "force-dynamic";

const HEADER = [
  "Risk ID", "Title", "Risk statement", "Classification", "Category", "Owner", "Business unit", "Region",
  "Lifecycle status", "Assessment state", "Approval status", "Treatment strategy", "Appetite status",
  "Inherent likelihood", "Inherent impact", "Inherent score", "Inherent rating",
  "Residual likelihood", "Residual impact", "Residual score", "Residual rating",
  "Target likelihood", "Target impact", "Target score", "Target rating",
  "Date identified", "Last assessed", "Next review",
];

/** CSV export of the filtered register. Requires risk.export; the export itself is audited. */
export async function GET(request: Request) {
  return apiHandler(request, async (ctx) => {
    const rows = await exportRisks(ctx, searchParamsObject(request));
    const day = (d: Date | null) => (d ? isoDay(d) : "");
    const csv = toCsv(
      HEADER,
      rows.map((r) => [
        r.riskNumber, r.title, r.riskStatement, r.classification, r.category.name, r.owner?.name ?? "", r.businessUnit?.name ?? "", r.region?.name ?? "",
        r.lifecycleStatus, r.assessmentState, r.approvalStatus, r.treatmentStrategy ?? "", r.appetiteStatus,
        r.inherentLikelihood, r.inherentImpact, r.inherentScore, r.inherentRating ?? "UNASSESSED",
        r.residualLikelihood, r.residualImpact, r.residualScore, r.residualRating ?? "UNASSESSED",
        r.targetLikelihood, r.targetImpact, r.targetScore, r.targetRating ?? "",
        day(r.dateIdentified), day(r.lastAssessedAt), day(r.nextReviewDate),
      ]),
    );
    return new Response(`\uFEFF${csv}`, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="cyber-risk-register-${isoDay(new Date())}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
