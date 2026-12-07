"use client";

import clsx from "clsx";
import Link from "next/link";
import { useState, useTransition } from "react";
import { saveDraftAction, submitAssessmentAction, type DraftView } from "@/app/(app)/actions";
import { Alert, AppetiteBadge, RatingBadge } from "@/components/ui";
import { fmtDate, label, type RatingKey } from "@/lib/format";

interface Level {
  value: number;
  label: string;
  definition: string;
}
interface Band {
  rating: RatingKey;
  minScore: number;
  maxScore: number;
}
interface ControlRow {
  controlId: string;
  designEffectiveness: string;
  operatingEffectiveness: string;
  evidenceReference: string;
  evidenceId: string;
  testOverrideRationale: string;
}

interface LatestTest {
  testNumber: string;
  design: string;
  operating: string;
  overall: string;
  reviewedAt: string;
  ruleVersion: string;
}

export interface WizardValues {
  scenario: string;
  affectedContext: string;
  threats: string;
  vulnerabilities: string;
  predisposingConditions: string;
  inherentLikelihood: number | null;
  inherentLikelihoodRationale: string;
  impactRatings: Record<string, number>;
  inherentImpactRationale: string;
  controls: ControlRow[];
  residualLikelihood: number | null;
  residualImpact: number | null;
  residualRationale: string;
  overrideRationale: string;
  treatmentStrategy: string;
  treatmentRationale: string;
  treatmentAction: string;
  treatmentOwnerId: string;
  treatmentTargetDate: string;
  targetLikelihood: number | null;
  targetImpact: number | null;
  targetRationale: string;
  confidence: string;
  assumptions: string;
  evidenceSummary: string;
  rationale: string;
  nextAssessmentDate: string;
  factorRatings: Record<string, number>;
}

interface Props {
  assessmentId: string;
  version: number;
  risk: { riskNumber: string; title: string; riskStatement: string; category: string; owner: string | null };
  methodology: string;
  likelihoodLevels: Level[];
  impactLevels: Level[];
  bands: Band[];
  controlsLibrary: { id: string; controlCode: string; name: string; nature: string }[];
  /** Library documents linked to each control that the assessor may rely on. */
  evidenceChoices: Record<string, { id: string; evidenceNumber: string; title: string }[]>;
  /** Evidence numbers of items already selected, which may no longer be offered (for example superseded). */
  selectedEvidence: Record<string, string>;
  /** The newest reviewed control test of each control, by control id (G12). */
  latestTests: Record<string, LatestTest>;
  /** Whether this draft is checked against reviewed control tests at submission. False for drafts started before G12. */
  controlTestCheck: boolean;
  /** When false, newest test numbers are plain text (product scope hides the control testing module). */
  linkControlTests?: boolean;
  people: { id: string; name: string; title: string | null }[];
  previous: { version: number; approvedAt: string | null; inherentScore: number | null; inherentRating: RatingKey | null; residualScore: number | null; residualRating: RatingKey | null; targetScore: number | null; targetRating: RatingKey | null } | null;
  factorKinds: { kind: string; label: string; hint: string }[];
  initialValues: WizardValues;
  initialServer: DraftView;
}

const STEPS = [
  "Define the risk scenario",
  "Affected objectives, services and assets",
  "Threats, vulnerabilities and conditions",
  "Inherent likelihood",
  "Inherent business impact",
  "Identify existing controls",
  "Evaluate control effectiveness",
  "Residual likelihood and impact",
  "Compare against appetite and tolerance",
  "Select treatment strategy",
  "Estimate target risk",
  "Assumptions and evidence",
  "Review and submit",
];

