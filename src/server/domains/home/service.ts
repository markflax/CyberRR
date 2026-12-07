import { isModuleEnabled } from "@/lib/modules";
import { can, type RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { exceptionMetricDomain } from "@/server/domains/exception/metrics";
import { riskMetricDomain } from "@/server/domains/risk/metrics";
import type { EvaluatedMetric } from "@/server/platform/metrics/domain";
import { globalFilterSchema } from "@/server/platform/metrics/global-filters";
import { parse } from "@/server/validation";

const RISK_HOME_KEYS = ["activeRisks", "criticalResidual", "highResidual", "outsideAppetite", "unassessed", "pendingApproval", "reviewOverdue"] as const;
const EXCEPTION_HOME_KEYS = ["activeExceptions", "criticalResidual", "highResidual", "expiredUnresolved", "expiringSoon", "reviewOverdue"] as const;

function pick(metrics: EvaluatedMetric[], keys: readonly string[]): EvaluatedMetric[] {
  return keys.flatMap((key) => {
    const m = metrics.find((row) => row.key === key);
    return m ? [m] : [];
  });
}

export interface HomeSummary {
  generatedAt: Date;
  risks: EvaluatedMetric[] | null;
  exceptions: EvaluatedMetric[] | null;
}

/** A concise risk and exception position for the reduced-scope home page. */
export async function getHomeSummary(ctx: RequestContext, now: Date = new Date()): Promise<HomeSummary> {
  const global = parse(globalFilterSchema, {});
  const db = getDb();
  const [risks, exceptions] = await Promise.all([
    isModuleEnabled("risk") && can(ctx, "risk.view") ? riskMetricDomain.evaluate(ctx, global, now, { db }) : Promise.resolve(null),
    isModuleEnabled("exception") && can(ctx, "exception.view") ? exceptionMetricDomain.evaluate(ctx, global, now, { db }) : Promise.resolve(null),
  ]);
  return {
    generatedAt: now,
    risks: risks ? pick(risks, RISK_HOME_KEYS) : null,
    exceptions: exceptions ? pick(exceptions, EXCEPTION_HOME_KEYS) : null,
  };
}