import type { Metadata } from "next";
import Link from "next/link";
import { AcknowledgeAlertForm } from "@/components/IntelligenceForms";
import { Alert, EmptyState, PageHeader, Panel, StatusBadge } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { flatParams, type SearchParams } from "@/lib/register";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { listAnalyticsAlerts } from "@/server/domains/intelligence/alerts/service";

export const metadata: Metadata = { title: "Emerging Risks" };

export default async function EmergingRisksPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await getContext();
  if (!can(ctx, "intelligence.alert.view")) return <Alert tone="error">Your role does not include intelligence alerts.</Alert>;
  const flat = flatParams(await searchParams);
  const signal = flat.signal;
  const alerts = await listAnalyticsAlerts(ctx, { status: "OPEN", signalKey: signal });
  const canAck = can(ctx, "intelligence.alert.acknowledge");
  return (
    <>
      <PageHeader
        title="Emerging Risks"
        description="Rule-based alerts over existing risk, control, exception, vendor, remediation and obligation data. Each row cites source records and the active rule set version."
      />
      <Panel>
        {alerts.length === 0 ? (
          <EmptyState title="No open alerts">Run alert sync from an administrator or wait for the scheduled analytics job when enabled.</EmptyState>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr>
                {["Alert", "Signal", "Severity", "Status", "Detected", "Sources", "Actions"].map((h) => (
                  <th key={h} scope="col" className="th text-left">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {alerts.map((a) => (
                <tr key={a.alertNumber} className="tr align-top">
                  <td className="td">
                    <div className="font-mono text-xs">{a.alertNumber}</div>
                    <div className="font-semibold">{a.title}</div>
                    <p className="mt-1 text-muted">{a.summary}</p>
                    <p className="mt-1 text-xs text-muted">
                      {a.methodology} · rules {a.ruleSetVersion}
                    </p>
                  </td>
                  <td className="td">{a.signalLabel}</td>
                  <td className="td">
                    <StatusBadge value={a.severity.toLowerCase()} />
                  </td>
                  <td className="td">
                    <StatusBadge value={a.status.toLowerCase()} />
                  </td>
                  <td className="td">{fmtDateTime(a.detectedAt)}</td>
                  <td className="td">
                    <ul className="list-disc pl-4">
                      {a.sources.map((s) => (
                        <li key={`${s.kind}-${s.label}`}>
                          {s.href ? (
                            <Link className="link" href={s.href}>
                              {s.kind}: {s.label}
                            </Link>
                          ) : (
                            <>
                              {s.kind}: {s.label}
                            </>
                          )}
                        </li>
                      ))}
                    </ul>
                  </td>
                  <td className="td">
                    {canAck && a.status === "ACTIVE" ? (
                      <AcknowledgeAlertForm alertNumber={a.alertNumber} rowVersion={a.rowVersion} />
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}