"use client";

import { useActionState } from "react";
import { acknowledgeAnalyticsAlertAction, type FormState } from "@/app/(app)/actions";
import { Alert } from "@/components/ui";

interface AckFormProps {
  alertNumber: string;
  rowVersion: number;
}

export function AcknowledgeAlertForm({ alertNumber, rowVersion }: AckFormProps) {
  const [state, action, pending] = useActionState<FormState, FormData>(acknowledgeAnalyticsAlertAction, null);
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="alertNumber" value={alertNumber} />
      <input type="hidden" name="rowVersion" value={rowVersion} />
      <label className="text-xs text-muted">
        Acknowledgment note (optional)
        <textarea name="note" rows={2} maxLength={500} className="mt-1 w-full rounded border px-2 py-1 text-sm" />
      </label>
      {state ? <Alert tone="error">{state.message}</Alert> : null}
      <button type="submit" className="btn-primary text-sm" disabled={pending}>
        Acknowledge
      </button>
    </form>
  );
}