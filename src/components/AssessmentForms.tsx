"use client";

import { useState } from "react";
import { assessmentAction, assessmentItemAction, createAssessmentAction, decideAssessmentStepAction, requestMoreAssessmentEvidenceAction, startReassessmentAction } from "@/app/(app)/actions";
import { Labelled, useAction } from "@/components/TemplateForms";
import { Alert } from "@/components/ui";
import type { Classification } from "@/generated/prisma/enums";

type Issue = { path: string; message: string };
const issueFor = (issues: Issue[], path: string) => issues.find((i) => i.path === path || i.path.startsWith(`${path}.`))?.message;

type Named = { id: string; name: string };
type Person = { id: string; name: string; title: string | null };

export interface AssessmentOptionsProps {
  templates: { id: string; label: string; assessmentType: string; sections: { key: string; title: string }[] }[];
  people: Person[];
  assessors: Person[];
  reviewers: Person[];
  businessUnits: Named[];
  legalEntities: Named[];
  regions: Named[];
  assets: { id: string; assetNumber: string; name: string }[];
  processes: { id: string; processNumber: string; name: string }[];
  frameworks: { id: string; key: string; name: string }[];
}

export interface AssessmentDetailsValues {
  title: string;
  scope: string;
  assumptions: string;
  executiveSummary: string;
  businessUnitId: string;
  legalEntityId: string;
  regionId: string;
  ownerId: string;
  assessorId: string;
  reviewerIds: string[];
  assetIds: string[];
  processIds: string[];
  frameworkIds: string[];
  classification: Classification;
  crownJewel: boolean;
  startDate: string;
  dueDate: string;
  reassessmentDueOn: string;
}

const EMPTY_DETAILS: AssessmentDetailsValues = {
  title: "",
  scope: "",
  assumptions: "",
  executiveSummary: "",
  businessUnitId: "",
  legalEntityId: "",
  regionId: "",
  ownerId: "",
  assessorId: "",
  reviewerIds: [],
  assetIds: [],
  processIds: [],
  frameworkIds: [],
  classification: "INTERNAL",
  crownJewel: false,
  startDate: "",
  dueDate: "",
  reassessmentDueOn: "",
};

const CLASSIFICATIONS: { value: Classification; label: string }[] = [
  { value: "PUBLIC", label: "Public" },
  { value: "INTERNAL", label: "Internal" },
  { value: "CONFIDENTIAL", label: "Confidential" },
  { value: "RESTRICTED", label: "Restricted" },
];

const personLabel = (p: Person) => (p.title ? `${p.name}, ${p.title}` : p.name);

function Pick({ id, label, hint, error, value, options, onChange, none = "Not set" }: { id: string; label: string; hint?: string; error?: string; value: string; options: [string, string][]; onChange: (v: string) => void; none?: string }) {
  return (
    <Labelled id={id} label={label} hint={hint} error={error}>
      <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={`${id}-msg`}>
        <option value="">{none}</option>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </Labelled>
  );
}

function Many({ id, legend, hint, error, selected, options, onChange }: { id: string; legend: string; hint?: string; error?: string; selected: string[]; options: [string, string][]; onChange: (v: string[]) => void }) {
  return (
    <fieldset aria-describedby={`${id}-msg`}>
      <legend className="label">{legend}</legend>
      {options.length === 0 ? (
        <p className="text-muted">None available.</p>
      ) : (
        <div className="grid max-h-40 gap-1 overflow-y-auto rounded border border-line p-2 sm:grid-cols-2">
          {options.map(([v, l]) => (
            <label key={v} className="flex items-center gap-2">
              <input type="checkbox" checked={selected.includes(v)} onChange={(e) => onChange(e.target.checked ? [...selected, v] : selected.filter((x) => x !== v))} />
              {l}
            </label>
          ))}
        </div>
      )}
      <p id={`${id}-msg`} className={error ? "error" : "hint"}>{error ?? hint}</p>
    </fieldset>
  );
}

/**
 * Sets up a new assessment, or edits the set-up of one that has not been submitted. The server
 * checks every reference, the people rules and the row version.
 */
