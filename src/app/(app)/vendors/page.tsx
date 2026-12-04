import type { Metadata } from "next";
import Link from "next/link";
import { Alert, PageHeader, Panel } from "@/components/ui";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { getVendorOverviewCounts } from "@/server/domains/vendor/monitoring/service";

export const metadata: Metadata = { title: "Third-Party Risk Overview" };

export default async function VendorsOverviewPage() {
  const ctx = await getContext();
  if (!can(ctx, "vendor.view")) return <Alert tone="error">Your role does not include viewing vendors.</Alert>;
  const counts = await getVendorOverviewCounts(ctx);
  return (
    <>
      <PageHeader
        title="Third-Party Risk Overview"
        description="Summary of vendor inventory, unverified monitoring signals, proposed monitoring reviews and concentration flags. Commercial rating platforms are catalogued only until G40."
      />
      <div className="grid gap-4 md:grid-cols-2">
        <Panel>
          <h2 className="text-base font-semibold">Inventory</h2>
          <p className="mt-2 text-3xl font-semibold">{counts.vendors}</p>
          <p className="text-sm text-muted">Active vendors you may view</p>
          <Link className="link mt-3 inline-block text-sm" href="/vendors/inventory">
            Open vendor inventory
          </Link>
        </Panel>
        <Panel>
          <h2 className="text-base font-semibold">Monitoring</h2>
          <p className="mt-2 text-3xl font-semibold">{counts.unverifiedSignals}</p>
          <p className="text-sm text-muted">Unverified monitoring signals</p>
          <Link className="link mt-3 inline-block text-sm" href="/vendors/monitoring">
            Continuous monitoring
          </Link>
        </Panel>
        <Panel>
          <h2 className="text-base font-semibold">Review tasks</h2>
          <p className="mt-2 text-3xl font-semibold">{counts.proposedReviews}</p>
          <p className="text-sm text-muted">Proposed findings from monitoring (organization-wide)</p>
          <Link className="link mt-3 inline-block text-sm" href="/vendors/findings">
            Vendor findings
          </Link>
        </Panel>
        <Panel>
          <h2 className="text-base font-semibold">Concentration</h2>
          <p className="mt-2 text-3xl font-semibold">{counts.concentrationFlags}</p>
          <p className="text-sm text-muted">Fourth-party concentration flags</p>
          <Link className="link mt-3 inline-block text-sm" href="/vendors/fourth-party">
            Fourth-party risk
          </Link>
        </Panel>
      </div>
    </>
  );
}