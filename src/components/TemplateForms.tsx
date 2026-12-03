"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createTemplateAction, decideTemplateStepAction, submitTemplateAction, templatePreviewAction, templateQuestionAction, templateRuleAction, templateSectionAction, withdrawTemplateAction } from "@/app/(app)/actions";
import { Field, Panel } from "@/components/ui";
import { ASSESSMENT_TYPE_LABEL, QUESTION_TYPE_LABEL } from "@/lib/template";

export function TemplateCreateForm({ types }: { types: { value: string; label: string }[] }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [assessmentType, setAssessmentType] = useState(types[0]?.value ?? "ENTERPRISE_CYBER");
  const [message, setMessage] = useState<string | null>(null);
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        const r = await createTemplateAction({ name, assessmentType, description: "Draft template" });
        if (r.ok) router.push(`/assessments/templates/${r.data.id}`);
        else setMessage(r.message);
      }}
    >
      <Field name="Name"><input className="input w-full" value={name} onChange={(e) => setName(e.target.value)} required minLength={3} /></Field>
      <Field name="Assessment type">
        <select className="input w-full" value={assessmentType} onChange={(e) => setAssessmentType(e.target.value)}>
          {types.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
      </Field>
      {message && <p className="text-danger">{message}</p>}
      <button className="btn btn-primary" type="submit">Create template</button>
    </form>
  );
}

export function TemplateSubmitButton({ templateId, rowVersion, contentSha256, disabled }: { templateId: string; rowVersion: number; contentSha256: string; disabled?: boolean }) {
  const [message, setMessage] = useState<string | null>(null);
  return (
    <div>
      <button
        className="btn btn-primary"
        type="button"
        disabled={disabled}
        data-testid="template-submit"
        onClick={async () => {
          const r = await submitTemplateAction(templateId, { rowVersion, contentSha256 });
          if (!r.ok) setMessage(r.message);
          else window.location.reload();
        }}
      >
        Submit for approval
      </button>
      {message && <p className="text-danger">{message}</p>}
    </div>
  );
}

export function TemplateWithdrawForm({ templateId, rowVersion }: { templateId: string; rowVersion: number }) {
  const [reason, setReason] = useState("");
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        await withdrawTemplateAction(templateId, { rowVersion, reason });
        window.location.reload();
      }}
    >
      <Field name="Reason"><textarea className="input w-full" value={reason} onChange={(e) => setReason(e.target.value)} required minLength={10} /></Field>
      <button className="btn" type="submit">Withdraw</button>
    </form>
  );
}

export function TemplateStepDecision({ stepId, recordVersionId, contentSha256 }: { stepId: string; recordVersionId: string; contentSha256: string }) {
  const [rationale, setRationale] = useState("");
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        await decideTemplateStepAction({ stepId, recordVersionId, contentSha256, decision: "APPROVE", rationale });
        window.location.reload();
      }}
    >
      <Field name="Rationale"><textarea className="input w-full" value={rationale} onChange={(e) => setRationale(e.target.value)} required minLength={10} /></Field>
      <button className="btn btn-primary" type="submit">Approve</button>
    </form>
  );
}

export function TemplateSectionForm({ templateId, nextOrder }: { templateId: string; nextOrder: number }) {
  const [title, setTitle] = useState("New section");
  return (
    <form
      className="flex gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        await templateSectionAction(templateId, "create", { title, description: "", sortOrder: nextOrder, rowVersion: 1 });
        window.location.reload();
      }}
    >
      <input className="input" aria-label="Section title" value={title} onChange={(e) => setTitle(e.target.value)} />
      <button className="btn" type="submit">Add section</button>
    </form>
  );
}

export function TemplateQuestionForm({ templateId, sectionId, nextOrder }: { templateId: string; sectionId: string; nextOrder: number }) {
  const [prompt, setPrompt] = useState("New question");
  return (
    <form
      className="stack"
      data-testid="add-question-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const key = `q_${nextOrder}`;
        await templateQuestionAction(templateId, sectionId, "create", { questionKey: key, prompt, helpText: "", questionType: "YES_NO", sortOrder: nextOrder, isMandatory: true, rowVersion: 1 });
        window.location.reload();
      }}
    >
      <Field name="Question"><input className="input w-full" value={prompt} onChange={(e) => setPrompt(e.target.value)} /></Field>
      <button className="btn" type="submit">Add question</button>
    </form>
  );
}

export function TemplatePreviewPanel({ templateId, questions }: { templateId: string; questions: { questionKey: string; prompt: string }[] }) {
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [result, setResult] = useState<{ visibleQuestions: string[]; score: number } | null>(null);
  return (
    <Panel title="Preview">
      <div className="space-y-3" data-testid="template-preview">
        {questions.map((q) => (
          <Field key={q.questionKey} name={q.prompt}>
            <select
              className="input"
              value={answers[q.questionKey] === true ? "yes" : answers[q.questionKey] === false ? "no" : ""}
              onChange={(e) => setAnswers({ ...answers, [q.questionKey]: e.target.value === "yes" })}
            >
              <option value="">Choose…</option>
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </select>
          </Field>
        ))}
        <button
          className="btn"
          type="button"
          onClick={async () => {
            const r = await templatePreviewAction(templateId, { answers });
            if (r.ok) setResult(r.data);
          }}
        >
          Run preview
        </button>
        {result && (
          <p data-testid="preview-result">
            Visible questions: {result.visibleQuestions.join(", ") || "none"} · Score: {result.score}
          </p>
        )}
      </div>
    </Panel>
  );
}

export function TemplateRuleForm({ templateId, questions }: { templateId: string; questions: { id: string; questionKey: string; prompt: string }[] }) {
  const [targetId, setTargetId] = useState(questions[0]?.id ?? "");
  const [followUpId, setFollowUpId] = useState(questions[1]?.id ?? "");
  return (
    <form
      className="stack"
      data-testid="conditional-rule-form"
      onSubmit={async (e) => {
        e.preventDefault();
        await templateRuleAction(templateId, "create", {
          kind: "FOLLOW_UP",
          targetQuestionId: targetId,
          followUpQuestionId: followUpId,
          condition: { op: "eq", questionKey: questions.find((q) => q.id === targetId)?.questionKey, value: false },
        });
        window.location.reload();
      }}
    >
      <Field name="When this question is answered No">
        <select className="input w-full" value={targetId} onChange={(e) => setTargetId(e.target.value)}>
          {questions.map((q) => <option key={q.id} value={q.id}>{q.questionKey}: {q.prompt}</option>)}
        </select>
      </Field>
      <Field name="Show follow-up question">
        <select className="input w-full" value={followUpId} onChange={(e) => setFollowUpId(e.target.value)}>
          {questions.map((q) => <option key={q.id} value={q.id}>{q.questionKey}: {q.prompt}</option>)}
        </select>
      </Field>
      <button className="btn" type="submit">Save conditional rule</button>
    </form>
  );
}

export const assessmentTypeOptions = () => Object.entries(ASSESSMENT_TYPE_LABEL).map(([value, label]) => ({ value, label }));
export const questionTypeOptions = () => Object.entries(QUESTION_TYPE_LABEL).map(([value, label]) => ({ value, label }));