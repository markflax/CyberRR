"use client";

import { useState } from "react";
import { builderAction } from "@/app/(app)/actions";
import { Alert, Badge } from "@/components/ui";
import { Labelled, parseOptions, useAction } from "@/components/TemplateForms";
import { QUESTION_TYPE_LABEL, QUESTION_TYPE_OPTIONS, SCORING_KIND_FOR, SEVERITY_LABEL } from "@/lib/assessment-templates";
import type { FindingSeverity, QuestionRuleKind, QuestionType } from "@/generated/prisma/enums";
import {
  OPERATORS_BY_TYPE,
  OPERATOR_LABEL,
  describeCondition,
  type ChoiceOption,
  type Clause,
  type Condition,
  type Operator,
  type ScoringConfig,
} from "@/lib/template-logic";

type Issue = { path: string; message: string };
const issueFor = (issues: Issue[], path: string) => issues.find((i) => i.path === path)?.message;

export interface BuilderQuestion {
  id: string;
  key: string;
  type: QuestionType;
  prompt: string;
  helpText: string | null;
  mandatory: boolean;
  weight: number;
  options: ChoiceOption[];
  minValue: number | null;
  maxValue: number | null;
  evidenceDescription: string | null;
  followUpOf: string | null;
  showWhen: Condition | null;
  requireWhen: Condition | null;
  scoring: ScoringConfig | null;
  libraryItemId: string | null;
  findingRules: { key: string; condition: Condition; severity: FindingSeverity; title: string; recommendation: string | null }[];
  findingRuleIds: Record<string, string>;
  controls: { mappingId: string; id: string; code: string; name: string }[];
  hiddenControls: number;
}

export interface BuilderSection {
  id: string;
  key: string;
  title: string;
  description: string | null;
  questions: BuilderQuestion[];
}

interface Ctx {
  versionId: string;
  rowVersion: number;
  all: BuilderQuestion[];
  sections: BuilderSection[];
}

const SEVERITIES: FindingSeverity[] = ["LOW", "MODERATE", "HIGH", "CRITICAL"];

const labelOf = (all: BuilderQuestion[]) => (key: string) => {
  const q = all.find((x) => x.key === key);
  return q ? `${key} "${q.prompt.length > 60 ? `${q.prompt.slice(0, 57)}…` : q.prompt}"` : key;
};
const optionLabelOf = (all: BuilderQuestion[]) => (key: string, value: string) => all.find((x) => x.key === key)?.options.find((o) => o.value === value)?.label ?? value;

// ───────────────────────────── Conditions ─────────────────────────────

interface FlatCondition {
  join: "all" | "any";
  clauses: Clause[];
}

/** A condition the form can edit clause by clause: one clause, or one all/any group of clauses. Anything else is edited as text. */
function flatten(c: Condition | null): FlatCondition | null {
  if (!c) return { join: "all", clauses: [] };
  if ("question" in c) return { join: "all", clauses: [c] };
  if ("all" in c && c.all.every((x) => "question" in x)) return { join: "all", clauses: c.all as Clause[] };
  if ("any" in c && c.any.every((x) => "question" in x)) return { join: "any", clauses: c.any as Clause[] };
  return null;
}

function unflatten(f: FlatCondition): Condition | null {
  if (f.clauses.length === 0) return null;
  if (f.clauses.length === 1) return f.clauses[0]!;
  return f.join === "all" ? { all: f.clauses } : { any: f.clauses };
}

function defaultClause(q: BuilderQuestion): Clause {
  const op = OPERATORS_BY_TYPE[q.type][0]!;
  return { question: q.key, op, ...clauseDefaultValue(q, op) };
}

function clauseDefaultValue(q: BuilderQuestion, op: Operator): { value?: Clause["value"] } {
  if (op === "answered" || op === "notAnswered") return {};
  if (q.type === "YES_NO") return { value: false };
  if (q.type === "SINGLE_CHOICE" || q.type === "MULTIPLE_CHOICE") return { value: q.options[0]?.value ?? "" };
  if (q.type === "NUMERIC" || q.type === "PERCENTAGE") return { value: 0 };
  if (q.type === "DATE") return { value: new Date().toISOString().slice(0, 10) };
  return {};
}

