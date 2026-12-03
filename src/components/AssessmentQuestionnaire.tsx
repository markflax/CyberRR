"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { saveAssessmentResponseAction } from "@/app/(app)/actions";
import { Alert } from "@/components/ui";
import { QUESTION_TYPE_LABEL, SCORING_RULE_NOTE } from "@/lib/assessment-templates";
import { evaluateAnswers, submissionIssues, type AnswererSource, type SubmissionSource } from "@/lib/assessment-records";
import { answerProblem, type AnswerValue, type Answers, type LogicQuestion } from "@/lib/template-logic";

export interface QuestionnaireQuestion {
  key: string;
  prompt: string;
  helpText: string | null;
  evidenceDescription: string | null;
  answerer: { name: string | null; via: AnswererSource };
  response: { value: AnswerValue | null; note: string | null; rowVersion: number; answeredAt: string; answeredBy: string } | null;
  canAnswer: boolean;
}

export interface QuestionnaireSection {
  key: string;
  title: string;
  description: string | null;
  questions: QuestionnaireQuestion[];
}

type SaveState = { state: "idle" } | { state: "saving" } | { state: "saved"; at: string } | { state: "error"; message: string };

const VIA: Record<AnswererSource, string> = { question: "assigned this question", section: "assigned this section", lead: "lead assessor" };
const SAVE_DELAY_MS = 700;

/**
 * Answers an assessment. Each answer is saved on its own shortly after it changes, carrying the row
 * version it was based on; the server refuses a save based on a stale version, so two people never
 * overwrite each other silently. Visibility, missing answers, the live score and the submission
 * issues come from the same functions the server uses.
 */