export function AssessmentDetailsForm({ options, initial = EMPTY_DETAILS, edit }: { options: AssessmentOptionsProps; initial?: AssessmentDetailsValues; edit?: { assessmentId: string; rowVersion: number } }) {
  const { pending, error, issues, perform, router } = useAction();
  const [templateVersionId, setTemplate] = useState("");
  const [v, setV] = useState(initial);
  const set = <K extends keyof AssessmentDetailsValues>(k: K, value: AssessmentDetailsValues[K]) => setV((x) => ({ ...x, [k]: value }));
  const people = options.people.map((p): [string, string] => [p.id, personLabel(p)]);
  return (
    <form
      className="space-y-3 p-3"
      aria-label={edit ? "Edit the assessment" : "Set up an assessment"}
      onSubmit={(e) => {
        e.preventDefault();
        if (edit) perform(() => assessmentAction(edit.assessmentId, "update", { ...v, rowVersion: edit.rowVersion }));
        else perform(() => createAssessmentAction({ ...v, templateVersionId }), (data) => router.push(`/assessments/${data.assessmentNumber}`));
      }}
    >
      {!edit && (
        <Pick
          id="asm-template"
          label="Template"
          hint="Published template versions only. The assessment keeps this version even when a later one is published."
          error={issueFor(issues, "templateVersionId")}
          value={templateVersionId}
          options={options.templates.map((t) => [t.id, t.label])}
          onChange={setTemplate}
          none="Choose a template"
        />
      )}
      <Labelled id="asm-title" label="Title" error={issueFor(issues, "title")}>
        <input id="asm-title" className="input" value={v.title} onChange={(e) => set("title", e.target.value)} />
      </Labelled>
      <Labelled id="asm-scope" label="Scope" hint="What is assessed and what is not. At least 10 characters." error={issueFor(issues, "scope")}>
        <textarea id="asm-scope" rows={3} className="input" value={v.scope} onChange={(e) => set("scope", e.target.value)} />
      </Labelled>
      <div className="grid gap-3 md:grid-cols-2">
        <Pick id="asm-owner" label="Business owner" hint="A named business person accountable for the assessed scope." error={issueFor(issues, "ownerId")} value={v.ownerId} options={people} onChange={(x) => set("ownerId", x)} none="Choose the owner" />
        <Pick
          id="asm-assessor"
          label="Lead assessor"
          hint="Answers every question not assigned to someone else, and submits. Required before launch."
          error={issueFor(issues, "assessorId")}
          value={v.assessorId}
          options={options.assessors.map((p) => [p.id, personLabel(p)])}
          onChange={(x) => set("assessorId", x)}
        />
      </div>
      <Many
        id="asm-reviewers"
        legend="Named reviewers"
        hint="Optional. People with a reviewing role who are asked to review; anyone holding the step's role can still decide. Never the lead assessor or someone assigned questions."
        error={issueFor(issues, "reviewerIds")}
        selected={v.reviewerIds}
        options={options.reviewers.map((p) => [p.id, personLabel(p)])}
        onChange={(x) => set("reviewerIds", x)}
      />
      <div className="grid gap-3 md:grid-cols-3">
        <Pick id="asm-bu" label="Business unit" error={issueFor(issues, "businessUnitId")} value={v.businessUnitId} options={options.businessUnits.map((b) => [b.id, b.name])} onChange={(x) => set("businessUnitId", x)} />
        <Pick id="asm-le" label="Legal entity" error={issueFor(issues, "legalEntityId")} value={v.legalEntityId} options={options.legalEntities.map((b) => [b.id, b.name])} onChange={(x) => set("legalEntityId", x)} />
        <Pick id="asm-region" label="Region" error={issueFor(issues, "regionId")} value={v.regionId} options={options.regions.map((b) => [b.id, b.name])} onChange={(x) => set("regionId", x)} />
      </div>
      <Many id="asm-assets" legend="Assets in scope" error={issueFor(issues, "assetIds")} selected={v.assetIds} options={options.assets.map((a) => [a.id, `${a.assetNumber} ${a.name}`])} onChange={(x) => set("assetIds", x)} />
      <Many id="asm-processes" legend="Business processes in scope" error={issueFor(issues, "processIds")} selected={v.processIds} options={options.processes.map((p) => [p.id, `${p.processNumber} ${p.name}`])} onChange={(x) => set("processIds", x)} />
      <Many
        id="asm-frameworks"
        legend="Regulatory applicability"
        hint="Frameworks this organization recorded as applicable in the Framework Library."
        error={issueFor(issues, "frameworkIds")}
        selected={v.frameworkIds}
        options={options.frameworks.map((f) => [f.id, f.name])}
        onChange={(x) => set("frameworkIds", x)}
      />
      <div className="grid gap-3 md:grid-cols-2">
        <Labelled id="asm-class" label="Data classification" hint="The most sensitive data in scope. It is also the confidentiality of this assessment." error={issueFor(issues, "classification")}>
          <select id="asm-class" className="input" value={v.classification} onChange={(e) => set("classification", e.target.value as Classification)}>
            {CLASSIFICATIONS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </Labelled>
        <label className="flex items-center gap-2 pt-6">
          <input type="checkbox" checked={v.crownJewel} onChange={(e) => set("crownJewel", e.target.checked)} />
          Crown jewel in scope
        </label>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        <Labelled id="asm-start" label="Start date" error={issueFor(issues, "startDate")}>
          <input id="asm-start" type="date" className="input" value={v.startDate} onChange={(e) => set("startDate", e.target.value)} />
        </Labelled>
        <Labelled id="asm-due" label="Due date" error={issueFor(issues, "dueDate")}>
          <input id="asm-due" type="date" className="input" value={v.dueDate} onChange={(e) => set("dueDate", e.target.value)} />
        </Labelled>
        <Labelled id="asm-reassess" label="Reassessment due" hint="When the scope should be assessed again." error={issueFor(issues, "reassessmentDueOn")}>
          <input id="asm-reassess" type="date" className="input" value={v.reassessmentDueOn} onChange={(e) => set("reassessmentDueOn", e.target.value)} />
        </Labelled>
      </div>
      <Labelled id="asm-assumptions" label="Assumptions" hint="Optional now. The workflow may require them on submission." error={issueFor(issues, "assumptions")}>
        <textarea id="asm-assumptions" rows={2} className="input" value={v.assumptions} onChange={(e) => set("assumptions", e.target.value)} />
      </Labelled>
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? "Saving…" : edit ? "Save changes" : "Set up the assessment"}
      </button>
    </form>
  );
}