/** Edits a condition as clauses (question, comparison, value) joined by all or any, or as text when it is nested deeper. */
function ConditionFields({ idPrefix, value, onChange, candidates, all }: { idPrefix: string; value: Condition | null; onChange: (c: Condition | null) => void; candidates: BuilderQuestion[]; all: BuilderQuestion[] }) {
  const flat = flatten(value);
  const [asText, setAsText] = useState(flat === null);
  const [text, setText] = useState(value ? JSON.stringify(value, null, 1) : "");
  const [textError, setTextError] = useState<string | null>(null);
  if (asText || flat === null) {
    return (
      <div className="space-y-2">
        <Labelled id={`${idPrefix}-json`} label="Condition as text" error={textError ?? undefined} hint='A tree of {"all": […]}, {"any": […]}, {"not": …} and clauses {"question": "Q1", "op": "is", "value": true}.'>
          <textarea
            id={`${idPrefix}-json`}
            rows={4}
            className="input font-mono text-xs"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (!e.target.value.trim()) {
                setTextError(null);
                onChange(null);
                return;
              }
              try {
                onChange(JSON.parse(e.target.value) as Condition);
                setTextError(null);
              } catch {
                setTextError("This is not valid JSON yet.");
              }
            }}
          />
        </Labelled>
        {flat !== null && (
          <button type="button" className="btn h-7" onClick={() => setAsText(false)}>Edit as clauses</button>
        )}
      </div>
    );
  }
  const set = (f: FlatCondition) => onChange(unflatten(f));
  return (
    <div className="space-y-2">
      {flat.clauses.length > 1 && (
        <Labelled id={`${idPrefix}-join`} label="Join clauses with">
          <select id={`${idPrefix}-join`} className="input w-auto" value={flat.join} onChange={(e) => set({ ...flat, join: e.target.value as "all" | "any" })}>
            <option value="all">All of them (and)</option>
            <option value="any">Any of them (or)</option>
          </select>
        </Labelled>
      )}
      {flat.clauses.length === 0 && <p className="text-muted">No condition.</p>}
      {flat.clauses.map((c, i) => {
        const q = all.find((x) => x.key === c.question);
        const ops = q ? OPERATORS_BY_TYPE[q.type] : [];
        const update = (next: Clause) => set({ ...flat, clauses: flat.clauses.map((x, j) => (j === i ? next : x)) });
        const p = `${idPrefix}-c${i}`;
        return (
          <fieldset key={p} className="flex flex-wrap items-end gap-2 rounded border border-line p-2">
            <legend className="sr-only">Clause {i + 1}</legend>
            <div>
              <label className="label" htmlFor={`${p}-q`}>Question</label>
              <select
                id={`${p}-q`}
                className="input"
                value={c.question}
                onChange={(e) => {
                  const nq = all.find((x) => x.key === e.target.value);
                  if (nq) update(defaultClause(nq));
                }}
              >
                {!q && <option value={c.question}>{c.question} (not in this version)</option>}
                {candidates.map((o) => <option key={o.key} value={o.key}>{labelOf(all)(o.key)}</option>)}
              </select>
            </div>
            <div>
              <label className="label" htmlFor={`${p}-op`}>Comparison</label>
              <select id={`${p}-op`} className="input" value={c.op} onChange={(e) => q && update({ question: c.question, op: e.target.value as Operator, ...clauseDefaultValue(q, e.target.value as Operator) })}>
                {ops.map((o) => <option key={o} value={o}>{OPERATOR_LABEL[o]}</option>)}
              </select>
            </div>
            {q && c.op !== "answered" && c.op !== "notAnswered" && <ClauseValue id={`${p}-v`} q={q} clause={c} onChange={update} />}
            <button type="button" className="btn h-8" aria-label={`Remove clause ${i + 1}`} onClick={() => set({ ...flat, clauses: flat.clauses.filter((_, j) => j !== i) })}>Remove</button>
          </fieldset>
        );
      })}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn h-7" disabled={candidates.length === 0} onClick={() => candidates[0] && set({ ...flat, clauses: [...flat.clauses, defaultClause(candidates[0])] })}>
          Add a clause
        </button>
        <button
          type="button"
          className="btn h-7"
          onClick={() => {
            setText(value ? JSON.stringify(value, null, 1) : "");
            setAsText(true);
          }}
        >
          Edit as text
        </button>
      </div>
    </div>
  );
}

function ClauseValue({ id, q, clause, onChange }: { id: string; q: BuilderQuestion; clause: Clause; onChange: (c: Clause) => void }) {
  const base = { question: clause.question, op: clause.op };
  if (q.type === "YES_NO") {
    return (
      <div>
        <label className="label" htmlFor={id}>Answer</label>
        <select id={id} className="input" value={clause.value === true ? "yes" : "no"} onChange={(e) => onChange({ ...base, value: e.target.value === "yes" })}>
          <option value="yes">Yes</option>
          <option value="no">No</option>
        </select>
      </div>
    );
  }
  if (q.type === "SINGLE_CHOICE" || q.type === "MULTIPLE_CHOICE") {
    return (
      <div>
        <label className="label" htmlFor={id}>Option</label>
        <select id={id} className="input" value={String(clause.value ?? "")} onChange={(e) => onChange({ ...base, value: e.target.value })}>
          {q.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>
    );
  }
  if (q.type === "NUMERIC" || q.type === "PERCENTAGE") {
    return (
      <div>
        <label className="label" htmlFor={id}>Number</label>
        <input id={id} type="number" className="input w-32" value={typeof clause.value === "number" ? clause.value : ""} onChange={(e) => onChange({ ...base, value: Number(e.target.value) })} />
      </div>
    );
  }
  return (
    <div>
      <label className="label" htmlFor={id}>Date</label>
      <input id={id} type="date" className="input" value={String(clause.value ?? "")} onChange={(e) => onChange({ ...base, value: e.target.value })} />
    </div>
  );
}

function ConditionEditor({ ctx, q, kind }: { ctx: Ctx; q: BuilderQuestion; kind: QuestionRuleKind }) {
  const { pending, error, perform } = useAction();
  const current = kind === "SHOW_WHEN" ? q.showWhen : q.requireWhen;
  const [value, setValue] = useState<Condition | null>(current);
  const candidates = ctx.all.filter((o) => o.key !== q.key);
  const title = kind === "SHOW_WHEN" ? "Asked when" : "Required when";
  return (
    <form
      className="space-y-2 rounded border border-line p-2"
      aria-label={`${title} condition for ${q.key}`}
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => builderAction(ctx.versionId, "setCondition", { questionId: q.id, kind, condition: value, rowVersion: ctx.rowVersion }));
      }}
    >
      <p className="label">{title}</p>
      <p className="text-muted" data-testid={`${kind === "SHOW_WHEN" ? "show" : "require"}-when-${q.key}`}>
        {current ? describeCondition(current, labelOf(ctx.all), optionLabelOf(ctx.all)) : kind === "SHOW_WHEN" ? "Always asked." : q.mandatory ? "Always required (mandatory)." : "Never required unless mandatory."}
      </p>
      <ConditionFields idPrefix={`cond-${kind}-${q.key}`} value={value} onChange={setValue} candidates={candidates} all={ctx.all} />
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex gap-2">
        <button type="submit" className="btn" disabled={pending}>{pending ? "Saving…" : `Save "${title.toLowerCase()}"`}</button>
        {current && (
          <button type="button" className="btn" disabled={pending} onClick={() => perform(() => builderAction(ctx.versionId, "setCondition", { questionId: q.id, kind, condition: null, rowVersion: ctx.rowVersion }), () => setValue(null))}>
            Clear
          </button>
        )}
      </div>
    </form>
  );
}

