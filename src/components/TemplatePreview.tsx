"use client";

import { useMemo, useState } from "react";
import { Alert, Badge } from "@/components/ui";
import { QUESTION_TYPE_LABEL, SCORING_RULE_NOTE, SEVERITY_LABEL } from "@/lib/assessment-templates";
import type { FindingSeverity } from "@/generated/prisma/enums";
import { answerProblem, evaluateTemplate, matchingFindingRules, type AnswerValue, type Answers, type Condition, type Evaluation, type LogicQuestion } from "@/lib/template-logic";

export interface PreviewQuestion {
  key: string;
  helpText: string | null;
  evidenceDescription: string | null;
  findingRules: { key: string; condition: Condition; severity: FindingSeverity; title: string }[];
}

export interface PreviewSection {
  key: string;
  title: string;
  description: string | null;
  questions: PreviewQuestion[];
}

/**
 * Answers a template in the browser to show what a respondent would see. It runs the same
 * evaluator as the server and stores nothing.
 */
export function TemplatePreview({ logic, sections, introduction }: { logic: LogicQuestion[]; sections: PreviewSection[]; introduction: string | null }) {
  const [answers, setAnswers] = useState<Record<string, AnswerValue | null>>({});
  const byKey = useMemo(() => new Map(logic.map((q) => [q.key, q])), [logic]);
  const result = useMemo((): { ev: Evaluation; findings: { key: string; title: string; severity: FindingSeverity }[] } | { error: string } => {
    try {
      const rules = sections.flatMap((s) => s.questions.flatMap((q) => q.findingRules.map((f) => ({ ...f, question: q.key }))));
      return { ev: evaluateTemplate(logic, answers as Answers), findings: matchingFindingRules(logic, rules, answers as Answers) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : "This template cannot be evaluated." };
    }
  }, [logic, sections, answers]);
  if ("error" in result) return <Alert tone="error">{result.error}</Alert>;
  const { ev, findings } = result;
  const state = new Map(ev.questions.map((s) => [s.key, s]));
  const set = (key: string, value: AnswerValue | null) => setAnswers((a) => ({ ...a, [key]: value }));
  const hidden = ev.questions.filter((s) => !s.visible).length;

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_20rem]" data-testid="template-preview">
      <div className="space-y-4">
        {introduction && <p className="panel p-3 whitespace-pre-wrap">{introduction}</p>}
        {sections.map((s) => {
          const shown = s.questions.filter((q) => state.get(q.key)?.visible);
          return (
            <section key={s.key} className="panel space-y-3 p-3" aria-label={s.title}>
              <h3 className="font-semibold">{s.title}</h3>
              {s.description && <p className="text-muted">{s.description}</p>}
              {shown.length === 0 && <p className="text-muted">No questions in this section are asked for the answers so far.</p>}
              {shown.map((pq) => {
                const q = byKey.get(pq.key);
                const st = state.get(pq.key);
                if (!q || !st) return null;
                return (
                  <div key={q.key} className="space-y-1 border-t border-line pt-2" data-preview-question={q.key}>
                    <AnswerInput q={q} help={pq.helpText} evidence={pq.evidenceDescription} value={answers[q.key] ?? null} required={st.required} onChange={(v) => set(q.key, v)} />
                    {answerProblem(q, answers[q.key]) ? <p className="error">{answerProblem(q, answers[q.key])}</p> : st.missing && <p className="error">Required and not answered yet.</p>}
                  </div>
                );
              })}
            </section>
          );
        })}
      </div>
      <aside className="space-y-3">
        <div className="panel space-y-1 p-3" aria-live="polite">
          <p className="label">Preview result</p>
          <p data-testid="preview-hidden">{hidden} question{hidden === 1 ? "" : "s"} not asked for these answers.</p>
          <p data-testid="preview-missing">{ev.missing.length === 0 ? "Nothing required is missing." : `Required and missing: ${ev.missing.join(", ")}.`}</p>
          <p data-testid="preview-score">
            Score: <span className="font-mono">{ev.score.value === null ? "not scored" : ev.score.value}</span>
          </p>
          <p className="hint">
            {ev.score.rule}. {SCORING_RULE_NOTE}
          </p>
          {ev.score.contributions.length > 0 && (
            <ul className="text-xs">
              {ev.score.contributions.map((c) => (
                <li key={c.key}>
                  <span className="font-mono">{c.key}</span>: score {c.score} × weight {c.weight}
                </li>
              ))}
            </ul>
          )}
          {ev.score.notScored.length > 0 && <p className="text-xs text-muted">Scored questions without a scored answer yet: {ev.score.notScored.join(", ")}.</p>}
        </div>
        <div className="panel space-y-1 p-3">
          <p className="label">Findings these answers would raise</p>
          <p className="hint">Shown for review. Submitted assessments list the findings their answers would raise; findings are not yet created from them automatically.</p>
          {findings.length === 0 ? (
            <p className="text-muted" data-testid="preview-findings">None.</p>
          ) : (
            <ul className="space-y-1" data-testid="preview-findings">
              {findings.map((f) => (
                <li key={f.key}>
                  <Badge className="border-line">{SEVERITY_LABEL[f.severity]}</Badge> {f.title}
                </li>
              ))}
            </ul>
          )}
        </div>
        <button type="button" className="btn" onClick={() => setAnswers({})}>Clear answers</button>
      </aside>
    </div>
  );
}

