"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import {
  decideAssessmentConfigAction,
  proposeFindingDefaultChangeAction,
  proposePrioritizationChangeAction,
  proposeScoringModelSelectionAction,
} from "@/app/(app)/actions";
import { Alert, Panel } from "@/components/ui";
import { fmtDateTime, label } from "@/lib/format";
type Overview = Awaited<ReturnType<typeof import("@/server/domains/assessment-config/service").getConfigurationOverview>>;

export function AssessmentConfigurationClient({
  data,
  canEdit,
  canApprove,
  userId,
}: {
  data: Overview;
  canEdit: boolean;
  canApprove: boolean;
  userId: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const weights = data.activePrioritizationWeights;

  function onPropose(action: (input: unknown) => Promise<{ ok: boolean; message?: string; data?: unknown }>, input: unknown) {
    start(async () => {
      setError(null);
      setMessage(null);
      const result = await action(input);
      if (!result.ok) {
        setError(result.message ?? "The proposal was refused.");
        return;
      }
      setMessage("Proposal recorded. A different person must approve it before it takes effect.");
      router.refresh();
    });
  }

  const decide = (kind: "scoringModel" | "prioritization" | "findingDefault", id: string, decision: "APPROVE" | "REJECT", rationale: string) => {
    start(async () => {
      const result = await decideAssessmentConfigAction(kind, id, { decision, rationale });
      if (!result.ok) setError(result.message ?? "Decision refused.");
      else router.refresh();
    });
  };

  return (
    <div className="mt-3 space-y-3">
      {message && <Alert tone="success">{message}</Alert>}
      {error && <Alert tone="error">{error}</Alert>}

      {(data.pending.model || data.pending.prioritization || data.pending.findingDefault) && (
        <Panel title="Awaiting a decision">
          <ul className="divide-y divide-line">
            {data.pending.model && (
              <PendingRow
                title={`Scoring model → ${data.pending.model.scoringModel.name}`}
                proposerId={data.pending.model.createdById}
                proposerName={data.pending.model.createdBy?.name}
                userId={userId}
                canApprove={canApprove}
                pending={pending}
                onDecide={(d, r) => decide("scoringModel", data.pending.model!.id, d, r)}
              />
            )}
            {data.pending.prioritization && (
              <PendingRow
                title={`Prioritization v${data.pending.prioritization.version}`}
                proposerId={data.pending.prioritization.createdById}
                proposerName={data.pending.prioritization.createdBy?.name}
                userId={userId}
                canApprove={canApprove}
                pending={pending}
                onDecide={(d, r) => decide("prioritization", data.pending.prioritization!.id, d, r)}
              />
            )}
            {data.pending.findingDefault && (
              <PendingRow
                title={`Finding default severity v${data.pending.findingDefault.version}`}
                proposerId={data.pending.findingDefault.createdById}
                proposerName={data.pending.findingDefault.createdBy?.name}
                userId={userId}
                canApprove={canApprove}
                pending={pending}
                onDecide={(d, r) => decide("findingDefault", data.pending.findingDefault!.id, d, r)}
              />
            )}
          </ul>
        </Panel>
      )}

      <Panel title="Active scoring model for new risk assessments">
        <p className="p-3">
          {data.activeScoringModel?.name ?? "Not set"} ({data.activeScoringModel?.matrixSize ? label(data.activeScoringModel.matrixSize) : "unknown"})
        </p>
        {canEdit && !data.pending.model && (
          <form
            className="space-y-2 border-t border-line p-3"
            onSubmit={(e: FormEvent<HTMLFormElement>) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              onPropose(proposeScoringModelSelectionAction, {
                scoringModelId: f.get("scoringModelId"),
                changeSummary: f.get("changeSummary"),
                rationale: f.get("rationale"),
              });
            }}
          >
            <label className="label" htmlFor="scoringModelId">Propose a different model</label>
            <select id="scoringModelId" name="scoringModelId" className="input" required>
              {data.models
                .filter((m) => m.id !== data.activeScoringModel?.id)
                .map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
            </select>
            <textarea name="changeSummary" className="input" rows={2} required placeholder="Change summary (10+ characters)" />
            <textarea name="rationale" className="input" rows={2} required placeholder="Rationale (20+ characters)" />
            <button type="submit" className="btn btn-primary" disabled={pending}>Propose model change</button>
          </form>
        )}
      </Panel>

      <Panel title="Treatment prioritization weights">
        <p className="p-3 text-sm text-muted">Rule-based priority for treatment planning. Residual scores are unchanged.</p>
        <dl className="grid gap-1 p-3 sm:grid-cols-2">
          {Object.entries(weights)
            .filter(([k]) => !k.startsWith("band"))
            .map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs uppercase text-muted">{k}</dt>
                <dd className="tabular-nums">{v}</dd>
              </div>
            ))}
        </dl>
        {canEdit && !data.pending.prioritization && (
          <form
            className="space-y-2 border-t border-line p-3"
            onSubmit={(e: FormEvent<HTMLFormElement>) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              onPropose(proposePrioritizationChangeAction, {
                weights: { riskVelocity: Number(f.get("riskVelocity")) },
                changeSummary: f.get("changeSummary"),
                rationale: f.get("rationale"),
              });
            }}
          >
            <label className="label" htmlFor="riskVelocity">Propose higher risk velocity weight</label>
            <input id="riskVelocity" name="riskVelocity" type="number" className="input" defaultValue={Math.min(40, weights.riskVelocity + 5)} min={0} />
            <textarea name="changeSummary" className="input" rows={2} required placeholder="Change summary" />
            <textarea name="rationale" className="input" rows={2} required placeholder="Rationale" />
            <button type="submit" className="btn btn-primary" disabled={pending}>Propose prioritization change</button>
          </form>
        )}
      </Panel>

      <Panel title="Generated finding default severity">
        <p className="p-3">{label(data.findingDefaults.find((f) => f.isActive)?.defaultSeverity ?? "MODERATE")}</p>
        {canEdit && !data.pending.findingDefault && (
          <form
            className="space-y-2 border-t border-line p-3"
            onSubmit={(e: FormEvent<HTMLFormElement>) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              onPropose(proposeFindingDefaultChangeAction, {
                defaultSeverity: f.get("defaultSeverity"),
                changeSummary: f.get("changeSummary"),
                rationale: f.get("rationale"),
              });
            }}
          >
            <select name="defaultSeverity" className="input" defaultValue="HIGH">
              {["LOW", "MODERATE", "HIGH", "CRITICAL"].map((s) => (
                <option key={s} value={s}>{label(s)}</option>
              ))}
            </select>
            <textarea name="changeSummary" className="input" rows={2} required placeholder="Change summary" />
            <textarea name="rationale" className="input" rows={2} required placeholder="Rationale" />
            <button type="submit" className="btn btn-primary" disabled={pending}>Propose finding default change</button>
          </form>
        )}
      </Panel>
    </div>
  );
}

