"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import type { FormState } from "@/app/(app)/actions";
import { Alert } from "@/components/ui";

interface Option {
  id: string;
  name: string;
}

export interface RiskFormValues {
  title: string;
  executiveSummary: string;
  description: string;
  threatOrCondition: string;
  riskEvent: string;
  affectedAssetOrProcess: string;
  businessConsequence: string;
  categoryId: string;
  riskSource: string;
  threatSource: string;
  vulnerability: string;
  rootCause: string;
  dateIdentified: string;
  classification: string;
  legalEntityId: string;
  regionId: string;
  businessUnitId: string;
  ownerId: string;
  executiveSponsorId: string;
  securityRiskManagerId: string;
}

const clean = (s: string) => s.trim().replace(/[.\s]+$/, "");

export function RiskForm({
  action,
  initial,
  rowVersion,
  options,
  mode,
  canAssignOwner,
  cancelHref,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  initial: RiskFormValues;
  rowVersion?: number;
  options: { categories: Option[]; legalEntities: Option[]; regions: Option[]; businessUnits: Option[]; people: Option[]; ownerCandidates: Option[] };
  mode: "create" | "edit";
  canAssignOwner: boolean;
  cancelHref: string;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const [v, setV] = useState(initial);
  const set = (key: keyof RiskFormValues) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setV((prev) => ({ ...prev, [key]: e.target.value }));
  const issue = (key: string) => state?.issues.find((i) => i.path === key)?.message;

  const text = (key: keyof RiskFormValues, labelText: string, opts: { required?: boolean; hint?: string; rows?: number; type?: string } = {}) => (
    <div>
      <label className="label" htmlFor={key}>
        {labelText}
        {opts.required && <span className="text-critical"> *</span>}
      </label>
      {opts.rows ? (
        <textarea id={key} name={key} rows={opts.rows} value={v[key]} onChange={set(key)} className="input" aria-invalid={!!issue(key)} aria-describedby={`${key}-msg`} />
      ) : (
        <input id={key} name={key} type={opts.type ?? "text"} value={v[key]} onChange={set(key)} className="input" aria-invalid={!!issue(key)} aria-describedby={`${key}-msg`} />
      )}
      <p id={`${key}-msg`} className={issue(key) ? "error" : "hint"}>
        {issue(key) ?? opts.hint}
      </p>
    </div>
  );

  const select = (key: keyof RiskFormValues, labelText: string, items: Option[], opts: { required?: boolean; empty?: string; hint?: string } = {}) => (
    <div>
      <label className="label" htmlFor={key}>
        {labelText}
        {opts.required && <span className="text-critical"> *</span>}
      </label>
      <select id={key} name={key} value={v[key]} onChange={set(key)} className="input" aria-invalid={!!issue(key)} aria-describedby={`${key}-msg`}>
        <option value="">{opts.empty ?? "Not set"}</option>
        {items.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
      <p id={`${key}-msg`} className={issue(key) ? "error" : "hint"}>
        {issue(key) ?? opts.hint}
      </p>
    </div>
  );

  const statementReady = v.threatOrCondition && v.riskEvent && v.affectedAssetOrProcess && v.businessConsequence;

  return (
    <form action={formAction} className="space-y-3" noValidate>
      {rowVersion !== undefined && <input type="hidden" name="rowVersion" value={rowVersion} />}
      {state && (
        <Alert tone="error">
          {state.message}
          {state.issues.length > 0 && <span> {state.issues.length} field{state.issues.length === 1 ? "" : "s"} highlighted below.</span>}
        </Alert>
      )}

      <fieldset className="panel">
        <legend className="sr-only">Risk identification</legend>
        <div className="panel-title">Risk identification</div>
        <div className="grid gap-3 p-3 md:grid-cols-2">
          <div className="md:col-span-2">{text("title", "Risk title", { required: true, hint: "A short, business-readable name." })}</div>
          {select("categoryId", "Risk category", options.categories, { required: true, empty: "Select a category" })}
          {text("dateIdentified", "Date identified", { required: true, type: "date" })}
        </div>
      </fieldset>

      <fieldset className="panel">
        <legend className="sr-only">Risk statement</legend>
        <div className="panel-title">Risk statement</div>
        <div className="grid gap-3 p-3 md:grid-cols-2">
          {text("threatOrCondition", "Due to… (threat or condition)", { required: true, rows: 2, hint: "Example: unpatched remote access services exposed to the internet" })}
          {text("riskEvent", "there is a risk that… (event)", { required: true, rows: 2, hint: "A noun phrase, so the statement reads naturally. Example: ransomware encryption of event operations systems" })}
          {text("affectedAssetOrProcess", "affecting… (business asset or process)", { required: true, rows: 2, hint: "Example: event scheduling and crew dispatch" })}
          {text("businessConsequence", "resulting in… (business consequence)", { required: true, rows: 2, hint: "Example: cancelled events and contractual penalties" })}
          <div className="md:col-span-2 rounded border border-line bg-surface-2 px-3 py-2" aria-live="polite">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">Statement preview</div>
            {statementReady ? (
              <p>
                Due to {clean(v.threatOrCondition)}, there is a risk that {clean(v.riskEvent)} may occur, affecting {clean(v.affectedAssetOrProcess)}, resulting in{" "}
                {clean(v.businessConsequence)}.
              </p>
            ) : (
              <p className="text-muted">Complete the four parts above to form the standardized risk statement.</p>
            )}
          </div>
        </div>
      </fieldset>

      <fieldset className="panel">
        <legend className="sr-only">Accountability and business context</legend>
        <div className="panel-title">Accountability and business context</div>
        <div className="grid gap-3 p-3 md:grid-cols-3">
          {mode === "create" &&
            select("ownerId", "Accountable business risk owner", options.ownerCandidates, {
              empty: "Assign later",
              hint: canAssignOwner
                ? "A business leader accountable for this exposure. Required before the risk leaves Draft."
                : "You can propose yourself if eligible; a risk manager assigns other owners.",
            })}
          {select("executiveSponsorId", "Executive sponsor", options.people)}
          {select("securityRiskManagerId", "Security risk manager", options.people)}
          {select("businessUnitId", "Business unit", options.businessUnits)}
          {select("regionId", "Region", options.regions)}
          {select("legalEntityId", "Legal entity", options.legalEntities)}
          {select(
            "classification",
            "Confidentiality",
            [
              { id: "PUBLIC", name: "Public" },
              { id: "INTERNAL", name: "Internal" },
              { id: "CONFIDENTIAL", name: "Confidential" },
              { id: "RESTRICTED", name: "Restricted" },
            ],
            { required: true, hint: "Restricted risks are visible only to named parties and oversight roles." },
          )}
        </div>
      </fieldset>

      <details className="panel" open={mode === "edit"}>
        <summary className="panel-title cursor-pointer">Additional detail (optional)</summary>
        <div className="grid gap-3 p-3 md:grid-cols-2">
          <div className="md:col-span-2">{text("executiveSummary", "Executive summary", { rows: 2 })}</div>
          <div className="md:col-span-2">{text("description", "Detailed description", { rows: 3 })}</div>
          {text("riskSource", "Risk source")}
          {text("threatSource", "Threat source")}
          {text("vulnerability", "Vulnerability or predisposing condition", { rows: 2 })}
          {text("rootCause", "Root cause", { rows: 2 })}
        </div>
      </details>

      <div className="flex gap-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? "Saving…" : mode === "create" ? "Create risk" : "Save changes"}
        </button>
        <Link href={cancelHref} className="btn">
          Cancel
        </Link>
      </div>
    </form>
  );
}
