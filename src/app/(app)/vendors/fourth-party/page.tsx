import type { Metadata } from "next";
import Link from "next/link";
import { Alert, EmptyState, PageHeader, Panel } from "@/components/ui";
import { CreateVendorDependencyForm } from "@/components/VendorG25Forms";
import { VendorDependencyGraph } from "@/components/VendorDependencyGraph";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { getConcentrationFlags, listDependencyRows } from "@/server/domains/vendor/monitoring/service";

export const metadata: Metadata = { title: "Fourth-Party Risk" };

export default async function VendorFourthPartyPage() {
  const ctx = await getContext();
  if (!can(ctx, "vendor.view")) return <Alert tone="error">Your role does not include viewing vendors.</Alert>;
  const [rows, flags] = await Promise.all([listDependencyRows(ctx), getConcentrationFlags(ctx)]);
  const canManage = can(ctx, "vendor.manage");
  const demoVendor = rows[0]?.vendorNumber;
  return (
    <>
      <PageHeader
        title="Fourth-Party Risk"
        description="Subprocessors, hosting providers and shared infrastructure. Concentration analysis flags shared critical providers, geographic concentration and single points of failure."
      />
      {canManage && demoVendor ? (
        <Panel title={`Add dependency (example vendor ${demoVendor})`}>
          <CreateVendorDependencyForm vendorNumber={demoVendor} />
        </Panel>
      ) : null}
      {canManage && !demoVendor ? (
        <Panel title="Add dependency">
          <p className="text-sm text-muted">Create a vendor in inventory first, then add dependencies from the vendor record or return here once dependencies exist.</p>
        </Panel>
      ) : null}
      <Panel className="mt-4" title="Concentration flags">
        {flags.length === 0 ? (
          <EmptyState title="No concentration flags">Add dependencies between vendors and fourth parties to analyze shared exposure.</EmptyState>
        ) : (
          <ul className="stack gap-2 text-sm">
            {flags.map((f) => (
              <li key={`${f.kind}-${f.providerKey}`} className="rounded-md border border-border p-3">
                <div className="font-medium">{f.kind.replaceAll("_", " ").toLowerCase()}</div>
                <p>{f.message}</p>
                <p className="text-muted mt-1">Vendors: {f.vendorNumbers.join(", ")}</p>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel className="mt-4" title="Dependency graph">
        {rows.length === 0 ? <p className="text-sm text-muted">No dependencies recorded.</p> : <VendorDependencyGraph rows={rows} />}
      </Panel>
      <Panel className="mt-4" title="Dependencies">
        {rows.length === 0 ? (
          <EmptyState title="No dependencies">Record subprocessors and hosting providers per vendor.</EmptyState>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr>
                {["Vendor", "Provider", "Kind", "Geography", "Alternative"].map((h) => (
                  <th key={h} scope="col" className="th text-left">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className="tr">
                  <td className="td">
                    <Link className="link font-mono text-xs" href={`/vendors/inventory/${r.vendorNumber}`}>
                      {r.vendorNumber}
                    </Link>
                  </td>
                  <td className="td">{r.providerLabel}</td>
                  <td className="td">{r.kind.toLowerCase().replaceAll("_", " ")}</td>
                  <td className="td">{r.geography ?? "—"}</td>
                  <td className="td">{r.hasViableAlternative ? "Yes" : "No"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}