import { Badge } from "@/components/ui";
import { QUESTION_TYPE_LABEL, SEVERITY_LABEL } from "@/lib/assessment-templates";
import { describeCondition, type ChoiceOption, type Condition, type ScoringConfig } from "@/lib/template-logic";
import type { FindingSeverity, QuestionType } from "@/generated/prisma/enums";

interface ViewQuestion {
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
  findingRules: { key: string; condition: Condition; severity: FindingSeverity; title: string; recommendation: string | null }[];
  controls: { code: string; name: string }[];
  hiddenControls: number;
}

function scoringText(q: ViewQuestion): string {
  const s = q.scoring;
  if (!s) return "Not scored";
  const w = `weight ${q.weight}`;
  if (s.kind === "yesNo") return `Yes ${s.yes}, No ${s.no}; ${w}`;
  if (s.kind === "choice") return `${q.options.map((o) => `${o.label} ${s.scores[o.value] ?? "not scored"}`).join(", ")}; ${w}`;
  return `${s.bands.map((b) => `${b.min} to ${b.max}: ${b.score}`).join("; ")}; ${w}`;
}

/** A version's content, read-only: every question with its conditions, scoring, finding rules and controls explained in words. */
export function TemplateContentView({ sections }: { sections: { key: string; title: string; description: string | null; questions: ViewQuestion[] }[] }) {
  const all = sections.flatMap((s) => s.questions);
  const labelOf = (key: string) => {
    const q = all.find((x) => x.key === key);
    return q ? `${key} "${q.prompt.length > 60 ? `${q.prompt.slice(0, 57)}…` : q.prompt}"` : key;
  };
  const optionLabel = (key: string, value: string) => all.find((x) => x.key === key)?.options.find((o) => o.value === value)?.label ?? value;
  return (
    <div className="space-y-3" data-testid="template-content">
      {sections.map((s) => (
        <section key={s.key} className="panel" aria-label={s.title}>
          <div className="panel-title">{s.title}</div>
          {s.description && <p className="px-3 pt-2 text-muted">{s.description}</p>}
          <ol className="divide-y divide-line">
            {s.questions.map((q) => (
              <li key={q.key} className="space-y-1 px-3 py-2" data-question={q.key}>
                <p>
                  <span className="font-mono text-xs">{q.key}</span> {q.prompt} <Badge className="border-line">{QUESTION_TYPE_LABEL[q.type]}</Badge>
                  {q.mandatory && <Badge className="ml-1 border-line">Mandatory</Badge>}
                </p>
                {q.helpText && <p className="text-muted">{q.helpText}</p>}
                <dl className="grid grid-cols-[9rem_1fr] gap-x-2 text-xs">
                  {q.options.length > 0 && (
                    <>
                      <dt className="text-muted">Options</dt>
                      <dd>{q.options.map((o) => o.label).join(" · ")}</dd>
                    </>
                  )}
                  {(q.minValue !== null || q.maxValue !== null) && (
                    <>
                      <dt className="text-muted">Range</dt>
                      <dd>{q.minValue ?? "no minimum"} to {q.maxValue ?? "no maximum"}</dd>
                    </>
                  )}
                  {q.evidenceDescription && (
                    <>
                      <dt className="text-muted">Evidence expected</dt>
                      <dd>{q.evidenceDescription}</dd>
                    </>
                  )}
                  <dt className="text-muted">Asked when</dt>
                  <dd>{q.showWhen ? describeCondition(q.showWhen, labelOf, optionLabel) : "Always"}</dd>
                  {q.requireWhen && (
                    <>
                      <dt className="text-muted">Required when</dt>
                      <dd>{describeCondition(q.requireWhen, labelOf, optionLabel)}</dd>
                    </>
                  )}
                  <dt className="text-muted">Scoring</dt>
                  <dd>{scoringText(q)}</dd>
                  {q.findingRules.length > 0 && (
                    <>
                      <dt className="text-muted">Finding rules</dt>
                      <dd>
                        <ul>
                          {q.findingRules.map((f) => (
                            <li key={f.key}>
                              {SEVERITY_LABEL[f.severity]}: {f.title}, when {describeCondition(f.condition, labelOf, optionLabel)}
                              {f.recommendation && <span className="text-muted">. {f.recommendation}</span>}
                            </li>
                          ))}
                        </ul>
                      </dd>
                    </>
                  )}
                  {(q.controls.length > 0 || q.hiddenControls > 0) && (
                    <>
                      <dt className="text-muted">Controls</dt>
                      <dd>
                        {q.controls.map((c) => `${c.code} ${c.name}`).join(", ")}
                        {q.hiddenControls > 0 && <span className="text-muted">{q.controls.length > 0 ? "; " : ""}{q.hiddenControls} not visible to you</span>}
                      </dd>
                    </>
                  )}
                </dl>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
