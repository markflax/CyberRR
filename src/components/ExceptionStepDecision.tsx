"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { decideExceptionStepAction } from "@/app/(app)/actions";
import { Alert } from "@/components/ui";
import type { ExceptionApprovalStepKind } from "@/generated/prisma/enums";

interface Props {
  exceptionId: string;
  exceptionNumber: string;
  rowVersion: number;
  step: { id: string; label: string; versionId: string; version: number; sha256: string };
  /** The latest expiration the approver may set: the requested date. Approvers can shorten, never lengthen. */
  requestedExpirationDate: string | null;
  kind: ExceptionApprovalStepKind;
}

/** Decide one approval step. The server re-checks authority, segregation of duties, the version and staleness. */
const APPROVE_LABEL: Record<ExceptionApprovalStepKind, string> = {
  SECURITY_CONCURRENCE: "Concur",
  RISK_ACCEPTANCE: "Accept the risk",
  TIER_APPROVAL: "Approve",
  EMERGENCY_APPROVAL: "Approve the emergency exception",
  RETROSPECTIVE_REVIEW: "Confirm the emergency authorization",
};

export function ExceptionStepDecision({ exceptionId, exceptionNumber, rowVersion, step, requestedExpirationDate, kind }: Props) {
  const acceptance = kind === "RISK_ACCEPTANCE" || kind === "EMERGENCY_APPROVAL";
  const retrospective = kind === "RETROSPECTIVE_REVIEW";
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [decision, setDecision] = useState<"APPROVE" | "REJECT" | "">("");
  const [rationale, setRationale] = useState("");
  const [conditions, setConditions] = useState("");
  const [expiry, setExpiry] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = (f: string) => `${f}-${step.id}`;

  const submit = () =>
    startTransition(async () => {
      setError(null);
      const result = await decideExceptionStepAction(exceptionId, {
        stepId: step.id,
        versionId: step.versionId,
        rowVersion,
        decision,
        rationale,
        conditions,
        approvedExpirationDate: decision === "APPROVE" && !retrospective ? expiry : "",
      });
      if (!result.ok) setError([result.message, ...result.issues.map((i) => i.message)].join(" "));
      else router.refresh();
    });

  return (
    <form
      className="space-y-2"
      aria-label={`${step.label} for ${exceptionNumber}`}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <fieldset>
        <legend className="label">Decision</legend>
        <div className="flex flex-wrap gap-4">
          <label className="flex items-center gap-2">
            <input type="radio" name={id("decision")} checked={decision === "APPROVE"} onChange={() => setDecision("APPROVE")} />
            {APPROVE_LABEL[kind]}
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name={id("decision")} checked={decision === "REJECT"} onChange={() => setDecision("REJECT")} />
            {retrospective ? "Reject and revoke" : "Reject"}
          </label>
        </div>
      </fieldset>
      <div>
        <label className="label" htmlFor={id("rationale")}>Rationale</label>
        <textarea id={id("rationale")} rows={3} className="input" value={rationale} onChange={(e) => setRationale(e.target.value)} />
        <p className="hint">Required, at least 10 characters. Recorded with your decision and in the audit history.</p>
      </div>
      {retrospective && decision === "REJECT" && (
        <Alert tone="warning">Rejecting the retrospective review revokes the exception immediately and ends its authorization today.</Alert>
      )}
      {decision === "APPROVE" && !retrospective && (
        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <label className="label" htmlFor={id("conditions")}>Conditions</label>
            <textarea id={id("conditions")} rows={2} className="input" value={conditions} onChange={(e) => setConditions(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor={id("expiry")}>Shorten the expiration date</label>
            <input id={id("expiry")} type="date" className="input" value={expiry} max={requestedExpirationDate ?? undefined} onChange={(e) => setExpiry(e.target.value)} />
            <p className="hint">Optional. Leave blank to keep the requested date{requestedExpirationDate ? ` (${requestedExpirationDate})` : ""}. Approvers can shorten the period, never lengthen it.</p>
          </div>
        </div>
      )}
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-1" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
        <span>
          I have reviewed version {step.version} of this request (content fingerprint <span className="font-mono text-xs">{step.sha256.slice(0, 12)}</span>)
          {acceptance && decision === "APPROVE" && " and accept the residual risk on behalf of the business for the authorized period"}.
        </span>
      </label>
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn btn-primary" disabled={pending || !decision || !confirmed}>
        {pending ? "Recording…" : "Record decision"}
      </button>
    </form>
  );
}
