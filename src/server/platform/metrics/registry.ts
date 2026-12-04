import { engagementMetricDomain } from "@/server/domains/engagement/metrics";
import { exceptionMetricDomain } from "@/server/domains/exception/metrics";
import { riskMetricDomain } from "@/server/domains/risk/metrics";
import type { RegisteredMetricDomain } from "./domain";

/**
 * Every domain that registers metrics (plan section 5.9; ADR-029). The reconciliation test walks
 * this list, so a domain registered here is checked against its register automatically.
 */
export const METRIC_DOMAINS = {
  risk: riskMetricDomain,
  exception: exceptionMetricDomain,
  engagement: engagementMetricDomain,
} as const satisfies Record<string, RegisteredMetricDomain>;

export type MetricDomainKey = keyof typeof METRIC_DOMAINS;
