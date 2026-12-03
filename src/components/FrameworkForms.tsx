"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ChangeEvent, type ReactNode } from "react";
import {
  addBuiltInFrameworkAction,
  checkFrameworkImportAction,
  createMappingAction,
  decideFrameworkVersionAction,
  decideMappingStepAction,
  importFrameworkAction,
  mappingAction,
  obligationAction,
  setFrameworkApplicabilityAction,
  type ActionResult,
} from "@/app/(app)/actions";
import { Alert } from "@/components/ui";
import {
  APPLICABILITY_OPTIONS,
  CONTENT_SCOPE_LABEL,
  CONTENT_SCOPE_OPTIONS,
  COVERAGE_HELP,
  COVERAGE_OPTIONS,
  DEADLINE_KIND_OPTIONS,
  FRAMEWORK_KIND_OPTIONS,
  IMPORT_FORMAT_OPTIONS,
  LICENCE_LABEL,
  LICENCE_OPTIONS,
  MAPPING_DISCLAIMER,
  OBLIGATION_TYPE_OPTIONS,
  PERIOD_UNIT_OPTIONS,
  type Coverage,
} from "@/lib/frameworks";
import type { NamedOption } from "@/lib/inventory";
import type { ImportPreview } from "@/server/domains/framework/service";

const MAX_BYTES = 900 * 1024;

type Issue = { path: string; message: string };
const errorText = (r: { message: string; issues: Issue[] }) => [r.message, ...r.issues.map((i) => i.message)].join(" ");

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
  return { pending, error, issues, perform };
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

const issueFor = (issues: Issue[], path: string) => issues.find((i) => i.path === path)?.message;

// ───────────────────────────── Import ─────────────────────────────

const DETAIL_FIELDS = ["key", "name", "kind", "publisher", "description", "label", "licenceType", "contentScope", "attribution", "sourceName", "sourceUrl", "sourceVersion", "publishedOn"] as const;
type Details = Record<(typeof DETAIL_FIELDS)[number], string>;
const EMPTY_DETAILS: Details = Object.fromEntries(DETAIL_FIELDS.map((f) => [f, ""])) as Details;

/**
 * Choose a file, check it (nothing is written), then import it as a version awaiting activation.
 * Customer-licensed content needs the importer's attestation. The server repeats every check and
 * refuses a file other than the one checked.
 */