// ───────────────────────────── Scoring ─────────────────────────────

function ScoringEditor({ ctx, q }: { ctx: Ctx; q: BuilderQuestion }) {
  const { pending, error, perform } = useAction();
  const kind = SCORING_KIND_FOR[q.type];
  const s = q.scoring;
  const [yes, setYes] = useState(s?.kind === "yesNo" ? String(s.yes) : "100");
  const [no, setNo] = useState(s?.kind === "yesNo" ? String(s.no) : "0");
  const [choice, setChoice] = useState<Record<string, string>>(Object.fromEntries(q.options.map((o) => [o.value, s?.kind === "choice" && s.scores[o.value] !== undefined ? String(s.scores[o.value]) : ""])));
  const [bands, setBands] = useState<{ min: string; max: string; score: string }[]>(s?.kind === "bands" ? s.bands.map((b) => ({ min: String(b.min), max: String(b.max), score: String(b.score) })) : [{ min: "0", max: "100", score: "100" }]);
  if (!kind) return <p className="text-muted">{QUESTION_TYPE_LABEL[q.type]} answers are not scored.</p>;
  const build = (): ScoringConfig => {
    if (kind === "yesNo") return { kind, yes: Number(yes), no: Number(no) };
    if (kind === "choice") return { kind, scores: Object.fromEntries(Object.entries(choice).filter(([, v]) => v !== "").map(([k, v]) => [k, Number(v)])) };
    return { kind, bands: bands.map((b) => ({ min: Number(b.min), max: Number(b.max), score: Number(b.score) })) };
  };
  const p = `score-${q.key}`;
  return (
    <form
      className="space-y-2 rounded border border-line p-2"
      aria-label={`Scoring for ${q.key}`}
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => builderAction(ctx.versionId, "setScoring", { questionId: q.id, scoring: build(), rowVersion: ctx.rowVersion }));
      }}
    >
      <p className="label">Scoring</p>
      <p className="text-muted" data-testid={`scoring-${q.key}`}>
        {s ? `Scored, weight ${q.weight}.` : "Not scored."} Each score is from 0 to 100 before the weight is applied{q.weight === 0 ? "; a weight of 0 leaves the question out of the score" : ""}.
      </p>
      {kind === "yesNo" && (
        <div className="flex flex-wrap gap-3">
          <Labelled id={`${p}-yes`} label="Score for Yes"><input id={`${p}-yes`} type="number" min={0} max={100} className="input w-28" value={yes} onChange={(e) => setYes(e.target.value)} /></Labelled>
          <Labelled id={`${p}-no`} label="Score for No"><input id={`${p}-no`} type="number" min={0} max={100} className="input w-28" value={no} onChange={(e) => setNo(e.target.value)} /></Labelled>
        </div>
      )}
      {kind === "choice" && (
        <div className="flex flex-wrap gap-3">
          {q.options.length === 0 && <p className="text-muted">Add options to the question first.</p>}
          {q.options.map((o) => (
            <Labelled key={o.value} id={`${p}-${o.value}`} label={`Score for "${o.label}"`} hint="Blank: not scored.">
              <input id={`${p}-${o.value}`} type="number" min={0} max={100} className="input w-28" value={choice[o.value] ?? ""} onChange={(e) => setChoice({ ...choice, [o.value]: e.target.value })} />
            </Labelled>
          ))}
          {q.type === "MULTIPLE_CHOICE" && <p className="hint w-full">Several selected options add up, to at most 100.</p>}
        </div>
      )}
      {kind === "bands" && (
        <div className="space-y-2">
          {bands.map((b, i) => (
            <fieldset key={`${p}-b${i}`} className="flex flex-wrap items-end gap-2">
              <legend className="sr-only">Band {i + 1}</legend>
              <Labelled id={`${p}-b${i}-min`} label="From"><input id={`${p}-b${i}-min`} type="number" className="input w-24" value={b.min} onChange={(e) => setBands(bands.map((x, j) => (j === i ? { ...x, min: e.target.value } : x)))} /></Labelled>
              <Labelled id={`${p}-b${i}-max`} label="To"><input id={`${p}-b${i}-max`} type="number" className="input w-24" value={b.max} onChange={(e) => setBands(bands.map((x, j) => (j === i ? { ...x, max: e.target.value } : x)))} /></Labelled>
              <Labelled id={`${p}-b${i}-score`} label="Score"><input id={`${p}-b${i}-score`} type="number" min={0} max={100} className="input w-24" value={b.score} onChange={(e) => setBands(bands.map((x, j) => (j === i ? { ...x, score: e.target.value } : x)))} /></Labelled>
              <button type="button" className="btn h-8" aria-label={`Remove band ${i + 1}`} onClick={() => setBands(bands.filter((_, j) => j !== i))}>Remove</button>
            </fieldset>
          ))}
          <button type="button" className="btn h-7" onClick={() => setBands([...bands, { min: "", max: "", score: "" }])}>Add a band</button>
        </div>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex gap-2">
        <button type="submit" className="btn" disabled={pending}>{pending ? "Saving…" : "Save scoring"}</button>
        {s && <button type="button" className="btn" disabled={pending} onClick={() => perform(() => builderAction(ctx.versionId, "setScoring", { questionId: q.id, scoring: null, rowVersion: ctx.rowVersion }))}>Do not score</button>}
      </div>
    </form>
  );
}

