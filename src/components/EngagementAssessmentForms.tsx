"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  assignEngagementAction,
  createEngagementAction,
  decideEngagementStepAction,
  saveEngagementResponseAction,
  submitEngagementAction,
  updateEngagementAction,
  withdrawEngagementAction,
} from "@/app/(app)/actions";
import { Field, Panel } from "@/components/ui";

export function EngagementCreatePanel({ templates }: { templates: { id: string; label: string; assessmentType: string }[] }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? "");
  const [message, setMessage] = useState<string | null>(null);
  if (templates.length === 0) return null;
  return (
    <Panel title="Start an assessment">
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const r = await createEngagementAction({ title, templateId });
          if (r.ok) router.push(`/assessments/${r.data.assessmentNumber}`);
          else setMessage(r.message);
        }}
      >
        <Field name="Title">
          <input className="input w-full" value={title} onChange={(e) => setTitle(e.target.value)} required minLength={3} data-testid="engagement-create-title" />
        </Field>
        <Field name="Published template">
          <select className="input w-full" value={templateId} onChange={(e) => setTemplateId(e.target.value)} data-testid="engagement-create-template">
            {templates.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
        </Field>
        {message && <p className="text-danger">{message}</p>}
        <button className="btn btn-primary" type="submit">Create assessment</button>
      </form>
    </Panel>
  );
}

export function EngagementMetadataForm({
  assessmentNumber,
  rowVersion,
  scopeStatement,
  executiveSummary,
}: {
  assessmentNumber: string;
  rowVersion: number;
  scopeStatement: string;
  executiveSummary: string;
}) {
  const router = useRouter();
  const [scope, setScope] = useState(scopeStatement);
  const [summary, setSummary] = useState(executiveSummary);
  const [message, setMessage] = useState<string | null>(null);
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        const r = await updateEngagementAction(assessmentNumber, { rowVersion, scopeStatement: scope, executiveSummary: summary });
        if (!r.ok) setMessage(r.message);
        else router.refresh();
      }}
    >
      <Field name="Scope statement"><textarea className="input w-full" value={scope} onChange={(e) => setScope(e.target.value)} rows={3} /></Field>
      <Field name="Executive summary"><textarea className="input w-full" value={summary} onChange={(e) => setSummary(e.target.value)} rows={4} /></Field>
      {message && <p className="text-danger">{message}</p>}
      <button className="btn" type="submit">Save metadata</button>
    </form>
  );
}

export function EngagementQuestionForm({
  assessmentNumber,
  questionKey,
  prompt,
  questionType,
  initialValue,
}: {
  assessmentNumber: string;
  questionKey: string;
  prompt: string;
  questionType: string;
  initialValue: unknown;
}) {
  const router = useRouter();
  const [value, setValue] = useState(initialValue === true ? "yes" : initialValue === false ? "no" : "");
  const [message, setMessage] = useState<string | null>(null);
  return (
    <form
      className="stack border-t border-line pt-2"
      data-question={questionKey}
      onSubmit={async (e) => {
        e.preventDefault();
        const parsed = questionType === "YES_NO" ? value === "yes" : value;
        const r = await saveEngagementResponseAction(assessmentNumber, { questionKey, value: parsed });
        if (!r.ok) setMessage(r.message);
        else {
          setMessage("Saved.");
          router.refresh();
        }
      }}
    >
      <p className="font-medium">{prompt}</p>
      {questionType === "YES_NO" ? (
        <select className="input" value={String(value)} onChange={(e) => setValue(e.target.value)} aria-label={prompt}>
          <option value="">Choose…</option>
          <option value="yes">Yes</option>
          <option value="no">No</option>
        </select>
      ) : (
        <textarea className="input w-full" value={String(value ?? "")} onChange={(e) => setValue(e.target.value)} rows={2} aria-label={prompt} />
      )}
      {message && <p className={message === "Saved." ? "text-muted text-sm" : "text-danger text-sm"}>{message}</p>}
      <button className="btn h-8" type="submit">Save answer</button>
    </form>
  );
}

export function EngagementSubmitButton({ assessmentNumber, rowVersion, contentSha256, disabled }: { assessmentNumber: string; rowVersion: number; contentSha256: string; disabled?: boolean }) {
  const [message, setMessage] = useState<string | null>(null);
  return (
    <div>
      <button
        className="btn btn-primary"
        type="button"
        disabled={disabled}
        data-testid="engagement-submit"
        onClick={async () => {
          const r = await submitEngagementAction(assessmentNumber, { rowVersion, contentSha256 });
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

export function EngagementStepDecision({ stepId, recordVersionId, contentSha256 }: { stepId: string; recordVersionId: string; contentSha256: string }) {
  const [rationale, setRationale] = useState("");
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        const r = await decideEngagementStepAction({ stepId, recordVersionId, contentSha256, decision: "APPROVE", rationale });
        if (!r.ok) alert(r.message);
        else window.location.reload();
      }}
    >
      <Field name="Rationale"><textarea className="input w-full" value={rationale} onChange={(e) => setRationale(e.target.value)} required minLength={10} /></Field>
      <button className="btn btn-primary" type="submit">Approve</button>
    </form>
  );
}

export function EngagementAssignForm({ assessmentNumber, rowVersion, people }: { assessmentNumber: string; rowVersion: number; people: { id: string; name: string }[] }) {
  const [assigneeId, setAssigneeId] = useState(people[0]?.id ?? "");
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        await assignEngagementAction(assessmentNumber, { rowVersion, assigneeId });
        window.location.reload();
      }}
    >
      <Field name="Assignee">
        <select className="input w-full" value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </Field>
      <button className="btn" type="submit">Assign whole assessment</button>
    </form>
  );
}

export function EngagementWithdrawForm({ assessmentNumber, rowVersion }: { assessmentNumber: string; rowVersion: number }) {
  const [reason, setReason] = useState("");
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        await withdrawEngagementAction(assessmentNumber, { rowVersion, reason });
        window.location.reload();
      }}
    >
      <Field name="Reason"><textarea className="input w-full" value={reason} onChange={(e) => setReason(e.target.value)} required minLength={10} /></Field>
      <button className="btn" type="submit">Withdraw</button>
    </form>
  );
}