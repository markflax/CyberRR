"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition } from "react";
import { decidePolicyStepAction, policyControlAction, policyVersionAction, startPolicyVersionAction, type ActionResult, type FormState } from "@/app/(app)/actions";
import { FormFrame, Section, useFields, type Values } from "@/components/InventoryForms";
import { Alert } from "@/components/ui";
import { PolicyDocumentType } from "@/generated/prisma/enums";
import { label } from "@/lib/format";
import { CLASSIFICATION_OPTIONS, type NamedOption } from "@/lib/inventory";

const DOCUMENT_TYPES: NamedOption[] = Object.values(PolicyDocumentType).map((t) => ({ id: t, name: label(t) }));

const errorText = (r: { message: string; issues: { message: string }[] }) => [r.message, ...r.issues.map((i) => i.message)].join(" ");

/** Runs one server action and refreshes the page on success; the server authorizes and validates. */
function useAction() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const perform = (fn: () => Promise<ActionResult<unknown>>, onDone?: () => void) =>
    startTransition(async () => {
      setError(null);
      const result = await fn();
      if (!result.ok) setError(errorText(result));
      else {
        onDone?.();
        router.refresh();
      }
    });
  return { pending, error, perform };
}

export interface PolicyDocumentValues extends Values {
  title: string;
  documentType: string;
  ownerId: string;
  classification: string;
  audience: string;
}