// ───────────────────────────── Finding rules and controls ─────────────────────────────

function FindingRules({ ctx, q }: { ctx: Ctx; q: BuilderQuestion }) {
  const { pending, error, issues, perform } = useAction();
  const [condition, setCondition] = useState<Condition | null>(defaultClause(q));
  const [severity, setSeverity] = useState<FindingSeverity>("MODERATE");
  const [title, setTitle] = useState("");
  const [recommendation, setRecommendation] = useState("");
  const p = `find-${q.key}`;
  return (
    <div className="space-y-2 rounded border border-line p-2">
      <p className="label">Finding rules</p>
      <p className="hint">Authored here; applied to submitted assessments when assessments are built.</p>
      {q.findingRules.length === 0 ? (
        <p className="text-muted">None.</p>
      ) : (
        <ul className="space-y-1">
          {q.findingRules.map((f) => (
            <li key={f.key} className="flex flex-wrap items-center gap-2">
              <Badge className="border-line">{f.key}</Badge> <span className="font-semibold">{SEVERITY_LABEL[f.severity]}</span> {f.title}
              <span className="text-muted">when {describeCondition(f.condition, labelOf(ctx.all), optionLabelOf(ctx.all))}</span>
              <RemoveFindingRule ctx={ctx} findingRuleId={q.findingRuleIds[f.key] ?? ""} label={f.key} />
            </li>
          ))}
        </ul>
      )}
      <form
        className="space-y-2"
        aria-label={`Add a finding rule to ${q.key}`}
        onSubmit={(e) => {
          e.preventDefault();
          perform(() => builderAction(ctx.versionId, "addFindingRule", { questionId: q.id, condition, severity, title, recommendation, rowVersion: ctx.rowVersion }), () => setTitle(""));
        }}
      >
        <ConditionFields idPrefix={`${p}-cond`} value={condition} onChange={setCondition} candidates={ctx.all} all={ctx.all} />
        <div className="grid gap-2 md:grid-cols-3">
          <Labelled id={`${p}-sev`} label="Severity">
            <select id={`${p}-sev`} className="input" value={severity} onChange={(e) => setSeverity(e.target.value as FindingSeverity)}>
              {SEVERITIES.map((s) => <option key={s} value={s}>{SEVERITY_LABEL[s]}</option>)}
            </select>
          </Labelled>
          <div className="md:col-span-2">
            <Labelled id={`${p}-title`} label="Finding title" error={issueFor(issues, "title")}>
              <input id={`${p}-title`} className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
            </Labelled>
          </div>
        </div>
        <Labelled id={`${p}-rec`} label="Recommendation" error={issueFor(issues, "recommendation")} hint="Optional.">
          <input id={`${p}-rec`} className="input" value={recommendation} onChange={(e) => setRecommendation(e.target.value)} />
        </Labelled>
        {error && <Alert tone="error">{error}</Alert>}
        <button type="submit" className="btn" disabled={pending || !condition}>{pending ? "Adding…" : "Add finding rule"}</button>
      </form>
    </div>
  );
}

function RemoveFindingRule({ ctx, findingRuleId, label }: { ctx: Ctx; findingRuleId: string; label: string }) {
  const { pending, error, perform } = useAction();
  return (
    <>
      <button type="button" className="btn h-7" disabled={pending} aria-label={`Remove finding rule ${label}`} onClick={() => perform(() => builderAction(ctx.versionId, "removeFindingRule", { findingRuleId, rowVersion: ctx.rowVersion }))}>Remove</button>
      {error && <Alert tone="error">{error}</Alert>}
    </>
  );
}

