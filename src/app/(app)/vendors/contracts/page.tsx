import type { Metadata } from "next";
import Link from "next/link";
import { Alert, EmptyState, PageHeader, Panel, StatusBadge } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { listVendorContracts } from "@/server/domains/vendor/contracts/service";

export const metadata: Metadata = { title: "Contract Reviews" };

export default async function VendorContractsPage() {
  const ctx = await getContext();
  if (!can(ctx, "vendor.view")) return <Alert tone="error">Your role does not include viewing vendors.</Alert>;
  const rows = await listVendorContracts(ctx);
  return (
    <>
      <PageHeader
        title="Contract Reviews"
        description="Security checklist for vendor contracts (CTR-). Expiry and renewal dates drive reminders for named vendor owners. The checklist is not legal approval."
      />
      <Panel>
        {rows.length === 0 ? (
          <EmptyState title="No contracts yet">Create a contract review from a vendor inventory record.</EmptyState>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr>
                {["Contract", "Vendor", "End / renewal", "Expiry (derived)", "Legal sign-off"].map((h) => (
                  <th key={h} scope="col" className="th text-left">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.contractNumber} className="tr">
                  <td className="td">
                    <Link className="link font-mono text-xs" href={`/vendors/contracts/${r.contractNumber}`}>
                      {r.contractNumber}
                    </Link>
                    {r.title && <div className="text-muted">{r.title}</div>}
                  </td>
                  <td className="td">
                    <Link className="link" href={`/vendors/inventory/${r.vendor.vendorNumber}`}>
                      {r.vendor.legalName}
                    </Link>
                    <div className="font-mono text-xs text-muted">{r.vendor.vendorNumber}</div>
                  </td>
                  <td className="td">
                    {r.contractEndDate ? fmtDate(r.contractEndDate) : "Not recorded"}
                    {r.renewalDate && <div className="text-muted">Renewal {fmtDate(r.renewalDate)}</div>}
                  </td>
                  <td className="td">
                    <StatusBadge value={r.expiry === "NOT_RECORDED" ? "Not recorded" : r.expiry.replace("_", " ")} />
                  </td>
                  <td className="td">{r.legalSignOffAt ? fmtDate(r.legalSignOffAt) : "Not signed off"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}