export function FrameworkImportForm() {
  const [pending, startTransition] = useTransition();
  const [format, setFormat] = useState("OSCAL");
  const [details, setDetails] = useState<Details>(EMPTY_DETAILS);
  const [file, setFile] = useState<{ name: string; content: string } | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [problems, setProblems] = useState<{ line: number; field: string; message: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [attestation, setAttestation] = useState("");
  const [done, setDone] = useState<{ key: string; label: string } | null>(null);

  const set = (k: keyof Details) => (e: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    setDetails((d) => ({ ...d, [k]: e.target.value }));
    setPreview(null);
  };
  const payload = () => ({ format, content: file?.content ?? "", fileName: file?.name ?? "", ...(format === "JSON" ? {} : details) });

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const chosen = e.target.files?.[0];
    setPreview(null);
    setProblems([]);
    setError(null);
    if (!chosen) return setFile(null);
    if (chosen.size > MAX_BYTES) {
      setFile(null);
      setError(`The file is larger than ${MAX_BYTES / 1024} KB. Split the catalog, or ask an administrator to load it.`);
      return;
    }
    setFile({ name: chosen.name, content: await chosen.text() });
  };

  const check = () =>
    startTransition(async () => {
      setError(null);
      setProblems([]);
      setPreview(null);
      const result = await checkFrameworkImportAction(payload());
      if (!result.ok) return setError(errorText(result));
      if (!result.data.ok) return setProblems(result.data.problems);
      setPreview(result.data.preview);
    });

  const runImport = () =>
    startTransition(async () => {
      if (!preview) return;
      setError(null);
      const result = await importFrameworkAction({ ...payload(), sha256: preview.sha256, attestation });
      if (!result.ok) return setError(errorText(result));
      setDone({ key: result.data.key, label: result.data.label });
    });

  if (done) {
    return (
      <div className="space-y-3">
        <Alert tone="success">Version {done.label} was imported and is awaiting activation by someone other than you.</Alert>
        <Link className="btn btn-primary" href={`/frameworks/${done.key}`}>Open the framework</Link>
      </div>
    );
  }

  const field = (k: keyof Details, label: string, hint?: string, type = "text") => (
    <Labelled id={`fw-${k}`} label={label} hint={hint}>
      <input id={`fw-${k}`} type={type} className="input" value={details[k]} onChange={set(k)} disabled={pending} />
    </Labelled>
  );
  const choice = (k: keyof Details, label: string, options: NamedOption[], hint?: string) => (
    <Labelled id={`fw-${k}`} label={label} hint={hint}>
      <select id={`fw-${k}`} className="input" value={details[k]} onChange={set(k)} disabled={pending}>
        <option value="">Choose</option>
        {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
    </Labelled>
  );

  return (
    <div className="space-y-4">
      <div className="panel space-y-3 p-3">
        <div className="grid gap-3 md:grid-cols-3">
          <Labelled id="fw-format" label="File format" hint="OSCAL as NIST publishes it, the CyberRR catalog JSON, or a CSV of requirements.">
            <select id="fw-format" className="input" value={format} onChange={(e) => { setFormat(e.target.value); setPreview(null); }} disabled={pending}>
              {IMPORT_FORMAT_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </Labelled>
          <Labelled id="fw-file" label="File" hint={`At most ${MAX_BYTES / 1024} KB.`}>
            <input id="fw-file" type="file" accept=".json,.csv,application/json,text/csv" className="input" onChange={onFile} disabled={pending} />
          </Labelled>
        </div>
        {format !== "JSON" && (
          <>
            <p className="text-muted">A {format === "CSV" ? "CSV" : "OSCAL"} file holds requirements only. Describe the framework and the version, including its licence.</p>
            <div className="grid gap-3 md:grid-cols-3">
              {field("key", "Framework key", "Lower-case letters, digits and hyphens, for example iso-27001. Reuse the key to import a new version.")}
              {field("name", "Framework name", format === "OSCAL" ? "Blank takes the catalog's title." : undefined)}
              {choice("kind", "Kind", FRAMEWORK_KIND_OPTIONS)}
              {field("publisher", "Publisher")}
              {field("label", "Version label", format === "OSCAL" ? "Blank takes the catalog's version." : "For example 2022.")}
              {field("publishedOn", "Published on", undefined, "date")}
              {choice("licenceType", "Licence", LICENCE_OPTIONS, "Customer licensed needs your attestation. Licensed publications such as ISO, SIG and CAIQ cannot be imported as public or open.")}
              {choice("contentScope", "Content imported", CONTENT_SCOPE_OPTIONS, "Identifiers only keeps no titles or text.")}
              {field("attribution", "Attribution", "Required for open content.")}
              {field("sourceName", "Source")}
              {field("sourceUrl", "Source URL")}
              {field("sourceVersion", "Source version")}
            </div>
          </>
        )}
        <button type="button" className="btn btn-primary" onClick={check} disabled={pending || !file}>{pending && !preview ? "Checking…" : "Check file"}</button>
      </div>

      {error && <Alert tone="error">{error}</Alert>}
      {problems.length > 0 && (
        <section className="panel" aria-labelledby="import-problems">
          <h2 id="import-problems" className="panel-title">Problems to fix before importing</h2>
          <ul className="divide-y divide-line">
            {problems.slice(0, 50).map((p, i) => (
              <li key={i} className="px-3 py-1.5">
                {p.line > 0 && <span className="mr-2 tabular-nums text-muted">Line {p.line}</span>}
                <span className="mr-2 font-mono text-xs text-muted">{p.field}</span>
                {p.message}
              </li>
            ))}
          </ul>
        </section>
      )}
      {preview && (
        <section className="panel space-y-2 p-3" aria-labelledby="import-preview" data-testid="import-preview">
          <h2 id="import-preview" className="font-semibold">Ready to import</h2>
          <p>
            {preview.framework.isNew ? "A new framework" : `A new version of ${preview.framework.existingName}`}: <strong>{preview.framework.name}</strong> version <strong>{preview.version.label}</strong>, {preview.requirementCount} requirements ({preview.withTitles} with titles, {preview.withText} with text
            {preview.obligations ? `, ${preview.obligations} with obligation details` : ""}).
          </p>
          <p>
            Licence: {LICENCE_LABEL[preview.version.licenceType]}. Content: {CONTENT_SCOPE_LABEL[preview.version.contentScope]}.
            {preview.version.attribution && <> Attribution: {preview.version.attribution}</>}
          </p>
          {preview.succession && (
            <p>
              Compared with the active version {preview.succession.from}: {preview.succession.UNCHANGED} unchanged, {preview.succession.CHANGED} changed, {preview.succession.REPLACED} replaced, {preview.succession.WITHDRAWN} withdrawn. Mappings are not carried forward; map the new version once it is active.
            </p>
          )}
          {preview.notes.map((n) => <p key={n} className="text-muted">{n}</p>)}
          {preview.needsAttestation && (
            <Labelled id="fw-attestation" label="Licence attestation" hint="Required. State that the organization holds a licence for this content, and how (for example the licence reference). Recorded in the audit history.">
              <textarea id="fw-attestation" rows={3} className="input" value={attestation} onChange={(e) => setAttestation(e.target.value)} disabled={pending} />
            </Labelled>
          )}
          <p className="text-muted">The version is imported awaiting activation. Someone with framework management other than you activates it.</p>
          <button type="button" className="btn btn-primary" onClick={runImport} disabled={pending || (preview.needsAttestation && attestation.trim().length < 20)}>
            {pending ? "Importing…" : "Import version"}
          </button>
        </section>
      )}
    </div>
  );
}

/** Adds one shipped public catalog as a version awaiting activation. */
export function BuiltInCatalogButton({ file, name }: { file: string; name: string }) {
  const { pending, error, perform } = useAction();
  return (
    <div>
      <button type="button" className="btn" disabled={pending} onClick={() => perform(() => addBuiltInFrameworkAction(file))} aria-label={`Add ${name}`}>
        {pending ? "Adding…" : "Add to library"}
      </button>
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}

// ───────────────────────────── Versions and applicability ─────────────────────────────

export function VersionDecisionForm({ versionId, label }: { versionId: string; label: string }) {
  const { pending, error, issues, perform } = useAction();
  const [rationale, setRationale] = useState("");
  const id = `decide-${versionId}`;
  const decide = (decision: "ACTIVATE" | "REJECT") => perform(() => decideFrameworkVersionAction({ versionId, decision, rationale }));
  return (
    <form className="space-y-2" aria-label={`Activate or reject version ${label}`} onSubmit={(e) => e.preventDefault()}>
      <Labelled id={id} label="Rationale" hint="Required, at least 10 characters. Activating supersedes the active version." error={issueFor(issues, "rationale")}>
        <textarea id={id} rows={2} className="input" value={rationale} onChange={(e) => setRationale(e.target.value)} />
      </Labelled>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex gap-2">
        <button type="button" className="btn btn-primary" disabled={pending} onClick={() => decide("ACTIVATE")}>Activate version {label}</button>
        <button type="button" className="btn" disabled={pending} onClick={() => decide("REJECT")}>Reject</button>
      </div>
    </form>
  );
}

export function ApplicabilityForm({ frameworkKey, current }: { frameworkKey: string; current: { status: string; justification: string; scopeDescription: string | null; rowVersion: number } | null }) {
  const { pending, error, issues, perform } = useAction();
  const [status, setStatus] = useState(current?.status ?? "");
  const [justification, setJustification] = useState(current?.justification ?? "");
  const [scope, setScope] = useState(current?.scopeDescription ?? "");
  const [saved, setSaved] = useState(false);
  return (
    <form
      className="space-y-2 p-3"
      aria-label="Applicability"
      onSubmit={(e) => {
        e.preventDefault();
        setSaved(false);
        perform(() => setFrameworkApplicabilityAction(frameworkKey, { status, justification, scopeDescription: scope, rowVersion: current?.rowVersion ?? 0 }), () => setSaved(true));
      }}
    >
      <div className="grid gap-3 md:grid-cols-3">
        <Labelled id="app-status" label="Does it apply?" error={issueFor(issues, "status")}>
          <select id="app-status" className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Not decided</option>
            {APPLICABILITY_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </Labelled>
        <div className="md:col-span-2">
          <Labelled id="app-justification" label="Justification" hint="Required, at least 10 characters." error={issueFor(issues, "justification")}>
            <textarea id="app-justification" rows={2} className="input" value={justification} onChange={(e) => setJustification(e.target.value)} />
          </Labelled>
        </div>
        <div className="md:col-span-3">
          <Labelled id="app-scope" label="Scope" hint="Optional. Where it applies, for example the entities, regions or services in scope.">
            <input id="app-scope" className="input" value={scope} onChange={(e) => setScope(e.target.value)} />
          </Labelled>
        </div>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {saved && !error && <Alert tone="success">Applicability recorded.</Alert>}
      <button type="submit" className="btn btn-primary" disabled={pending}>Record applicability</button>
    </form>
  );
}

// ───────────────────────────── Mappings ─────────────────────────────

function CoverageSelect({ id, value, onChange, error }: { id: string; value: string; onChange: (v: string) => void; error?: string }) {
  return (
    <Labelled id={id} label="Coverage" hint={COVERAGE_HELP[(value || "PENDING_VALIDATION") as Coverage]} error={error}>
      <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        {COVERAGE_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
    </Labelled>
  );
}

/** Drafts a mapping of a control to this requirement, then opens it. */
export function MapControlForm({ requirementId, controls }: { requirementId: string; controls: NamedOption[] }) {
  const router = useRouter();
  const { pending, error, issues, perform } = useAction();
  const [controlId, setControlId] = useState("");
  const [coverage, setCoverage] = useState("PENDING_VALIDATION");
  const [rationale, setRationale] = useState("");
  return (
    <form
      className="space-y-2 p-3"
      aria-label="Map a control"
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => createMappingAction({ controlId, requirementId, coverage, rationale }), (m) => router.push(`/frameworks/mapping/${m.id}`));
      }}
    >
      <p className="text-muted">{MAPPING_DISCLAIMER} A mapping records your judgment of how far a control addresses the requirement; it is approved by someone else.</p>
      <div className="grid gap-3 md:grid-cols-3">
        <Labelled id="map-control" label="Control" error={issueFor(issues, "controlId")}>
          <select id="map-control" className="input" value={controlId} onChange={(e) => setControlId(e.target.value)}>
            <option value="">Choose a control</option>
            {controls.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Labelled>
        <CoverageSelect id="map-coverage" value={coverage} onChange={setCoverage} error={issueFor(issues, "coverage")} />
        <div className="md:col-span-3">
          <Labelled id="map-rationale" label="Rationale" hint="Why the control covers the requirement to this degree. Required before submitting, at least 10 characters." error={issueFor(issues, "rationale")}>
            <textarea id="map-rationale" rows={3} className="input" value={rationale} onChange={(e) => setRationale(e.target.value)} />
          </Labelled>
        </div>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn btn-primary" disabled={pending || !controlId}>{pending ? "Saving…" : "Save draft mapping"}</button>
    </form>
  );
}

export function MappingEditForm({ mappingId, coverage, rationale, rowVersion }: { mappingId: string; coverage: string; rationale: string; rowVersion: number }) {
  const { pending, error, issues, perform } = useAction();
  const [c, setC] = useState(coverage);
  const [r, setR] = useState(rationale);
  return (
    <form
      className="space-y-2 p-3"
      aria-label="Edit the mapping"
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => mappingAction(mappingId, "update", { coverage: c, rationale: r, rowVersion }));
      }}
    >
      <div className="grid gap-3 md:grid-cols-3">
        <CoverageSelect id="edit-coverage" value={c} onChange={setC} error={issueFor(issues, "coverage")} />
        <div className="md:col-span-2">
          <Labelled id="edit-rationale" label="Rationale" hint="At least 10 characters to submit." error={issueFor(issues, "rationale")}>
            <textarea id="edit-rationale" rows={3} className="input" value={r} onChange={(e) => setR(e.target.value)} />
          </Labelled>
        </div>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn" disabled={pending}>{pending ? "Saving…" : "Save draft"}</button>
    </form>
  );
}

