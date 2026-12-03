"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { createSoaAction, decideSoaStepAction, soaAction, soaEntryAction, type ActionResult } from "@/app/(app)/actions";
import { Alert } from "@/components/ui";
import type { NamedOption } from "@/lib/inventory";
import { SOA_DISCLAIMER, SOA_IMPLEMENTATION_OPTIONS, type SoaApplicabilityValue } from "@/lib/soa";

type Issue = { path: string; message: string };
const errorText = (r: { message: string; issues: Issue[] }) => [r.message, ...r.issues.map((i) => i.message)].join(" ");
const issueFor = (issues: Issue[], path: string) => issues.find((i) => i.path === path)?.message;

/** Runs one server action and refreshes the page on success; the server authorizes and validates. */
function useAction() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [issues, setIssues] = useState<Issue[]>([]);
  const perform = <T,>(fn: () => Promise<ActionResult<T>>, onDone?: (data: T) => void) =>
    startTransition(async () => {
      setError(null);
      setIssues([]);
      const result = await fn();
      if (!result.ok) {
        setError(errorText(result));
        setIssues(result.issues);
      } else {
        onDone?.(result.data);
        router.refresh();
      }
    });
  return { pending, error, issues, perform, router };
}

function Labelled({ id, label, hint, error, children }: { id: string; label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      {children}
      <p id={`${id}-msg`} className={error ? "error" : "hint"}>{error ?? hint}</p>
    </div>
  );
}

// ───────────────────────────── Statements ─────────────────────────────

export function SoaCreateForm({ candidates }: { candidates: { id: string; name: string }[] }) {
  const { pending, error, issues, perform, router } = useAction();
  const [v, setV] = useState({ frameworkVersionId: candidates[0]?.id ?? "", title: "", scopeStatement: "" });
  return (
    <form
      className="space-y-3 p-3"
      aria-label="Create a Statement of Applicability"
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => createSoaAction(v), (data) => router.push(`/soa/${data.id}`));
      }}
    >
      <Labelled id="soa-version" label="Framework version" error={issueFor(issues, "frameworkVersionId")} hint="An active ISO/IEC 27001 version. Every requirement without sub-requirements becomes an entry.">
        <select id="soa-version" className="input" value={v.frameworkVersionId} onChange={(e) => setV({ ...v, frameworkVersionId: e.target.value })}>
          {candidates.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </Labelled>
      <Labelled id="soa-title" label="Title" error={issueFor(issues, "title")}>
        <input id="soa-title" className="input" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} />
      </Labelled>
      <Labelled id="soa-scope" label="Scope" error={issueFor(issues, "scopeStatement")} hint="The scope of the information security management system this statement covers.">
        <textarea id="soa-scope" rows={3} className="input" value={v.scopeStatement} onChange={(e) => setV({ ...v, scopeStatement: e.target.value })} />
      </Labelled>
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Creating…" : "Create statement"}</button>
    </form>
  );
}

export function SoaEditForm({ soaId, title, scopeStatement, rowVersion }: { soaId: string; title: string; scopeStatement: string; rowVersion: number }) {
  const { pending, error, issues, perform } = useAction();
  const [v, setV] = useState({ title, scopeStatement });
  return (
    <form
      className="space-y-3 p-3"
      aria-label="Edit the statement"
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => soaAction(soaId, "update", { ...v, rowVersion }));
      }}
    >
      <Labelled id="soa-edit-title" label="Title" error={issueFor(issues, "title")}>
        <input id="soa-edit-title" className="input" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} />
      </Labelled>
      <Labelled id="soa-edit-scope" label="Scope" error={issueFor(issues, "scopeStatement")}>
        <textarea id="soa-edit-scope" rows={3} className="input" value={v.scopeStatement} onChange={(e) => setV({ ...v, scopeStatement: e.target.value })} />
      </Labelled>
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn" disabled={pending}>{pending ? "Saving…" : "Save title and scope"}</button>
    </form>
  );
}

