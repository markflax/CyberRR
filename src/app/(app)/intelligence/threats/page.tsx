import type { Metadata } from "next";
import Link from "next/link";
import { Alert, EmptyState, PageHeader, Panel, StatusBadge } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { getThreatIntelligence } from "@/server/domains/intelligence/threats";

export const metadata: Metadata = { title: "Threat Intelligence" };

export default async function ThreatIntelligencePage() {
  const ctx = await getContext();
  if (!can(ctx, "intelligence.alert.view")) return <Alert tone="error">Your role does not include intelligence alerts.</Alert>;
  const data = await getThreatIntelligence(ctx);
  return (
    <>
      <PageHeader
        title="Threat Intelligence"
        description="Monitoring signals and CISA KEV indicators already stored in CyberRR. No outbound threat feed fetch runs on this page."
      />
      <Panel title="Summary" className="mb-4">
        <dl className="grid gap-2 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-muted">KEV indicators stored</dt>
            <dd className="text-lg font-semibold">{data.kevIndicatorsListed}</dd>
          </div>
          <div>
            <dt className="text-muted">KEV exposure signals</dt>
            <dd className="text-lg font-semibold">{data.kevExposureSignals}</dd>
          </div>
          <div>
            <dt className="text-muted">Unverified monitoring signals</dt>
            <dd className="text-lg font-semibold">{data.unverifiedSignals}</dd>
          </div>
        </dl>
      </Panel>
      <Panel title="Recent KEV indicators" className="mb-4">
        {data.recentIndicators.length === 0 ? (
          <EmptyState title="No KEV indicators">Enable CISA KEV sync under Admin › Integrations to load indicators.</EmptyState>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr>
                {["CVE", "Vendor project", "Product", "Date added"].map((h) => (
                  <th key={h} scope="col" className="th text-left">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.recentIndicators.map((i) => (
                <tr key={i.cveId} className="tr">
                  <td className="td font-mono text-xs">{i.cveId}</td>
                  <td className="td">{i.vendorProject}</td>
                  <td className="td">{i.product ?? "—"}</td>
                  <td className="td">{i.dateAdded ? fmtDate(i.dateAdded) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
      <Panel title="Monitoring signals">
        {data.signals.length === 0 ? (
          <EmptyState title="No signals">Record a signal on the vendor monitoring tab or sync KEV exposure.</EmptyState>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr>
                {["Signal", "Vendor", "Type", "Severity", "Status", "Observed"].map((h) => (
                  <th key={h} scope="col" className="th text-left">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.signals.map((s) => (
                <tr key={s.signalNumber} className="tr">
                  <td className="td font-mono text-xs">{s.signalNumber}</td>
                  <td className="td">
                    {s.vendor ? (
                      <Link className="link" href={`/vendors/inventory/${s.vendor.vendorNumber}`}>
                        {s.vendor.vendorNumber}
                      </Link>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="td">{s.signalType.replaceAll("_", " ").toLowerCase()}</td>
                  <td className="td">
                    <StatusBadge value={s.severity.toLowerCase()} />
                  </td>
                  <td className="td">
                    <StatusBadge value={s.verificationStatus.toLowerCase()} />
                  </td>
                  <td className="td">{fmtDate(s.observedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}