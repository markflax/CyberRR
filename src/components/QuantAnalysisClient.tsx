"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  addMitigationScenarioAction,
  approveQuantAnalysisAction,
  createQuantAnalysisAction,
  deleteMitigationScenarioAction,
  returnQuantAnalysisAction,
  runQuantSimulationAction,
  saveScenarioInputsAction,
  submitQuantAnalysisAction,
} from "@/app/(app)/actions";
import { Alert, Field, Panel, StatusBadge } from "@/components/ui";

type InputKind = "THREAT_EVENT_FREQUENCY" | "VULNERABILITY" | "PRIMARY_LOSS" | "SECONDARY_LOSS";

const INPUT_LABELS: Record<InputKind, string> = {
  THREAT_EVENT_FREQUENCY: "Threat event frequency (per year)",
  VULNERABILITY: "Vulnerability (0–1)",
  PRIMARY_LOSS: "Primary loss magnitude",
  SECONDARY_LOSS: "Secondary loss magnitude",
};

function fmtCurrency(amount: number, currency: string): string {
  return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumSignificantDigits: 3 }).format(amount);
}

type Scenario = {
  id: string;
  label: string;
  description: string | null;
  isBaseline: boolean;
  mitigationCost: number | null;
  inputs: {
    inputKind: InputKind;
    minimum: number;
    mostLikely: number;
    maximum: number;
    distribution: string;
    valueBasis: string;
    sourceNote: string | null;
  }[];
  results: {
    ale: number;
    sle: number;
    aro: number;
    meanAnnualLoss: number;
    medianAnnualLoss: number;
    p90AnnualLoss: number;
    p95AnnualLoss: number;
    ciLower: number;
    ciUpper: number;
    rosiPercent: number | null;
    simulationSeed: number;
    iterationCount: number;
    engineVersion: string;
    sensitivityTornado: { kind: string; label: string; swing: number }[];
  } | null;
};

export type QuantAnalysisWorkspaceProps = {
  analysis: {
    analysisNumber: string;
    title: string;
    description: string | null;
    status: string;
    rowVersion: number;
    iterationCount: number;
    simulationSeed: number | null;
    engineVersion: string;
    risk: { riskNumber: string; title: string } | null;
    scenarios: Scenario[];
  };
  baseCurrency: string;
  canManage: boolean;
  canApprove: boolean;
};

export function QuantAnalysisListCreate({ canManage }: { canManage: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  if (!canManage) return null;
  return (
    <Panel title="New quantitative analysis" className="mb-8">
      <form
        className="stack max-w-xl"
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          start(async () => {
            const result = await createQuantAnalysisAction(fd);
            if (result.ok && result.data?.analysisNumber) {
              router.push(`/assessments/quantitative/${encodeURIComponent(result.data.analysisNumber)}`);
            }
          });
        }}
      >
        <Field name="Title">
          <input className="input w-full" name="title" required maxLength={200} />
        </Field>
        <Field name="Linked risk (optional)">
          <input className="input w-full" name="riskNumber" placeholder="CYB-2026-0001" />
        </Field>
        <Field name="Description">
          <textarea className="input w-full" name="description" rows={2} />
        </Field>
        <button type="submit" className="btn" disabled={pending}>
          Create draft
        </button>
      </form>
    </Panel>
  );
}

