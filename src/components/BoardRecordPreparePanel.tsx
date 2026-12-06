"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect } from "react";
import { createBoardRecordAction } from "@/app/(app)/actions";
import { Alert } from "@/components/ui";

interface SnapshotOption {
  id: string;
  label: string;
  capturedAt: string;
}

export function BoardRecordPreparePanel({ snapshots }: { snapshots: SnapshotOption[] }) {
  const router = useRouter();
  const [state, action, pending] = useActionState(createBoardRecordAction, null);

  useEffect(() => {
    if (state?.ok && state.data.boardNumber) {
      router.push(`/reporting/board/${state.data.boardNumber}`);
    }
  }, [state, router]);

  return (
    <form action={action} className="flex flex-col gap-3 px-3 py-3" aria-label="Create board record">
      {state && !state.ok && <Alert tone="error">{state.message}</Alert>}
      <div>
        <label htmlFor="board-title" className="label">
          Title
        </label>
        <input id="board-title" name="title" className="input w-full max-w-xl" required minLength={3} maxLength={160} />
      </div>
      <div>
        <label htmlFor="board-snapshot" className="label">
          Reporting snapshot (frozen source data)
        </label>
        <select id="board-snapshot" name="reportSnapshotId" className="input w-full max-w-xl" required defaultValue={snapshots[0]?.id ?? ""}>
          {snapshots.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label} ({new Date(s.capturedAt).toLocaleString()})
            </option>
          ))}
        </select>
        {snapshots.length === 0 && <p className="text-sm text-muted mt-1">Capture a reporting snapshot first.</p>}
      </div>
      <button type="submit" className="btn btn-primary w-fit" disabled={pending || snapshots.length === 0}>
        {pending ? "Creating…" : "Start board record"}
      </button>
    </form>
  );
}