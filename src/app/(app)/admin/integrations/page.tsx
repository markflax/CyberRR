import type { Metadata } from "next";
import { Badge, EmptyState, PageHeader, Panel } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { listIntegrationStatus } from "@/server/domains/integration/service";
import { statusLabel } from "@/server/domains/integration/registry";

export const metadata: Metadata = { title: "Integrations" };

export default async function IntegrationsPage() {
  const ctx = await getContext();
  const rows = await listIntegrationStatus(ctx);
  return (
    <>
      <PageHeader
        title="Integrations"
        description="Status of every integration named in the platform specification. Connectors are off by default and read-only until explicitly enabled in the environment. This page is informational: unbuilt connectors have no action buttons."
      />
      <Panel title="Integration catalog">
        <div data-testid="integration-catalog">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th scope="col" className="th">
                  Integration
                </th>
                <th scope="col" className="th">
                  Category
                </th>
                <th scope="col" className="th">
                  Catalog status
                </th>
                <th scope="col" className="th">
                  Environment
                </th>
                <th scope="col" className="th">
                  Health
                </th>
                <th scope="col" className="th">
                  Last sync
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.entry.key} data-integration-key={row.entry.key} data-catalog-status={row.entry.status}>
                  <td className="td">
                    <div className="font-medium">{row.entry.name}</div>
                    <p className="mt-1 text-sm text-muted">{row.entry.description}</p>
                  </td>
                  <td className="td">{row.entry.category}</td>
                  <td className="td">
                    {statusLabel(row.entry.status)}
                    {row.entry.verifiedOn && <span className="ml-2 text-sm text-muted">({row.entry.verifiedOn})</span>}
                    {!row.implemented && row.entry.status.startsWith("BUILT") && (
                      <Badge className="ml-2">Implementation missing</Badge>
                    )}
                  </td>
                  <td className="td">
                    {row.entry.enableFlagEnv ? (
                      row.envEnabled ? (
                        "Enabled"
                      ) : (
                        <span className="text-muted">Off ({row.entry.enableFlagEnv})</span>
                      )
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </td>
                  <td className="td">
                    {row.connection ? (
                      <>
                        {row.connection.healthStatus}
                        {row.connection.healthMessage && <p className="text-sm text-critical">{row.connection.healthMessage}</p>}
                      </>
                    ) : (
                      <span className="text-muted">No connection yet</span>
                    )}
                  </td>
                  <td className="td whitespace-nowrap">
                    {row.connection?.lastSyncAt ? fmtDateTime(row.connection.lastSyncAt) : <span className="text-muted">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && <EmptyState title="No integrations listed">The catalog is empty.</EmptyState>}
        </div>
      </Panel>
    </>
  );
}