export function AssessmentQuestionnaire({
  assessmentId,
  status,
  logic,
  sections,
  evidence,
  submission,
  scoringLabel,
}: {
  assessmentId: string;
  status: string;
  logic: (LogicQuestion & { sectionKey: string })[];
  sections: QuestionnaireSection[];
  evidence: { id: string; evidenceNumber: string; title: string }[];
  submission: Omit<SubmissionSource, "questions" | "answers" | "linkedEvidenceIds"> | null;
  scoringLabel: string;
}) {
  const router = useRouter();
  const initial = useMemo(() => {
    const answers: Record<string, AnswerValue> = {};
    const notes: Record<string, string> = {};
    const versions: Record<string, number> = {};
    for (const s of sections)
      for (const q of s.questions) {
        if (q.response) {
          if (q.response.value !== null) answers[q.key] = q.response.value;
          notes[q.key] = q.response.note ?? "";
          versions[q.key] = q.response.rowVersion;
        }
      }
    return { answers, notes, versions };
  }, [sections]);
  const [answers, setAnswers] = useState<Answers>(initial.answers);
  const [notes, setNotes] = useState<Record<string, string>>(initial.notes);
  const [saves, setSaves] = useState<Record<string, SaveState>>({});
  const versions = useRef<Record<string, number>>({ ...initial.versions });
  const latest = useRef<{ answers: Answers; notes: Record<string, string> }>({ answers: initial.answers, notes: initial.notes });
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const inFlight = useRef<Set<string>>(new Set());
  const again = useRef<Set<string>>(new Set());
  const stopped = useRef<Set<string>>(new Set());

  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const t of Object.values(pending)) clearTimeout(t);
    };
  }, []);

  const save = useCallback(
    async (key: string) => {
      if (stopped.current.has(key)) return;
      if (inFlight.current.has(key)) {
        again.current.add(key);
        return;
      }
      inFlight.current.add(key);
      let statusAfter: string = status;
      do {
        setSaves((s) => ({ ...s, [key]: { state: "saving" } }));
        const value = latest.current.answers[key] ?? null;
        const note = latest.current.notes[key] ?? "";
        const result = await saveAssessmentResponseAction(assessmentId, { questionKey: key, value, note, rowVersion: versions.current[key] ?? 0 });
        if (!result.ok) {
          inFlight.current.delete(key);
          again.current.delete(key);
          stopped.current.add(key);
          setSaves((s) => ({ ...s, [key]: { state: "error", message: [result.message, ...result.issues.map((i) => i.message)].join(" ") } }));
          return;
        }
        versions.current[key] = result.data.rowVersion;
        statusAfter = result.data.status;
        setSaves((s) => ({ ...s, [key]: { state: "saved", at: result.data.answeredAt } }));
      } while (again.current.delete(key));
      inFlight.current.delete(key);
      if (statusAfter !== status) router.refresh();
    },
    [assessmentId, status, router],
  );

  const schedule = (key: string) => {
    const existing = timers.current[key];
    if (existing) clearTimeout(existing);
    timers.current[key] = setTimeout(() => void save(key), SAVE_DELAY_MS);
  };
  const setAnswer = (key: string, value: AnswerValue | null) => {
    const next: Record<string, AnswerValue | null | undefined> = { ...latest.current.answers };
    if (value === null) delete next[key];
    else next[key] = value;
    latest.current = { ...latest.current, answers: next };
    setAnswers(next);
    schedule(key);
  };
  const setNote = (key: string, note: string) => {
    latest.current = { ...latest.current, notes: { ...latest.current.notes, [key]: note } };
    setNotes(latest.current.notes);
    schedule(key);
  };

  const ev = useMemo(() => {
    try {
      return evaluateAnswers({ questions: logic, answers });
    } catch {
      return null;
    }
  }, [logic, answers]);
  const issues = useMemo(
    () => (submission ? submissionIssues({ ...submission, questions: logic, answers, linkedEvidenceIds: new Set(evidence.map((e) => e.id)) }) : []),
    [submission, logic, answers, evidence],
  );
  if (!ev) return <Alert tone="error">This template version cannot be evaluated. Ask the template owner to check its conditions.</Alert>;
  const state = new Map(ev.questions.map((s) => [s.key, s]));
  const byKey = new Map(logic.map((q) => [q.key, q]));
  const hidden = ev.questions.filter((s) => !s.visible).length;

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_20rem]" data-testid="assessment-questionnaire">
      <div className="space-y-4">
        {sections.map((s) => {
          const shown = s.questions.filter((q) => state.get(q.key)?.visible);
          return (
            <section key={s.key} className="panel space-y-3 p-3" aria-label={s.title} data-section={s.key}>
              <h3 className="font-semibold">
                <span className="font-mono text-xs">{s.key}</span> {s.title}
              </h3>
              {s.description && <p className="text-muted">{s.description}</p>}
              {shown.length === 0 && <p className="text-muted">No questions in this section are asked for the answers so far.</p>}
              {shown.map((pq) => {
                const q = byKey.get(pq.key);
                const st = state.get(pq.key);
                if (!q || !st) return null;
                const save = saves[q.key] ?? { state: "idle" };
                const problem = answerProblem(q, answers[q.key]);
                return (
                  <div key={q.key} className="space-y-1 border-t border-line pt-2" data-question={q.key}>
                    <AnswerField q={q} help={pq.helpText} expected={pq.evidenceDescription} value={answers[q.key] ?? null} required={st.required} disabled={!pq.canAnswer} evidence={evidence} onChange={(v) => setAnswer(q.key, v)} />
                    {pq.canAnswer && (
                      <div>
                        <label className="sr-only" htmlFor={`note-${q.key}`}>Note for {q.key}</label>
                        <input id={`note-${q.key}`} className="input" placeholder="Note (optional)" value={notes[q.key] ?? ""} onChange={(e) => setNote(q.key, e.target.value)} />
                      </div>
                    )}
                    {!pq.canAnswer && pq.response?.note && <p className="text-muted">Note: {pq.response.note}</p>}
                    <p className="text-xs text-muted">
                      Answered by {pq.answerer.name ?? "no one yet"} ({VIA[pq.answerer.via]})
                      {pq.response && !saves[q.key] && <>, last saved by {pq.response.answeredBy} on {new Date(pq.response.answeredAt).toLocaleString()}</>}
                    </p>
                    <p className="text-xs" aria-live="polite" data-testid={`save-${q.key}`}>
                      {save.state === "saving" && "Saving…"}
                      {save.state === "saved" && "Saved"}
                    </p>
                    {save.state === "error" && <Alert tone="error">{save.message} Reload the page to see the current answer before changing it again.</Alert>}
                    {problem ? <p className="error">{problem}</p> : st.missing && <p className="error">Required and not answered yet.</p>}
                  </div>
                );
              })}
            </section>
          );
        })}
      </div>
      <aside className="space-y-3">
        <div className="panel space-y-1 p-3" aria-live="polite">
          <p className="label">Current answers</p>
          <p data-testid="questionnaire-hidden">{hidden} question{hidden === 1 ? "" : "s"} not asked for these answers.</p>
          <p data-testid="questionnaire-missing">{ev.missing.length === 0 ? "Nothing required is missing." : `Required and missing: ${ev.missing.join(", ")}.`}</p>
          <p data-testid="questionnaire-score">
            Score so far: <span className="font-mono">{ev.score.value === null ? "not scored" : ev.score.value}</span>
          </p>
          <p className="hint">
            {ev.score.rule}. {SCORING_RULE_NOTE} {scoringLabel}
          </p>
        </div>
        {submission && (
          <div className="panel space-y-1 p-3" data-testid="submission-issues">
            <p className="label">Before submitting</p>
            {issues.length === 0 ? (
              <p>Nothing stops submission.</p>
            ) : (
              <ul className="list-disc space-y-1 pl-5">
                {issues.map((i) => <li key={`${i.path}-${i.message}`}>{i.message}</li>)}
              </ul>
            )}
            <p className="hint">The server checks the same rules when the lead assessor submits.</p>
          </div>
        )}
      </aside>
    </div>
  );
}

