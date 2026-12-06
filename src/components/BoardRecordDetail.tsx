"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef } from "react";
import { decideBoardStepAction, submitBoardRecordAction, updateBoardRecordDraftAction } from "@/app/(app)/actions";
import { Alert, Panel } from "@/components/ui";
import type { BoardContent } from "@/server/domains/board/rules";

interface WorkflowStep {
  id: string;
  key: string;
  label: string;
  status: string;
  recordVersionId?: string;
  contentSha256?: string;
}

export function BoardRecordDetail({
  boardNumber,
  status,
  rowVersion,
  managementActions,
  decisionsRequiringAttention,
  preview,
  published,
  submitContentSha256,
  canPrepare,
  canApprove,
  pendingStep,
}: {
  boardNumber: string;
  status: string;
  rowVersion: number;
  managementActions: string;
  decisionsRequiringAttention: string;
  preview: BoardContent | null;
  published: BoardContent | null;
  submitContentSha256: string | null;
  canPrepare: boolean;
  canApprove: boolean;
  pendingStep: WorkflowStep | null;
}) {
  const view = published ?? preview;
  const router = useRouter();
  const [draftState, draftAction, draftPending] = useActionState(updateBoardRecordDraftAction.bind(null, boardNumber), null);
  const [submitState, submitAction, submitPending] = useActionState(submitBoardRecordAction.bind(null, boardNumber), null);
  const [decideState, decideAction, decidePending] = useActionState(decideBoardStepAction, null);
  const draftWasPending = useRef(false);
  useEffect(() => {
    if (draftPending) draftWasPending.current = true;
    if (draftWasPending.current && !draftPending && draftState === null) {
      draftWasPending.current = false;
      router.refresh();
    }
  }, [draftPending, draftState, router]);

  const error = draftState ?? submitState ?? decideState;

  return (
    <div className="flex flex-col gap-3">
      {error && <Alert tone="error">{error.message}</Alert>}

      {status === "DRAFT" && canPrepare && (
        <Panel title="Narrative topics (required before submission)">
          <form action={draftAction} className="flex flex-col gap-3 px-3 py-3">
            <input type="hidden" name="rowVersion" value={rowVersion} />
            <div>
              <label htmlFor="managementActions" className="label">
                Management actions
              </label>
              <textarea id="managementActions" name="managementActions" className="input w-full min-h-24" defaultValue={managementActions} required />
            </div>
            <div>
              <label htmlFor="decisionsRequiringAttention" className="label">
                Decisions requiring board attention
              </label>
              <textarea id="decisionsRequiringAttention" name="decisionsRequiringAttention" className="input w-full min-h-24" defaultValue={decisionsRequiringAttention} required />
            </div>
            <button type="submit" className="btn btn-secondary w-fit" disabled={draftPending}>
              {draftPending ? "Saving…" : "Save draft"}
            </button>
          </form>
          {submitContentSha256 && (
            <form action={submitAction} className="border-t border-border px-3 py-3">
              <input type="hidden" name="rowVersion" value={rowVersion} />
              <input type="hidden" name="contentSha256" value={submitContentSha256} />
              <p className="text-sm text-muted mb-2">Submit locks the snapshot-derived topics and sends the record for approval.</p>
              <button type="submit" className="btn btn-primary w-fit" disabled={submitPending}>
                {submitPending ? "Submitting…" : "Submit for approval"}
              </button>
            </form>
          )}
        </Panel>
      )}

      {status === "IN_REVIEW" && canApprove && pendingStep && pendingStep.recordVersionId && pendingStep.contentSha256 && (
        <Panel title="Pending approval">
          <form action={decideAction} className="flex flex-col gap-3 px-3 py-3">
            <input type="hidden" name="stepId" value={pendingStep.id} />
            <input type="hidden" name="recordVersionId" value={pendingStep.recordVersionId} />
            <input type="hidden" name="contentSha256" value={pendingStep.contentSha256} />
            <p className="text-sm">{pendingStep.label}</p>
            <label className="label" htmlFor="board-rationale">
              Decision rationale
            </label>
            <textarea id="board-rationale" name="rationale" className="input w-full" required minLength={3} />
            <div className="flex gap-2">
              <button type="submit" name="decision" value="APPROVE" className="btn btn-primary" disabled={decidePending}>
                Approve
              </button>
              <button type="submit" name="decision" value="RETURN" className="btn btn-secondary" disabled={decidePending}>
                Return
              </button>
            </div>
          </form>
        </Panel>
      )}

      {view && (
        <Panel title="Board topics">
          <p className="px-3 pt-3 text-sm text-muted">
            Source snapshot: {view.snapshot.label} (metrics {view.snapshot.metricsVersion}). Figures are frozen at capture; they are not live data.
          </p>
          <ol className="divide-y divide-border">
            {view.topics.map((topic) => (
              <li key={topic.key} className="px-3 py-3">
                <h3 className="font-medium">{topic.label}</h3>
                {topic.summary && <p className="mt-1 text-sm whitespace-pre-wrap">{topic.summary}</p>}
                {topic.figures.length > 0 && (
                  <ul className="mt-2 text-sm list-disc pl-5">
                    {topic.figures.map((f) => (
                      <li key={f.label}>
                        {f.label}: {f.value}
                      </li>
                    ))}
                  </ul>
                )}
                {topic.risks && topic.risks.length > 0 && (
                  <ul className="mt-2 text-sm list-disc pl-5">
                    {topic.risks.map((r) => (
                      <li key={r.riskNumber}>
                        {r.riskNumber} {r.title}
                        {r.residualRating ? ` (${r.residualRating}${r.residualScore != null ? `, ${r.residualScore}` : ""})` : ""}
                      </li>
                    ))}
                  </ul>
                )}
                {topic.unavailableReason && <p className="mt-2 text-sm text-muted">{topic.unavailableReason}</p>}
              </li>
            ))}
          </ol>
        </Panel>
      )}
    </div>
  );
}