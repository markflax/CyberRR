import { apiHandler, searchParamsObject } from "@/server/api";
import { toCsv } from "@/server/csv";
import { exportAssessments } from "@/server/domains/assessmentrecord/service";
import { isoDay } from "@/server/validation";

export const dynamic = "force-dynamic";

const HEADER = [
  "Assessment ID", "Title", "Status", "Type", "Template", "Template version", "Scoring model version", "Classification", "Crown jewel",
  "Owner", "Lead assessor", "Business unit", "Start date", "Due date", "Approved", "Approved score", "Score rule", "Reassessment due", "Scope",
];

/** CSV export of the filtered assessment register. Requires assessment.export; the export itself is audited. A missing score is blank, never zero. */
export async function GET(request: Request) {
  return apiHandler(request, async (ctx) => {
    const rows = await exportAssessments(ctx, searchParamsObject(request));
    const csv = toCsv(
      HEADER,
      rows.map((r) => [
        r.assessmentNumber, r.title, r.status, r.assessmentType, r.templateVersion.template.templateNumber, r.templateVersion.version, r.scoringModelVersion.version,
        r.classification, r.crownJewel ? "yes" : "no", r.owner.name, r.assessor?.name ?? "", r.businessUnit?.name ?? "",
        r.startDate ? isoDay(r.startDate) : "", r.dueDate ? isoDay(r.dueDate) : "", r.approvedAt ? isoDay(r.approvedAt) : "",
        r.score === null ? "" : r.score.toString(), r.scoreRule ?? "", r.reassessmentDueOn ? isoDay(r.reassessmentDueOn) : "", r.scope,
      ]),
    );
    return new Response(`\uFEFF${csv}`, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="assessment-register-${isoDay(new Date())}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
