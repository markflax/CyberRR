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
  const send = (
    action: "close" | "reopen" | "link" | "unlink" | "triageAccept" | "triageDismiss" | "triageMerge",
    input: Record<string, unknown>,
    done?: () => void,
  ) =>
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

/** Accept, dismiss or merge a proposed assessment finding. */
export function FindingTriageForm({ findingId, rowVersion, people }: { findingId: string; rowVersion: number; people: NamedOption[] }) {
  const [mode, setMode] = useState<"accept" | "dismiss" | "merge" | null>(null);
  const { pending, error, send } = useFindingAction(findingId);
  if (!mode) {
    return (
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary" onClick={() => setMode("accept")}>
          Accept to open
        </button>
        <button type="button" className="btn" onClick={() => setMode("merge")}>
          Merge into existing
        </button>
        <button type="button" className="btn" onClick={() => setMode("dismiss")}>
          Dismiss
        </button>
      </div>
    );
  }
  if (mode === "accept") {
    return (
      <form
        className="grid gap-2 rounded border border-line bg-surface-2 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          send("triageAccept", { rowVersion, ownerId: fd.get("ownerId") || undefined }, () => setMode(null));
        }}
      >
        <p className="text-sm text-muted">Accepting moves the finding to Open so remediation and risk proposal can proceed.</p>
        <div>
          <label className="label" htmlFor="triage-owner">Owner (optional)</label>
          <select id="triage-owner" name="ownerId" className="input" defaultValue="">
            <option value="">Not assigned yet</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </div>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex gap-2">
          <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Confirm accept"}</button>
          <button type="button" className="btn" onClick={() => setMode(null)}>Cancel</button>
        </div>
      </form>
    );
  }
  if (mode === "merge") {
    return (
      <ReasonForm
        id="finding-merge"
        title="Merge into existing finding"
        labelText="Why these findings are the same issue"
        submit="Confirm merge"
        pending={pending}
        error={error}
        onCancel={() => setMode(null)}
        onSubmit={(rationale) => {
          const target = (document.getElementById("merge-target") as HTMLInputElement | null)?.value ?? "";
          send("triageMerge", { rowVersion, targetFindingNumber: target, rationale }, () => setMode(null));
        }}
      >
        <div>
          <label className="label" htmlFor="merge-target">Existing finding (FND-…)</label>
          <input id="merge-target" className="input" required pattern="FND-\\d{4}-\\d{4,}" placeholder="FND-2026-0001" />
        </div>
      </ReasonForm>
    );
  }
  return (
    <ReasonForm
      id="finding-dismiss"
      title="Dismiss proposed finding"
      labelText="Why this proposed finding is not being pursued"
      submit="Confirm dismiss"
      pending={pending}
      error={error}
      onCancel={() => setMode(null)}
      onSubmit={(rationale) => send("triageDismiss", { rowVersion, rationale }, () => setMode(null))}
    />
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