function AnswerInput({ q, help, evidence, value, required, onChange }: { q: LogicQuestion; help: string | null; evidence: string | null; value: AnswerValue | null; required: boolean; onChange: (v: AnswerValue | null) => void }) {
  const id = `pv-${q.key}`;
  const title = (
    <>
      <span className="font-mono text-xs">{q.key}</span> {q.prompt}
      {required && <span className="ml-1 text-xs font-semibold">(required)</span>}
    </>
  );
  const hint = help ? <p className="hint">{help}</p> : null;
  switch (q.type) {
    case "YES_NO":
    case "SINGLE_CHOICE": {
      const options = q.type === "YES_NO" ? [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }] : q.options;
      const current = q.type === "YES_NO" ? (value === true ? "yes" : value === false ? "no" : null) : value;
      return (
        <fieldset>
          <legend>{title}</legend>
          {hint}
          <div className="flex flex-wrap gap-4">
            {options.map((o) => (
              <label key={o.value} className="flex items-center gap-2">
                <input type="radio" name={id} checked={current === o.value} onChange={() => onChange(q.type === "YES_NO" ? o.value === "yes" : o.value)} />
                {o.label}
              </label>
            ))}
          </div>
        </fieldset>
      );
    }
    case "MULTIPLE_CHOICE": {
      const selected = Array.isArray(value) ? value : [];
      return (
        <fieldset>
          <legend>{title}</legend>
          {hint}
          <div className="flex flex-wrap gap-4">
            {q.options.map((o) => (
              <label key={o.value} className="flex items-center gap-2">
                <input type="checkbox" checked={selected.includes(o.value)} onChange={(e) => onChange(e.target.checked ? [...selected, o.value] : selected.filter((x) => x !== o.value))} />
                {o.label}
              </label>
            ))}
          </div>
        </fieldset>
      );
    }
    case "NUMERIC":
    case "PERCENTAGE":
      return (
        <div>
          <label htmlFor={id}>{title}</label>
          {hint}
          <input id={id} type="number" min={q.min ?? undefined} max={q.max ?? undefined} className="input w-40" value={typeof value === "number" ? value : ""} onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))} />
          {q.type === "PERCENTAGE" && <span className="ml-1">%</span>}
        </div>
      );
    case "DATE":
      return (
        <div>
          <label htmlFor={id}>{title}</label>
          {hint}
          <input id={id} type="date" className="input w-48" value={typeof value === "string" ? value : ""} onChange={(e) => onChange(e.target.value || null)} />
        </div>
      );
    case "FREE_TEXT":
      return (
        <div>
          <label htmlFor={id}>{title}</label>
          {hint}
          <textarea id={id} rows={2} className="input" value={typeof value === "string" ? value : ""} onChange={(e) => onChange(e.target.value || null)} />
        </div>
      );
    case "FILE_ATTACHMENT":
    case "EVIDENCE_REQUIREMENT":
      return (
        <div>
          <p>{title}</p>
          {hint}
          {evidence && <p className="hint">Expected: {evidence}</p>}
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={Array.isArray(value) && value.length > 0} onChange={(e) => onChange(e.target.checked ? ["provided in preview"] : null)} />
            Treat as provided ({QUESTION_TYPE_LABEL[q.type].toLowerCase()}; the preview uploads nothing)
          </label>
        </div>
      );
  }
}