const DIMENSIONS = [
  "FINANCIAL", "OPERATIONAL", "CONFIDENTIALITY", "INTEGRITY", "AVAILABILITY", "LEGAL",
  "REGULATORY", "CUSTOMER", "REPUTATIONAL", "STRATEGIC", "HEALTH_AND_SAFETY", "FINANCIAL_REPORTING", "PRIVACY",
];
const EFFECTIVENESS = ["NOT_TESTED", "EFFECTIVE", "PARTIALLY_EFFECTIVE", "INEFFECTIVE", "INSUFFICIENT_EVIDENCE", "NOT_APPLICABLE"];
const STRATEGIES: { key: string; help: string }[] = [
  { key: "MITIGATE", help: "Reduce likelihood or impact through additional or improved controls." },
  { key: "ACCEPT", help: "Retain the exposure. It remains active risk and still counts against appetite; formal acceptance is required." },
  { key: "AVOID", help: "Stop or change the activity that creates the exposure." },
  { key: "TRANSFER", help: "Shift financial consequences, for example through insurance. Residual exposure is not eliminated." },
  { key: "SHARE", help: "Distribute the exposure with a partner or supplier under agreed terms." },
];

export function AssessmentWizard(props: Props) {
  const [v, setV] = useState(props.initialValues);
  const [server, setServer] = useState(props.initialServer);
  const [step, setStep] = useState(Math.min(13, Math.max(1, props.initialServer.wizardStep)));
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const set = <K extends keyof WizardValues>(key: K, value: WizardValues[K]) => {
    setV((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
  };

  const rate = (l: number | null, i: number | null) => {
    if (l == null || i == null) return null;
    const score = l * i;
    return { score, rating: props.bands.find((b) => score >= b.minScore && score <= b.maxScore)?.rating ?? null };
  };
  const ratedImpacts = Object.values(v.impactRatings);
  const inherentImpact = ratedImpacts.length > 0 ? Math.max(...ratedImpacts) : null;
  const inherent = rate(v.inherentLikelihood, inherentImpact);
  const residual = rate(v.residualLikelihood, v.residualImpact);
  const target = v.treatmentStrategy === "ACCEPT" ? residual : rate(v.targetLikelihood, v.targetImpact);

  function patch(wizardStep: number) {
    return {
      rowVersion: server.rowVersion,
      wizardStep,
      scenario: v.scenario,
      affectedContext: v.affectedContext,
      threats: v.threats,
      vulnerabilities: v.vulnerabilities,
      predisposingConditions: v.predisposingConditions,
      inherentLikelihood: v.inherentLikelihood,
      inherentLikelihoodRationale: v.inherentLikelihoodRationale,
      inherentImpactRatings: Object.entries(v.impactRatings).map(([dimension, level]) => ({ dimension, level })),
      inherentImpactRationale: v.inherentImpactRationale,
      controls: v.controls.map((c) => ({ ...c, evidenceId: c.evidenceId || null, testOverrideRationale: c.testOverrideRationale || null })),
      residualLikelihood: v.residualLikelihood,
      residualImpact: v.residualImpact,
      residualRationale: v.residualRationale,
      overrideRationale: v.overrideRationale,
      treatmentStrategy: v.treatmentStrategy,
      treatmentRationale: v.treatmentRationale,
      treatmentAction: v.treatmentAction,
      treatmentOwnerId: v.treatmentOwnerId,
      treatmentTargetDate: v.treatmentTargetDate,
      targetLikelihood: v.targetLikelihood,
      targetImpact: v.targetImpact,
      targetRationale: v.targetRationale,
      confidence: v.confidence,
      assumptions: v.assumptions,
      evidenceSummary: v.evidenceSummary,
      rationale: v.rationale,
      nextAssessmentDate: v.nextAssessmentDate,
      factorRatings: props.factorKinds
        .map((f) => ({ kind: f.kind, level: v.factorRatings[f.kind] }))
        .filter((f): f is { kind: string; level: number } => f.level != null && f.level >= 1),
    };
  }

  async function save(nextStep: number): Promise<boolean> {
    setError(null);
    const result = await saveDraftAction(props.assessmentId, patch(nextStep));
    if (!result.ok) {
      setError(result.message + (result.issues.length ? ` ${result.issues.map((i) => i.message).join(" ")}` : ""));
      return false;
    }
    setServer(result.data);
    setDirty(false);
    setSavedAt(new Date().toLocaleTimeString());
    return true;
  }

  const go = (next: number) =>
    startTransition(async () => {
      if (dirty || next > server.wizardStep) {
        if (!(await save(next))) return;
      }
      setStep(next);
      window.scrollTo({ top: 0 });
    });

  const submit = () =>
    startTransition(async () => {
      if (dirty && !(await save(13))) return;
      const result = await submitAssessmentAction(props.assessmentId, props.risk.riskNumber);
      if (result && !result.ok) setError(result.message);
    });

  const issuesFor = (n: number) => server.issues.filter((i) => i.path === `step${n}`);
  const selected = new Set(v.controls.map((c) => c.controlId));

  const textArea = (key: keyof WizardValues, labelText: string, hint?: string, rows = 3) => (
    <div>
      <label className="label" htmlFor={key}>{labelText}</label>
      <textarea id={key} rows={rows} className="input" value={v[key] as string} onChange={(e) => set(key, e.target.value as never)} />
      {hint && <p className="hint">{hint}</p>}
    </div>
  );

  return (
    <div className="grid gap-3 lg:grid-cols-[16rem_1fr]">
      <nav aria-label="Assessment steps" className="panel self-start">
        <div className="panel-title">
          Step {step} of 13
          <div className="mt-1 h-1 rounded bg-surface-2" role="progressbar" aria-valuemin={1} aria-valuemax={13} aria-valuenow={step} aria-label="Assessment progress">
            <div className="h-1 rounded bg-accent" style={{ width: `${(step / 13) * 100}%` }} />
          </div>
        </div>
        <ol>
          {STEPS.map((name, idx) => {
            const n = idx + 1;
            const open = issuesFor(n).length;
            return (
              <li key={name}>
                <button
                  type="button"
                  onClick={() => go(n)}
                  disabled={pending}
                  aria-current={step === n ? "step" : undefined}
                  className={clsx("flex w-full items-start gap-2 border-l-2 px-3 py-1.5 text-left", step === n ? "border-accent bg-surface-2 font-semibold" : "border-transparent hover:bg-surface-2")}
                >
                  <span className="w-4 shrink-0 text-right tabular-nums text-muted">{n}</span>
                  <span className="flex-1">{name}</span>
                  {open > 0 && n <= server.wizardStep && (
                    <span className="rounded bg-moderate-bg px-1 text-[10px] font-semibold text-moderate" title={`${open} item(s) to complete`}>
                      {open}<span className="sr-only"> items to complete</span>
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="space-y-3">
        <div className="panel flex flex-wrap items-center gap-x-6 gap-y-1 px-3 py-2" aria-live="polite">
          <span>Inherent <RatingBadge rating={inherent?.rating} score={inherent?.score} /></span>
          <span>Residual <RatingBadge rating={residual?.rating} score={residual?.score} /></span>
          <span>Target <RatingBadge rating={target?.rating} score={target?.score} /></span>
          <span data-testid="treatment-priority">Treatment priority <strong>{label(server.treatmentPriority.level)}</strong> ({server.treatmentPriority.score})</span>
          <span className="ml-auto text-xs text-muted">
            {props.methodology} · {dirty ? "Unsaved changes" : savedAt ? `Draft saved ${savedAt}` : "Draft saved"}
          </span>
        </div>

        {error && <Alert tone="error">{error}</Alert>}

        <section className="panel" aria-labelledby="step-title">
          <h2 id="step-title" className="panel-title">{step}. {STEPS[step - 1]}</h2>
          <div className="space-y-3 p-3">
            {step === 1 && (
              <>
                <Guidance>Describe one specific, plausible scenario: who or what causes it, what happens, and what business outcome follows. Assess that scenario, not the category in general.</Guidance>
                <div className="rounded border border-line bg-surface-2 px-3 py-2"><span className="text-xs font-semibold uppercase text-muted">Risk statement</span><p>{props.risk.riskStatement}</p></div>
                {textArea("scenario", "Risk scenario being assessed", "Required. At least 20 characters.", 5)}
              </>
            )}

            {step === 2 && (
              <>
                <Guidance>Name the business objectives, services, applications and information the scenario would affect. Structured links to the service and asset inventory arrive with the Business Context module; until then this is recorded as text.</Guidance>
                {textArea("affectedContext", "Affected business objectives, services and assets", "Example: Event delivery in North America; Navigator scheduling; customer contract data.", 5)}
              </>
            )}

            {step === 3 && (
              <>
                <Guidance>Separate who or what could cause the event from the weaknesses and circumstances that make it possible.</Guidance>
                {textArea("threats", "Threat sources and threat events", "Example: financially motivated ransomware operators using stolen credentials.")}
                {textArea("vulnerabilities", "Vulnerabilities", "Example: remote access gateway without MFA; flat network between venues.")}
                {textArea("predisposingConditions", "Predisposing conditions", "Example: peak event season; reliance on a single scheduling platform.")}
              </>
            )}

            {step === 4 && (
              <>
                <Guidance>Inherent likelihood is how likely the scenario is in the planning period if existing controls were absent or failed.</Guidance>
                <LevelPicker name="inherentLikelihood" legend="Inherent likelihood" levels={props.likelihoodLevels} value={v.inherentLikelihood} onChange={(n) => set("inherentLikelihood", n)} />
                {textArea("inherentLikelihoodRationale", "Rationale for inherent likelihood", "Required. Refer to incident history, threat intelligence or exposure data.")}
              </>
            )}

            {step === 5 && (
              <>
                <Guidance>Rate each impact dimension that applies. Overall impact is the highest rated dimension. Leave a dimension as Not applicable rather than guessing.</Guidance>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse">
                    <thead>
                      <tr><th scope="col" className="th">Impact dimension</th><th scope="col" className="th">Rating</th></tr>
                    </thead>
                    <tbody>
                      {DIMENSIONS.map((d) => (
                        <tr key={d}>
                          <th scope="row" className="td text-left font-normal"><label htmlFor={`dim-${d}`}>{label(d)}</label></th>
                          <td className="td">
                            <select
                              id={`dim-${d}`}
                              className="input max-w-md"
                              value={v.impactRatings[d] ?? ""}
                              onChange={(e) => {
                                const next = { ...v.impactRatings };
                                if (e.target.value === "") delete next[d];
                                else next[d] = Number(e.target.value);
                                set("impactRatings", next);
                              }}
                            >
                              <option value="">Not applicable</option>
                              {props.impactLevels.map((l) => (
                                <option key={l.value} value={l.value}>{l.value} {l.label}: {l.definition}</option>
                              ))}
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p aria-live="polite">Overall inherent impact: <strong>{inherentImpact ?? "not rated"}</strong>{inherentImpact != null && ` (${props.impactLevels.find((l) => l.value === inherentImpact)?.label})`}</p>
                {textArea("inherentImpactRationale", "Rationale for inherent impact", "Required. Explain the business consequence behind the highest rating.")}
              </>
            )}

            {step === 6 && (
              <>
                <Guidance>Select the controls that exist today and are relied on to reduce this risk. Do not select planned controls; those belong in the treatment plan. A deployed product is not automatically an effective control.</Guidance>
                {props.controlsLibrary.length === 0 ? (
                  <Alert tone="warning">The controls library is empty. A risk manager or control owner can add controls under Controls Library.</Alert>
                ) : (
                  <ul className="divide-y divide-line rounded border border-line">
                    {props.controlsLibrary.map((c) => (
                      <li key={c.id}>
                        <label className="flex cursor-pointer items-start gap-2 px-3 py-1.5 hover:bg-surface-2">
                          <input
                            type="checkbox"
                            className="mt-0.5"
                            checked={selected.has(c.id)}
                            onChange={(e) =>
                              set(
                                "controls",
                                e.target.checked
                                  ? [...v.controls, { controlId: c.id, designEffectiveness: "NOT_TESTED", operatingEffectiveness: "NOT_TESTED", evidenceReference: "", evidenceId: "", testOverrideRationale: "" }]
                                  : v.controls.filter((x) => x.controlId !== c.id),
                              )
                            }
                          />
                          <span><span className="font-mono text-xs text-muted">{c.controlCode}</span> {c.name} <span className="text-muted">· {label(c.nature)}</span></span>
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="hint">{v.controls.length} selected.</p>
              </>
            )}

            {step === 7 && (
              <>
                <Guidance>Judge design (would it work if operated as intended?) and operation (is it actually working?) separately. Any assertion of Effective or Partially effective must identify the evidence relied on. Use Not tested or Insufficient evidence when you do not know. The newest independently reviewed test of each control is shown beside your assertion; asserting Effective where that test concluded Ineffective needs a written reason.</Guidance>
                {v.controls.length === 0 ? (
                  <Alert tone="info">No controls were selected in step 6. Without an effective control, residual risk cannot be rated below inherent risk unless an override rationale is given.</Alert>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse">
                      <thead>
                        <tr>{["Control", "Newest reviewed test", "Design effectiveness", "Operating effectiveness", "Supporting evidence"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
                      </thead>
                      <tbody>
                        {v.controls.map((row, idx) => {
                          const c = props.controlsLibrary.find((x) => x.id === row.controlId);
                          const update = (changes: Partial<ControlRow>) => set("controls", v.controls.map((x, j) => (j === idx ? { ...x, ...changes } : x)));
                          const t = props.latestTests[row.controlId];
                          const testIneffective = !!t && (t.design === "INEFFECTIVE" || t.operating === "INEFFECTIVE");
                          return (
                            <tr key={row.controlId}>
                              <th scope="row" className="td text-left font-normal"><span className="font-mono text-xs text-muted">{c?.controlCode}</span> {c?.name}</th>
                              <td className="td text-sm" data-testid={`latest-test-${c?.controlCode ?? row.controlId}`}>
                                {t ? (
                                  <>
                                    {props.linkControlTests !== false ? (
                                      <Link className="link font-mono text-xs" href={`/controls/tests/${t.testNumber}`}>{t.testNumber}</Link>
                                    ) : (
                                      <span className="font-mono text-xs">{t.testNumber}</span>
                                    )}
                                    <p>Design: {label(t.design)}</p>
                                    <p>Operation: {label(t.operating)}</p>
                                    <p className="text-xs text-muted">Reviewed {fmtDate(t.reviewedAt)}</p>
                                  </>
                                ) : (
                                  <span className="text-muted">Not tested</span>
                                )}
                                {props.controlTestCheck && testIneffective && (
                                  <div className="mt-1">
                                    <label className="label" htmlFor={`override-${row.controlId}`}>If you assert Effective, why it stands</label>
                                    <textarea id={`override-${row.controlId}`} rows={2} className="input" value={row.testOverrideRationale} onChange={(e) => update({ testOverrideRationale: e.target.value })} />
                                  </div>
                                )}
                              </td>
                              <td className="td">
                                <select aria-label={`Design effectiveness of ${c?.name}`} className="input" value={row.designEffectiveness} onChange={(e) => update({ designEffectiveness: e.target.value })}>
                                  {EFFECTIVENESS.map((s) => <option key={s} value={s}>{label(s)}</option>)}
                                </select>
                              </td>
                              <td className="td">
                                <select aria-label={`Operating effectiveness of ${c?.name}`} className="input" value={row.operatingEffectiveness} onChange={(e) => update({ operatingEffectiveness: e.target.value })}>
                                  {EFFECTIVENESS.map((s) => <option key={s} value={s}>{label(s)}</option>)}
                                </select>
                              </td>
                              <td className="td space-y-1">
                                <select aria-label={`Library evidence for ${c?.name}`} className="input" value={row.evidenceId} onChange={(e) => update({ evidenceId: e.target.value })}>
                                  <option value="">No library item</option>
                                  {row.evidenceId && !(props.evidenceChoices[row.controlId] ?? []).some((x) => x.id === row.evidenceId) && (
                                    <option value={row.evidenceId}>{props.selectedEvidence[row.evidenceId] || "Selected item"}</option>
                                  )}
                                  {(props.evidenceChoices[row.controlId] ?? []).map((x) => (
                                    <option key={x.id} value={x.id}>{x.evidenceNumber} · {x.title}</option>
                                  ))}
                                </select>
                                <input aria-label={`Supporting evidence for ${c?.name}`} className="input" value={row.evidenceReference} placeholder="Or a reference to a report, test or record" onChange={(e) => update({ evidenceReference: e.target.value })} />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}

            {step === 8 && (
              <>
                <Guidance>Residual risk is your evidence-supported judgement of likelihood and impact today, with existing controls operating as you assessed them in step 7. It is not calculated from the inherent score.</Guidance>
                <LevelPicker name="residualLikelihood" legend="Residual likelihood" levels={props.likelihoodLevels} value={v.residualLikelihood} onChange={(n) => set("residualLikelihood", n)} />
                <LevelPicker name="residualImpact" legend="Residual impact" levels={props.impactLevels} value={v.residualImpact} onChange={(n) => set("residualImpact", n)} />
                {textArea("residualRationale", "Rationale for the residual assessment", "Required. Explain which controls change likelihood or impact, and how.")}
                {textArea("overrideRationale", "Override rationale", "Required only if residual is below inherent while no control is assessed as at least partially effective in both design and operation.", 2)}
              </>
            )}

            {step === 9 && (
              <>
                <Guidance>The residual score is compared with the approved appetite statement that applies to this risk category. Selecting Accept later does not change this result.</Guidance>
                <div className="rounded border border-line p-3">
                  <div className="flex items-center gap-2"><AppetiteBadge status={server.appetite.status} /><span>Residual <RatingBadge rating={server.residualRating as RatingKey | null} score={server.residualScore} /></span></div>
                  <p className="mt-2">{server.appetite.explanation}</p>
                </div>
                {server.appetite.status === "OUTSIDE_TOLERANCE" && <Alert tone="error">Outside tolerance. Approval of this assessment requires the CISO.</Alert>}
                {server.appetite.status === "OUTSIDE_APPETITE" && <Alert tone="warning">Outside appetite. A treatment plan is expected; accepting this exposure requires formal acceptance.</Alert>}
              </>
            )}

            {step === 10 && (
              <>
                <fieldset>
                  <legend className="label">Treatment strategy</legend>
                  <div className="space-y-1">
                    {STRATEGIES.map((s) => (
                      <label key={s.key} className={clsx("flex cursor-pointer items-start gap-2 rounded border px-3 py-1.5", v.treatmentStrategy === s.key ? "border-accent bg-surface-2" : "border-line")}>
                        <input type="radio" name="treatmentStrategy" className="mt-0.5" checked={v.treatmentStrategy === s.key} onChange={() => set("treatmentStrategy", s.key)} />
                        <span><strong>{label(s.key)}</strong> <span className="text-muted">{s.help}</span></span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                {textArea("treatmentRationale", "Rationale and alternatives considered", "Required.")}
                {v.treatmentStrategy && v.treatmentStrategy !== "ACCEPT" && (
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="md:col-span-2">{textArea("treatmentAction", "Planned treatment action", "Required. What will be done.")}</div>
                    <div>
                      <label className="label" htmlFor="treatmentOwnerId">Treatment owner</label>
                      <select id="treatmentOwnerId" className="input" value={v.treatmentOwnerId} onChange={(e) => set("treatmentOwnerId", e.target.value)}>
                        <option value="">Select an owner</option>
                        {props.people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.title ? ` — ${p.title}` : ""}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="label" htmlFor="treatmentTargetDate">Target completion date</label>
                      <input id="treatmentTargetDate" type="date" className="input" value={v.treatmentTargetDate} onChange={(e) => set("treatmentTargetDate", e.target.value)} />
                      <p className="hint">Recorded as the original due date and preserved if later extended.</p>
                    </div>
                  </div>
                )}
              </>
            )}

            {step === 11 &&
              (v.treatmentStrategy === "ACCEPT" ? (
                <Alert tone="info">With an Accept strategy no treatment is planned, so target risk equals current residual risk.</Alert>
              ) : (
                <>
                  <Guidance>Target risk is the exposure you expect once the planned treatment is complete. It is an estimate and is reported separately from actual residual risk.</Guidance>
                  <LevelPicker name="targetLikelihood" legend="Target likelihood" levels={props.likelihoodLevels} value={v.targetLikelihood} onChange={(n) => set("targetLikelihood", n)} />
                  <LevelPicker name="targetImpact" legend="Target impact" levels={props.impactLevels} value={v.targetImpact} onChange={(n) => set("targetImpact", n)} />
                  {textArea("targetRationale", "Basis for the target estimate", "Required. How the planned action changes likelihood or impact.")}
                </>
              ))}

            {step === 12 && (
              <>
                <div className="grid gap-3 md:grid-cols-2">
                  <div>
                    <label className="label" htmlFor="confidence">Assessment confidence</label>
                    <select id="confidence" className="input" value={v.confidence} onChange={(e) => set("confidence", e.target.value)}>
                      <option value="">Select confidence</option>
                      <option value="LOW">Low: limited or indirect evidence</option>
                      <option value="MEDIUM">Medium: some direct evidence, some judgement</option>
                      <option value="HIGH">High: current, direct evidence</option>
                    </select>
                  </div>
                  <div>
                    <label className="label" htmlFor="nextAssessmentDate">Next assessment date</label>
                    <input id="nextAssessmentDate" type="date" className="input" value={v.nextAssessmentDate} onChange={(e) => set("nextAssessmentDate", e.target.value)} />
                  </div>
                </div>
                <Guidance>Optional qualitative factors (section 4.3) inform treatment priority only. They do not change inherent or residual scores.</Guidance>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse">
                    <thead>
                      <tr><th scope="col" className="th">Factor</th><th scope="col" className="th">Rating (1–5)</th></tr>
                    </thead>
                    <tbody>
                      {props.factorKinds.map((f) => (
                        <tr key={f.kind}>
                          <th scope="row" className="td text-left font-normal">
                            <span id={`factor-${f.kind}-label`}>{f.label}</span>
                            <p className="text-xs font-normal text-muted">{f.hint}</p>
                          </th>
                          <td className="td">
                            <select
                              aria-labelledby={`factor-${f.kind}-label`}
                              className="input max-w-md"
                              value={v.factorRatings[f.kind] ?? ""}
                              onChange={(e) => {
                                const next = { ...v.factorRatings };
                                if (e.target.value === "") delete next[f.kind];
                                else next[f.kind] = Number(e.target.value);
                                set("factorRatings", next);
                              }}
                            >
                              <option value="">Not rated</option>
                              {[1, 2, 3, 4, 5].map((n) => (
                                <option key={n} value={n}>{n}</option>
                              ))}
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {textArea("assumptions", "Supporting assumptions", "State what you assumed to be true. Assumptions are not observed facts.")}
                {textArea("evidenceSummary", "Evidence relied on", "Reports, test results or records reviewed for this assessment.")}
                {textArea("rationale", "Overall assessment rationale", "Required. At least 20 characters. This is what the approver reviews.", 4)}
                <p className="text-sm text-muted" data-testid="priority-explanation">{server.treatmentPriority.explanation}</p>
              </>
            )}

            {step === 13 && (
              <>
                {server.issues.length > 0 ? (
                  <Alert tone="warning">
                    <p className="font-semibold">{server.issues.length} item{server.issues.length === 1 ? "" : "s"} to complete before this can be submitted:</p>
                    <ul className="mt-1 list-disc space-y-0.5 pl-5">
                      {server.issues.map((i, idx) => {
                        const n = Number(i.path.replace("step", ""));
                        return (
                          <li key={idx}>
                            <button type="button" className="underline" onClick={() => go(n)}>Step {n}</button>: {i.message}
                          </li>
                        );
                      })}
                    </ul>
                  </Alert>
                ) : (
                  <Alert tone="success">The assessment is complete and ready to submit for approval.</Alert>
                )}

                <table className="w-full border-collapse">
                  <thead>
                    <tr>
                      <th scope="col" className="th">Stage</th>
                      {props.previous && <th scope="col" className="th">Previous approved (v{props.previous.version}, {fmtDate(props.previous.approvedAt)})</th>}
                      <th scope="col" className="th">This assessment (v{props.version})</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(["inherent", "residual", "target"] as const).map((stage) => (
                      <tr key={stage}>
                        <th scope="row" className="td text-left font-medium">{label(stage)}</th>
                        {props.previous && <td className="td"><RatingBadge rating={props.previous[`${stage}Rating`]} score={props.previous[`${stage}Score`]} /></td>}
                        <td className="td"><RatingBadge rating={server[`${stage}Rating`] as RatingKey | null} score={server[`${stage}Score`]} /></td>
                      </tr>
                    ))}
                    <tr>
                      <th scope="row" className="td text-left font-medium">Appetite</th>
                      {props.previous && <td className="td" />}
                      <td className="td"><AppetiteBadge status={server.appetite.status} /></td>
                    </tr>
                    <tr>
                      <th scope="row" className="td text-left font-medium">Treatment strategy</th>
                      {props.previous && <td className="td" />}
                      <td className="td">{v.treatmentStrategy ? label(v.treatmentStrategy) : "Not selected"}</td>
                    </tr>
                  </tbody>
                </table>
                <p className="text-muted">
                  Submitting locks this assessment and routes it to an approver. You cannot approve your own assessment. The risk&apos;s official rating changes only on approval.
                </p>
              </>
            )}
          </div>
        </section>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn" disabled={pending || step === 1} onClick={() => go(step - 1)}>Back</button>
          {step < 13 && <button type="button" className="btn btn-primary" disabled={pending} onClick={() => go(step + 1)}>{pending ? "Saving…" : "Save and continue"}</button>}
          {step === 13 && (
            <button type="button" className="btn btn-primary" disabled={pending || server.issues.length > 0 || dirty} onClick={submit}>
              {pending ? "Submitting…" : "Submit for approval"}
            </button>
          )}
          <button type="button" className="btn" disabled={pending || !dirty} onClick={() => startTransition(async () => void (await save(step)))}>Save draft</button>
          <Link href={`/risks/${props.risk.riskNumber}`} className="btn ml-auto">Close</Link>
        </div>
      </div>
    </div>
  );
}

function Guidance({ children }: { children: React.ReactNode }) {
  return <p className="rounded border border-line bg-surface-2 px-3 py-2 text-muted">{children}</p>;
}

function LevelPicker({ name, legend, levels, value, onChange }: { name: string; legend: string; levels: Level[]; value: number | null; onChange: (n: number) => void }) {
  return (
    <fieldset>
      <legend className="label">{legend}</legend>
      <div className="grid gap-1 md:grid-cols-5">
        {levels.map((l) => (
          <label key={l.value} className={clsx("flex cursor-pointer flex-col rounded border px-2 py-1.5", value === l.value ? "border-accent bg-surface-2" : "border-line hover:bg-surface-2")}>
            <span className="flex items-center gap-1.5 font-semibold">
              <input type="radio" name={name} value={l.value} checked={value === l.value} onChange={() => onChange(l.value)} />
              {l.value} {l.label}
            </span>
            <span className="mt-0.5 text-xs text-muted">{l.definition}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