/** Submit, revise (back to draft) or retire, as the server says the caller may. Revise and retire need a reason. */
export function MappingActions({ mappingId, rowVersion, can, submitBlocked, status }: { mappingId: string; rowVersion: number; can: { submit: boolean; revise: boolean; retire: boolean }; submitBlocked: boolean; status: string }) {
  const { pending, error, perform } = useAction();
  const [mode, setMode] = useState<"revise" | "retire" | null>(null);
  const [reason, setReason] = useState("");
  if (!can.submit && !can.revise && !can.retire) return null;
  return (
    <div className="space-y-2 p-3">
      <div className="flex flex-wrap gap-2">
        {can.submit && (
          <button type="button" className="btn btn-primary" disabled={pending || submitBlocked} onClick={() => perform(() => mappingAction(mappingId, "submit", { rowVersion }))}>
            Submit for approval
          </button>
        )}
        {can.revise && mode === null && (
          <button type="button" className="btn" disabled={pending} onClick={() => setMode("revise")}>
            {status === "IN_REVIEW" ? "Withdraw to draft" : "Revise"}
          </button>
        )}
        {can.retire && mode === null && (
          <button type="button" className="btn" disabled={pending} onClick={() => setMode("retire")}>Retire mapping</button>
        )}
      </div>
      {mode && (
        <form
          className="space-y-2 rounded border border-line p-3"
          aria-label={mode === "retire" ? "Retire the mapping" : "Revise the mapping"}
          onSubmit={(e) => {
            e.preventDefault();
            perform(() => mappingAction(mappingId, mode, { reason, rowVersion }), () => {
              setMode(null);
              setReason("");
            });
          }}
        >
          <label className="label" htmlFor="mapping-reason">{mode === "retire" ? "Reason for retiring" : "Reason for revising"}</label>
          <textarea id="mapping-reason" rows={2} className="input" value={reason} onChange={(e) => setReason(e.target.value)} />
          <p className="hint">
            Required, at least 10 characters. {mode === "retire" ? "The mapping ends and stays in the history." : "The mapping returns to draft; an approval or a run in progress ends and stays in the history."}
          </p>
          <div className="flex gap-2">
            <button type="submit" className="btn btn-primary" disabled={pending}>{mode === "retire" ? "Retire" : "Return to draft"}</button>
            <button type="button" className="btn" onClick={() => setMode(null)}>Cancel</button>
          </div>
        </form>
      )}
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}

/** Decide one mapping approval step. The server re-checks the role, segregation of duties, the record version and its hash. */
export function MappingStepDecision({ title, step, onBehalfOf = null }: { title: string; step: { id: string; label: string; recordVersionId: string; version: number; sha256: string }; onBehalfOf?: string | null }) {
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
        perform(() => decideMappingStepAction({ stepId: step.id, recordVersionId: step.recordVersionId, contentSha256: step.sha256, decision, rationale }));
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
          I have reviewed record version {step.version} of this mapping (content fingerprint <span className="font-mono text-xs">{step.sha256.slice(0, 12)}</span>), and I understand that a mapping is not evidence of compliance.
        </span>
      </label>
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn btn-primary" disabled={pending || !decision || !confirmed}>{pending ? "Recording…" : "Record decision"}</button>
    </form>
  );
}