export function SoaAttestForm({ soaId, rowVersion }: { soaId: string; rowVersion: number }) {
  const { pending, error, issues, perform } = useAction();
  const [attestation, setAttestation] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  return (
    <form
      className="space-y-3 p-3"
      aria-label="Attest a licence"
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => soaAction(soaId, "attest", { attestation, rowVersion }));
      }}
    >
      <Labelled id="soa-attestation" label="Licence attestation" error={issueFor(issues, "attestation")} hint="State the licence the organization holds for this framework's text and how (at least 20 characters). It cannot be changed or withdrawn.">
        <textarea id="soa-attestation" rows={2} className="input" value={attestation} onChange={(e) => setAttestation(e.target.value)} />
      </Labelled>
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-1" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
        <span>I confirm that the organization holds this licence. Titles and text will be included in versions published and exported from now on.</span>
      </label>
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn" disabled={pending || !confirmed}>{pending ? "Recording…" : "Record attestation"}</button>
    </form>
  );
}

export function SoaSubmitButton({ soaId, rowVersion, contentSha256, blocked }: { soaId: string; rowVersion: number; contentSha256: string; blocked: boolean }) {
  const { pending, error, perform } = useAction();
  return (
    <div className="space-y-2">
      <button type="button" className="btn btn-primary" disabled={pending || blocked} onClick={() => perform(() => soaAction(soaId, "submit", { rowVersion, contentSha256 }))}>
        {pending ? "Submitting…" : "Submit for approval"}
      </button>
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}

export function SoaWithdrawForm({ soaId, rowVersion }: { soaId: string; rowVersion: number }) {
  const { pending, error, issues, perform } = useAction();
  const [reason, setReason] = useState("");
  return (
    <form
      className="space-y-2"
      aria-label="Withdraw from approval"
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => soaAction(soaId, "withdraw", { reason, rowVersion }));
      }}
    >
      <Labelled id="soa-withdraw" label="Reason for withdrawing" error={issueFor(issues, "reason")} hint="At least 10 characters. Open approval steps are invalidated.">
        <input id="soa-withdraw" className="input" value={reason} onChange={(e) => setReason(e.target.value)} />
      </Labelled>
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn" disabled={pending}>{pending ? "Withdrawing…" : "Withdraw"}</button>
    </form>
  );
}

export function SoaAddControlForm({ soaId, rowVersion, controls }: { soaId: string; rowVersion: number; controls: NamedOption[] }) {
  const { pending, error, issues, perform, router } = useAction();
  const [controlId, setControlId] = useState(controls[0]?.id ?? "");
  return (
    <form
      className="space-y-3 p-3"
      aria-label="Add an organization control"
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => soaAction(soaId, "addControl", { controlId, rowVersion }), (id) => router.push(`/soa/${soaId}/entries/${id}`));
      }}
    >
      <Labelled id="soa-control" label="Control" error={issueFor(issues, "controlId")} hint="A control of your control library that is not an ISO/IEC 27001 Annex A control.">
        <select id="soa-control" className="input" value={controlId} onChange={(e) => setControlId(e.target.value)}>
          {controls.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </Labelled>
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn btn-primary" disabled={pending || !controlId}>{pending ? "Adding…" : "Add to the statement"}</button>
    </form>
  );
}

// ───────────────────────────── Entries ─────────────────────────────

export interface SoaEntryValues {
  applicability: SoaApplicabilityValue | null;
  inclusionJustification: string | null;
  exclusionJustification: string | null;
  implementationStatus: string | null;
  ownerId: string | null;
  reviewDueOn: string;
  description: string | null;
}