function ControlMappings({ ctx, q, controls, canMap }: { ctx: Ctx; q: BuilderQuestion; controls: { id: string; controlCode: string; name: string }[]; canMap: boolean }) {
  const { pending, error, perform } = useAction();
  const [controlId, setControlId] = useState("");
  const available = controls.filter((c) => !q.controls.some((m) => m.id === c.id));
  return (
    <div className="space-y-2 rounded border border-line p-2">
      <p className="label">Controls this question asks about</p>
      {q.controls.length === 0 && q.hiddenControls === 0 && <p className="text-muted">None.</p>}
      {q.hiddenControls > 0 && <p className="text-muted">{q.hiddenControls} mapped control(s) you cannot see.</p>}
      <ul className="space-y-1">
        {q.controls.map((c) => (
          <li key={c.mappingId} className="flex items-center gap-2">
            <span className="font-mono">{c.code}</span> {c.name}
            {canMap && (
              <button type="button" className="btn h-7" disabled={pending} aria-label={`Unmap ${c.code}`} onClick={() => perform(() => builderAction(ctx.versionId, "unmapControl", { mappingId: c.mappingId, rowVersion: ctx.rowVersion }))}>Unmap</button>
            )}
          </li>
        ))}
      </ul>
      {canMap && (
        <form
          className="flex flex-wrap items-end gap-2"
          aria-label={`Map a control to ${q.key}`}
          onSubmit={(e) => {
            e.preventDefault();
            perform(() => builderAction(ctx.versionId, "mapControl", { questionId: q.id, controlId, rowVersion: ctx.rowVersion }), () => setControlId(""));
          }}
        >
          <div className="min-w-64 flex-1">
            <label className="label" htmlFor={`map-${q.key}`}>Control</label>
            <select id={`map-${q.key}`} className="input" value={controlId} onChange={(e) => setControlId(e.target.value)}>
              <option value="">Choose…</option>
              {available.map((c) => <option key={c.id} value={c.id}>{c.controlCode} {c.name}</option>)}
            </select>
          </div>
          <button type="submit" className="btn" disabled={pending || !controlId}>{pending ? "Mapping…" : "Map"}</button>
        </form>
      )}
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}

// ───────────────────────────── Questions ─────────────────────────────

function QuestionForm({ ctx, q }: { ctx: Ctx; q: BuilderQuestion }) {
  const { pending, error, issues, perform } = useAction();
  const sectionOf = ctx.sections.find((s) => s.questions.some((x) => x.id === q.id));
  const [v, setV] = useState({
    sectionId: sectionOf?.id ?? "",
    type: q.type,
    prompt: q.prompt,
    helpText: q.helpText ?? "",
    mandatory: q.mandatory,
    weight: String(q.weight),
    options: q.options.map((o) => `${o.value} | ${o.label}`).join("\n"),
    minValue: q.minValue?.toString() ?? "",
    maxValue: q.maxValue?.toString() ?? "",
    evidenceDescription: q.evidenceDescription ?? "",
  });
  const p = `q-${q.key}`;
  const choices = v.type === "SINGLE_CHOICE" || v.type === "MULTIPLE_CHOICE";
  const range = v.type === "NUMERIC" || v.type === "PERCENTAGE";
  return (
    <form
      className="space-y-2"
      aria-label={`Edit ${q.key}`}
      onSubmit={(e) => {
        e.preventDefault();
        perform(() =>
          builderAction(ctx.versionId, "updateQuestion", {
            questionId: q.id,
            ...v,
            options: choices ? parseOptions(v.options) : [],
            minValue: range ? v.minValue : "",
            maxValue: range ? v.maxValue : "",
            rowVersion: ctx.rowVersion,
          }),
        );
      }}
    >
      <Labelled id={`${p}-prompt`} label="Question" error={issueFor(issues, "prompt")}>
        <textarea id={`${p}-prompt`} rows={2} className="input" value={v.prompt} onChange={(e) => setV({ ...v, prompt: e.target.value })} />
      </Labelled>
      <div className="grid gap-2 md:grid-cols-3">
        <Labelled id={`${p}-type`} label="Type" error={issueFor(issues, "type")} hint={v.type !== q.type && q.scoring ? "Changing the type clears its scoring." : undefined}>
          <select id={`${p}-type`} className="input" value={v.type} onChange={(e) => setV({ ...v, type: e.target.value as QuestionType })}>
            {QUESTION_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Labelled>
        <Labelled id={`${p}-weight`} label="Weight" error={issueFor(issues, "weight")} hint="0 to 100; 0 leaves it out of the score.">
          <input id={`${p}-weight`} type="number" min={0} max={100} className="input" value={v.weight} onChange={(e) => setV({ ...v, weight: e.target.value })} />
        </Labelled>
        <Labelled id={`${p}-section`} label="Section">
          <select id={`${p}-section`} className="input" value={v.sectionId} onChange={(e) => setV({ ...v, sectionId: e.target.value })}>
            {ctx.sections.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
          </select>
        </Labelled>
      </div>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={v.mandatory} onChange={(e) => setV({ ...v, mandatory: e.target.checked })} />
        Mandatory when asked
      </label>
      <Labelled id={`${p}-help`} label="Guidance for the respondent" error={issueFor(issues, "helpText")} hint="Optional.">
        <input id={`${p}-help`} className="input" value={v.helpText} onChange={(e) => setV({ ...v, helpText: e.target.value })} />
      </Labelled>
      {choices && (
        <Labelled id={`${p}-options`} label="Options" error={issueFor(issues, "options")} hint="One per line, as value | label, or just the label. Conditions and scores refer to the value.">
          <textarea id={`${p}-options`} rows={3} className="input font-mono text-xs" value={v.options} onChange={(e) => setV({ ...v, options: e.target.value })} />
        </Labelled>
      )}
      {range && (
        <div className="grid gap-2 md:grid-cols-2">
          <Labelled id={`${p}-min`} label="Minimum" error={issueFor(issues, "minValue")} hint="Optional.">
            <input id={`${p}-min`} type="number" className="input" value={v.minValue} onChange={(e) => setV({ ...v, minValue: e.target.value })} />
          </Labelled>
          <Labelled id={`${p}-max`} label="Maximum" error={issueFor(issues, "maxValue")} hint="Optional.">
            <input id={`${p}-max`} type="number" className="input" value={v.maxValue} onChange={(e) => setV({ ...v, maxValue: e.target.value })} />
          </Labelled>
        </div>
      )}
      {v.type === "EVIDENCE_REQUIREMENT" && (
        <Labelled id={`${p}-evidence`} label="Evidence expected" error={issueFor(issues, "evidenceDescription")}>
          <input id={`${p}-evidence`} className="input" value={v.evidenceDescription} onChange={(e) => setV({ ...v, evidenceDescription: e.target.value })} />
        </Labelled>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : `Save ${q.key}`}</button>
    </form>
  );
}

function MoveButtons({ ctx, action, targetId, label, first, last }: { ctx: Ctx; action: "moveSection" | "moveQuestion"; targetId: string; label: string; first: boolean; last: boolean }) {
  const { pending, error, perform } = useAction();
  const move = (direction: "up" | "down") => perform(() => builderAction(ctx.versionId, action, { targetId, direction, rowVersion: ctx.rowVersion }));
  return (
    <span className="inline-flex gap-1">
      <button type="button" className="btn h-7" disabled={pending || first} aria-label={`Move ${label} up`} onClick={() => move("up")}>Up</button>
      <button type="button" className="btn h-7" disabled={pending || last} aria-label={`Move ${label} down`} onClick={() => move("down")}>Down</button>
      {error && <span role="alert" className="error">{error}</span>}
    </span>
  );
}

function AddFollowUp({ ctx, q, sectionId }: { ctx: Ctx; q: BuilderQuestion; sectionId: string }) {
  const { pending, error, issues, perform } = useAction();
  const [prompt, setPrompt] = useState("");
  const [type, setType] = useState<QuestionType>("FREE_TEXT");
  return (
    <form
      className="flex flex-wrap items-end gap-2 rounded border border-line p-2"
      aria-label={`Add a follow-up to ${q.key}`}
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => builderAction(ctx.versionId, "addQuestion", { sectionId, type, prompt, mandatory: true, followUpOfId: q.id, rowVersion: ctx.rowVersion }), () => setPrompt(""));
      }}
    >
      <div className="min-w-64 flex-1">
        <Labelled id={`fu-${q.key}`} label="Follow-up question" error={issueFor(issues, "prompt") ?? issueFor(issues, "followUpOfId")} hint={q.type === "YES_NO" ? 'Asked when the answer is "No"; change the condition afterwards if needed.' : "Asked when this question is answered; change the condition afterwards if needed."}>
          <input id={`fu-${q.key}`} className="input" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        </Labelled>
      </div>
      <div>
        <label className="label" htmlFor={`fu-type-${q.key}`}>Type</label>
        <select id={`fu-type-${q.key}`} className="input" value={type} onChange={(e) => setType(e.target.value as QuestionType)}>
          {QUESTION_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>
      <button type="submit" className="btn" disabled={pending}>{pending ? "Adding…" : "Add follow-up"}</button>
      {error && <Alert tone="error">{error}</Alert>}
    </form>
  );
}

function SaveToLibrary({ ctx, q }: { ctx: Ctx; q: BuilderQuestion }) {
  const { pending, error, issues, perform } = useAction();
  const [category, setCategory] = useState("");
  const [saved, setSaved] = useState(false);
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      aria-label={`Save ${q.key} to the question library`}
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => builderAction(ctx.versionId, "saveToLibrary", { questionId: q.id, category }), () => setSaved(true));
      }}
    >
      <div>
        <Labelled id={`lib-cat-${q.key}`} label="Library category" error={issueFor(issues, "category")}>
          <input id={`lib-cat-${q.key}`} className="input" value={category} onChange={(e) => setCategory(e.target.value)} />
        </Labelled>
      </div>
      <button type="submit" className="btn" disabled={pending}>{pending ? "Saving…" : "Save to library"}</button>
      {saved && <span className="text-muted">Saved.</span>}
      {error && <Alert tone="error">{error}</Alert>}
    </form>
  );
}

