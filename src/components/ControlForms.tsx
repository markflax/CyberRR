"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition } from "react";
import {
  addControlApplicabilityAction,
  addControlCompensationAction,
  createControlAction,
  reassignControlOwnersAction,
  removeControlApplicabilityAction,
  removeControlCompensationAction,
  setControlDesignationAction,
  updateControlAction,
  type BulkState,
  type FormState,
} from "@/app/(app)/actions";
import { FormFrame, Section, useFields, type Values } from "@/components/InventoryForms";
import { Alert } from "@/components/ui";
import {
  CONTROL_AUTOMATION_OPTIONS,
  CONTROL_DOMAIN_OPTIONS,
  CONTROL_FREQUENCY_OPTIONS,
  CONTROL_IMPLEMENTATION_OPTIONS,
  CONTROL_MATURITY_OPTIONS,
  CONTROL_NATURE_OPTIONS,
  CONTROL_TYPE_OPTIONS,
  DESIGNATION_OPTIONS,
  BULK_FORM_ID,
  SCOPE_TYPE_OPTIONS,
} from "@/lib/controls";
import type { NamedOption } from "@/lib/inventory";

type Result = { ok: true; data: undefined } | { ok: false; message: string; issues: { message: string }[] };
const problem = (r: Result) => (r.ok ? null : [r.message, ...r.issues.map((i) => i.message)].join(" "));

export interface ControlFormValues extends Values {
  name: string;
  objective: string;
  description: string;
  nature: string;
  automation: string;
  implementationStatus: string;
  domain: string;
  category: string;
  controlType: string;
  ownerId: string;
  operatorId: string;
  businessOwnerId: string;
  frequency: string;
  testingFrequency: string;
  maturity: string;
  implementationDescription: string;
  evidenceRequirements: string;
}

export const EMPTY_CONTROL: ControlFormValues = {
  name: "",
  objective: "",
  description: "",
  nature: "PREVENTIVE",
  automation: "MANUAL",
  implementationStatus: "IMPLEMENTED",
  domain: "",
  category: "",
  controlType: "",
  ownerId: "",
  operatorId: "",
  businessOwnerId: "",
  frequency: "",
  testingFrequency: "",
  maturity: "",
  implementationDescription: "",
  evidenceRequirements: "",
};

/**
 * Create or edit a control. New fields start empty and are saved as not recorded. Key control and
 * SOX relevance are not on this form: they are designated separately by authorized roles.
 */
export function ControlForm({ control, people }: { control?: { id: string; controlCode: string; rowVersion: number; values: ControlFormValues }; people: NamedOption[] }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(control ? updateControlAction.bind(null, control.id) : createControlAction, null);
  const { text, select } = useFields(control?.values ?? EMPTY_CONTROL, state);
  const notRecorded = "Not recorded";
  return (
    <FormFrame state={state} rowVersion={control?.rowVersion} pending={pending} submitLabel={control ? "Save changes" : "Create control"} cancelHref={control ? `/controls/${control.controlCode}` : "/controls"} formAction={formAction}>
      <Section title="What the control is">
        <div className="md:col-span-2">{text("name", "Control name", { required: true })}</div>
        {select("domain", "Domain", CONTROL_DOMAIN_OPTIONS, { empty: notRecorded })}
        <div className="md:col-span-2">{text("objective", "Control objective", { hint: "What the control is meant to achieve." })}</div>
        {text("category", "Category", { hint: "Optional, free text, for example Privileged access." })}
        <div className="md:col-span-3">{text("description", "Description", { rows: 3 })}</div>
      </Section>
      <Section title="How it works">
        {select("nature", "Nature", CONTROL_NATURE_OPTIONS, { required: true })}
        {select("controlType", "Control type", CONTROL_TYPE_OPTIONS, { empty: notRecorded })}
        {select("automation", "Automation", CONTROL_AUTOMATION_OPTIONS, { required: true })}
        {select("implementationStatus", "Implementation status", CONTROL_IMPLEMENTATION_OPTIONS, { required: true })}
        {select("frequency", "Operating frequency", CONTROL_FREQUENCY_OPTIONS, { empty: notRecorded })}
        {select("testingFrequency", "Testing frequency", CONTROL_FREQUENCY_OPTIONS, { empty: notRecorded })}
        {select("maturity", "Maturity", CONTROL_MATURITY_OPTIONS, { empty: notRecorded, hint: "As judged by the control owner. Not an effectiveness rating." })}
        <div className="md:col-span-3">{text("implementationDescription", "How it is implemented", { rows: 3 })}</div>
        <div className="md:col-span-3">{text("evidenceRequirements", "Evidence expected", { rows: 2, hint: "What evidence shows the control is designed and operating." })}</div>
      </Section>
      <Section title="People">
        {select("ownerId", "Control owner", people, { empty: "Not assigned", hint: "Accountable for the control." })}
        {select("operatorId", "Control operator", people, { empty: "Not assigned", hint: "Performs the control day to day." })}
        {select("businessOwnerId", "Business owner", people, { empty: "Not assigned" })}
      </Section>
    </FormFrame>
  );
}

