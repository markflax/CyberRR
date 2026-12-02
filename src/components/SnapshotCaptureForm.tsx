"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { captureSnapshotAction } from "@/app/(app)/actions";
import { Alert } from "@/components/ui";

/** Captures the register and dashboard position as it stands now. The server checks the label and the caller's authority. */
export function SnapshotCaptureForm() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<{ message: string; issues: string[] } | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const label = String(new FormData(form).get("label") ?? "");
    startTransition(async () => {
      setProblem(null);
      setDone(null);
      const result = await captureSnapshotAction({ label });
      if (!result.ok) {
        setProblem({ message: result.message, issues: result.issues.map((i) => i.message) });
        return;
      }
      form.reset();
      setDone(`Captured "${result.data.label}" with ${result.data.riskCount} risks.`);
      router.refresh();
    });
  };

  return (
    <form onSubmit={onSubmit} className="space-y-2 px-3 py-3" aria-label="Capture a snapshot">
      {problem && (
        <Alert tone="error">
          <p>{problem.message}</p>
          {problem.issues.length > 0 && (
            <ul className="mt-1 list-disc pl-5">
              {problem.issues.map((m, i) => (
                <li key={`${m}-${i}`}>{m}</li>
              ))}
            </ul>
          )}
        </Alert>
      )}
      {done && <Alert tone="success">{done}</Alert>}
      <label htmlFor="snapshot-label" className="label">
        Label
      </label>
      <input id="snapshot-label" name="label" className="input max-w-md" required minLength={3} maxLength={120} placeholder="For example: 2026 Q4 board pack" />
      <p className="hint">The label must be unique. The snapshot records the register and every dashboard figure as they are now, and cannot be edited or deleted.</p>
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? "Capturing…" : "Capture snapshot"}
      </button>
    </form>
  );
}