function RemoveQuestion({ ctx, q }: { ctx: Ctx; q: BuilderQuestion }) {
  const { pending, error, perform } = useAction();
  return (
    <div>
      <button type="button" className="btn" disabled={pending} aria-label={`Remove ${q.key}`} onClick={() => perform(() => builderAction(ctx.versionId, "removeQuestion", { questionId: q.id, rowVersion: ctx.rowVersion }))}>
        {pending ? "Removing…" : `Remove ${q.key}`}
      </button>
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}

function QuestionItem({ ctx, q, sectionId, first, last, controls, canMap, canSaveToLibrary }: { ctx: Ctx; q: BuilderQuestion; sectionId: string; first: boolean; last: boolean; controls: { id: string; controlCode: string; name: string }[]; canMap: boolean; canSaveToLibrary: boolean }) {
  return (
    <li className="rounded border border-line" data-question={q.key}>
      <div className="flex flex-wrap items-center gap-2 px-2 py-1">
        <MoveButtons ctx={ctx} action="moveQuestion" targetId={q.id} label={q.key} first={first} last={last} />
        <span className="font-mono text-xs">{q.key}</span>
        <Badge className="border-line">{QUESTION_TYPE_LABEL[q.type]}</Badge>
        {q.mandatory && <Badge className="border-line">Mandatory</Badge>}
        {q.followUpOf && <Badge className="border-line">Follow-up of {q.followUpOf}</Badge>}
        {q.showWhen && <Badge className="border-line">Conditional</Badge>}
        {q.scoring && <Badge className="border-line">Scored ×{q.weight}</Badge>}
        <span className="min-w-0 flex-1 truncate">{q.prompt}</span>
      </div>
      <details className="border-t border-line">
        <summary className="cursor-pointer px-2 py-1 text-sm">Edit {q.key}</summary>
        <div className="space-y-3 p-2">
          <QuestionForm ctx={ctx} q={q} />
          <ConditionEditor ctx={ctx} q={q} kind="SHOW_WHEN" />
          <ConditionEditor ctx={ctx} q={q} kind="REQUIRE_WHEN" />
          <ScoringEditor key={`${q.type}:${q.options.map((o) => o.value).join(",")}`} ctx={ctx} q={q} />
          <FindingRules ctx={ctx} q={q} />
          <ControlMappings ctx={ctx} q={q} controls={controls} canMap={canMap} />
          <AddFollowUp ctx={ctx} q={q} sectionId={sectionId} />
          {canSaveToLibrary && <SaveToLibrary ctx={ctx} q={q} />}
          <RemoveQuestion ctx={ctx} q={q} />
        </div>
      </details>
    </li>
  );
}

// ───────────────────────────── Sections ─────────────────────────────

function SectionForm({ ctx, s }: { ctx: Ctx; s: BuilderSection }) {
  const { pending, error, issues, perform } = useAction();
  const [title, setTitle] = useState(s.title);
  const [description, setDescription] = useState(s.description ?? "");
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      aria-label={`Edit section ${s.title}`}
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => builderAction(ctx.versionId, "updateSection", { sectionId: s.id, title, description, rowVersion: ctx.rowVersion }));
      }}
    >
      <div className="min-w-56 flex-1">
        <Labelled id={`sec-title-${s.key}`} label="Section title" error={issueFor(issues, "title")}>
          <input id={`sec-title-${s.key}`} className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
        </Labelled>
      </div>
      <div className="min-w-56 flex-1">
        <Labelled id={`sec-desc-${s.key}`} label="Section description" error={issueFor(issues, "description")} hint="Optional.">
          <input id={`sec-desc-${s.key}`} className="input" value={description} onChange={(e) => setDescription(e.target.value)} />
        </Labelled>
      </div>
      <button type="submit" className="btn" disabled={pending}>{pending ? "Saving…" : "Save section"}</button>
      {error && <Alert tone="error">{error}</Alert>}
    </form>
  );
}

