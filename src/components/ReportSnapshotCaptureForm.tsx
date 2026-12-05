"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { captureReportSnapshotAction } from "@/app/(app)/actions";
import { Alert } from "@/components/ui";

export function ReportSnapshotCaptureForm() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<{ message: string; issues: string[] } | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const label = String(fd.get("label") ?? "");
    const period = String(fd.get("period") ?? "AD_HOC");
    startTransition(async () => {
      setProblem(null);
      setDone(null);
      const result = await captureReportSnapshotAction({ label, period });
      if (!result.ok) {
        setProblem({ message: result.message, issues: result.issues.map((i) => i.message) });
        return;
      }
      form.reset();
      setDone(`Captured "${result.data.label}" (${result.data.riskCount} risks, ${result.data.exceptionCount} exceptions).`);
      router.refresh();
    });
  };

  return (
    <form onSubmit={onSubmit} className="space-y-2 px-3 py-3" aria-label="Capture a reporting snapshot">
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
      <label htmlFor="report-snapshot-label" className="label">
        Label
      </label>
      <input id="report-snapshot-label" name="label" className="input max-w-md" required minLength={3} maxLength={120} placeholder="For example: 2026-01 monthly close" />
      <label htmlFor="report-snapshot-period" className="label">
        Reporting period
      </label>
      <select id="report-snapshot-period" name="period" className="input max-w-md" defaultValue="AD_HOC">
        <option value="AD_HOC">Ad hoc (today)</option>
        <option value="MONTHLY">Monthly</option>
        <option value="QUARTERLY">Quarterly</option>
        <option value="YEARLY">Yearly</option>
      </select>
      <p className="hint">Records risk, exception and assessment metrics together with register rows. Snapshots are never recalculated.</p>
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? "Capturing…" : "Capture reporting snapshot"}
      </button>
    </form>
  );
}