/** One entry's decision. Only the fields the decision uses are sent. */
export function SoaEntryForm({ entryId, reference, values, people, rowVersion }: { entryId: string; reference: string; values: SoaEntryValues; people: NamedOption[]; rowVersion: number }) {
  const { pending, error, issues, perform } = useAction();
  const [v, setV] = useState({
    applicability: values.applicability ?? "",
    inclusionJustification: values.inclusionJustification ?? "",
    exclusionJustification: values.exclusionJustification ?? "",
    implementationStatus: values.implementationStatus ?? "",
    ownerId: values.ownerId ?? "",
    reviewDueOn: values.reviewDueOn,
    description: values.description ?? "",
  });
  const applicable = v.applicability === "APPLICABLE";
  const excluded = v.applicability === "NOT_APPLICABLE";
  return (
    <form
      className="space-y-3 p-3"
      aria-label={`Decision for ${reference}`}
      onSubmit={(e) => {
        e.preventDefault();
        perform(() =>
          soaEntryAction(entryId, "update", {
            applicability: v.applicability,
            inclusionJustification: applicable ? v.inclusionJustification : "",
            exclusionJustification: excluded ? v.exclusionJustification : "",
            implementationStatus: applicable ? v.implementationStatus : "",
            ownerId: v.ownerId,
            reviewDueOn: v.reviewDueOn,
            description: v.description,
            rowVersion,
          }),
        );
      }}
    >
      <fieldset>
        <legend className="label">Applicability</legend>
        <div className="flex flex-wrap gap-4">
          <label className="flex items-center gap-2">
            <input type="radio" name="applicability" checked={applicable} onChange={() => setV({ ...v, applicability: "APPLICABLE" })} />
            Applicable
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="applicability" checked={excluded} onChange={() => setV({ ...v, applicability: "NOT_APPLICABLE" })} />
            Not applicable
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="applicability" checked={!v.applicability} onChange={() => setV({ ...v, applicability: "" })} />
            Not decided
          </label>
        </div>
        {issueFor(issues, "applicability") && <p className="error">{issueFor(issues, "applicability")}</p>}
      </fieldset>
      {applicable && (
        <>
          <Labelled id="soa-inclusion" label="Justification for inclusion" error={issueFor(issues, "inclusionJustification")} hint="Why the control is included: the risks it treats, or the requirement that calls for it.">
            <textarea id="soa-inclusion" rows={2} className="input" value={v.inclusionJustification} onChange={(e) => setV({ ...v, inclusionJustification: e.target.value })} />
          </Labelled>
          <Labelled id="soa-implementation" label="Implementation status" error={issueFor(issues, "implementationStatus")} hint="Implemented needs linked evidence before the statement can be submitted.">
            <select id="soa-implementation" className="input" value={v.implementationStatus} onChange={(e) => setV({ ...v, implementationStatus: e.target.value })}>
              <option value="">Not recorded</option>
              {SOA_IMPLEMENTATION_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </Labelled>
        </>
      )}
      {excluded && (
        <Labelled id="soa-exclusion" label="Justification for exclusion" error={issueFor(issues, "exclusionJustification")} hint="Why the control does not apply within the scope.">
          <textarea id="soa-exclusion" rows={2} className="input" value={v.exclusionJustification} onChange={(e) => setV({ ...v, exclusionJustification: e.target.value })} />
        </Labelled>
      )}
      <Labelled id="soa-owner" label="Responsible owner" error={issueFor(issues, "ownerId")}>
        <select id="soa-owner" className="input" value={v.ownerId} onChange={(e) => setV({ ...v, ownerId: e.target.value })}>
          <option value="">No owner</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </Labelled>
      <Labelled id="soa-review" label="Review date" error={issueFor(issues, "reviewDueOn")}>
        <input id="soa-review" type="date" className="input" value={v.reviewDueOn} onChange={(e) => setV({ ...v, reviewDueOn: e.target.value })} />
      </Labelled>
      <Labelled id="soa-description" label="Control description" error={issueFor(issues, "description")} hint="Your organization's description of the control.">
        <textarea id="soa-description" rows={3} className="input" value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} />
      </Labelled>
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Save entry"}</button>
    </form>
  );
}