/** The lead assessor's executive summary and assumptions, written before submission. */
export function AssessmentSummaryForm({ assessmentId, rowVersion, executiveSummary, assumptions }: { assessmentId: string; rowVersion: number; executiveSummary: string; assumptions: string }) {
  const { pending, error, issues, perform } = useAction();
  const [v, setV] = useState({ executiveSummary, assumptions });
  return (
    <form
      className="space-y-3 p-3"
      aria-label="Executive summary"
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => assessmentAction(assessmentId, "summary", { ...v, rowVersion }));
      }}
    >
      <Labelled id="asm-summary" label="Executive summary" hint="What the assessment found, for the owner and reviewers." error={issueFor(issues, "executiveSummary")}>
        <textarea id="asm-summary" rows={4} className="input" value={v.executiveSummary} onChange={(e) => setV({ ...v, executiveSummary: e.target.value })} />
      </Labelled>
      <Labelled id="asm-summary-assumptions" label="Assumptions" error={issueFor(issues, "assumptions")}>
        <textarea id="asm-summary-assumptions" rows={2} className="input" value={v.assumptions} onChange={(e) => setV({ ...v, assumptions: e.target.value })} />
      </Labelled>
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn" disabled={pending}>{pending ? "Saving…" : "Save summary"}</button>
    </form>
  );
}

type MoveField = { name: string; label: string; hint?: string; kind: "textarea" | "date"; required?: boolean };

/**
 * One lifecycle move: launch, submit, start review, withdraw, remediation required, close or
 * cancel. The server checks the status, the caller's authority and the row version.
 */
