"use client";

import Link from "next/link";
import { useActionState, useState, type ChangeEvent, type ReactNode } from "react";
import type { FormState } from "@/app/(app)/actions";
import { Alert } from "@/components/ui";
import { ASSET_KIND_OPTIONS, CLASSIFICATION_OPTIONS as CLASSIFICATIONS, CRITICALITY_OPTIONS as CRITICALITY, type NamedOption } from "@/lib/inventory";

type Option = NamedOption;

export interface InventoryFormOptions {
  legalEntities: Option[];
  regions: Option[];
  businessUnits: Option[];
  people: Option[];
}

export type Values = Record<string, string | boolean>;

/** Field helpers shared by the asset, process and policy forms. Errors come from the server's validation. */
export function useFields<V extends Values>(initial: V, state: FormState) {
  const [v, setV] = useState(initial);
  const issue = (key: string) => state?.issues.find((i) => i.path === key)?.message;
  const set = (key: keyof V) => (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setV((prev) => ({ ...prev, [key]: e.target instanceof HTMLInputElement && e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const message = (key: string, hint?: string) => (
    <p id={`${key}-msg`} className={issue(key) ? "error" : "hint"}>
      {issue(key) ?? hint}
    </p>
  );
  const heading = (key: string, labelText: string, required?: boolean) => (
    <label className="label" htmlFor={key}>
      {labelText}
      {required && <span className="text-critical"> *</span>}
    </label>
  );
  const text = (key: keyof V & string, labelText: string, opts: { required?: boolean; hint?: string; rows?: number; type?: string; inputMode?: "numeric" } = {}) => (
    <div>
      {heading(key, labelText, opts.required)}
      {opts.rows ? (
        <textarea id={key} name={key} rows={opts.rows} value={String(v[key])} onChange={set(key)} className="input" aria-invalid={!!issue(key)} aria-describedby={`${key}-msg`} />
      ) : (
        <input id={key} name={key} type={opts.type ?? "text"} inputMode={opts.inputMode} value={String(v[key])} onChange={set(key)} className="input" aria-invalid={!!issue(key)} aria-describedby={`${key}-msg`} />
      )}
      {message(key, opts.hint)}
    </div>
  );
  const select = (key: keyof V & string, labelText: string, items: Option[], opts: { required?: boolean; empty?: string; hint?: string } = {}) => (
    <div>
      {heading(key, labelText, opts.required)}
      <select id={key} name={key} value={String(v[key])} onChange={set(key)} className="input" aria-invalid={!!issue(key)} aria-describedby={`${key}-msg`}>
        {opts.empty !== undefined && <option value="">{opts.empty}</option>}
        {items.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
      {message(key, opts.hint)}
    </div>
  );
  const checkbox = (key: keyof V & string, labelText: string, hint: string) => (
    <div>
      <label className="flex items-center gap-2" htmlFor={key}>
        <input id={key} name={key} type="checkbox" checked={v[key] === true} onChange={set(key)} aria-describedby={`${key}-msg`} />
        <span className="font-medium">{labelText}</span>
      </label>
      {message(key, hint)}
    </div>
  );
  return { text, select, checkbox };
}

export function FormFrame({ state, rowVersion, pending, submitLabel, cancelHref, formAction, children }: { state: FormState; rowVersion?: number; pending: boolean; submitLabel: string; cancelHref: string; formAction: (formData: FormData) => void; children: ReactNode }) {
  return (
    <form action={formAction} className="space-y-3" noValidate>
      {rowVersion !== undefined && <input type="hidden" name="rowVersion" value={rowVersion} />}
      {state && (
        <Alert tone="error">
          {state.message}
          {state.issues.length > 0 && <span> {state.issues.length} field{state.issues.length === 1 ? "" : "s"} highlighted below.</span>}
        </Alert>
      )}
      {children}
      <div className="flex gap-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? "Saving…" : submitLabel}
        </button>
        <Link href={cancelHref} className="btn">
          Cancel
        </Link>
      </div>
    </form>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="panel">
      <legend className="sr-only">{title}</legend>
      <div className="panel-title">{title}</div>
      <div className="grid gap-3 p-3 md:grid-cols-3">{children}</div>
    </fieldset>
  );
}

export interface AssetFormValues extends Values {
  name: string;
  description: string;
  kind: string;
  crownJewel: boolean;
  dataClassification: string;
  classification: string;
  businessOwnerId: string;
  technicalOwnerId: string;
  businessUnitId: string;
  legalEntityId: string;
  regionId: string;
}

export function AssetForm({
  action,
  initial,
  rowVersion,
  options,
  mode,
  cancelHref,
  scopeHint,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  initial: AssetFormValues;
  rowVersion?: number;
  options: InventoryFormOptions;
  mode: "create" | "edit";
  cancelHref: string;
  scopeHint?: string;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const f = useFields(initial, state);
  return (
    <FormFrame state={state} rowVersion={rowVersion} pending={pending} submitLabel={mode === "create" ? "Create asset" : "Save changes"} cancelHref={cancelHref} formAction={formAction}>
      <Section title="Asset">
        <div className="md:col-span-2">{f.text("name", "Name", { required: true, hint: "The name people use for it, for example \"Ticketing platform\"." })}</div>
        {f.select("kind", "Kind", ASSET_KIND_OPTIONS, { required: true, empty: "Choose a kind" })}
        <div className="md:col-span-3">{f.text("description", "Description", { rows: 3 })}</div>
        {f.checkbox("crownJewel", "Crown jewel", "An asset whose compromise would cause severe harm to the business.")}
        {f.select("dataClassification", "Data it holds or processes", CLASSIFICATIONS, { empty: "Not recorded", hint: "The most sensitive data class. Not recorded is shown as such, never as low." })}
        {f.select("classification", "Record confidentiality", CLASSIFICATIONS, { required: true, hint: "Who may see this record. Restricted records are visible only to named parties and oversight roles." })}
      </Section>
      <Section title="Ownership and scope">
        {f.select("businessOwnerId", "Business owner", options.people, { empty: "Not assigned", hint: "The business person accountable for the asset." })}
        {f.select("technicalOwnerId", "Technical owner", options.people, { empty: "Not assigned" })}
        <div />
        {f.select("businessUnitId", "Business unit", options.businessUnits, { empty: "Not set", hint: scopeHint })}
        {f.select("legalEntityId", "Legal entity", options.legalEntities, { empty: "Not set" })}
        {f.select("regionId", "Region", options.regions, { empty: "Not set" })}
      </Section>
    </FormFrame>
  );
}

export interface ProcessFormValues extends Values {
  name: string;
  description: string;
  criticality: string;
  rtoMinutes: string;
  rpoMinutes: string;
  crownJewel: boolean;
  dataClassification: string;
  classification: string;
  ownerId: string;
  businessUnitId: string;
  legalEntityId: string;
  regionId: string;
}

export function ProcessForm({
  action,
  initial,
  rowVersion,
  options,
  mode,
  cancelHref,
  scopeHint,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  initial: ProcessFormValues;
  rowVersion?: number;
  options: InventoryFormOptions;
  mode: "create" | "edit";
  cancelHref: string;
  scopeHint?: string;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const f = useFields(initial, state);
  return (
    <FormFrame state={state} rowVersion={rowVersion} pending={pending} submitLabel={mode === "create" ? "Create business process" : "Save changes"} cancelHref={cancelHref} formAction={formAction}>
      <Section title="Business process">
        <div className="md:col-span-2">{f.text("name", "Name", { required: true, hint: "For example \"Event ticket sales\"." })}</div>
        {f.select("criticality", "Business criticality", CRITICALITY, { empty: "Not recorded", hint: "As stated by the business. Not recorded is not low." })}
        <div className="md:col-span-3">{f.text("description", "Description", { rows: 3 })}</div>
        {f.text("rtoMinutes", "Recovery time objective (minutes)", { inputMode: "numeric", hint: "Leave blank if not stated. 240 is four hours." })}
        {f.text("rpoMinutes", "Recovery point objective (minutes)", { inputMode: "numeric", hint: "Leave blank if not stated." })}
        {f.checkbox("crownJewel", "Crown jewel", "A process whose disruption would cause severe harm to the business.")}
        {f.select("dataClassification", "Data it handles", CLASSIFICATIONS, { empty: "Not recorded" })}
        {f.select("classification", "Record confidentiality", CLASSIFICATIONS, { required: true })}
      </Section>
      <Section title="Ownership and scope">
        {f.select("ownerId", "Process owner", options.people, { empty: "Not assigned", hint: "The business person accountable for the process." })}
        <div />
        <div />
        {f.select("businessUnitId", "Business unit", options.businessUnits, { empty: "Not set", hint: scopeHint })}
        {f.select("legalEntityId", "Legal entity", options.legalEntities, { empty: "Not set" })}
        {f.select("regionId", "Region", options.regions, { empty: "Not set" })}
      </Section>
    </FormFrame>
  );
}
