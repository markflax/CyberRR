"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { createFindingAction, findingAction, updateFindingAction, type FormState } from "@/app/(app)/actions";
import { FormFrame, Section, useFields, type Values } from "@/components/InventoryForms";
import { Alert } from "@/components/ui";
import { CLASSIFICATION_OPTIONS, FINDING_KIND_OPTIONS, FINDING_SEVERITY_OPTIONS, FINDING_SOURCE_OPTIONS, LINK_TARGET_OPTIONS } from "@/lib/findings";
import type { NamedOption } from "@/lib/inventory";

type Result = { ok: true; data: undefined } | { ok: false; message: string; issues: { message: string }[] };
const problem = (r: Result) => (r.ok ? null : [r.message, ...r.issues.map((i) => i.message)].join(" "));

export interface FindingFormValues extends Values {
  title: string;
  description: string;
  source: string;
  sourceReference: string;
  kind: string;
  severity: string;
  rootCause: string;
  businessImpact: string;
  recommendation: string;
  evidenceReference: string;
  classification: string;
  businessUnitId: string;
  legalEntityId: string;
  regionId: string;
  ownerId: string;
  identifiedOn: string;
  targetDate: string;
}

export interface FindingFormOptions {
  people: NamedOption[];
  businessUnits: NamedOption[];
  legalEntities: NamedOption[];
  regions: NamedOption[];
}

/** Record or edit a finding. The server validates every field and checks the caller may do it. */
export function FindingForm({ finding, initial, options }: { finding?: { id: string; findingNumber: string; rowVersion: number }; initial: FindingFormValues; options: FindingFormOptions }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(finding ? updateFindingAction.bind(null, finding.id) : createFindingAction, null);
  const { text, select } = useFields(initial, state);
  return (
    <FormFrame
      state={state}
      rowVersion={finding?.rowVersion}
      pending={pending}
      submitLabel={finding ? "Save changes" : "Record finding"}
      cancelHref={finding ? `/findings/${finding.findingNumber}` : "/findings"}
      formAction={formAction}
    >
      <Section title="What was found">
        <div className="md:col-span-2">{text("title", "Title", { required: true })}</div>
        {select("severity", "Severity", FINDING_SEVERITY_OPTIONS, { required: true, empty: "Choose…", hint: "How serious the finding is. Not a risk rating: a risk is rated only by its own assessment." })}
        <div className="md:col-span-3">{text("description", "Description", { required: true, rows: 3 })}</div>
        {select("source", "Source", FINDING_SOURCE_OPTIONS, { required: true, empty: "Choose…" })}
        {text("sourceReference", "Source reference", { hint: "The audit, test, scan or vendor review, for example Internal audit IA-2026-04." })}
        {select("kind", "Kind", FINDING_KIND_OPTIONS, { required: true, hint: "A control deficiency is a finding about a control that is missing or not working." })}
        {text("identifiedOn", "Date identified", { required: true, type: "date" })}
        {text("targetDate", "Target remediation date", { type: "date" })}
        {text("evidenceReference", "Evidence reference", { hint: "Where the supporting evidence is kept." })}
      </Section>
      <Section title="Analysis">
        <div className="md:col-span-3">{text("rootCause", "Root cause", { rows: 2 })}</div>
        <div className="md:col-span-3">{text("businessImpact", "Business impact", { rows: 2 })}</div>
        <div className="md:col-span-3">{text("recommendation", "Recommended remediation", { rows: 2 })}</div>
      </Section>
      <Section title="Ownership and scope">
        {select("ownerId", "Owner", options.people, { empty: "Not assigned", hint: "The person accountable for remediating the finding." })}
        {select("classification", "Classification", CLASSIFICATION_OPTIONS, { required: true, hint: "Who may see the finding without being its owner or creator." })}
        {select("businessUnitId", "Business unit", options.businessUnits, { empty: "Organization-wide" })}
        {select("legalEntityId", "Legal entity", options.legalEntities, { empty: "Not recorded" })}
        {select("regionId", "Region", options.regions, { empty: "Not recorded" })}
      </Section>
    </FormFrame>
  );
}

function useFindingAction(findingId: string) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const send = (action: "close" | "reopen" | "link" | "unlink" | "accept" | "merge" | "dismiss", input: Record<string, unknown>, done?: () => void) =>
    startTransition(async () => {
      setError(null);
      const result = await findingAction(findingId, action, input);
      setError(problem(result));
      if (result.ok) {
        done?.();
        router.refresh();
      }
    });
  return { pending, error, send };
}

