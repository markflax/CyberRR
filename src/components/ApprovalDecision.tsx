"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { decideApprovalAction } from "@/app/(app)/actions";
import { Alert } from "@/components/ui";

/** Approve or return one pending assessment. The server re-checks authority and segregation of duties. */
export function ApprovalDecision({ approvalId, riskNumber }: { approvalId: string; riskNumber: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [rationale, setRationale] = useState("");
  const [error, setError] = useState<string | null>(null);

  const decide = (decision: "APPROVE" | "REJECT") =>
    startTransition(async () => {
      setError(null);
      const result = await decideApprovalAction(approvalId, { decision, rationale });
      if (!result.ok) setError([result.message, ...result.issues.map((i) => i.message)].join(" "));
      else router.refresh();
    });

  return (
    <div className="space-y-2">
      <label className="label" htmlFor={`rationale-${approvalId}`}>
        Decision rationale
      </label>
      <textarea
        id={`rationale-${approvalId}`}
        rows={2}
        className="input"
        value={rationale}
        onChange={(e) => setRationale(e.target.value)}
        placeholder="Required when returning the assessment; recorded in the audit history either way."
      />
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex gap-2">
        <button type="button" className="btn btn-primary" disabled={pending} onClick={() => decide("APPROVE")} aria-label={`Approve assessment of ${riskNumber}`}>
          Approve
        </button>
        <button type="button" className="btn" disabled={pending} onClick={() => decide("REJECT")} aria-label={`Return assessment of ${riskNumber}`}>
          Return for rework
        </button>
      </div>
    </div>
  );
}