export function AssessmentMoveForm({
  assessmentId,
  rowVersion,
  action,
  label,
  fields = [],
  primary = false,
  confirm,
  disabled = false,
}: {
  assessmentId: string;
  rowVersion: number;
  action: "launch" | "submit" | "startReview" | "withdraw" | "remediation" | "close" | "cancel";
  label: string;
  fields?: MoveField[];
  primary?: boolean;
  confirm?: string;
  disabled?: boolean;
}) {
  const { pending, error, issues, perform } = useAction();
  const [values, setValues] = useState<Record<string, string>>({});
  const [confirmed, setConfirmed] = useState(!confirm);
  const id = (n: string) => `move-${action}-${n}`;
  return (
    <form
      className="space-y-2"
      aria-label={label}
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => assessmentAction(assessmentId, action, { ...values, rowVersion }));
      }}
    >
      {fields.map((f) => (
        <Labelled key={f.name} id={id(f.name)} label={f.label} hint={f.hint} error={issueFor(issues, f.name)}>
          {f.kind === "textarea" ? (
            <textarea id={id(f.name)} rows={2} className="input" value={values[f.name] ?? ""} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })} />
          ) : (
            <input id={id(f.name)} type="date" className="input w-48" value={values[f.name] ?? ""} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })} />
          )}
        </Labelled>
      ))}
      {confirm && (
        <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-1" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
          <span>{confirm}</span>
        </label>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className={primary ? "btn btn-primary" : "btn"} disabled={pending || disabled || !confirmed}>
        {pending ? "Working…" : label}
      </button>
    </form>
  );
}

/** Assigns a section or a question to someone, replacing any assignment it has. */
export function AssignForm({ assessmentId, rowVersion, sections, questions, people }: { assessmentId: string; rowVersion: number; sections: { key: string; title: string }[]; questions: { key: string; prompt: string }[]; people: Person[] }) {
  const { pending, error, issues, perform } = useAction();
  const [v, setV] = useState({ target: "section" as "section" | "question", key: "", assigneeId: "", reason: "" });
  const targets = v.target === "section" ? sections.map((s): [string, string] => [s.key, `${s.key} ${s.title}`]) : questions.map((q): [string, string] => [q.key, `${q.key} ${q.prompt}`]);
  return (
    <form
      className="space-y-3 p-3"
      aria-label="Assign questions"
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => assessmentAction(assessmentId, "assign", { ...v, rowVersion }), () => setV({ ...v, key: "", assigneeId: "", reason: "" }));
      }}
    >
      <fieldset>
        <legend className="label">Assign</legend>
        <div className="flex gap-4">
          <label className="flex items-center gap-2">
            <input type="radio" name="assign-target" checked={v.target === "section"} onChange={() => setV({ ...v, target: "section", key: "" })} />A section
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="assign-target" checked={v.target === "question"} onChange={() => setV({ ...v, target: "question", key: "" })} />A single question
          </label>
        </div>
      </fieldset>
      <div className="grid gap-3 md:grid-cols-2">
        <Pick id="assign-key" label={v.target === "section" ? "Section" : "Question"} error={issueFor(issues, "key")} value={v.key} options={targets} onChange={(key) => setV({ ...v, key })} none="Choose" />
        <Pick
          id="assign-assignee"
          label="Answered by"
          hint="People whose role can answer assessments. A question assignment wins over its section's."
          error={issueFor(issues, "assigneeId")}
          value={v.assigneeId}
          options={people.map((p) => [p.id, personLabel(p)])}
          onChange={(assigneeId) => setV({ ...v, assigneeId })}
          none="Choose a person"
        />
      </div>
      <Labelled id="assign-reason" label="Note" hint="Optional. Recorded with the assignment." error={issueFor(issues, "reason")}>
        <input id="assign-reason" className="input" value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} />
      </Labelled>
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Assigning…" : "Assign"}</button>
    </form>
  );
}

/** Revoke an assignment, or delegate it to someone else (the assignee may delegate their own). */
export function AssignmentItemForm({ assignmentId, mode, people = [], what }: { assignmentId: string; mode: "revoke" | "delegate"; people?: Person[]; what: string }) {
  const { pending, error, issues, perform } = useAction();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ assigneeId: "", reason: "" });
  const label = mode === "revoke" ? "Revoke" : "Delegate";
  if (!open) return <button type="button" className="btn h-7" onClick={() => setOpen(true)} aria-label={`${label} ${what}`}>{label}</button>;
  const id = (n: string) => `${mode}-${assignmentId}-${n}`;
  return (
    <form
      className="space-y-2"
      aria-label={`${label} ${what}`}
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => assessmentItemAction(mode, { assignmentId, ...(mode === "delegate" ? v : { reason: v.reason }) }), () => setOpen(false));
      }}
    >
      {mode === "delegate" && (
        <Pick id={id("assignee")} label="Delegate to" error={issueFor(issues, "assigneeId")} value={v.assigneeId} options={people.map((p) => [p.id, personLabel(p)])} onChange={(assigneeId) => setV({ ...v, assigneeId })} none="Choose a person" />
      )}
      <Labelled id={id("reason")} label="Reason" hint="At least 10 characters." error={issueFor(issues, "reason")}>
        <input id={id("reason")} className="input" value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} />
      </Labelled>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex gap-2">
        <button type="submit" className="btn btn-primary h-7" disabled={pending}>{pending ? "Working…" : label}</button>
        <button type="button" className="btn h-7" onClick={() => setOpen(false)}>Keep</button>
      </div>
    </form>
  );
}

