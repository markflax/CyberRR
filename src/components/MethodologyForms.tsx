"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent, type MouseEvent } from "react";
import {
  decideMethodologyChangeAction,
  previewAppetiteChangeAction,
  proposeAppetiteChangeAction,
  proposeScoringChangeAction,
} from "@/app/(app)/actions";
import { AppetiteBadge, Alert } from "@/components/ui";

/**
 * Forms for proposing and deciding methodology changes. Each form sends the proposal to the server,
 * which checks it again. Nothing here changes the methodology in force.
 */

interface LevelRow {
  value: number;
  label: string;
  definition: string;
}

interface Thresholds {
  lowMax: number;
  moderateMax: number;
  highMax: number;
}

type Problem = { message: string; issues: string[] } | null;

function problemOf(result: { message: string; issues: { message: string }[] }): Problem {
  return { message: result.message, issues: result.issues.map((i) => i.message) };
}

// ───────────────────────────── Scoring ─────────────────────────────

export function ScoringProposalForm({
  likelihood,
  impact,
  thresholds,
  maxScore,
}: {
  likelihood: LevelRow[];
  impact: LevelRow[];
  thresholds: Thresholds;
  maxScore: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<Problem>(null);
  const [done, setDone] = useState<string | null>(null);
  const [bands, setBands] = useState({ lowMax: String(thresholds.lowMax), moderateMax: String(thresholds.moderateMax), highMax: String(thresholds.highMax) });

  const lowMax = Number(bands.lowMax);
  const moderateMax = Number(bands.moderateMax);
  const highMax = Number(bands.highMax);

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (name: string) => String(f.get(name) ?? "");
    const levelsOf = (prefix: string, rows: LevelRow[]) =>
      rows.map((r) => ({ value: r.value, label: text(`${prefix}-${r.value}-label`), definition: text(`${prefix}-${r.value}-definition`) }));
    const input = {
      likelihoodLevels: levelsOf("likelihood", likelihood),
      impactLevels: levelsOf("impact", impact),
      thresholds: { lowMax, moderateMax, highMax },
      changeSummary: text("changeSummary"),
      rationale: text("rationale"),
    };
    startTransition(async () => {
      setProblem(null);
      const result = await proposeScoringChangeAction(input);
      if (!result.ok) {
        setProblem(problemOf(result));
        return;
      }
      setDone(`Proposed as version ${result.data.version}. A different person with approval rights must approve it before it takes effect.`);
      router.refresh();
    });
  };

  if (done) return <Alert tone="success">{done}</Alert>;

  return (
    <form onSubmit={onSubmit} className="space-y-4" aria-label="Propose a scoring methodology change">
      {problem && <ProblemAlert problem={problem} />}
      <p className="text-muted">
        Edit labels and definitions, or move the three rating thresholds. Level values and the maximum score ({maxScore}) stay fixed. The change takes effect only after approval.
      </p>

      <LevelTable title="Likelihood levels" prefix="likelihood" rows={likelihood} />
      <LevelTable title="Impact levels" prefix="impact" rows={impact} />

      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">Rating thresholds (highest score in each band)</legend>
        <div className="grid gap-3 md:grid-cols-3">
          <ThresholdInput id="scoring-low-max" name="lowMax" label="LOW ends at" value={bands.lowMax} onChange={(v) => setBands((b) => ({ ...b, lowMax: v }))} />
          <ThresholdInput id="scoring-moderate-max" name="moderateMax" label="MODERATE ends at" value={bands.moderateMax} onChange={(v) => setBands((b) => ({ ...b, moderateMax: v }))} />
          <ThresholdInput id="scoring-high-max" name="highMax" label="HIGH ends at" value={bands.highMax} onChange={(v) => setBands((b) => ({ ...b, highMax: v }))} />
        </div>
        <p className="text-sm text-muted" aria-live="polite">
          LOW {1}–{lowMax} · MODERATE {lowMax + 1}–{moderateMax} · HIGH {moderateMax + 1}–{highMax} · CRITICAL {highMax + 1}–{maxScore}
        </p>
      </fieldset>

      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <label htmlFor="scoring-change-summary" className="mb-1 block text-sm font-medium">Change summary</label>
          <input id="scoring-change-summary" name="changeSummary" className="input" required minLength={10} maxLength={500} />
        </div>
        <div>
          <label htmlFor="scoring-rationale" className="mb-1 block text-sm font-medium">Why this change (recorded in the audit trail)</label>
          <textarea id="scoring-rationale" name="rationale" rows={2} className="input" required minLength={20} maxLength={1000} />
        </div>
      </div>

      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? "Proposing…" : "Propose scoring change"}
      </button>
    </form>
  );
}

