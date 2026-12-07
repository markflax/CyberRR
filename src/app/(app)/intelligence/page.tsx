import type { Metadata } from "next";
import Link from "next/link";
import { Alert, PageHeader, Panel } from "@/components/ui";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { ALERT_SIGNAL_LABELS } from "@/server/domains/intelligence/alerts/constants";
import { intelligenceOverviewCounts, listAnalyticsAlerts } from "@/server/domains/intelligence/alerts/service";

export const metadata: Metadata = { title: "Intelligence Overview" };

export default async function IntelligenceOverviewPage() {
  const ctx = await getContext();
  if (!can(ctx, "intelligence.alert.view")) return <Alert tone="error">Your role does not include intelligence alerts.</Alert>;
  const alerts = await listAnalyticsAlerts(ctx, { status: "OPEN" });
  const overview = intelligenceOverviewCounts(alerts);
  return (
    <>
      <PageHeader
        title="Intelligence Overview"
        description={`Rule-based emerging risk alerts (${overview.methodology}, rule set ${overview.ruleSetVersion}). No AI or machine learning is used on this page.`}
      />
      <div className="grid gap-4">
        <Panel title="Headline counts">
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-muted">Open rule-based alerts</dt>
              <dd className="text-2xl font-semibold">
                <Link className="link" href="/intelligence/emerging">
                  {overview.openAlerts}
                </Link>
              </dd>
            </div>
            <div>
              <dt className="text-muted">Critical severity</dt>
              <dd className="text-2xl font-semibold">{alerts.filter((a) => a.severity === "CRITICAL").length}</dd>
            </div>
            <div>
              <dt className="text-muted">Threat intelligence</dt>
              <dd>
                <Link className="link" href="/intelligence/threats">
                  Open tab
                </Link>
              </dd>
            </div>
          </dl>
        </Panel>
        <Panel title="Alerts by signal">
          <ul className="grid gap-1 text-sm">
            {(Object.keys(ALERT_SIGNAL_LABELS) as (keyof typeof ALERT_SIGNAL_LABELS)[]).map((key) => (
              <li key={key} className="flex justify-between gap-4">
                <Link className="link" href={`/intelligence/emerging?signal=${key}`}>
                  {ALERT_SIGNAL_LABELS[key]}
                </Link>
                <span>{overview.bySignal[key]}</span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}