/** Asks the person answering a question (or the lead assessor) for evidence. */
export function EvidenceRequestForm({ assessmentId, questions }: { assessmentId: string; questions: { key: string; prompt: string }[] }) {
  const { pending, error, issues, perform } = useAction();
  const [v, setV] = useState({ questionKey: "", description: "", dueOn: "" });
  return (
    <form
      className="space-y-3 p-3"
      aria-label="Request evidence"
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => assessmentAction(assessmentId, "requestEvidence", v), () => setV({ questionKey: "", description: "", dueOn: "" }));
      }}
    >
      <Pick id="req-question" label="Question" hint="Optional. Without one, the lead assessor answers the request." error={issueFor(issues, "questionKey")} value={v.questionKey} options={questions.map((q) => [q.key, `${q.key} ${q.prompt}`])} onChange={(questionKey) => setV({ ...v, questionKey })} none="The assessment as a whole" />
      <Labelled id="req-description" label="What is needed" hint="At least 10 characters." error={issueFor(issues, "description")}>
        <textarea id="req-description" rows={2} className="input" value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} />
      </Labelled>
      <Labelled id="req-due" label="Needed by" error={issueFor(issues, "dueOn")}>
        <input id="req-due" type="date" className="input w-48" value={v.dueOn} onChange={(e) => setV({ ...v, dueOn: e.target.value })} />
      </Labelled>
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn" disabled={pending}>{pending ? "Requesting…" : "Request evidence"}</button>
    </form>
  );
}

/** Answers an open evidence request, optionally naming a document linked to the assessment. */
export function ProvideEvidenceForm({ requestId, evidence }: { requestId: string; evidence: { id: string; evidenceNumber: string; title: string }[] }) {
  const { pending, error, issues, perform } = useAction();
  const [v, setV] = useState({ responseNote: "", evidenceId: "" });
  const id = (n: string) => `provide-${requestId}-${n}`;
  return (
    <form
      className="space-y-2"
      aria-label="Provide the evidence"
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => assessmentItemAction("provide", { requestId, ...v }));
      }}
    >
      <Pick id={id("evidence")} label="Document" hint="Link the document on the Evidence tab first." error={issueFor(issues, "evidenceId")} value={v.evidenceId} options={evidence.map((d) => [d.id, `${d.evidenceNumber} ${d.title}`])} onChange={(evidenceId) => setV({ ...v, evidenceId })} none="No document" />
      <Labelled id={id("note")} label="Response" error={issueFor(issues, "responseNote")}>
        <textarea id={id("note")} rows={2} className="input" value={v.responseNote} onChange={(e) => setV({ ...v, responseNote: e.target.value })} />
      </Labelled>
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn btn-primary h-7" disabled={pending}>{pending ? "Saving…" : "Mark provided"}</button>
    </form>
  );
}

export function CancelRequestForm({ requestId }: { requestId: string }) {
  const { pending, error, issues, perform } = useAction();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  if (!open) return <button type="button" className="btn h-7" onClick={() => setOpen(true)}>Cancel request</button>;
  return (
    <form
      className="space-y-2"
      aria-label="Cancel the request"
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => assessmentItemAction("cancelRequest", { requestId, reason }), () => setOpen(false));
      }}
    >
      <Labelled id={`cancel-${requestId}`} label="Reason" hint="At least 10 characters." error={issueFor(issues, "reason")}>
        <input id={`cancel-${requestId}`} className="input" value={reason} onChange={(e) => setReason(e.target.value)} />
      </Labelled>
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn h-7" disabled={pending}>{pending ? "Cancelling…" : "Cancel request"}</button>
    </form>
  );
}