// ───────────────────────────── Obligations ─────────────────────────────

export function ObligationForm({
  requirementId,
  obligation,
  people,
}: {
  requirementId: string;
  obligation: { id: string; regulator: string; jurisdiction: string; obligationType: string; note: string | null; ownerId: string | null; rowVersion: number } | null;
  people: NamedOption[];
}) {
  const { pending, error, issues, perform } = useAction();
  const [v, setV] = useState({
    regulator: obligation?.regulator ?? "",
    jurisdiction: obligation?.jurisdiction ?? "",
    obligationType: obligation?.obligationType ?? "",
    note: obligation?.note ?? "",
    ownerId: obligation?.ownerId ?? "",
  });
  const [saved, setSaved] = useState(false);
  const set = (k: keyof typeof v) => (e: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV((p) => ({ ...p, [k]: e.target.value }));
  return (
    <form
      className="space-y-2 p-3"
      aria-label="Obligation details"
      onSubmit={(e) => {
        e.preventDefault();
        setSaved(false);
        perform(
          () => (obligation ? obligationAction("update", obligation.id, { ...v, rowVersion: obligation.rowVersion }) : obligationAction("create", requirementId, v)),
          () => setSaved(true),
        );
      }}
    >
      <div className="grid gap-3 md:grid-cols-3">
        <Labelled id="ob-regulator" label="Regulator" error={issueFor(issues, "regulator")}>
          <input id="ob-regulator" className="input" value={v.regulator} onChange={set("regulator")} />
        </Labelled>
        <Labelled id="ob-jurisdiction" label="Jurisdiction" error={issueFor(issues, "jurisdiction")}>
          <input id="ob-jurisdiction" className="input" value={v.jurisdiction} onChange={set("jurisdiction")} />
        </Labelled>
        <Labelled id="ob-type" label="Type of obligation" error={issueFor(issues, "obligationType")}>
          <select id="ob-type" className="input" value={v.obligationType} onChange={set("obligationType")}>
            <option value="">Choose</option>
            {OBLIGATION_TYPE_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </Labelled>
        <Labelled id="ob-owner" label="Owner" hint="The named person who tracks this obligation." error={issueFor(issues, "ownerId")}>
          <select id="ob-owner" className="input" value={v.ownerId} onChange={set("ownerId")}>
            <option value="">Not assigned</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Labelled>
        <div className="md:col-span-2">
          <Labelled id="ob-note" label="Note" error={issueFor(issues, "note")}>
            <textarea id="ob-note" rows={2} className="input" value={v.note} onChange={set("note")} />
          </Labelled>
        </div>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {saved && !error && <Alert tone="success">Obligation saved.</Alert>}
      <button type="submit" className="btn btn-primary" disabled={pending}>{obligation ? "Save obligation" : "Record obligation"}</button>
    </form>
  );
}

export function DeadlineForm({ obligationId }: { obligationId: string }) {
  const { pending, error, issues, perform } = useAction();
  const empty = { label: "", kind: "", periodValue: "", periodUnit: "", trigger: "", recurrenceMonths: "", nextDueOn: "" };
  const [v, setV] = useState(empty);
  const set = (k: keyof typeof v) => (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV((p) => ({ ...p, [k]: e.target.value }));
  return (
    <form
      className="space-y-2 p-3"
      aria-label="Add a deadline"
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => obligationAction("addDeadline", obligationId, v), () => setV(empty));
      }}
    >
      <div className="grid gap-3 md:grid-cols-4">
        <Labelled id="dl-label" label="Deadline" error={issueFor(issues, "label")}>
          <input id="dl-label" className="input" value={v.label} onChange={set("label")} />
        </Labelled>
        <Labelled id="dl-kind" label="Kind" error={issueFor(issues, "kind")}>
          <select id="dl-kind" className="input" value={v.kind} onChange={set("kind")}>
            <option value="">Choose</option>
            {DEADLINE_KIND_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </Labelled>
        <Labelled id="dl-period" label="Period" hint="After the event, or how long to keep records." error={issueFor(issues, "periodValue")}>
          <input id="dl-period" className="input" inputMode="numeric" value={v.periodValue} onChange={set("periodValue")} />
        </Labelled>
        <Labelled id="dl-unit" label="Unit" error={issueFor(issues, "periodUnit")}>
          <select id="dl-unit" className="input" value={v.periodUnit} onChange={set("periodUnit")}>
            <option value="">None</option>
            {PERIOD_UNIT_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </Labelled>
        <Labelled id="dl-trigger" label="Starts from" hint="For an event-driven deadline, the event." error={issueFor(issues, "trigger")}>
          <input id="dl-trigger" className="input" value={v.trigger} onChange={set("trigger")} />
        </Labelled>
        <Labelled id="dl-recurrence" label="Recurs every (months)" error={issueFor(issues, "recurrenceMonths")}>
          <input id="dl-recurrence" className="input" inputMode="numeric" value={v.recurrenceMonths} onChange={set("recurrenceMonths")} />
        </Labelled>
        <Labelled id="dl-due" label="Next due" error={issueFor(issues, "nextDueOn")}>
          <input id="dl-due" type="date" className="input" value={v.nextDueOn} onChange={set("nextDueOn")} />
        </Labelled>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn" disabled={pending}>Add deadline</button>
    </form>
  );
}

export function DeadlineDueForm({ deadline }: { deadline: { id: string; label: string; nextDueOn: string; rowVersion: number } }) {
  const { pending, error, perform } = useAction();
  const [due, setDue] = useState(deadline.nextDueOn);
  const id = `due-${deadline.id}`;
  return (
    <form className="flex flex-wrap items-end gap-2" aria-label={`Next due date for ${deadline.label}`} onSubmit={(e) => { e.preventDefault(); perform(() => obligationAction("setDue", "", { deadlineId: deadline.id, nextDueOn: due, rowVersion: deadline.rowVersion })); }}>
      <div>
        <label className="label" htmlFor={id}>Next due</label>
        <input id={id} type="date" className="input" value={due} onChange={(e) => setDue(e.target.value)} />
      </div>
      <button type="submit" className="btn" disabled={pending}>Set date</button>
      {error && <Alert tone="error">{error}</Alert>}
    </form>
  );
}

export function RetireDeadlineForm({ deadline }: { deadline: { id: string; label: string; rowVersion: number } }) {
  const { pending, error, perform } = useAction();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const id = `retire-${deadline.id}`;
  if (!open) return <button type="button" className="btn h-7" onClick={() => setOpen(true)}>Retire</button>;
  return (
    <form className="space-y-1" aria-label={`Retire ${deadline.label}`} onSubmit={(e) => { e.preventDefault(); perform(() => obligationAction("retireDeadline", "", { deadlineId: deadline.id, reason, rowVersion: deadline.rowVersion })); }}>
      <label className="label" htmlFor={id}>Reason</label>
      <input id={id} className="input" value={reason} onChange={(e) => setReason(e.target.value)} />
      <div className="flex gap-2">
        <button type="submit" className="btn" disabled={pending}>Retire deadline</button>
        <button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
    </form>
  );
}