/** Key control and SOX relevance. Only holders of control.classify see this form; the server checks again. */
export function DesignationForm({ controlId, rowVersion, keyControl, soxRelevant }: { controlId: string; rowVersion: number; keyControl: string; soxRelevant: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState({ keyControl, soxRelevant, rationale: "" });
  const [error, setError] = useState<string | null>(null);
  if (!open) {
    return (
      <button type="button" className="btn" onClick={() => setOpen(true)}>
        Change designation
      </button>
    );
  }
  const choice = (key: "keyControl" | "soxRelevant", text: string) => (
    <div>
      <label className="label" htmlFor={`designation-${key}`}>
        {text}
      </label>
      <select id={`designation-${key}`} className="input" value={values[key]} onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}>
        {DESIGNATION_OPTIONS.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </div>
  );
  return (
    <form
      className="grid gap-2 p-3 md:max-w-xl md:grid-cols-2"
      aria-label="Change designation"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          setError(null);
          const result = await setControlDesignationAction(controlId, { ...values, rowVersion });
          setError(problem(result));
          if (result.ok) {
            setOpen(false);
            router.refresh();
          }
        });
      }}
    >
      {choice("keyControl", "Key control")}
      {choice("soxRelevant", "SOX relevant")}
      <div className="md:col-span-2">
        <label className="label" htmlFor="designation-rationale">
          Why <span className="text-critical">*</span>
        </label>
        <textarea id="designation-rationale" className="input" rows={2} value={values.rationale} onChange={(e) => setValues((v) => ({ ...v, rationale: e.target.value }))} />
        <p className="hint">Recorded in the audit history with the change.</p>
      </div>
      {error && (
        <div className="md:col-span-2">
          <Alert tone="error">{error}</Alert>
        </div>
      )}
      <div className="flex gap-2 md:col-span-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? "Saving…" : "Save designation"}
        </button>
        <button type="button" className="btn" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export interface ScopeChoices {
  BUSINESS_UNIT: NamedOption[];
  LEGAL_ENTITY: NamedOption[];
  REGION: NamedOption[];
  ASSET: NamedOption[];
}

/** Record that the control applies to a business unit, legal entity, geography or asset. */
export function ApplicabilityForm({ controlId, controlCode, choices }: { controlId: string; controlCode: string; choices: ScopeChoices }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [scopeType, setScopeType] = useState<keyof ScopeChoices>("BUSINESS_UNIT");
  const [targetId, setTargetId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const targets = choices[scopeType];
  return (
    <form
      className="flex flex-wrap items-end gap-2 px-3 py-2"
      aria-label="Add where the control applies"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          setError(null);
          const result = await addControlApplicabilityAction(controlId, controlCode, { scopeType, targetId });
          setError(problem(result));
          if (result.ok) {
            setTargetId("");
            router.refresh();
          }
        });
      }}
    >
      <div>
        <label className="label" htmlFor="scope-type">
          Applies to a
        </label>
        <select
          id="scope-type"
          className="input"
          value={scopeType}
          onChange={(e) => {
            setScopeType(e.target.value as keyof ScopeChoices);
            setTargetId("");
          }}
        >
          {SCOPE_TYPE_OPTIONS.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      </div>
      <div className="min-w-64 flex-1">
        <label className="label" htmlFor="scope-target">
          Which
        </label>
        <select id="scope-target" className="input" value={targetId} onChange={(e) => setTargetId(e.target.value)}>
          <option value="">{targets.length === 0 ? "None recorded or visible to you" : "Choose…"}</option>
          {targets.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </div>
      <button type="submit" className="btn btn-primary" disabled={pending || !targetId}>
        {pending ? "Adding…" : "Add"}
      </button>
      {error && (
        <div className="w-full">
          <Alert tone="error">{error}</Alert>
        </div>
      )}
    </form>
  );
}

