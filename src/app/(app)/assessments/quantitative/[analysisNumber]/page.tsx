import type { Metadata } from "next";
import Link from "next/link";
import { QuantAnalysisWorkspace, type QuantAnalysisWorkspaceProps } from "@/components/QuantAnalysisClient";
import { Alert, PageHeader } from "@/components/ui";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { getQuantAnalysis } from "@/server/domains/quant/service";

export async function generateMetadata({ params }: { params: Promise<{ analysisNumber: string }> }): Promise<Metadata> {
  const { analysisNumber } = await params;
  return { title: `Quantitative analysis ${analysisNumber}` };
}

export default async function QuantitativeAnalysisDetailPage({ params }: { params: Promise<{ analysisNumber: string }> }) {
  const ctx = await getContext();
  if (!can(ctx, "quant.view")) return <Alert tone="error">Your role does not include quantitative analysis.</Alert>;
  const { analysisNumber } = await params;
  const { analysis, baseCurrency } = await getQuantAnalysis(ctx, analysisNumber);
  const shaped = {
    analysisNumber: analysis.analysisNumber,
    title: analysis.title,
    description: analysis.description,
    status: analysis.status,
    rowVersion: analysis.rowVersion,
    iterationCount: analysis.iterationCount,
    simulationSeed: analysis.simulationSeed,
    engineVersion: analysis.engineVersion,
    risk: analysis.risk,
    scenarios: analysis.scenarios.map((s) => ({
      id: s.id,
      label: s.label,
      description: s.description,
      isBaseline: s.isBaseline,
      mitigationCost: s.mitigationCost != null ? Number(s.mitigationCost) : null,
      inputs: s.inputs.map((i) => ({
        inputKind: i.inputKind,
        minimum: Number(i.minimum),
        mostLikely: Number(i.mostLikely),
        maximum: Number(i.maximum),
        distribution: i.distribution,
        valueBasis: i.valueBasis,
        sourceNote: i.sourceNote,
      })),
      results: (() => {
        const r = s.results[0];
        if (!r) return null;
        return {
          ale: Number(r.ale),
          sle: Number(r.sle),
          aro: Number(r.aro),
          meanAnnualLoss: Number(r.meanAnnualLoss),
          medianAnnualLoss: Number(r.medianAnnualLoss),
          p90AnnualLoss: Number(r.p90AnnualLoss),
          p95AnnualLoss: Number(r.p95AnnualLoss),
          ciLower: Number(r.ciLower),
          ciUpper: Number(r.ciUpper),
          rosiPercent: r.rosiPercent != null ? Number(r.rosiPercent) : null,
          simulationSeed: r.simulationSeed,
          iterationCount: r.iterationCount,
          engineVersion: r.engineVersion,
          sensitivityTornado: r.sensitivityTornado as { kind: string; label: string; swing: number }[],
        };
      })(),
    })),
  } satisfies QuantAnalysisWorkspaceProps["analysis"];

  return (
    <>
      <PageHeader
        title={analysis.title}
        description={
          <>
            <span className="font-mono">{analysis.analysisNumber}</span>
            {" · "}
            <Link href="/assessments/quantitative" className="link">
              All analyses
            </Link>
          </>
        }
      />
      <QuantAnalysisWorkspace
        analysis={shaped}
        baseCurrency={baseCurrency}
        canManage={can(ctx, "quant.manage")}
        canApprove={can(ctx, "quant.approve")}
      />
    </>
  );
}