function AddQuestion({ ctx, s }: { ctx: Ctx; s: BuilderSection }) {
  const { pending, error, issues, perform } = useAction();
  const [type, setType] = useState<QuestionType>("YES_NO");
  const [prompt, setPrompt] = useState("");
  const [mandatory, setMandatory] = useState(true);
  return (
    <form
      className="flex flex-wrap items-end gap-2 border-t border-line pt-2"
      aria-label={`Add a question to ${s.title}`}
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => builderAction(ctx.versionId, "addQuestion", { sectionId: s.id, type, prompt, mandatory, rowVersion: ctx.rowVersion }), () => setPrompt(""));
      }}
    >
      <div className="min-w-72 flex-1">
        <Labelled id={`add-q-${s.key}`} label="New question" error={issueFor(issues, "prompt")}>
          <input id={`add-q-${s.key}`} className="input" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        </Labelled>
      </div>
      <div>
        <label className="label" htmlFor={`add-q-type-${s.key}`}>Type</label>
        <select id={`add-q-type-${s.key}`} className="input" value={type} onChange={(e) => setType(e.target.value as QuestionType)}>
          {QUESTION_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>
      <label className="flex items-center gap-2 pb-2">
        <input type="checkbox" checked={mandatory} onChange={(e) => setMandatory(e.target.checked)} />
        Mandatory
      </label>
      <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Adding…" : "Add question"}</button>
      {error && <Alert tone="error">{error}</Alert>}
    </form>
  );
}

function AddFromLibrary({ ctx, s, library }: { ctx: Ctx; s: BuilderSection; library: { id: string; category: string; type: QuestionType; prompt: string }[] }) {
  const { pending, error, perform } = useAction();
  const [itemId, setItemId] = useState("");
  if (library.length === 0) return null;
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      aria-label={`Add a library question to ${s.title}`}
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => builderAction(ctx.versionId, "addFromLibrary", { sectionId: s.id, libraryItemId: itemId, rowVersion: ctx.rowVersion }), () => setItemId(""));
      }}
    >
      <div className="min-w-72 flex-1">
        <label className="label" htmlFor={`lib-${s.key}`}>From the question library</label>
        <select id={`lib-${s.key}`} className="input" value={itemId} onChange={(e) => setItemId(e.target.value)}>
          <option value="">Choose…</option>
          {library.map((i) => <option key={i.id} value={i.id}>{i.category}: {i.prompt.slice(0, 90)} ({QUESTION_TYPE_LABEL[i.type]})</option>)}
        </select>
      </div>
      <button type="submit" className="btn" disabled={pending || !itemId}>{pending ? "Adding…" : "Add copy"}</button>
      {error && <Alert tone="error">{error}</Alert>}
    </form>
  );
}