/** Record that another library control compensates for this one, and why. */
export function CompensationForm({ controlId, controlCode, candidates }: { controlId: string; controlCode: string; candidates: NamedOption[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [compensatingControlId, setCompensating] = useState("");
  const [rationale, setRationale] = useState("");
  const [error, setError] = useState<string | null>(null);
  if (candidates.length === 0) return <p className="px-3 py-2 text-muted">No other active controls in the library.</p>;
  return (
    <form
      className="grid gap-2 px-3 py-2 md:max-w-2xl"
      aria-label="Add a compensating control"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          setError(null);
          const result = await addControlCompensationAction(controlId, controlCode, { compensatingControlId, rationale });
          setError(problem(result));
          if (result.ok) {
            setCompensating("");
            setRationale("");
            router.refresh();
          }
        });
      }}
    >
      <div>
        <label className="label" htmlFor="compensating-control">
          Compensating control
        </label>
        <select id="compensating-control" className="input" value={compensatingControlId} onChange={(e) => setCompensating(e.target.value)}>
          <option value="">Choose…</option>
          {candidates.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="compensation-rationale">
          Why it compensates <span className="text-critical">*</span>
        </label>
        <textarea id="compensation-rationale" className="input" rows={2} value={rationale} onChange={(e) => setRationale(e.target.value)} />
        <p className="hint">Recording a compensating control does not change any assessment. Effectiveness is still assessed per risk, with evidence.</p>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      <div>
        <button type="submit" className="btn btn-primary" disabled={pending || !compensatingControlId}>
          {pending ? "Adding…" : "Add compensating control"}
        </button>
      </div>
    </form>
  );
}

/** Removes an applicability or compensation row. The server checks permission and that the row still exists. */
export function RemoveControlLinkButton({ kind, controlId, rowId, name }: { kind: "applicability" | "compensation"; controlId: string; rowId: string; name: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        className="link text-xs"
        aria-label={`Remove ${name}`}
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setError(null);
            const result = kind === "applicability" ? await removeControlApplicabilityAction(controlId, rowId) : await removeControlCompensationAction(controlId, rowId);
            setError(problem(result));
            if (result.ok) router.refresh();
          })
        }
      >
        {pending ? "Removing…" : "Remove"}
      </button>
      {error && <span className="error ml-2">{error}</span>}
    </>
  );
}

/** The register's bulk owner reassignment. The row checkboxes join this form through its id. */
export function BulkOwnerForm({ people, max }: { people: NamedOption[]; max: number }) {
  const [state, formAction, pending] = useActionState<BulkState, FormData>(reassignControlOwnersAction, null);
  const issue = (path: string) => state?.issues.find((i) => i.path === path)?.message;
  return (
    <details className="panel mb-3" open={state ? true : undefined}>
      <summary className="cursor-pointer px-3 py-2 font-medium">Reassign owner of selected controls</summary>
      <form id={BULK_FORM_ID} action={formAction} className="grid gap-3 border-t border-line p-3 md:grid-cols-3" aria-label="Reassign owner of selected controls">
        <p className="hint md:col-span-3">Select up to {max} controls in the table below. All of them change, or none do: if any was changed by someone else since this page loaded, nothing is saved.</p>
        <div>
          <label className="label" htmlFor="bulk-owner">
            New owner <span className="text-critical">*</span>
          </label>
          <select id="bulk-owner" name="ownerId" className="input" defaultValue="" aria-invalid={!!issue("ownerId")}>
            <option value="">Choose…</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div className="md:col-span-2">
          <label className="label" htmlFor="bulk-reason">
            Reason <span className="text-critical">*</span>
          </label>
          <input id="bulk-reason" name="reason" className="input" aria-invalid={!!issue("reason")} />
        </div>
        {state && (
          <div className="md:col-span-3">
            <Alert tone={state.ok ? "success" : "error"}>
              {state.message}
              {state.issues.length > 0 && ` ${state.issues.map((i) => i.message).join(" ")}`}
            </Alert>
          </div>
        )}
        <div className="md:col-span-3">
          <button type="submit" className="btn btn-primary" disabled={pending}>
            {pending ? "Reassigning…" : "Reassign owner"}
          </button>
        </div>
      </form>
    </details>
  );
}