type Decision = "APPROVE" | "RETURN" | "MORE_EVIDENCE" | "";

/**
 * A review or approval decision on one step, bound to the record version and content fingerprint
 * the reviewer was shown. "Request more evidence" returns the submission and opens requests.
 */
export function AssessmentStepDecision({
  title,
  step,
  questions,
  onBehalfOf = null,
}: {
  title: string;
  step: { id: string; label: string; recordVersionId: string; version: number; sha256: string };
  questions: { key: string; prompt: string }[];
  onBehalfOf?: string | null;
}) {
  const { pending, error, issues, perform } = useAction();
  const [decision, setDecision] = useState<Decision>("");
  const [rationale, setRationale] = useState("");
  const [requests, setRequests] = useState([{ questionKey: "", description: "" }]);
  const [confirmed, setConfirmed] = useState(false);
  const id = (f: string) => `${f}-${step.id}`;
  const bound = { stepId: step.id, recordVersionId: step.recordVersionId, contentSha256: step.sha256, rationale };
  return (
    <form
      className="space-y-2"
      aria-label={`${step.label} for ${title}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (decision === "MORE_EVIDENCE") perform(() => requestMoreAssessmentEvidenceAction({ ...bound, requests }));
        else perform(() => decideAssessmentStepAction({ ...bound, decision }));
      }}
    >
      {onBehalfOf && <p className="text-muted">You decide this step on behalf of {onBehalfOf}, under their delegation.</p>}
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
          <label className="flex items-center gap-2">
            <input type="radio" name={id("decision")} checked={decision === "MORE_EVIDENCE"} onChange={() => setDecision("MORE_EVIDENCE")} />
            Request more evidence
          </label>
        </div>
      </fieldset>
      <div>
        <label className="label" htmlFor={id("rationale")}>Rationale</label>
        <textarea id={id("rationale")} rows={3} className="input" value={rationale} onChange={(e) => setRationale(e.target.value)} />
        <p className={issueFor(issues, "rationale") ? "error" : "hint"}>{issueFor(issues, "rationale") ?? "Required, at least 10 characters. Recorded with your decision and in the audit history."}</p>
      </div>
      {decision === "MORE_EVIDENCE" && (
        <fieldset className="space-y-2">
          <legend className="label">Evidence needed</legend>
          {requests.map((r, i) => (
            <div key={i} className="grid gap-2 md:grid-cols-[14rem_1fr]">
              <select aria-label={`Question for request ${i + 1}`} className="input" value={r.questionKey} onChange={(e) => setRequests(requests.map((x, j) => (j === i ? { ...x, questionKey: e.target.value } : x)))}>
                <option value="">The assessment as a whole</option>
                {questions.map((q) => <option key={q.key} value={q.key}>{q.key} {q.prompt}</option>)}
              </select>
              <input aria-label={`What is needed for request ${i + 1}`} className="input" value={r.description} onChange={(e) => setRequests(requests.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} />
            </div>
          ))}
          <p className={issueFor(issues, "requests") ? "error" : "hint"}>{issueFor(issues, "requests") ?? "Each request needs at least 10 characters. The submission is returned to the people answering."}</p>
          {requests.length < 10 && <button type="button" className="btn h-7" onClick={() => setRequests([...requests, { questionKey: "", description: "" }])}>Add another request</button>}
        </fieldset>
      )}
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-1" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
        <span>
          I have reviewed submission {step.version} of this assessment (content fingerprint <span className="font-mono text-xs">{step.sha256.slice(0, 12)}</span>), including its answers, evidence and score.
        </span>
      </label>
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn btn-primary" disabled={pending || !decision || !confirmed}>{pending ? "Recording…" : "Record decision"}</button>
    </form>
  );
}

/** Starts the reassessment of a closed assessment on the template's current published version. */
export function ReassessButton({ assessmentId, rowVersion }: { assessmentId: string; rowVersion: number }) {
  const { pending, error, perform, router } = useAction();
  return (
    <div className="space-y-2">
      <button type="button" className="btn btn-primary" disabled={pending} onClick={() => perform(() => startReassessmentAction(assessmentId, { rowVersion }), (data) => router.push(`/assessments/${data.assessmentNumber}`))}>
        {pending ? "Starting…" : "Start the reassessment"}
      </button>
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}
