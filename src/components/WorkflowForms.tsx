"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition } from "react";
import { decideWorkflowDefinitionAction, proposeWorkflowDefinitionAction } from "@/app/(app)/actions";
import { Alert } from "@/components/ui";

/** Propose a new version of an approval workflow. It takes effect only when someone else approves it. */
export function WorkflowProposalForm({ recordType, initialDefinition }: { recordType: string; initialDefinition: string }) {
  const [state, formAction, pending] = useActionState(proposeWorkflowDefinitionAction, null);
  const issue = (path: string) => state?.issues.filter((i) => i.path === path).map((i) => i.message);
  const definitionIssues = issue("definition") ?? [];
  const summaryIssues = issue("changeSummary") ?? [];
  return (
    <form action={formAction} className="space-y-3 p-3" noValidate aria-label="Propose a workflow change">
      <input type="hidden" name="recordType" value={recordType} />
      {state && <Alert tone="error">{state.message}</Alert>}
      <div>
        <label className="label" htmlFor={`definition-${recordType}`}>Definition (JSON)</label>
        <textarea
          id={`definition-${recordType}`}
          name="definition"
          rows={18}
          className="input font-mono text-xs"
          defaultValue={initialDefinition}
          aria-invalid={definitionIssues.length > 0}
          aria-describedby={`definition-${recordType}-msg`}
        />
        <div id={`definition-${recordType}-msg`}>
          {definitionIssues.length > 0 ? (
            <ul className="error ml-5 list-disc">{definitionIssues.map((m) => <li key={m}>{m}</li>)}</ul>
          ) : (
            <p className="hint">Stages run in order; steps in a stage run in parallel. A step may carry a condition on the record&apos;s facts. Checked against the schema before it is saved.</p>
          )}
        </div>
      </div>
      <div>
        <label className="label" htmlFor={`summary-${recordType}`}>Summary of the change</label>
        <textarea id={`summary-${recordType}`} name="changeSummary" rows={2} className="input" aria-invalid={summaryIssues.length > 0} aria-describedby={`summary-${recordType}-msg`} />
        <p id={`summary-${recordType}-msg`} className={summaryIssues.length > 0 ? "error" : "hint"}>{summaryIssues[0] ?? "Required, at least 10 characters. Shown to the approver and kept with the version."}</p>
      </div>
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? "Proposing…" : "Propose for approval"}
      </button>
    </form>
  );
}

/** Approve or reject a proposed workflow version. The server refuses the proposer. */
export function WorkflowDecisionForm({ versionId, version }: { versionId: string; version: number }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [decision, setDecision] = useState<"APPROVE" | "REJECT" | "">("");
  const [rationale, setRationale] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="space-y-2 p-3"
      aria-label={`Decide workflow version ${version}`}
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          setError(null);
          const result = await decideWorkflowDefinitionAction(versionId, { decision, rationale });
          if (!result.ok) setError([result.message, ...result.issues.map((i) => i.message)].join(" "));
          else router.refresh();
        });
      }}
    >
      <fieldset>
        <legend className="label">Decision</legend>
        <div className="flex gap-4">
          <label className="flex items-center gap-2">
            <input type="radio" name={`wf-decision-${versionId}`} checked={decision === "APPROVE"} onChange={() => setDecision("APPROVE")} />
            Approve and activate
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name={`wf-decision-${versionId}`} checked={decision === "REJECT"} onChange={() => setDecision("REJECT")} />
            Reject
          </label>
        </div>
      </fieldset>
      <div>
        <label className="label" htmlFor={`wf-rationale-${versionId}`}>Rationale</label>
        <textarea id={`wf-rationale-${versionId}`} rows={2} className="input" value={rationale} onChange={(e) => setRationale(e.target.value)} />
        <p className="hint">Required, at least 20 characters. Runs already in progress keep the version they started with.</p>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn btn-primary" disabled={pending || !decision}>
        {pending ? "Recording…" : "Record decision"}
      </button>
    </form>
  );
}
