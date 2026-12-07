"use client";

import { useFormState } from "react-dom";
import type { FormState } from "@/app/(app)/actions";
import { Alert } from "@/components/ui";

interface Props {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  templates: { id: string; label: string }[];
  people: { id: string; name: string; email: string }[];
  defaultTemplateId?: string;
}

export function ReportScheduleForm({ action, templates, people, defaultTemplateId }: Props) {
  const [state, formAction] = useFormState(action, null);
  return (
    <form action={formAction} className="space-y-3 px-3 py-3">
      {state?.message && <Alert tone="error">{state.message}</Alert>}
      <div>
        <label className="label" htmlFor="schedule-title">
          Title
        </label>
        <input id="schedule-title" name="title" className="input w-full max-w-md" required maxLength={200} />
      </div>
      <div>
        <label className="label" htmlFor="schedule-template">
          Template
        </label>
        <select id="schedule-template" name="templateId" className="input w-full max-w-md" defaultValue={defaultTemplateId} required>
          <option value="">Select a template</option>
          {templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="schedule-frequency">
          Frequency
        </label>
        <select id="schedule-frequency" name="frequency" className="input w-full max-w-md" defaultValue="MONTHLY">
          <option value="DAILY">Daily</option>
          <option value="WEEKLY">Weekly</option>
          <option value="MONTHLY">Monthly</option>
        </select>
      </div>
      <div>
        <label className="label" htmlFor="schedule-first-run">
          First run on
        </label>
        <input id="schedule-first-run" name="firstRunOn" type="date" className="input w-full max-w-md" required />
      </div>
      <fieldset>
        <legend className="label">In-app recipients</legend>
        <ul className="max-h-48 overflow-y-auto space-y-1">
          {people.map((p) => (
            <li key={p.id}>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="recipientIds" value={p.id} />
                <span>
                  {p.name} <span className="text-muted">({p.email})</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
      <button type="submit" className="btn btn-primary">
        Save schedule
      </button>
    </form>
  );
}