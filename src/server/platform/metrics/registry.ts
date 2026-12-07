import { deficiencyMetricDomain, controlTestMetricDomain } from "@/server/domains/controltest/metrics";
import { engagementMetricDomain } from "@/server/domains/engagement/metrics";
import { exceptionMetricDomain } from "@/server/domains/exception/metrics";
import { findingMetricDomain } from "@/server/domains/finding/metrics";
import { frameworkComplianceMetricDomain } from "@/server/domains/framework/compliance-metrics";
import { obligationMetricDomain } from "@/server/domains/framework/metrics";
import { quantMetricDomain } from "@/server/domains/quant/metrics";
import { remediationMetricDomain } from "@/server/domains/remediation/metrics";
import { riskMetricDomain } from "@/server/domains/risk/metrics";
import { vendorMetricDomain } from "@/server/domains/vendor/metrics";
import { auditEngagementMetricDomain } from "@/server/domains/audit-engagement/metrics";
import { intelligenceMetricDomain } from "@/server/domains/intelligence/metrics";
import { isMetricDomainEnabled } from "@/lib/modules";
import type { RegisteredMetricDomain } from "./domain";

/**
 * Every domain that registers metrics (plan section 5.9; ADR-029). The reconciliation test walks
 * this list, so a domain registered here is checked against its register automatically.
 */
export const METRIC_DOMAINS = {
  risk: riskMetricDomain,
  exception: exceptionMetricDomain,
  engagement: engagementMetricDomain,
  remediation: remediationMetricDomain,
  finding: findingMetricDomain,
  vendor: vendorMetricDomain,
  controltest: controlTestMetricDomain,
  deficiency: deficiencyMetricDomain,
  obligation: obligationMetricDomain,
  frameworkCompliance: frameworkComplianceMetricDomain,
  auditEngagement: auditEngagementMetricDomain,
  quant: quantMetricDomain,
  intelligence: intelligenceMetricDomain,
} as const satisfies Record<string, RegisteredMetricDomain>;

export type MetricDomainKey = keyof typeof METRIC_DOMAINS;

/** Metric domains exposed for the current ENABLED_MODULES configuration. */
export function enabledMetricDomainKeys(): MetricDomainKey[] {
  return (Object.keys(METRIC_DOMAINS) as MetricDomainKey[]).filter((key) => isMetricDomainEnabled(key));
}
