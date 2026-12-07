import { z } from "zod";
import { requirePermission, type RequestContext } from "@/server/authz/authorize";
import { compareReportSnapshots } from "@/server/domains/reporting/service";
import { parse } from "@/server/validation";
import { ALERT_METHODOLOGY } from "./alerts/constants";

const insightsSchema = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
});

export interface ExecutiveInsightRow {
  domainKey: string;
  metricKey: string;
  label: string;
  fromValue: number | null;
  toValue: number | null;
  delta: number | null;
}

/** Deterministic period comparison narrative from reporting snapshots (rule-based, not AI). */
export async function buildExecutiveInsights(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "intelligence.alert.view");
  requirePermission(ctx, "reporting.snapshot.view");
  const body = parse(insightsSchema, raw);
  const compared = await compareReportSnapshots(ctx, body);
  const highlights: ExecutiveInsightRow[] = [];
  for (const section of compared.sections) {
    if (!section.metricsComparable) continue;
    for (const change of section.metrics) {
      if (change.delta === 0 || change.delta == null) continue;
      highlights.push({
        domainKey: section.domainKey,
        metricKey: change.key,
        label: change.label,
        fromValue: change.from,
        toValue: change.to,
        delta: change.delta,
      });
    }
  }
  highlights.sort((a, b) => Math.abs(b.delta ?? 0) - Math.abs(a.delta ?? 0));
  return {
    methodology: ALERT_METHODOLOGY,
    from: compared.from,
    to: compared.to,
    sections: compared.sections,
    highlights: highlights.slice(0, 15),
    note: "Figures change only when both snapshots used the same metrics version for a domain.",
  };
}