/** Create a policy document (with its first draft) or edit the document's own fields. */
export function PolicyDocumentForm({
  action,
  initial,
  rowVersion,
  people,
  mode,
  cancelHref,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  initial: PolicyDocumentValues;
  rowVersion?: number;
  people: NamedOption[];
  mode: "create" | "edit";
  cancelHref: string;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const f = useFields(initial, state);
  return (
    <FormFrame state={state} rowVersion={rowVersion} pending={pending} submitLabel={mode === "create" ? "Create policy document" : "Save changes"} cancelHref={cancelHref} formAction={formAction}>
      <Section title="Policy document">
        <div className="md:col-span-2">{f.text("title", "Title", { required: true, hint: "For example \"Access Control Standard\"." })}</div>
        {f.select("documentType", "Document type", DOCUMENT_TYPES, { required: true, empty: "Choose a type", hint: "A policy needs CISO approval on top of its approval authority unless the CISO is that authority." })}
        {f.select("ownerId", "Owner", people, { required: true, empty: "Choose an owner", hint: "The named business person accountable for the document. The owner cannot approve it." })}
        {f.select("classification", "Confidentiality", CLASSIFICATION_OPTIONS, { required: true, hint: "Who may see the document. Restricted documents are visible to the owner, authors and cleared roles." })}
        {mode === "create" && <div className="md:col-span-3">{f.text("audience", "Audience", { hint: "Optional. Who the document applies to; you can change it in the draft." })}</div>}
      </Section>
    </FormFrame>
  );
}

export interface PolicyDraftValues extends Values {
  body: string;
  changeSummary: string;
  effectiveDate: string;
  reviewDate: string;
  approvalAuthority: string;
  audience: string;
}

function CheckboxGroup({ name, legend, options, selected, hint }: { name: string; legend: string; options: NamedOption[]; selected: string[]; hint: string }) {
  return (
    <fieldset>
      <legend className="label">{legend}</legend>
      {options.length === 0 ? (
        <p className="hint">None are defined for your organization.</p>
      ) : (
        <div className="max-h-40 space-y-1 overflow-y-auto rounded border border-line p-2">
          {options.map((o) => (
            <label key={o.id} className="flex items-center gap-2">
              <input type="checkbox" name={name} value={o.id} defaultChecked={selected.includes(o.id)} />
              {o.name}
            </label>
          ))}
        </div>
      )}
      <p className="hint">{hint}</p>
    </fieldset>
  );
}

/** Edit the open version. Saving a version in review is a material change: the server ends its approval run. */
export function PolicyDraftForm({
  action,
  initial,
  rowVersion,
  versionNumber,
  inReview,
  selectedBusinessUnits,
  selectedRegions,
  options,
  cancelHref,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  initial: PolicyDraftValues;
  rowVersion: number;
  versionNumber: number;
  inReview: boolean;
  selectedBusinessUnits: string[];
  selectedRegions: string[];
  options: { businessUnits: NamedOption[]; regions: NamedOption[]; approvalAuthorities: NamedOption[] };
  cancelHref: string;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const f = useFields(initial, state);
  return (
    <FormFrame state={state} rowVersion={rowVersion} pending={pending} submitLabel={inReview ? "Save and return to draft" : "Save draft"} cancelHref={cancelHref} formAction={formAction}>
      {inReview && (
        <Alert tone="warning">
          Version {versionNumber} is in review. Saving a change is a material change: the approval run ends, its open steps are invalidated, and the version returns to draft for resubmission.
        </Alert>
      )}
      <Section title={`Version ${versionNumber} content`}>
        <div className="md:col-span-3">{f.text("body", "Policy text", { rows: 14, hint: "Markdown is supported. Required to submit." })}</div>
        <div className="md:col-span-3">{f.text("changeSummary", "Summary of changes", { rows: 2, hint: versionNumber > 1 ? "Required to submit a new version: what changed from the version in force." : "Optional for a first version." })}</div>
      </Section>
      <Section title="Applicability and approval">
        {f.text("effectiveDate", "Effective date", { type: "date", hint: "Required to submit. Cannot be in the past." })}
        {f.text("reviewDate", "Next review date", { type: "date", hint: "Required to submit. After the effective date." })}
        {f.select("approvalAuthority", "Approval authority", options.approvalAuthorities, { empty: "Not chosen", hint: "The role that approves this document after the compliance review." })}
        <div className="md:col-span-3">{f.text("audience", "Audience", { hint: "Required to submit. For example \"All employees and contractors\"." })}</div>
        <CheckboxGroup name="businessUnitIds" legend="Business units" options={options.businessUnits} selected={selectedBusinessUnits} hint="Leave all unchecked when the document applies to every business unit." />
        <CheckboxGroup name="regionIds" legend="Geography" options={options.regions} selected={selectedRegions} hint="Leave all unchecked when the document applies everywhere." />
      </Section>
    </FormFrame>
  );
}

/** Submit, publish, withdraw or start a new version, depending on what the server says the caller may do. */
export function PolicyVersionActions({
  policyNumber,
  rowVersion,
  can,
  submitBlocked,
}: {
  policyNumber: string;
  rowVersion: number | null;
  can: { submit: boolean; publish: boolean; withdraw: boolean; startVersion: boolean };
  submitBlocked: boolean;
}) {
  const { pending, error, perform } = useAction();
  const [withdrawing, setWithdrawing] = useState(false);
  const [reason, setReason] = useState("");
  if (!can.submit && !can.publish && !can.withdraw && !can.startVersion) return null;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {can.submit && rowVersion !== null && (
          <button type="button" className="btn btn-primary" disabled={pending || submitBlocked} onClick={() => perform(() => policyVersionAction(policyNumber, "submit", { rowVersion }))}>
            Submit for approval
          </button>
        )}
        {can.publish && rowVersion !== null && (
          <button type="button" className="btn btn-primary" disabled={pending} onClick={() => perform(() => policyVersionAction(policyNumber, "publish", { rowVersion }))}>
            Publish this version
          </button>
        )}
        {can.withdraw && !withdrawing && (
          <button type="button" className="btn" disabled={pending} onClick={() => setWithdrawing(true)}>
            Withdraw to draft
          </button>
        )}
        {can.startVersion && (
          <button type="button" className="btn btn-primary" disabled={pending} onClick={() => perform(() => startPolicyVersionAction(policyNumber))}>
            Start a new version
          </button>
        )}
      </div>
      {withdrawing && rowVersion !== null && (
        <form
          className="space-y-2 rounded border border-line p-3"
          aria-label="Withdraw the version"
          onSubmit={(e) => {
            e.preventDefault();
            perform(() => policyVersionAction(policyNumber, "withdraw", { rowVersion, reason }), () => setWithdrawing(false));
          }}
        >
          <label className="label" htmlFor="withdraw-reason">Reason for withdrawing</label>
          <textarea id="withdraw-reason" rows={2} className="input" value={reason} onChange={(e) => setReason(e.target.value)} />
          <p className="hint">Required, at least 10 characters. The approval run ends and its open steps are invalidated.</p>
          <div className="flex gap-2">
            <button type="submit" className="btn btn-primary" disabled={pending}>Withdraw</button>
            <button type="button" className="btn" onClick={() => setWithdrawing(false)}>Cancel</button>
          </div>
        </form>
      )}
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}

/** Decide one approval step. The server re-checks the role, segregation of duties, the record version and its hash. */
export function PolicyStepDecision({
  policyNumber,
  step,
  onBehalfOf = null,
}: {
  policyNumber: string;
  step: { id: string; label: string; recordVersionId: string; version: number; sha256: string };
  /** The delegator whose authority the decision would use, when the caller decides under a delegation. */
  onBehalfOf?: string | null;
}) {
  const { pending, error, perform } = useAction();
  const [decision, setDecision] = useState<"APPROVE" | "RETURN" | "">("");
  const [rationale, setRationale] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const id = (f: string) => `${f}-${step.id}`;
  return (
    <form
      className="space-y-2"
      aria-label={`${step.label} for ${policyNumber}`}
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => decidePolicyStepAction({ stepId: step.id, recordVersionId: step.recordVersionId, contentSha256: step.sha256, decision, rationale }));
      }}
    >
      {onBehalfOf && (
        <p className="text-muted" data-testid="decide-on-behalf">
          You decide this step on behalf of {onBehalfOf}, under their delegation. The decision records both of you.
        </p>
      )}
      <fieldset>
        <legend className="label">Decision</legend>
        <div className="flex flex-wrap gap-4">
          <label className="flex items-center gap-2">
            <input type="radio" name={id("decision")} checked={decision === "APPROVE"} onChange={() => setDecision("APPROVE")} />
            Approve
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name={id("decision")} checked={decision === "RETURN"} onChange={() => setDecision("RETURN")} />
            Return for changes
          </label>
        </div>
      </fieldset>
      <div>
        <label className="label" htmlFor={id("rationale")}>Rationale</label>
        <textarea id={id("rationale")} rows={3} className="input" value={rationale} onChange={(e) => setRationale(e.target.value)} />
        <p className="hint">Required, at least 10 characters. Recorded with your decision and in the audit history.</p>
      </div>
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-1" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
        <span>
          I have reviewed record version {step.version} of this document (content fingerprint <span className="font-mono text-xs">{step.sha256.slice(0, 12)}</span>).
        </span>
      </label>
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn btn-primary" disabled={pending || !decision || !confirmed}>
        {pending ? "Recording…" : "Record decision"}
      </button>
    </form>
  );
}

/** Link a library control as implementing the document, or remove a link. */
export function PolicyControlLinks({ policyNumber, linkable, linked }: { policyNumber: string; linkable: NamedOption[]; linked: { id: string; code: string }[] }) {
  const { pending, error, perform } = useAction();
  const [controlId, setControlId] = useState("");
  return (
    <div className="space-y-2 p-3">
      <form
        className="flex flex-wrap items-end gap-2"
        aria-label="Link a control"
        onSubmit={(e) => {
          e.preventDefault();
          perform(() => policyControlAction(policyNumber, true, { controlId }), () => setControlId(""));
        }}
      >
        <div className="min-w-64">
          <label className="label" htmlFor="policy-control">Control</label>
          <select id="policy-control" className="input" value={controlId} onChange={(e) => setControlId(e.target.value)}>
            <option value="">Choose a control</option>
            {linkable.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>
        <button type="submit" className="btn" disabled={pending || !controlId}>Link control</button>
      </form>
      {linked.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {linked.map((c) => (
            <button key={c.id} type="button" className="btn h-7" disabled={pending} onClick={() => perform(() => policyControlAction(policyNumber, false, { controlId: c.id }))}>
              Unlink {c.code}
            </button>
          ))}
        </div>
      )}
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}
