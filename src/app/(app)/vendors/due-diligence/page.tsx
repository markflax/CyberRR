import type { Metadata } from "next";
import Link from "next/link";
import { Alert, EmptyState, PageHeader, Panel, StatusBadge } from "@/components/ui";
import { VENDOR_LIFECYCLE_OPTIONS } from "@/lib/vendors";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { listVendorDueDiligenceSummary } from "@/server/domains/vendor/due-diligence/service";

export const metadata: Metadata = { title: "Due Diligence" };

export default async function VendorDueDiligencePage() {
  const ctx = await getContext();
  if (!can(ctx, "vendor.view")) return <Alert tone="error">Your role does not include viewing vendors.</Alert>;
  const rows = await listVendorDueDiligenceSummary(ctx);
  const statusName = (s: string) => VENDOR_LIFECYCLE_OPTIONS.find((o) => o.id === s)?.name ?? s;
  return (
    <>
      <PageHeader
        title="Due Diligence"
        description="SOC reports, certificates and other vendor due-diligence documents, with issue dates, expiry derived when read, scope and limitations. Expiry reminders use the evidence schedule (G6)."
      />
      <Panel>
        {rows.length === 0 ? (
          <EmptyState title="No due-diligence documents yet">Add documents from a vendor inventory record under Due Diligence.</EmptyState>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr>
                {["Vendor", "Status", "Documents", "Expiring soon", "Expired"].map((h) => (
                  <th key={h} scope="col" className="th text-left">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.vendorNumber} className="tr">
                  <td className="td">
                    <Link className="link font-mono text-xs" href={`/vendors/inventory/${r.vendorNumber}?tab=due-diligence`}>
                      {r.vendorNumber}
                    </Link>
                    <div>{r.legalName}</div>
                  </td>
                  <td className="td">
                    <StatusBadge value={statusName(r.lifecycleStatus)} />
                  </td>
                  <td className="td">{r.documentCount}</td>
                  <td className="td">{r.expiring}</td>
                  <td className="td">{r.expired}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}