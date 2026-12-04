import type { Metadata } from "next";
import Link from "next/link";
import { Alert, EmptyState, PageHeader, Panel, StatusBadge } from "@/components/ui";
import { CreateMonitoringSignalForm, VerifyMonitoringSignalButton } from "@/components/VendorG25Forms";
import { fmtDate } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { listMonitoringSignals } from "@/server/domains/vendor/monitoring/service";

export const metadata: Metadata = { title: "Continuous Monitoring" };

export default async function VendorMonitoringPage() {
  const ctx = await getContext();
  if (!can(ctx, "vendor.view")) return <Alert tone="error">Your role does not include viewing vendors.</Alert>;
  const signals = await listMonitoringSignals(ctx);
  const canManage = can(ctx, "vendor.manage");
  const rowVersions = new Map(
    (
      await getDb().monitoringSignal.findMany({
        where: { organizationId: ctx.organizationId, signalNumber: { in: signals.map((s) => s.signalNumber) } },
        select: { signalNumber: true, rowVersion: true, verificationStatus: true },
      })
    ).map((s) => [s.signalNumber, s]),
  );
  return (
    <>
      <PageHeader
        title="Continuous Monitoring"
        description="Monitoring signals from manual entry, file import and enabled connectors. Each signal stays unverified until a person confirms it. Verified signals may open a proposed monitoring review finding."
      />
      {canManage ? (
        <Panel title="Record a signal">
          <CreateMonitoringSignalForm />
        </Panel>
      ) : null}
      <Panel className="mt-4">
        {signals.length === 0 ? (
          <EmptyState title="No monitoring signals yet">Record a signal or enable CISA KEV and add product mappings on a vendor.</EmptyState>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr>
                {["Signal", "Vendor", "Type", "Severity", "Status", "Observed", "Actions"].map((h) => (
                  <th key={h} scope="col" className="th text-left">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {signals.map((s) => {
                const meta = rowVersions.get(s.signalNumber);
                return (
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
                      <StatusBadge value={s.severity} />
                    </td>
                    <td className="td">
                      <StatusBadge value={s.verificationStatus.toLowerCase()} />
                    </td>
                    <td className="td">{fmtDate(s.observedAt)}</td>
                    <td className="td">
                      {canManage && meta?.verificationStatus === "UNVERIFIED" ? (
                        <VerifyMonitoringSignalButton signalNumber={s.signalNumber} rowVersion={meta.rowVersion} />
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}