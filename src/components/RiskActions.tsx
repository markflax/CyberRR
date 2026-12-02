"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { assignOwnerAction, closeRiskAction, identifyRiskAction, reopenRiskAction, startAssessmentAction } from "@/app/(app)/actions";
import { Alert } from "@/components/ui";

interface Props {
  riskId: string;
  riskNumber: string;
  ownerId: string | null;
  ownerCandidates: { id: string; name: string; title: string | null }[];
  can: { edit: boolean; assignOwner: boolean; assess: boolean; close: boolean; reopen: boolean };
  /** What the workflow currently allows, decided on the server. */
  state: { canIdentify: boolean; canStartAssessment: boolean; hasDraft: boolean; closed: boolean; blockedReason: string | null };
}

export function RiskActions({ riskId, riskNumber, ownerId, ownerCandidates, can, state }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [assigning, setAssigning] = useState(false);
  const [owner, setOwner] = useState(ownerId ?? "");
  const [rationale, setRationale] = useState("");
  const [deciding, setDeciding] = useState(false);
  const [decision, setDecision] = useState("");

  const act = (fn: () => Promise<{ ok: boolean; message?: string } | undefined>) =>
    startTransition(async () => {
      setError(null);
      const result = await fn();
      if (result && !result.ok) setError(result.message ?? "The action failed.");
      else router.refresh();
    });

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {can.assignOwner && (
          <button type="button" className="btn" onClick={() => setAssigning((v) => !v)} aria-expanded={assigning}>
            {ownerId ? "Change owner" : "Assign owner"}
          </button>
        )}
        {can.edit && state.canIdentify && (
          <button type="button" className="btn" disabled={pending} onClick={() => act(() => identifyRiskAction(riskId))}>
            Move to Identified
          </button>
        )}
        {can.assess && state.hasDraft && (
          <Link className="btn btn-primary" href={`/risks/${riskNumber}/assess`}>
            Continue assessment
          </Link>
        )}
        {can.assess && !state.hasDraft && state.canStartAssessment && (
          <button type="button" className="btn btn-primary" disabled={pending} onClick={() => act(() => startAssessmentAction(riskId, riskNumber))}>
            {pending ? "Starting…" : "Start assessment"}
          </button>
        )}
        {can.edit && (
          <Link className="btn" href={`/risks/${riskNumber}/edit`}>
            Edit risk
          </Link>
        )}
        {(can.close || can.reopen) && (
          <button type="button" className="btn" onClick={() => setDeciding((v) => !v)} aria-expanded={deciding}>
            {can.close ? "Close risk" : "Reopen risk"}
          </button>
        )}
      </div>

      {state.blockedReason && (can.assess || can.edit || state.closed) && <p className="text-xs text-muted">{state.blockedReason}</p>}
      {error && <Alert tone="error">{error}</Alert>}

      {deciding && (can.close || can.reopen) && (
        <form
          className="panel grid gap-2 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            act(async () => {
              const result = await (can.close ? closeRiskAction : reopenRiskAction)(riskId, { rationale: decision });
              if (result.ok) {
                setDeciding(false);
                setDecision("");
                return result;
              }
              return { ok: false, message: [result.message, ...result.issues.map((i) => i.message)].join(" ") };
            });
          }}
        >
          <div>
            <label className="label" htmlFor="lifecycle-rationale">
              {can.close ? "Why the exposure no longer exists" : "Why this risk is being reopened"}
            </label>
            <textarea id="lifecycle-rationale" className="input" rows={2} required minLength={20} maxLength={2000} value={decision} onChange={(e) => setDecision(e.target.value)} />
            <p className="hint">
              {can.close
                ? "Close a risk only when the exposure has gone, for example the system was retired. A risk that still exists stays open, even if it is accepted. The risk and its history are kept."
                : "The risk returns to Assessment and counts as open exposure again. Its last approved rating is shown until a new assessment is approved."}
            </p>
          </div>
          <div>
            <button type="submit" className="btn btn-primary" disabled={pending}>
              {can.close ? "Confirm close" : "Confirm reopen"}
            </button>
          </div>
        </form>
      )}

      {assigning && (
        <form
          className="panel grid gap-2 p-3 md:grid-cols-[1fr_1fr_auto]"
          onSubmit={(e) => {
            e.preventDefault();
            act(async () => {
              const result = await assignOwnerAction(riskId, { ownerId: owner, rationale });
              if (result.ok) setAssigning(false);
              return result;
            });
          }}
        >
          <div>
            <label className="label" htmlFor="assign-owner">
              Accountable business risk owner
            </label>
            <select id="assign-owner" className="input" value={owner} onChange={(e) => setOwner(e.target.value)} required>
              <option value="">Select an owner</option>
              {ownerCandidates.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.title ? ` — ${p.title}` : ""}
                </option>
              ))}
            </select>
            <p className="hint">Only people holding a Business Risk Owner or Executive role are eligible.</p>
          </div>
          <div>
            <label className="label" htmlFor="assign-rationale">
              Rationale
            </label>
            <input id="assign-rationale" className="input" value={rationale} onChange={(e) => setRationale(e.target.value)} placeholder="Why this person is accountable" />
          </div>
          <div className="flex items-end">
            <button type="submit" className="btn btn-primary" disabled={pending || !owner}>
              Save owner
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
