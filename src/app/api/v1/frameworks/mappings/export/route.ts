import { apiHandler, searchParamsObject } from "@/server/api";
import { toCsv } from "@/server/csv";
import { MAPPING_DISCLAIMER } from "@/lib/frameworks";
import { exportMappings } from "@/server/domains/framework/mapping";
import { isoDay } from "@/server/validation";

export const dynamic = "force-dynamic";

const HEADER = ["Control ID", "Control", "Framework", "Version", "Version status", "Requirement", "Requirement title", "Coverage", "Status", "Rationale", "Approved on", "Approved by", "Note"];

/**
 * CSV export of the mapping register with its filters. Requires framework.export and control.view;
 * audited. Customer-licensed requirement titles are left out; every row carries the disclaimer.
 */
export async function GET(request: Request) {
  return apiHandler(request, async (ctx) => {
    const rows = await exportMappings(ctx, searchParamsObject(request));
    const csv = toCsv(
      HEADER,
      rows.map((m) => {
        const v = m.requirement.frameworkVersion;
        return [
          m.control.controlCode, m.control.name, v.framework.name, v.label, v.status, m.requirement.identifier,
          v.licenceType === "CUSTOMER_LICENSED" ? "" : (m.requirement.title ?? ""),
          m.coverage, m.status, m.rationale ?? "", m.approvedAt ? isoDay(m.approvedAt) : "", m.approvedBy?.name ?? "", MAPPING_DISCLAIMER,
        ];
      }),
    );
    return new Response(`\uFEFF${csv}`, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="framework-mappings-${isoDay(new Date())}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
