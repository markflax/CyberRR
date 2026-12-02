"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { linkExceptionRiskAction, unlinkExceptionRiskAction } from "@/app/(app)/actions";
import { Alert } from "@/components/ui";

/** Link a risk to an exception, or remove a link. Both need a rationale and are audited on both records. */
export function ExceptionRiskLinkForm({ exceptionId }: { exceptionId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [riskNumber, setRiskNumber] = useState("");
  const [relationship, setRelationship] = useState("AFFECTS");
  const [rationale, setRationale] = useState("");
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      className="grid gap-2 p-3 md:grid-cols-4"
      aria-label="Link a risk"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          setError(null);
          const result = await linkExceptionRiskAction(exceptionId, { riskNumber, relationship, rationale });
          if (!result.ok) setError([result.message, ...result.issues.map((i) => i.message)].join(" "));
          else {
            setRiskNumber("");
            setRationale("");
            router.refresh();
          }
        });
      }}
    >
      <div>
        <label className="label" htmlFor="link-risk">Risk ID</label>
        <input id="link-risk" className="input font-mono" value={riskNumber} onChange={(e) => setRiskNumber(e.target.value)} placeholder="CYB-2026-0001" />
      </div>
      <div>
        <label className="label" htmlFor="link-relationship">Relationship</label>
        <select id="link-relationship" className="input" value={relationship} onChange={(e) => setRelationship(e.target.value)}>
          <option value="AFFECTS">The exception affects this risk</option>
          <option value="INTRODUCES">The exception introduces this risk</option>
        </select>
      </div>
      <div className="md:col-span-2">
        <label className="label" htmlFor="link-rationale">Rationale</label>
        <input id="link-rationale" className="input" value={rationale} onChange={(e) => setRationale(e.target.value)} placeholder="At least 10 characters" />
      </div>
      {error && <div className="md:col-span-4"><Alert tone="error">{error}</Alert></div>}
      <div className="md:col-span-4">
        <button type="submit" className="btn" disabled={pending}>{pending ? "Linking…" : "Link risk"}</button>
        <span className="ml-2 text-muted">Linking does not change the risk&apos;s approved rating.</span>
      </div>
    </form>
  );
}

export function ExceptionRiskUnlink({ exceptionId, riskId, riskNumber }: { exceptionId: string; riskId: string; riskNumber: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [rationale, setRationale] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return (
      <button type="button" className="btn h-7" onClick={() => setOpen(true)} aria-label={`Remove link to ${riskNumber}`}>
        Remove
      </button>
    );
  }
  return (
    <div className="space-y-1">
      <label className="label" htmlFor={`unlink-${riskId}`}>Why remove the link to {riskNumber}?</label>
      <input id={`unlink-${riskId}`} className="input" value={rationale} onChange={(e) => setRationale(e.target.value)} />
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex gap-1">
        <button
          type="button"
          className="btn h-7"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              setError(null);
              const result = await unlinkExceptionRiskAction(exceptionId, { riskId, rationale });
              if (!result.ok) setError([result.message, ...result.issues.map((i) => i.message)].join(" "));
              else router.refresh();
            })
          }
        >
          Confirm removal
        </button>
        <button type="button" className="btn h-7" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  );
}