export function SoaLinkForm({ entryId, kind, options }: { entryId: string; kind: "risk" | "evidence"; options: NamedOption[] }) {
  const { pending, error, perform } = useAction();
  const [id, setId] = useState("");
  const field = kind === "risk" ? "riskId" : "evidenceId";
  const label = kind === "risk" ? "Link a risk" : "Link evidence";
  return (
    <form
      className="flex flex-wrap items-end gap-2 p-3"
      aria-label={label}
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => soaEntryAction(entryId, kind === "risk" ? "linkRisk" : "linkEvidence", { [field]: id }), () => setId(""));
      }}
    >
      <div className="min-w-72 flex-1">
        <label className="label" htmlFor={`soa-link-${kind}`}>{label}</label>
        <select id={`soa-link-${kind}`} className="input" value={id} onChange={(e) => setId(e.target.value)}>
          <option value="">Choose…</option>
          {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </div>
      <button type="submit" className="btn" disabled={pending || !id}>{pending ? "Linking…" : "Link"}</button>
      {error && <Alert tone="error">{error}</Alert>}
    </form>
  );
}

export function SoaUnlinkButton({ entryId, kind, linkId, name }: { entryId: string; kind: "risk" | "evidence"; linkId: string; name: string }) {
  const { pending, error, perform } = useAction();
  return (
    <>
      <button type="button" className="btn" disabled={pending} aria-label={`Unlink ${name}`} onClick={() => perform(() => soaEntryAction(entryId, kind === "risk" ? "unlinkRisk" : "unlinkEvidence", { linkId }))}>
        {pending ? "Unlinking…" : "Unlink"}
      </button>
      {error && <Alert tone="error">{error}</Alert>}
    </>
  );
}

export function SoaRemoveEntryForm({ soaId, entryId, rowVersion }: { soaId: string; entryId: string; rowVersion: number }) {
  const { pending, error, issues, perform, router } = useAction();
  const [reason, setReason] = useState("");
  return (
    <form
      className="space-y-2 p-3"
      aria-label="Remove from the statement"
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => soaEntryAction(entryId, "remove", { reason, rowVersion }), () => router.push(`/soa/${soaId}`));
      }}
    >
      <Labelled id="soa-remove" label="Reason for removing this organization control" error={issueFor(issues, "reason")} hint="At least 10 characters. It stays in the statement's history and earlier published versions.">
        <input id="soa-remove" className="input" value={reason} onChange={(e) => setReason(e.target.value)} />
      </Labelled>
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn" disabled={pending}>{pending ? "Removing…" : "Remove from the statement"}</button>
    </form>
  );
}

// ───────────────────────────── Approval ─────────────────────────────

export function SoaStepDecision({ title, step, onBehalfOf = null }: { title: string; step: { id: string; label: string; recordVersionId: string; version: number; sha256: string }; onBehalfOf?: string | null }) {
  const { pending, error, perform } = useAction();
  const [decision, setDecision] = useState<"APPROVE" | "RETURN" | "">("");
  const [rationale, setRationale] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const id = (f: string) => `${f}-${step.id}`;
  return (
    <form
      className="space-y-2"
      aria-label={`${step.label} for ${title}`}
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => decideSoaStepAction({ stepId: step.id, recordVersionId: step.recordVersionId, contentSha256: step.sha256, decision, rationale }));
      }}
    >
      {onBehalfOf && <p className="text-muted">You decide this step on behalf of {onBehalfOf}, under their delegation.</p>}
      <fieldset>
        <legend className="label">Decision</legend>
        <div className="flex flex-wrap gap-4">
          <label className="flex items-center gap-2">
            <input type="radio" name={id("decision")} checked={decision === "APPROVE"} onChange={() => setDecision("APPROVE")} />
            Approve and publish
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
          I have reviewed record version {step.version} of this statement (content fingerprint <span className="font-mono text-xs">{step.sha256.slice(0, 12)}</span>). {SOA_DISCLAIMER}
        </span>
      </label>
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn btn-primary" disabled={pending || !decision || !confirmed}>{pending ? "Recording…" : "Record decision"}</button>
    </form>
  );
}
