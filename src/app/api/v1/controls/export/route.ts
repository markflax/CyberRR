import { apiHandler, searchParamsObject } from "@/server/api";
import { toCsv } from "@/server/csv";
import { exportControls } from "@/server/domains/control/service";
import { isoDay } from "@/server/validation";

export const dynamic = "force-dynamic";

const HEADER = [
  "Control ID", "Name", "Objective", "Description", "Domain", "Category", "Control type", "Nature", "Automation", "Implementation",
  "Owner", "Operator", "Business owner", "Key control", "SOX relevant", "Frequency", "Testing frequency", "Maturity",
  "Implementation description", "Evidence expected", "Linked risks",
];

const flag = (v: boolean | null) => (v === null ? "NOT_RECORDED" : v ? "yes" : "no");

/** CSV export of the filtered control library. Requires control.export; the export itself is audited. */
export async function GET(request: Request) {
  return apiHandler(request, async (ctx) => {
    const rows = await exportControls(ctx, searchParamsObject(request));
    const csv = toCsv(
      HEADER,
      rows.map((c) => [
        c.controlCode, c.name, c.objective ?? "", c.description ?? "", c.domain ?? "NOT_RECORDED", c.category ?? "", c.controlType ?? "NOT_RECORDED",
        c.nature, c.automation, c.implementationStatus, c.owner?.name ?? "", c.operator?.name ?? "", c.businessOwner?.name ?? "",
        flag(c.keyControl), flag(c.soxRelevant), c.frequency ?? "NOT_RECORDED", c.testingFrequency ?? "NOT_RECORDED", c.maturity ?? "NOT_RECORDED",
        c.implementationDescription ?? "", c.evidenceRequirements ?? "", c._count.risks,
      ]),
    );
    return new Response(`\uFEFF${csv}`, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="control-library-${isoDay(new Date())}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