function ReasonForm({ id, title, labelText, submit, pending, error, onSubmit, onCancel, children }: { id: string; title: string; labelText: string; submit: string; pending: boolean; error: string | null; onSubmit: (rationale: string) => void; onCancel: () => void; children?: ReactNode }) {
  const [rationale, setRationale] = useState("");
  return (
    <form
      className="grid gap-2 rounded border border-line bg-surface-2 p-3"
      aria-label={title}
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        onSubmit(rationale);
      }}
    >
      {children}
      <div>
        <label className="label" htmlFor={id}>
          {labelText} <span className="text-critical">*</span>
        </label>
        <textarea id={id} className="input" rows={2} value={rationale} onChange={(e) => setRationale(e.target.value)} />
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex gap-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? "Saving…" : submit}
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** Close (once every remediation action is settled) or reopen a finding, with a reason. */
export function FindingStatusForm({ findingId, rowVersion, mode }: { findingId: string; rowVersion: number; mode: "close" | "reopen" }) {
  const [open, setOpen] = useState(false);
  const { pending, error, send } = useFindingAction(findingId);
  const verb = mode === "close" ? "Close finding" : "Reopen finding";
  if (!open) {
    return (
      <button type="button" className="btn" onClick={() => setOpen(true)}>
        {verb}
      </button>
    );
  }
  return (
    <ReasonForm
      id={`finding-${mode}-reason`}
      title={verb}
      labelText={mode === "close" ? "Why the finding is resolved" : "Why the finding is being reopened"}
      submit={`Confirm: ${verb.toLowerCase()}`}
      pending={pending}
      error={error}
      onCancel={() => setOpen(false)}
      onSubmit={(rationale) => send(mode, { rowVersion, rationale }, () => setOpen(false))}
    />
  );
}

