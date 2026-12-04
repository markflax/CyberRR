import type { Metadata } from "next";
import Link from "next/link";
import { QuantAnalysisListCreate } from "@/components/QuantAnalysisClient";
import { Alert, EmptyState, PageHeader, Panel, StatusBadge } from "@/components/ui";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { listQuantAnalyses } from "@/server/domains/quant/service";

export const metadata: Metadata = { title: "Quantitative analysis" };

export default async function QuantitativeAnalysisPage() {
  const ctx = await getContext();
  if (!can(ctx, "quant.view")) return <Alert tone="error">Your role does not include quantitative analysis.</Alert>;
  const { rows, can: caps } = await listQuantAnalyses(ctx);

  return (
    <>
      <PageHeader
        title="Quantitative analysis"
        description="Optional FAIR-aligned loss estimates using reproducible Monte Carlo simulation. Qualitative risk ratings are unchanged."
      />
      <QuantAnalysisListCreate canManage={caps.manage} />
      {rows.length === 0 ? (
        <EmptyState title="No analyses yet">Create a draft to model annualized loss and compare mitigation options.</EmptyState>
      ) : (
        <Panel title="Analyses">
          <table className="table">
            <thead>
              <tr>
                <th className="th">Analysis</th>
                <th className="th">Title</th>
                <th className="th">Risk</th>
                <th className="th">Status</th>
                <th className="th">Scenarios</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="td">
                    <Link href={`/assessments/quantitative/${r.analysisNumber}`} className="link font-mono">
                      {r.analysisNumber}
                    </Link>
                  </td>
                  <td className="td">{r.title}</td>
                  <td className="td">{r.risk ? `${r.risk.riskNumber}` : "—"}</td>
                  <td className="td">
                    <StatusBadge value={r.status} />
                  </td>
                  <td className="td">{r._count.scenarios}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
    </>
  );
}