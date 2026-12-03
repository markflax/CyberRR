"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent, type ReactNode } from "react";
import { changeOrganizationStructureAction } from "@/app/(app)/actions";
import { Alert } from "@/components/ui";

type Change = Parameters<typeof changeOrganizationStructureAction>[0];
type Option = { id: string; name: string };

export interface UnitRow {
  id: string;
  name: string;
  country?: string | null;
  legalEntityId?: string | null;
  regionId?: string | null;
}

interface Field {
  key: "name" | "country" | "legalEntityId" | "regionId";
  label: string;
  options?: Option[];
}

function useChange() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const submit = (change: Change, input: Record<string, unknown>, onDone: () => void) =>
    startTransition(async () => {
      setError(null);
      const result = await changeOrganizationStructureAction(change, input);
      if (!result.ok) {
        setError([result.message, ...result.issues.map((i) => i.message)].join(" "));
        return;
      }
      onDone();
      router.refresh();
    });
  return { pending, error, submit };
}

function Inputs({ idPrefix, fields, values, onChange }: { idPrefix: string; fields: Field[]; values: Record<string, string>; onChange: (key: string, value: string) => void }) {
  return fields.map((f) => (
    <div key={f.key}>
      <label className="label" htmlFor={`${idPrefix}-${f.key}`}>
        {f.label}
        {f.key === "name" && <span className="text-critical"> *</span>}
      </label>
      {f.options ? (
        <select id={`${idPrefix}-${f.key}`} className="input" value={values[f.key] ?? ""} onChange={(e) => onChange(f.key, e.target.value)}>
          <option value="">None</option>
          {f.options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      ) : (
        <input id={`${idPrefix}-${f.key}`} className="input" value={values[f.key] ?? ""} onChange={(e) => onChange(f.key, e.target.value)} />
      )}
    </div>
  ));
}

/** Add a legal entity, region or business unit. */
export function CreateUnitForm({ change, noun, fields }: { change: Change; noun: string; fields: Field[] }) {
  const { pending, error, submit } = useChange();
  const [values, setValues] = useState<Record<string, string>>({});
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    submit(change, values, () => setValues({}));
  };
  return (
    <form className="grid items-end gap-2 border-t border-line p-3 md:grid-cols-4" aria-label={`Add a ${noun}`} onSubmit={onSubmit}>
      <Inputs idPrefix={`new-${change}`} fields={fields} values={values} onChange={(k, v) => setValues((p) => ({ ...p, [k]: v }))} />
      <div>
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? "Adding…" : `Add ${noun}`}
        </button>
      </div>
      {error && (
        <div className="md:col-span-4">
          <Alert tone="error">{error}</Alert>
        </div>
      )}
    </form>
  );
}

/** Rename or re-place a row. A rationale is required because the change can move records in or out of scoped users' reach. */
export function EditUnit({ change, noun, row, fields, children }: { change: Change; noun: string; row: UnitRow; fields: Field[]; children: ReactNode }) {
  const { pending, error, submit } = useChange();
  const initial = () => Object.fromEntries(fields.map((f) => [f.key, String(row[f.key] ?? "")]));
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, string>>(initial);
  const [rationale, setRationale] = useState("");

  if (!open) {
    return (
      <div className="flex items-start justify-between gap-2 border-t border-line px-3 py-2 first:border-t-0">
        <div className="min-w-0">{children}</div>
        <button type="button" className="link text-xs" aria-label={`Edit ${row.name}`} onClick={() => { setValues(initial()); setOpen(true); }}>
          Edit
        </button>
      </div>
    );
  }
  return (
    <form
      className="grid items-end gap-2 border-t border-line bg-surface-2 p-3 first:border-t-0 md:grid-cols-4"
      aria-label={`Edit ${noun} ${row.name}`}
      onSubmit={(e) => {
        e.preventDefault();
        submit(change, { ...values, id: row.id, rationale }, () => setOpen(false));
      }}
    >
      <Inputs idPrefix={`edit-${row.id}`} fields={fields} values={values} onChange={(k, v) => setValues((p) => ({ ...p, [k]: v }))} />
      <div className="md:col-span-4">
        <label className="label" htmlFor={`edit-${row.id}-rationale`}>
          Reason for the change <span className="text-critical">*</span>
        </label>
        <input id={`edit-${row.id}-rationale`} className="input" value={rationale} onChange={(e) => setRationale(e.target.value)} />
        <p className="hint">Recorded in the audit history. Users scoped to a legal entity or region gain or lose this business unit&apos;s records on their next request.</p>
      </div>
      <div className="flex gap-2 md:col-span-4">
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </button>
        <button type="button" className="btn" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
      {error && (
        <div className="md:col-span-4">
          <Alert tone="error">{error}</Alert>
        </div>
      )}
    </form>
  );
}