/** Links a risk, control, exception or asset by its identifier. The server checks the caller can see it. */
export function FindingLinkForm({ findingId }: { findingId: string }) {
  const [targetType, setTargetType] = useState("ASSET");
  const [reference, setReference] = useState("");
  const [rationale, setRationale] = useState("");
  const { pending, error, send } = useFindingAction(findingId);
  return (
    <form
      className="grid gap-2 p-3 md:grid-cols-3"
      aria-label="Link a record"
      onSubmit={(e) => {
        e.preventDefault();
        send("link", { targetType, reference, rationale }, () => {
          setReference("");
          setRationale("");
        });
      }}
    >
      <div>
        <label className="label" htmlFor="finding-link-type">
          Record type
        </label>
        <select id="finding-link-type" className="input" value={targetType} onChange={(e) => setTargetType(e.target.value)}>
          {LINK_TARGET_OPTIONS.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="finding-link-reference">
          Identifier <span className="text-critical">*</span>
        </label>
        <input id="finding-link-reference" className="input font-mono" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="AST-2026-0001" />
      </div>
      <div>
        <label className="label" htmlFor="finding-link-rationale">
          Why it is related
        </label>
        <input id="finding-link-rationale" className="input" value={rationale} onChange={(e) => setRationale(e.target.value)} />
      </div>
      {error && (
        <div className="md:col-span-3">
          <Alert tone="error">{error}</Alert>
        </div>
      )}
      <div className="md:col-span-3">
        <button type="submit" className="btn btn-primary" disabled={pending || reference.trim().length === 0}>
          {pending ? "Linking…" : "Link record"}
        </button>
      </div>
    </form>
  );
}

/** Removes a related link, with a reason. The link to a proposed risk is kept and has no button. */
export function FindingUnlinkButton({ findingId, linkId, name }: { findingId: string; linkId: string; name: string }) {
  const [open, setOpen] = useState(false);
  const { pending, error, send } = useFindingAction(findingId);
  if (!open) {
    return (
      <button type="button" className="link text-xs" aria-label={`Remove link to ${name}`} onClick={() => setOpen(true)}>
        Remove
      </button>
    );
  }
  return (
    <ReasonForm
      id={`unlink-${linkId}`}
      title={`Remove link to ${name}`}
      labelText="Why the link is removed"
      submit="Remove link"
      pending={pending}
      error={error}
      onCancel={() => setOpen(false)}
      onSubmit={(rationale) => send("unlink", { linkId, rationale }, () => setOpen(false))}
    />
  );
}

/**
 * Triage of a finding an assessment's rules proposed: accept it (to Open, with an owner), merge it
 * into an existing finding, or dismiss it with a reason. The server checks the caller holds
 * `finding.triage` and did not submit, answer or own the assessment.
 */
export function FindingTriagePanel({ findingId, rowVersion, severity, people }: { findingId: string; rowVersion: number; severity: string; people: NamedOption[] }) {
  const [mode, setMode] = useState<"accept" | "merge" | "dismiss" | null>(null);
  const [ownerId, setOwnerId] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [kind, setKind] = useState("FINDING");
  const [chosenSeverity, setSeverity] = useState(severity);
  const [note, setNote] = useState("");
  const [into, setInto] = useState("");
  const { pending, error, send } = useFindingAction(findingId);
  const close = () => setMode(null);
  if (mode === null) {
    return (
      <div className="flex flex-wrap gap-2 p-3">
        <button type="button" className="btn btn-primary" onClick={() => setMode("accept")}>
          Accept finding
        </button>
        <button type="button" className="btn" onClick={() => setMode("merge")}>
          Merge into an existing finding
        </button>
        <button type="button" className="btn" onClick={() => setMode("dismiss")}>
          Dismiss
        </button>
      </div>
    );
  }
  if (mode === "dismiss") {
    return (
      <div className="p-3">
        <ReasonForm id="finding-dismiss-reason" title="Dismiss the proposed finding" labelText="Why it is not a finding" submit="Confirm: dismiss" pending={pending} error={error} onCancel={close} onSubmit={(rationale) => send("dismiss", { rowVersion, rationale }, close)} />
      </div>
    );
  }
  if (mode === "merge") {
    return (
      <div className="p-3">
        <ReasonForm id="finding-merge-reason" title="Merge into an existing finding" labelText="Why it is the same issue" submit="Confirm: merge" pending={pending} error={error} onCancel={close} onSubmit={(rationale) => send("merge", { rowVersion, into, rationale }, close)}>
          <div>
            <label className="label" htmlFor="finding-merge-into">
              Finding to merge into <span className="text-critical">*</span>
            </label>
            <input id="finding-merge-into" className="input font-mono" value={into} onChange={(e) => setInto(e.target.value)} placeholder="FND-2026-0001" />
            <p className="mt-1 text-xs text-muted">An open or in-remediation finding you can see.</p>
          </div>
        </ReasonForm>
      </div>
    );
  }
  return (
    <form
      className="m-3 grid gap-2 rounded border border-line bg-surface-2 p-3 md:grid-cols-2"
      aria-label="Accept the proposed finding"
      onSubmit={(e) => {
        e.preventDefault();
        send("accept", { rowVersion, ownerId, targetDate, kind, severity: chosenSeverity, rationale: note }, close);
      }}
    >
      <div>
        <label className="label" htmlFor="finding-accept-owner">
          Owner <span className="text-critical">*</span>
        </label>
        <select id="finding-accept-owner" className="input" value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
          <option value="">Choose…</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <p className="mt-1 text-xs text-muted">The person accountable for remediating it.</p>
      </div>
      <div>
        <label className="label" htmlFor="finding-accept-target">
          Target remediation date
        </label>
        <input id="finding-accept-target" type="date" className="input" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} />
      </div>
      <div>
        <label className="label" htmlFor="finding-accept-kind">
          Kind
        </label>
        <select id="finding-accept-kind" className="input" value={kind} onChange={(e) => setKind(e.target.value)}>
          {FINDING_KIND_OPTIONS.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="finding-accept-severity">
          Severity
        </label>
        <select id="finding-accept-severity" className="input" value={chosenSeverity} onChange={(e) => setSeverity(e.target.value)}>
          {FINDING_SEVERITY_OPTIONS.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
        <p className="mt-1 text-xs text-muted">Proposed by the rule; change it if the answer warrants it.</p>
      </div>
      <div className="md:col-span-2">
        <label className="label" htmlFor="finding-accept-note">
          Note
        </label>
        <textarea id="finding-accept-note" className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      {error && (
        <div className="md:col-span-2">
          <Alert tone="error">{error}</Alert>
        </div>
      )}
      <div className="flex gap-2 md:col-span-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? "Saving…" : "Confirm: accept"}
        </button>
        <button type="button" className="btn" onClick={close}>
          Cancel
        </button>
      </div>
    </form>
  );
}
