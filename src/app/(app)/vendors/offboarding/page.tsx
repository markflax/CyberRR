import type { Metadata } from "next";
import Link from "next/link";
import { Alert, EmptyState, PageHeader, Panel } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { listVendorOffboardingSummary } from "@/server/domains/vendor/offboarding/service";

export const metadata: Metadata = { title: "Vendor Offboarding" };

export default async function VendorOffboardingPage() {
  const ctx = await getContext();
  if (!can(ctx, "vendor.view")) return <Alert tone="error">Your role does not include viewing vendors.</Alert>;
  const rows = await listVendorOffboardingSummary(ctx);
  return (
    <>
      <PageHeader
        title="Offboarding"
        description="Access revocation through remaining obligations. Each step is completed by a named owner and validated independently."
      />
      <Panel>
        {rows.length === 0 ? (
          <EmptyState title="No offboarding in progress">Start offboarding from an active vendor record.</EmptyState>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr>
                {["Vendor", "Started", "Validated steps", "Completed"].map((h) => (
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
                    <Link className="link" href={`/vendors/offboarding/${r.vendorNumber}`}>
                      {r.legalName}
                    </Link>
                    <div className="font-mono text-xs text-muted">{r.vendorNumber}</div>
                  </td>
                  <td className="td">{fmtDateTime(r.startedAt)}</td>
                  <td className="td">
                    {r.validated} / {r.total}
                  </td>
                  <td className="td">{r.completedAt ? fmtDateTime(r.completedAt) : "In progress"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}