function LevelTable({ title, prefix, rows }: { title: string; prefix: string; rows: LevelRow[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <caption className="mb-1 text-left font-semibold">{title}</caption>
        <thead>
          <tr>
            <th scope="col" className="th w-16">Value</th>
            <th scope="col" className="th w-56">Label</th>
            <th scope="col" className="th">Definition</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.value} className="align-top">
              <td className="td tabular-nums">{r.value}</td>
              <td className="td">
                <label htmlFor={`${prefix}-${r.value}-label`} className="sr-only">{`${title} ${r.value} label`}</label>
                <input id={`${prefix}-${r.value}-label`} name={`${prefix}-${r.value}-label`} className="input" defaultValue={r.label} required minLength={2} maxLength={60} />
              </td>
              <td className="td">
                <label htmlFor={`${prefix}-${r.value}-definition`} className="sr-only">{`${title} ${r.value} definition`}</label>
                <textarea id={`${prefix}-${r.value}-definition`} name={`${prefix}-${r.value}-definition`} rows={2} className="input" defaultValue={r.definition} required minLength={10} maxLength={300} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ThresholdInput({ id, name, label, value, onChange }: { id: string; name: string; label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium">{label}</label>
      <input id={id} name={name} type="number" inputMode="numeric" min={1} max={24} step={1} className="input" value={value} onChange={(e) => onChange(e.target.value)} required />
    </div>
  );
}

// ───────────────────────────── Appetite ─────────────────────────────

interface AppetitePreview {
  simulated: true;
  scope: string;
  appetiteMaxScore: number;
  toleranceMaxScore: number;
  consideredCount: number;
  wouldChangeCount: number;
  changes: { riskNumber: string; title: string; residualScore: number; from: string; to: string }[];
}

export function AppetiteProposalForm({ categories }: { categories: { id: string; name: string }[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<Problem>(null);
  const [done, setDone] = useState<string | null>(null);
  const [preview, setPreview] = useState<AppetitePreview | null>(null);

  const readDraft = (form: HTMLFormElement) => {
    const f = new FormData(form);
    const text = (name: string) => String(f.get(name) ?? "");
    return {
      scope: text("scope"),
      name: text("name"),
      statement: text("statement"),
      appetiteMaxScore: Number(text("appetiteMaxScore")),
      toleranceMaxScore: Number(text("toleranceMaxScore")),
      changeSummary: text("changeSummary"),
      rationale: text("rationale"),
    };
  };

  const onPreview = (e: MouseEvent<HTMLButtonElement>) => {
    const form = e.currentTarget.form;
    if (!form) return;
    const { scope, name, statement, appetiteMaxScore, toleranceMaxScore } = readDraft(form);
    startTransition(async () => {
      setProblem(null);
      const result = await previewAppetiteChangeAction({ scope, name, statement, appetiteMaxScore, toleranceMaxScore });
      if (!result.ok) {
        setPreview(null);
        setProblem(problemOf(result));
        return;
      }
      setPreview(result.data as AppetitePreview);
    });
  };

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const input = readDraft(e.currentTarget);
    startTransition(async () => {
      setProblem(null);
      const result = await proposeAppetiteChangeAction(input);
      if (!result.ok) {
        setProblem(problemOf(result));
        return;
      }
      setDone(`Proposed as version ${result.data.version}. A different person with approval rights must approve it before it takes effect.`);
      router.refresh();
    });
  };

  if (done) return <Alert tone="success">{done}</Alert>;

  return (
    <form
      onSubmit={onSubmit}
      onChange={() => setPreview(null)}
      className="space-y-4"
      aria-label="Propose a risk appetite change"
    >
      {problem && <ProblemAlert problem={problem} />}
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <label htmlFor="appetite-scope" className="mb-1 block text-sm font-medium">Applies to</label>
          <select id="appetite-scope" name="scope" className="input" defaultValue="ENTERPRISE">
            <option value="ENTERPRISE">All categories (enterprise)</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <p className="mt-1 text-sm text-muted">A category statement takes precedence over the enterprise statement for its risks.</p>
        </div>
        <div>
          <label htmlFor="appetite-name" className="mb-1 block text-sm font-medium">Statement name</label>
          <input id="appetite-name" name="name" className="input" required minLength={3} maxLength={200} />
        </div>
      </div>
      <div>
        <label htmlFor="appetite-statement" className="mb-1 block text-sm font-medium">Statement</label>
        <textarea id="appetite-statement" name="statement" rows={3} className="input" required minLength={20} maxLength={2000} />
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <label htmlFor="appetite-max" className="mb-1 block text-sm font-medium">Within appetite up to residual score</label>
          <input id="appetite-max" name="appetiteMaxScore" type="number" min={1} max={25} step={1} className="input" required />
        </div>
        <div>
          <label htmlFor="appetite-tolerance" className="mb-1 block text-sm font-medium">Within tolerance up to residual score</label>
          <input id="appetite-tolerance" name="toleranceMaxScore" type="number" min={1} max={25} step={1} className="input" required />
        </div>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <label htmlFor="appetite-change-summary" className="mb-1 block text-sm font-medium">Change summary</label>
          <input id="appetite-change-summary" name="changeSummary" className="input" required minLength={10} maxLength={500} />
        </div>
        <div>
          <label htmlFor="appetite-rationale" className="mb-1 block text-sm font-medium">Why this change (recorded in the audit trail)</label>
          <textarea id="appetite-rationale" name="rationale" rows={2} className="input" required minLength={20} maxLength={1000} />
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn" onClick={onPreview} disabled={pending}>
          Preview impact (simulated)
        </button>
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? "Working…" : "Propose appetite change"}
        </button>
      </div>

      {preview && <AppetitePreviewPanel preview={preview} />}
    </form>
  );
}

function AppetitePreviewPanel({ preview }: { preview: AppetitePreview }) {
  return (
    <section aria-labelledby="appetite-preview-heading" className="rounded border border-moderate/40 bg-moderate-bg p-3 text-fg">
      <h3 id="appetite-preview-heading" className="text-sm font-semibold">
        Simulated impact for {preview.scope}: nothing has changed
      </h3>
      <p className="mt-1 text-sm">
        {preview.wouldChangeCount === 0 ? (
          <>None of the {preview.consideredCount} scored open risks you can see would move to a different appetite status.</>
        ) : (
          <>
            <strong>{preview.wouldChangeCount}</strong> of the {preview.consideredCount} scored open risks you can see would move to a different appetite status
            if this statement were in force now.
          </>
        )}{" "}
        Risks you cannot see are not counted. Approved positions keep the status they were recorded with until they are reassessed.
      </p>
      {preview.changes.length > 0 && (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-muted">
              <tr>
                <th scope="col" className="px-2 py-1 font-medium">Risk</th>
                <th scope="col" className="px-2 py-1 font-medium">Residual</th>
                <th scope="col" className="px-2 py-1 font-medium">In force now</th>
                <th scope="col" className="px-2 py-1 font-medium">Would become</th>
              </tr>
            </thead>
            <tbody>
              {preview.changes.map((c) => (
                <tr key={c.riskNumber} className="border-t border-line">
                  <td className="px-2 py-1"><span className="font-mono">{c.riskNumber}</span> {c.title}</td>
                  <td className="px-2 py-1 tabular-nums">{c.residualScore}</td>
                  <td className="px-2 py-1"><AppetiteBadge status={c.from} /></td>
                  <td className="px-2 py-1"><AppetiteBadge status={c.to} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {preview.wouldChangeCount > preview.changes.length && (
            <p className="mt-1 text-sm text-muted">Showing the first {preview.changes.length} of {preview.wouldChangeCount}.</p>
          )}
        </div>
      )}
    </section>
  );
}

// ───────────────────────────── Decisions ─────────────────────────────

export function DecisionForm({ kind, id }: { kind: "scoring" | "appetite"; id: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<Problem>(null);

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const decision = submitter?.value === "REJECT" ? "REJECT" : "APPROVE";
    const rationale = String(new FormData(e.currentTarget).get("rationale") ?? "");
    startTransition(async () => {
      setProblem(null);
      const result = await decideMethodologyChangeAction(kind, id, { decision, rationale });
      if (!result.ok) {
        setProblem(problemOf(result));
        return;
      }
      router.refresh();
    });
  };

  return (
    <form onSubmit={onSubmit} className="space-y-2" aria-label="Decide this change">
      {problem && <ProblemAlert problem={problem} />}
      <label htmlFor={`decision-${id}`} className="block text-sm font-medium">Decision rationale (recorded in the audit trail)</label>
      <textarea id={`decision-${id}`} name="rationale" rows={2} className="input" required minLength={20} maxLength={1000} />
      <div className="flex gap-2">
        <button type="submit" name="decision" value="APPROVE" className="btn btn-primary" disabled={pending}>Approve</button>
        <button type="submit" name="decision" value="REJECT" className="btn" disabled={pending}>Reject</button>
      </div>
    </form>
  );
}

function ProblemAlert({ problem }: { problem: NonNullable<Problem> }) {
  return (
    <Alert tone="error">
      <p>{problem.message}</p>
      {problem.issues.length > 0 && (
        <ul className="mt-1 list-disc pl-5">
          {problem.issues.map((m, i) => <li key={`${m}-${i}`}>{m}</li>)}
        </ul>
      )}
    </Alert>
  );
}