export function QuantAnalysisWorkspace({ analysis, baseCurrency, canManage, canApprove }: QuantAnalysisWorkspaceProps) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [rowVersion, setRowVersion] = useState(analysis.rowVersion);
  const baseline = analysis.scenarios.find((s) => s.isBaseline);
  const mitigations = analysis.scenarios.filter((s) => !s.isBaseline);
  const editable = canManage && analysis.status !== "APPROVED" && analysis.status !== "SUBMITTED";
  const baselineResult = baseline?.results;
  const baselineAle = baselineResult?.ale ?? null;

  return (
    <div className="space-y-8">
      <Panel title="Overview">
        <dl className="grid sm:grid-cols-2 gap-3 text-sm">
          <div>
            <dt className="text-muted">Status</dt>
            <dd>
              <StatusBadge value={analysis.status} />
            </dd>
          </div>
          <div>
            <dt className="text-muted">Engine</dt>
            <dd>
              v{analysis.engineVersion} · {analysis.iterationCount.toLocaleString()} iterations
              {analysis.simulationSeed != null ? ` · seed ${analysis.simulationSeed}` : ""}
            </dd>
          </div>
          {analysis.risk ? (
            <div>
              <dt className="text-muted">Linked risk</dt>
              <dd>
                <Link href={`/risks/${analysis.risk.riskNumber}`} className="link">
                  {analysis.risk.riskNumber}
                </Link>
                : {analysis.risk.title}
              </dd>
            </div>
          ) : null}
        </dl>
        <Alert tone="info">
          <span className="block mt-4">
            Qualitative ratings on the risk register are not changed by this analysis. Amounts are shown in {baseCurrency} with limited
            significant figures.
          </span>
        </Alert>
      </Panel>

      {baseline ? (
        <ScenarioPanel
          scenario={baseline}
          baseCurrency={baseCurrency}
          editable={editable}
          analysisNumber={analysis.analysisNumber}
          rowVersion={rowVersion}
          onRowVersion={setRowVersion}
        />
      ) : null}

      {mitigations.map((s) => (
        <ScenarioPanel
          key={s.id}
          scenario={s}
          baseCurrency={baseCurrency}
          editable={editable}
          analysisNumber={analysis.analysisNumber}
          rowVersion={rowVersion}
          onRowVersion={setRowVersion}
          baselineAle={baselineAle}
          onDelete={
            editable
              ? () =>
                  start(async () => {
                    const r = await deleteMitigationScenarioAction(analysis.analysisNumber, { rowVersion, scenarioId: s.id });
                    if (r.ok) {
                      setRowVersion(r.data.rowVersion);
                      router.refresh();
                    }
                  })
              : undefined
          }
        />
      ))}

      {editable ? (
        <Panel title="Proposed mitigation">
          <form
            className="stack max-w-lg"
            onSubmit={(e) => {
              e.preventDefault();
              const fd = new FormData(e.currentTarget);
              start(async () => {
                const r = await addMitigationScenarioAction(analysis.analysisNumber, {
                  rowVersion,
                  label: String(fd.get("label") ?? ""),
                  mitigationCost: fd.get("mitigationCost") ? Number(fd.get("mitigationCost")) : undefined,
                });
                if (r.ok) {
                  setRowVersion(r.data.rowVersion);
                  router.refresh();
                }
              });
            }}
          >
            <Field name="Label">
              <input className="input w-full" name="label" required />
            </Field>
            <Field name={`Annual mitigation cost (${baseCurrency})`}>
              <input className="input w-full" name="mitigationCost" type="number" min={0} step={1000} />
            </Field>
            <button type="submit" className="btn" disabled={pending}>
              Add scenario
            </button>
          </form>
        </Panel>
      ) : null}

      {editable ? (
        <Panel title="Simulation">
          <button
            type="button"
            className="btn"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await runQuantSimulationAction(analysis.analysisNumber, { rowVersion });
                if (r.ok) {
                  setRowVersion(r.data.rowVersion);
                  router.refresh();
                }
              })
            }
          >
            Run Monte Carlo simulation
          </button>
        </Panel>
      ) : null}

      {canManage && (analysis.status === "DRAFT" || analysis.status === "RETURNED") ? (
        <Panel title="Submit for approval">
          <button
            type="button"
            className="btn"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await submitQuantAnalysisAction(analysis.analysisNumber, { rowVersion });
                if (r.ok) {
                  setRowVersion(r.data.rowVersion);
                  router.refresh();
                }
              })
            }
          >
            Submit
          </button>
        </Panel>
      ) : null}

      {canApprove && analysis.status === "SUBMITTED" ? (
        <Panel title="Approval decision">
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              className="btn"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await approveQuantAnalysisAction(analysis.analysisNumber, { rowVersion });
                  if (r.ok) {
                    setRowVersion(r.data.rowVersion);
                    router.refresh();
                  }
                })
              }
            >
              Approve
            </button>
          </div>
          <form
            className="stack max-w-lg mt-4"
            onSubmit={(e) => {
              e.preventDefault();
              const fd = new FormData(e.currentTarget);
              start(async () => {
                const r = await returnQuantAnalysisAction(analysis.analysisNumber, {
                  rowVersion,
                  reason: String(fd.get("reason") ?? ""),
                });
                if (r.ok) {
                  setRowVersion(r.data.rowVersion);
                  router.refresh();
                }
              });
            }}
          >
            <Field name="Return with comments">
              <textarea className="input w-full" name="reason" required rows={2} />
            </Field>
            <button type="submit" className="btn btn-secondary" disabled={pending}>
              Return to author
            </button>
          </form>
        </Panel>
      ) : null}

      {baselineResult && mitigations.some((m) => m.results) ? (
        <Panel title="Mitigation comparison">
          <table className="table">
            <thead>
              <tr>
                <th className="th">Scenario</th>
                <th className="th">ALE ({baseCurrency})</th>
                <th className="th">Cost</th>
                <th className="th">ROSI</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="td">{baseline?.label}</td>
                <td className="td">{fmtCurrency(baselineResult.ale, baseCurrency)}</td>
                <td className="td">—</td>
                <td className="td">—</td>
              </tr>
              {mitigations.map((m) =>
                m.results ? (
                  <tr key={m.id}>
                    <td className="td">{m.label}</td>
                    <td className="td">{fmtCurrency(m.results.ale, baseCurrency)}</td>
                    <td className="td">{m.mitigationCost != null ? fmtCurrency(m.mitigationCost, baseCurrency) : "—"}</td>
                    <td className="td">{m.results.rosiPercent != null ? `${m.results.rosiPercent.toFixed(1)}%` : "—"}</td>
                  </tr>
                ) : null,
              )}
            </tbody>
          </table>
        </Panel>
      ) : null}
    </div>
  );
}