function AnswerField({
  q,
  help,
  expected,
  value,
  required,
  disabled,
  evidence,
  onChange,
}: {
  q: LogicQuestion;
  help: string | null;
  expected: string | null;
  value: AnswerValue | null;
  required: boolean;
  disabled: boolean;
  evidence: { id: string; evidenceNumber: string; title: string }[];
  onChange: (v: AnswerValue | null) => void;
}) {
  const id = `ans-${q.key}`;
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
        <fieldset disabled={disabled}>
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
        <fieldset disabled={disabled}>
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
          <input id={id} type="number" disabled={disabled} min={q.min ?? undefined} max={q.max ?? undefined} className="input w-40" value={typeof value === "number" ? value : ""} onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))} />
          {q.type === "PERCENTAGE" && <span className="ml-1">%</span>}
        </div>
      );
    case "DATE":
      return (
        <div>
          <label htmlFor={id}>{title}</label>
          {hint}
          <input id={id} type="date" disabled={disabled} className="input w-48" value={typeof value === "string" ? value : ""} onChange={(e) => onChange(e.target.value || null)} />
        </div>
      );
    case "FREE_TEXT":
      return (
        <div>
          <label htmlFor={id}>{title}</label>
          {hint}
          <textarea id={id} rows={2} disabled={disabled} className="input" value={typeof value === "string" ? value : ""} onChange={(e) => onChange(e.target.value || null)} />
        </div>
      );
    case "FILE_ATTACHMENT":
    case "EVIDENCE_REQUIREMENT": {
      const selected = Array.isArray(value) ? value : [];
      const known = new Set(evidence.map((e) => e.id));
      const unlinked = selected.filter((x) => !known.has(x));
      return (
        <fieldset disabled={disabled}>
          <legend>{title}</legend>
          {hint}
          {expected && <p className="hint">Expected: {expected}</p>}
          {evidence.length === 0 ? (
            <p className="text-muted">No documents are linked to this assessment yet. Add them on the Evidence tab, then choose them here ({QUESTION_TYPE_LABEL[q.type].toLowerCase()}).</p>
          ) : (
            <div className="flex flex-col gap-1">
              {evidence.map((d) => (
                <label key={d.id} className="flex items-center gap-2">
                  <input type="checkbox" checked={selected.includes(d.id)} onChange={(e) => {
                    const next = e.target.checked ? [...selected, d.id] : selected.filter((x) => x !== d.id);
                    onChange(next.length ? next : null);
                  }} />
                  <span className="font-mono text-xs">{d.evidenceNumber}</span> {d.title}
                </label>
              ))}
            </div>
          )}
          {unlinked.length > 0 && <p className="error">{unlinked.length} attached document{unlinked.length === 1 ? " is" : "s are"} no longer linked to this assessment.</p>}
        </fieldset>
      );
    }
  }
}
