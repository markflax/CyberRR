import { apiHandler, searchParamsObject } from "@/server/api";
import { toCsv } from "@/server/csv";
import { exportControlTests, visibleDeficiency } from "@/server/domains/controltest/service";
import { isoDay } from "@/server/validation";

export const dynamic = "force-dynamic";

const HEADER = [
  "Test ID", "Control ID", "Control", "Status", "Period start", "Period end", "Design conclusion", "Operating conclusion", "Overall (project rule)",
  "Sample size", "Exceptions found", "Working papers", "Tester", "Reviewer", "Reviewed", "Deficiency",
];

/** CSV export of the filtered control test register. Requires control.export; the export itself is audited. */
export async function GET(request: Request) {
  return apiHandler(request, async (ctx) => {
    const rows = await exportControlTests(ctx, searchParamsObject(request));
    const csv = toCsv(
      HEADER,
      rows.map((t) => [
        t.testNumber, t.control.controlCode, t.control.name, t.status, isoDay(t.periodStart), isoDay(t.periodEnd), t.designConclusion, t.operatingConclusion,
        t.result?.overallResult ?? "NOT_REVIEWED", t.sampleSize ?? "", t.exceptionsFound ?? "", t.evidenceReference ?? "", t.tester.name, t.reviewer?.name ?? "",
        t.reviewedAt ? isoDay(t.reviewedAt) : "", visibleDeficiency(ctx, t.result) ?? (t.result?.deficiencyFinding ? "RECORDED" : ""),
      ]),
    );
    return new Response(`\uFEFF${csv}`, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="control-tests-${isoDay(new Date())}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