function ScenarioPanel({
  scenario,
  baseCurrency,
  editable,
  analysisNumber,
  rowVersion,
  onRowVersion,
  baselineAle,
  onDelete,
}: {
  scenario: Scenario;
  baseCurrency: string;
  editable: boolean;
  analysisNumber: string;
  rowVersion: number;
  onRowVersion: (v: number) => void;
  baselineAle?: number | null;
  onDelete?: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const res = scenario.results;

  return (
    <Panel
      title={scenario.isBaseline ? "Current state" : scenario.label}
      actions={
        onDelete ? (
          <button type="button" className="btn btn-secondary text-sm" disabled={pending} onClick={onDelete}>
            Remove
          </button>
        ) : undefined
      }
    >
      {editable ? (
        <form
          className="overflow-x-auto mb-6"
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            const inputs = (["THREAT_EVENT_FREQUENCY", "VULNERABILITY", "PRIMARY_LOSS", "SECONDARY_LOSS"] as const).map((kind) => ({
              inputKind: kind,
              minimum: Number(fd.get(`${kind}_min`)),
              mostLikely: Number(fd.get(`${kind}_mode`)),
              maximum: Number(fd.get(`${kind}_max`)),
              distribution: String(fd.get(`${kind}_dist`) ?? "PERT"),
              valueBasis: String(fd.get(`${kind}_basis`) ?? "ESTIMATED"),
            }));
            start(async () => {
              const r = await saveScenarioInputsAction(analysisNumber, { rowVersion, scenarioId: scenario.id, inputs });
              if (r.ok) {
                onRowVersion(r.data.rowVersion);
                router.refresh();
              }
            });
          }}
        >
          <table className="table text-sm">
            <thead>
              <tr>
                <th className="th">Input</th>
                <th className="th">Min</th>
                <th className="th">Most likely</th>
                <th className="th">Max</th>
                <th className="th">Distribution</th>
                <th className="th">Basis</th>
              </tr>
            </thead>
            <tbody>
              {scenario.inputs.map((input) => (
                <tr key={input.inputKind}>
                  <td className="td">{INPUT_LABELS[input.inputKind]}</td>
                  <td className="td">
                    <input name={`${input.inputKind}_min`} type="number" step="any" defaultValue={input.minimum} className="input w-28" />
                  </td>
                  <td className="td">
                    <input name={`${input.inputKind}_mode`} type="number" step="any" defaultValue={input.mostLikely} className="input w-28" />
                  </td>
                  <td className="td">
                    <input name={`${input.inputKind}_max`} type="number" step="any" defaultValue={input.maximum} className="input w-28" />
                  </td>
                  <td className="td">
                    <select name={`${input.inputKind}_dist`} defaultValue={input.distribution} className="input">
                      <option value="PERT">PERT</option>
                      <option value="TRIANGULAR">Triangular</option>
                      <option value="LOGNORMAL">Lognormal</option>
                    </select>
                  </td>
                  <td className="td">
                    <select name={`${input.inputKind}_basis`} defaultValue={input.valueBasis} className="input">
                      <option value="ESTIMATED">Estimated</option>
                      <option value="MEASURED">Measured</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <button type="submit" className="btn mt-3" disabled={pending}>
            Save inputs
          </button>
        </form>
      ) : (
        <table className="table text-sm mb-6">
          <thead>
            <tr>
              <th className="th">Input</th>
              <th className="th">Min</th>
              <th className="th">Most likely</th>
              <th className="th">Max</th>
              <th className="th">Basis</th>
            </tr>
          </thead>
          <tbody>
            {scenario.inputs.map((input) => (
              <tr key={input.inputKind}>
                <td className="td">{INPUT_LABELS[input.inputKind]}</td>
                <td className="td">{input.minimum}</td>
                <td className="td">{input.mostLikely}</td>
                <td className="td">{input.maximum}</td>
                <td className="td">{input.valueBasis === "MEASURED" ? "Measured" : "Estimated"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {res ? (
        <section className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 text-sm">
          <Metric label="ALE" value={fmtCurrency(res.ale, baseCurrency)} />
          <Metric label="SLE" value={fmtCurrency(res.sle, baseCurrency)} />
          <Metric label="ARO" value={res.aro.toPrecision(3)} />
          <Metric label="Mean annual loss" value={fmtCurrency(res.meanAnnualLoss, baseCurrency)} />
          <Metric label="Median" value={fmtCurrency(res.medianAnnualLoss, baseCurrency)} />
          <Metric label="P90" value={fmtCurrency(res.p90AnnualLoss, baseCurrency)} />
          <Metric label="P95" value={fmtCurrency(res.p95AnnualLoss, baseCurrency)} />
          <Metric label="90% interval" value={`${fmtCurrency(res.ciLower, baseCurrency)} – ${fmtCurrency(res.ciUpper, baseCurrency)}`} />
          {res.rosiPercent != null && baselineAle != null ? <Metric label="ROSI vs current state" value={`${res.rosiPercent.toFixed(1)}%`} /> : null}
          <div className="sm:col-span-2 lg:col-span-3">
            <p className="text-muted mb-2">Sensitivity (tornado, deterministic swing)</p>
            <ul className="list-disc pl-5">
              {res.sensitivityTornado
                .slice()
                .sort((a, b) => b.swing - a.swing)
                .map((t) => (
                  <li key={t.kind}>
                    {t.label}: ±{fmtCurrency(t.swing, baseCurrency)} ALE swing
                  </li>
                ))}
            </ul>
          </div>
        </section>
      ) : (
        <p className="text-sm text-muted">No simulation results yet.</p>
      )}
    </Panel>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted">{label}</dt>
      <dd className="font-medium">{value}</dd>
    </div>
  );
}