function PendingRow({
  title,
  proposerId,
  proposerName,
  userId,
  canApprove,
  pending,
  onDecide,
}: {
  title: string;
  proposerId: string | null;
  proposerName?: string | null;
  userId: string;
  canApprove: boolean;
  pending: boolean;
  onDecide: (decision: "APPROVE" | "REJECT", rationale: string) => void;
}) {
  const [rationale, setRationale] = useState("");
  return (
    <li className="space-y-2 px-3 py-3">
      <div className="font-medium">{title}</div>
      <p className="text-sm text-muted">Proposed by {proposerName ?? "unknown"} · {fmtDateTime(new Date())}</p>
      {proposerId === userId ? (
        <p className="text-sm text-muted">You proposed this change. A different person must approve or reject it.</p>
      ) : canApprove ? (
        <div className="space-y-2">
          <textarea className="input" rows={2} value={rationale} onChange={(e) => setRationale(e.target.value)} placeholder="Decision rationale" />
          <div className="flex gap-2">
            <button type="button" className="btn btn-primary" disabled={pending || rationale.length < 10} onClick={() => onDecide("APPROVE", rationale)}>Approve</button>
            <button type="button" className="btn" disabled={pending || rationale.length < 10} onClick={() => onDecide("REJECT", rationale)}>Reject</button>
          </div>
        </div>
      ) : null}
    </li>
  );
}