function RemoveSection({ ctx, s }: { ctx: Ctx; s: BuilderSection }) {
  const { pending, error, perform } = useAction();
  return (
    <>
      <button type="button" className="btn h-7" disabled={pending} aria-label={`Remove section ${s.title}`} onClick={() => perform(() => builderAction(ctx.versionId, "removeSection", { sectionId: s.id, rowVersion: ctx.rowVersion }))}>Remove section</button>
      {error && <span role="alert" className="error">{error}</span>}
    </>
  );
}

function AddSection({ ctx }: { ctx: Ctx }) {
  const { pending, error, issues, perform } = useAction();
  const [title, setTitle] = useState("");
  return (
    <form
      className="flex flex-wrap items-end gap-2 p-3"
      aria-label="Add a section"
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => builderAction(ctx.versionId, "addSection", { title, description: "", rowVersion: ctx.rowVersion }), () => setTitle(""));
      }}
    >
      <div className="min-w-72 flex-1">
        <Labelled id="add-section" label="New section title" error={issueFor(issues, "title")}>
          <input id="add-section" className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
        </Labelled>
      </div>
      <button type="submit" className="btn" disabled={pending}>{pending ? "Adding…" : "Add section"}</button>
      {error && <Alert tone="error">{error}</Alert>}
    </form>
  );
}

export function VersionDetailsForm({ versionId, rowVersion, introduction, changeSummary }: { versionId: string; rowVersion: number; introduction: string | null; changeSummary: string | null }) {
  const { pending, error, issues, perform } = useAction();
  const [v, setV] = useState({ introduction: introduction ?? "", changeSummary: changeSummary ?? "" });
  return (
    <form
      className="space-y-3 p-3"
      aria-label="Version details"
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => builderAction(versionId, "updateVersion", { ...v, rowVersion }));
      }}
    >
      <Labelled id="ver-intro" label="Introduction" error={issueFor(issues, "introduction")} hint="Shown to whoever answers the assessment.">
        <textarea id="ver-intro" rows={3} className="input" value={v.introduction} onChange={(e) => setV({ ...v, introduction: e.target.value })} />
      </Labelled>
      <Labelled id="ver-summary" label="What this version changes" error={issueFor(issues, "changeSummary")} hint="Required before submitting, at least 10 characters. The approver reads it.">
        <textarea id="ver-summary" rows={2} className="input" value={v.changeSummary} onChange={(e) => setV({ ...v, changeSummary: e.target.value })} />
      </Labelled>
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn" disabled={pending}>{pending ? "Saving…" : "Save version details"}</button>
    </form>
  );
}

/** The builder: sections and questions of a draft, each edited through its own form, reordered with buttons. */
export function TemplateBuilder({
  versionId,
  rowVersion,
  sections,
  library,
  controls,
  canMapControls,
  canSaveToLibrary,
}: {
  versionId: string;
  rowVersion: number;
  sections: BuilderSection[];
  library: { id: string; category: string; type: QuestionType; prompt: string }[];
  controls: { id: string; controlCode: string; name: string }[];
  canMapControls: boolean;
  canSaveToLibrary: boolean;
}) {
  const ctx: Ctx = { versionId, rowVersion, sections, all: sections.flatMap((s) => s.questions) };
  return (
    <div className="space-y-3" data-testid="template-builder">
      {sections.length === 0 && <p className="p-3 text-muted">No sections yet. Add the first one below.</p>}
      {sections.map((s, si) => (
        <section key={s.id} className="panel space-y-2 p-3" aria-label={`Section ${s.title}`} data-section={s.key}>
          <div className="flex flex-wrap items-center gap-2">
            <MoveButtons ctx={ctx} action="moveSection" targetId={s.id} label={`section ${s.title}`} first={si === 0} last={si === sections.length - 1} />
            <h3 className="font-semibold">{s.title}</h3>
            <span className="text-muted">{s.questions.length} question{s.questions.length === 1 ? "" : "s"}</span>
            {s.questions.length === 0 && <RemoveSection ctx={ctx} s={s} />}
          </div>
          <SectionForm ctx={ctx} s={s} />
          <ol className="space-y-2">
            {s.questions.map((q, qi) => (
              <QuestionItem key={q.id} ctx={ctx} q={q} sectionId={s.id} first={qi === 0} last={qi === s.questions.length - 1} controls={controls} canMap={canMapControls} canSaveToLibrary={canSaveToLibrary} />
            ))}
          </ol>
          <AddQuestion ctx={ctx} s={s} />
          <AddFromLibrary ctx={ctx} s={s} library={library} />
        </section>
      ))}
      <div className="panel">
        <AddSection ctx={ctx} />
      </div>
    </div>
  );
}
