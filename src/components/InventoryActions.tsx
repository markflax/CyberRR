"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { linkProcessAssetAction, linkRiskInventoryAction, setAssetRetiredAction, setProcessRetiredAction, unlinkProcessAssetAction, unlinkRiskInventoryAction } from "@/app/(app)/actions";
import { Alert } from "@/components/ui";

type Result = { ok: true; data: undefined } | { ok: false; message: string; issues: { message: string }[] };

const problem = (r: Result) => (r.ok ? null : [r.message, ...r.issues.map((i) => i.message)].join(" "));

/** Retire or reactivate an asset or process. Both need a rationale and the version on screen. */
export function RetireForm({ kind, id, rowVersion, retired }: { kind: "asset" | "process"; id: string; rowVersion: number; retired: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [rationale, setRationale] = useState("");
  const [error, setError] = useState<string | null>(null);
  const noun = kind === "asset" ? "asset" : "business process";
  const verb = retired ? "Reactivate" : "Retire";

  if (!open) {
    return (
      <button type="button" className="btn" onClick={() => setOpen(true)}>
        {verb} {noun}
      </button>
    );
  }
  return (
    <form
      className="mt-2 grid gap-2 md:max-w-xl"
      aria-label={`${verb} ${noun}`}
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          setError(null);
          const input = { rationale, rowVersion };
          const result: Result = kind === "asset" ? await setAssetRetiredAction(id, !retired, input) : await setProcessRetiredAction(id, !retired, input);
          setError(problem(result));
          if (result.ok) {
            setOpen(false);
            setRationale("");
            router.refresh();
          }
        });
      }}
    >
      <label className="label" htmlFor="retire-rationale">
        Why {retired ? "it is back in use" : `the ${noun} is being retired`} <span className="text-critical">*</span>
      </label>
      <textarea id="retire-rationale" className="input" rows={2} value={rationale} onChange={(e) => setRationale(e.target.value)} />
      <p className="hint">
        {retired ? "Reactivating allows it to be linked and changed again." : "A retired record is kept with its links and history. It cannot be deleted, and new links to it are refused."}
      </p>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex gap-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? "Saving…" : verb}
        </button>
        <button type="button" className="btn" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export type LinkTarget = { kind: "risk-asset" | "risk-process" | "risk-vendor"; riskId: string } | { kind: "process-asset"; processId: string };

function link(target: LinkTarget, targetId: string): Promise<Result> {
  if (target.kind === "process-asset") return linkProcessAssetAction(target.processId, targetId);
  const kind = target.kind === "risk-asset" ? "asset" : target.kind === "risk-vendor" ? "vendor" : "process";
  return linkRiskInventoryAction(target.riskId, kind, targetId);
}

function unlink(target: LinkTarget, targetId: string): Promise<Result> {
  if (target.kind === "process-asset") return unlinkProcessAssetAction(target.processId, targetId);
  const kind = target.kind === "risk-asset" ? "asset" : target.kind === "risk-vendor" ? "vendor" : "process";
  return unlinkRiskInventoryAction(target.riskId, kind, targetId);
}

/** Choose a record the caller can see and link it. The server checks both sides again. */
export function LinkPicker({ target, choices, label, empty }: { target: LinkTarget; choices: { id: string; label: string }[]; label: string; empty: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useState("");
  const [error, setError] = useState<string | null>(null);
  const selectId = `link-${target.kind}`;
  if (choices.length === 0) return <p className="px-3 py-2 text-muted">{empty}</p>;
  return (
    <form
      className="flex flex-wrap items-end gap-2 px-3 py-2"
      aria-label={label}
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          setError(null);
          const result = await link(target, selected);
          setError(problem(result));
          if (result.ok) {
            setSelected("");
            router.refresh();
          }
        });
      }}
    >
      <div className="min-w-72 flex-1">
        <label className="label" htmlFor={selectId}>
          {label}
        </label>
        <select id={selectId} className="input" value={selected} onChange={(e) => setSelected(e.target.value)}>
          <option value="">Choose…</option>
          {choices.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </div>
      <button type="submit" className="btn btn-primary" disabled={pending || !selected}>
        {pending ? "Linking…" : "Link"}
      </button>
      {error && (
        <div className="w-full">
          <Alert tone="error">{error}</Alert>
        </div>
      )}
    </form>
  );
}

export function UnlinkButton({ target, targetId, name }: { target: LinkTarget; targetId: string; name: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        className="link text-xs"
        aria-label={`Remove link to ${name}`}
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setError(null);
            const result = await unlink(target, targetId);
            setError(problem(result));
            if (result.ok) router.refresh();
          })
        }
      >
        {pending ? "Removing…" : "Remove link"}
      </button>
      {error && <span className="error ml-2">{error}</span>}
    </>
  );
}
