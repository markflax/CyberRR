"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  addEvidenceVersionAction,
  createEvidenceAction,
  linkEvidenceAction,
  reviewEvidenceAction,
  supersedeEvidenceAction,
  updateEvidenceCatalogAction,
  updateEvidenceControlsAction,
} from "@/app/(app)/actions";
import type { EvidenceSubjectType } from "@/generated/prisma/enums";
import { Alert } from "@/components/ui";

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const FILE_ACCEPT = ".pdf,.png,.jpg,.jpeg,.docx,.xlsx,.pptx,.txt,.csv,.md,.json,.log";

type Option = { value: string; label: string };
type ContentKind = "FILE" | "NOTE" | "LINK";
type Subject = { type: EvidenceSubjectType; id: string };

const CONTENT_OPTIONS: Option[] = [
  { value: "FILE", label: "Upload a file" },
  { value: "NOTE", label: "Write a note" },
  { value: "LINK", label: "Add a link" },
];

interface Failure {
  message: string;
  issues?: { message: string }[];
}

const describe = (f: Failure) => [f.message, ...(f.issues ?? []).map((i) => i.message)].join(" ");

/** Posts a multipart upload to an evidence route and returns the error text, or null on success. */
async function upload(url: string, fields: Record<string, string>, file: File): Promise<string | null> {
  if (file.size > MAX_FILE_BYTES) return "The file is larger than the 10 MB limit.";
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== "") body.set(k, v);
  body.set("file", file);
  try {
    const response = await fetch(url, { method: "POST", body });
    if (response.ok) return null;
    const json = (await response.json().catch(() => null)) as { error?: Failure } | null;
    return json?.error ? describe(json.error) : "The upload failed. Try again.";
  } catch {
    return "The upload could not be sent. Check your connection and try again.";
  }
}

function ContentFields({ idPrefix, kind, onKind, onFile, body, onBody, url, onUrl }: {
  idPrefix: string;
  kind: ContentKind;
  onKind: (k: ContentKind) => void;
  onFile: (f: File | null) => void;
  body: string;
  onBody: (v: string) => void;
  url: string;
  onUrl: (v: string) => void;
}) {
  return (
    <>
      <div>
        <label className="label" htmlFor={`${idPrefix}-content`}>Content</label>
        <select id={`${idPrefix}-content`} className="input" value={kind} onChange={(e) => onKind(e.target.value as ContentKind)}>
          {CONTENT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>
      {kind === "FILE" && (
        <div>
          <label className="label" htmlFor={`${idPrefix}-file`}>File</label>
          <input id={`${idPrefix}-file`} type="file" className="input" accept={FILE_ACCEPT} onChange={(e) => onFile(e.target.files?.[0] ?? null)} />
          <p className="hint">PDF, PNG, JPEG, Word, Excel, PowerPoint, or text (.txt, .csv, .md, .json, .log), up to 10 MB. The type is checked from the file&apos;s content.</p>
        </div>
      )}
      {kind === "NOTE" && (
        <div>
          <label className="label" htmlFor={`${idPrefix}-note`}>Note</label>
          <textarea id={`${idPrefix}-note`} rows={5} className="input" value={body} onChange={(e) => onBody(e.target.value)} />
          <p className="hint">Basic Markdown: headings, lists, **bold**, *italic*, `code` and https links. HTML is shown as text.</p>
        </div>
      )}
      {kind === "LINK" && (
        <div>
          <label className="label" htmlFor={`${idPrefix}-url`}>Address</label>
          <input id={`${idPrefix}-url`} className="input" value={url} onChange={(e) => onUrl(e.target.value)} placeholder="https://" />
          <p className="hint">The platform records the address; it does not open it or check what it points to.</p>
        </div>
      )}
    </>
  );
}

/** Option lists for the catalog fields, built on the server from the enums and the organization's people. */
export interface CatalogOptions {
  types: Option[];
  methods: Option[];
  people: Option[];
}

type CatalogValues = {
  evidenceType: string;
  sourceSystem: string;
  collectionMethod: string;
  collectedAt: string;
  ownerId: string;
  reportingPeriodStart: string;
  reportingPeriodEnd: string;
  expiresOn: string;
};

const EMPTY_CATALOG: CatalogValues = { evidenceType: "", sourceSystem: "", collectionMethod: "", collectedAt: "", ownerId: "", reportingPeriodStart: "", reportingPeriodEnd: "", expiresOn: "" };

function CatalogFields({ idPrefix, v, set, options }: { idPrefix: string; v: CatalogValues; set: (patch: Partial<CatalogValues>) => void; options: CatalogOptions }) {
  const id = (n: string) => `${idPrefix}-${n}`;
  const select = (key: "evidenceType" | "collectionMethod" | "ownerId", text: string, opts: Option[]) => (
    <div>
      <label className="label" htmlFor={id(key)}>{text}</label>
      <select id={id(key)} className="input" value={v[key]} onChange={(e) => set({ [key]: e.target.value })}>
        <option value="">Not recorded</option>
        {opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
  const date = (key: "collectedAt" | "reportingPeriodStart" | "reportingPeriodEnd" | "expiresOn", text: string, hint?: string) => (
    <div>
      <label className="label" htmlFor={id(key)}>{text}</label>
      <input id={id(key)} type="date" className="input" value={v[key]} onChange={(e) => set({ [key]: e.target.value })} />
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
  return (
    <>
      {select("evidenceType", "Evidence type", options.types)}
      <div>
        <label className="label" htmlFor={id("source")}>Source system</label>
        <input id={id("source")} className="input" value={v.sourceSystem} onChange={(e) => set({ sourceSystem: e.target.value })} />
      </div>
      {select("collectionMethod", "Collection method", options.methods)}
      {date("collectedAt", "Collected on")}
      {select("ownerId", "Evidence owner", options.people)}
      {date("expiresOn", "Valid until", "The last day the evidence can be relied on. Blank means it does not expire.")}
      {date("reportingPeriodStart", "Reporting period from")}
      {date("reportingPeriodEnd", "Reporting period to")}
    </>
  );
}

interface AddProps {
  subject: Subject;
  /** Where a file is uploaded. The route adds the record from its own address or from the subject fields. */
  uploadUrl: string;
  /** Sent with an upload when the route is not addressed by the record. */
  uploadSubjectFields?: boolean;
  recordNoun: string;
  kinds: Option[];
  classifications: Option[];
  defaultClassification: string;
  canManage: boolean;
  catalog: CatalogOptions;
}

/** Adds a document: a file, a note or a link. Files go through an upload route; notes and links through a server action. */
export function EvidenceAddForm({ subject, uploadUrl, uploadSubjectFields, recordNoun, kinds, classifications, defaultClassification, canManage, catalog }: AddProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [content, setContent] = useState<ContentKind>("FILE");
  const [file, setFile] = useState<File | null>(null);
  const [v, setV] = useState({ kind: kinds[0]?.value ?? "", title: "", description: "", labels: "", classification: defaultClassification, body: "", url: "", required: false, retainUntil: "" });
  const [c, setC] = useState<CatalogValues>(EMPTY_CATALOG);
  const set = (patch: Partial<typeof v>) => setV((prev) => ({ ...prev, ...patch }));

  const submit = () =>
    startTransition(async () => {
      setError(null);
      const fields: Record<string, string> = {
        role: v.kind, title: v.title, description: v.description, labels: v.labels, classification: v.classification,
        required: canManage && v.required ? "true" : "", retainUntil: canManage ? v.retainUntil : "",
        ...c,
      };
      let failure: string | null;
      if (content === "FILE") {
        const extra: Record<string, string> = uploadSubjectFields ? { subjectType: subject.type, subjectId: subject.id } : {};
        failure = file ? await upload(uploadUrl, { ...fields, ...extra }, file) : "Choose a file to upload.";
      } else {
        const result = await createEvidenceAction(subject, { ...fields, contentKind: content, body: v.body, url: v.url });
        failure = result.ok ? null : describe(result);
      }
      if (failure) {
        setError(failure);
        return;
      }
      setV({ ...v, title: "", description: "", labels: "", body: "", url: "", required: false, retainUntil: "" });
      setC(EMPTY_CATALOG);
      setFile(null);
      router.refresh();
    });

  return (
    <form className="grid gap-2 p-3 md:grid-cols-2" aria-label="Add evidence" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <div>
        <label className="label" htmlFor="evidence-kind">Document type</label>
        <select id="evidence-kind" className="input" value={v.kind} onChange={(e) => set({ kind: e.target.value })}>
          {kinds.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="evidence-title">Title</label>
        <input id="evidence-title" className="input" value={v.title} onChange={(e) => set({ title: e.target.value })} />
      </div>
      <div className="md:col-span-2">
        <label className="label" htmlFor="evidence-description">Description (optional)</label>
        <input id="evidence-description" className="input" value={v.description} onChange={(e) => set({ description: e.target.value })} />
      </div>
      <div>
        <label className="label" htmlFor="evidence-labels">Labels (optional, separated by commas)</label>
        <input id="evidence-labels" className="input" value={v.labels} onChange={(e) => set({ labels: e.target.value })} />
      </div>
      <div>
        <label className="label" htmlFor="evidence-classification">Classification</label>
        <select id="evidence-classification" className="input" value={v.classification} onChange={(e) => set({ classification: e.target.value })}>
          {classifications.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <p className="hint">Never lower than the {recordNoun}&apos;s own. People without clearance for it do not see the document.</p>
      </div>
      <div className="md:col-span-2 grid gap-2">
        <ContentFields
          idPrefix="evidence" kind={content} onKind={setContent} onFile={setFile}
          body={v.body} onBody={(x) => set({ body: x })} url={v.url} onUrl={(x) => set({ url: x })}
        />
      </div>
      <details className="md:col-span-2">
        <summary className="cursor-pointer text-sm">Catalog details (optional)</summary>
        <div className="mt-2 grid gap-2 md:grid-cols-2">
          <CatalogFields idPrefix="evidence-catalog" v={c} set={(p) => setC((prev) => ({ ...prev, ...p }))} options={catalog} />
        </div>
      </details>
      {canManage && (
        <>
          <div className="flex items-center gap-2">
            <input id="evidence-required" type="checkbox" checked={v.required} onChange={(e) => set({ required: e.target.checked })} />
            <label htmlFor="evidence-required">Required evidence (cannot be superseded)</label>
          </div>
          <div>
            <label className="label" htmlFor="evidence-retain">Keep until (optional)</label>
            <input id="evidence-retain" type="date" className="input" value={v.retainUntil} onChange={(e) => set({ retainUntil: e.target.value })} />
          </div>
        </>
      )}
      {error && <div className="md:col-span-2"><Alert tone="error">{error}</Alert></div>}
      <div className="md:col-span-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Adding…" : "Add evidence"}</button>
      </div>
    </form>
  );
}

interface DocumentProps {
  /** The record the document is shown on, or null on the library page. */
  subject: Subject | null;
  /** Where a file version is uploaded. */
  versionUploadUrl: string;
  evidenceId: string;
  title: string;
  rowVersion: number;
  required: boolean;
  legalHold: boolean;
  retainUntil: string;
  superseded: boolean;
  canAdd: boolean;
  canManage: boolean;
  /** Why the document cannot be superseded now, from the server; null when it can. */
  supersedeBlocker: string | null;
}

type Open = "version" | "controls" | "supersede" | null;

/** The actions on one document. The server decides what is offered and checks each action again. */
export function EvidenceDocumentActions(p: DocumentProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState<Open>(null);
  const [error, setError] = useState<string | null>(null);
  const [content, setContent] = useState<ContentKind>("FILE");
  const [file, setFile] = useState<File | null>(null);
  const [v, setV] = useState({ changeNote: "", body: "", url: "", reason: "", required: p.required, legalHold: p.legalHold, retainUntil: p.retainUntil });
  const set = (patch: Partial<typeof v>) => setV((prev) => ({ ...prev, ...patch }));
  const id = (name: string) => `evidence-${p.evidenceId}-${name}`;
  const scope = p.subject ?? undefined;

  const toggle = (which: Exclude<Open, null>) => {
    setOpen(open === which ? null : which);
    setError(null);
  };
  const done = () => {
    setOpen(null);
    setFile(null);
    setV({ changeNote: "", body: "", url: "", reason: "", required: p.required, legalHold: p.legalHold, retainUntil: p.retainUntil });
    router.refresh();
  };
  const finish = (failure: string | null) => (failure ? setError(failure) : done());

  const run = (which: Exclude<Open, null>) =>
    startTransition(async () => {
      setError(null);
      if (which === "version") {
        if (content === "FILE") {
          if (!file) return setError("Choose a file to upload.");
          const fields: Record<string, string> = { rowVersion: String(p.rowVersion), changeNote: v.changeNote };
          if (scope) Object.assign(fields, { subjectType: scope.type, subjectId: scope.id });
          return finish(await upload(p.versionUploadUrl, fields, file));
        }
        const result = await addEvidenceVersionAction(p.evidenceId, { rowVersion: p.rowVersion, changeNote: v.changeNote, contentKind: content, body: v.body, url: v.url }, scope);
        return finish(result.ok ? null : describe(result));
      }
      if (which === "controls") {
        const input: Record<string, unknown> = { rowVersion: p.rowVersion, reason: v.reason };
        if (v.required !== p.required) input.required = v.required;
        if (v.legalHold !== p.legalHold) input.legalHold = v.legalHold;
        if (v.retainUntil !== p.retainUntil) input.retainUntil = v.retainUntil;
        const result = await updateEvidenceControlsAction(p.evidenceId, input, scope);
        return finish(result.ok ? null : describe(result));
      }
      const result = await supersedeEvidenceAction(p.evidenceId, { rowVersion: p.rowVersion, reason: v.reason }, scope);
      finish(result.ok ? null : describe(result));
    });

  const buttons: { key: Exclude<Open, null>; label: string; show: boolean }[] = [
    { key: "version", label: "Add a new version", show: p.canAdd && !p.superseded },
    { key: "controls", label: "Required, hold and retention", show: p.canManage && p.subject !== null },
    { key: "supersede", label: "Supersede", show: p.canManage && p.subject !== null && !p.superseded },
  ];
  const visible = buttons.filter((b) => b.show);
  if (visible.length === 0) return null;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {visible.map((b) => (
          <button key={b.key} type="button" className="btn h-7" aria-expanded={open === b.key} aria-label={`${b.label}: ${p.title}`} onClick={() => toggle(b.key)}>
            {b.label}
          </button>
        ))}
      </div>
      {open === "version" && (
        <form className="max-w-2xl space-y-2 rounded border border-line p-3" aria-label={`New version of ${p.title}`} onSubmit={(e) => { e.preventDefault(); run("version"); }}>
          <ContentFields
            idPrefix={id("version")} kind={content} onKind={setContent} onFile={setFile}
            body={v.body} onBody={(x) => set({ body: x })} url={v.url} onUrl={(x) => set({ url: x })}
          />
          <div>
            <label className="label" htmlFor={id("change")}>What changed?</label>
            <textarea id={id("change")} rows={2} className="input" value={v.changeNote} onChange={(e) => set({ changeNote: e.target.value })} />
            <p className="hint">Required, at least 10 characters. Earlier versions stay available. The new version starts unreviewed.</p>
          </div>
          <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Add version"}</button>
        </form>
      )}
      {open === "controls" && (
        <form className="max-w-2xl space-y-2 rounded border border-line p-3" aria-label={`Required, hold and retention for ${p.title}`} onSubmit={(e) => { e.preventDefault(); run("controls"); }}>
          <div className="flex items-center gap-2">
            <input id={id("required")} type="checkbox" checked={v.required} onChange={(e) => set({ required: e.target.checked })} />
            <label htmlFor={id("required")}>Required evidence</label>
          </div>
          <div className="flex items-center gap-2">
            <input id={id("hold")} type="checkbox" checked={v.legalHold} onChange={(e) => set({ legalHold: e.target.checked })} />
            <label htmlFor={id("hold")}>Legal hold</label>
          </div>
          <div>
            <label className="label" htmlFor={id("retain")}>Keep until</label>
            <input id={id("retain")} type="date" className="input" value={v.retainUntil} onChange={(e) => set({ retainUntil: e.target.value })} />
          </div>
          <div>
            <label className="label" htmlFor={id("controls-reason")}>Reason</label>
            <textarea id={id("controls-reason")} rows={2} className="input" value={v.reason} onChange={(e) => set({ reason: e.target.value })} />
            <p className="hint">Required, at least 10 characters. Required or held documents cannot be superseded. Nothing deletes evidence.</p>
          </div>
          <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Save changes"}</button>
        </form>
      )}
      {open === "supersede" && (
        <form className="max-w-2xl space-y-2 rounded border border-line p-3" aria-label={`Supersede ${p.title}`} onSubmit={(e) => { e.preventDefault(); run("supersede"); }}>
          {p.supersedeBlocker ? (
            <Alert tone="warning">{p.supersedeBlocker}</Alert>
          ) : (
            <>
              <Alert tone="info">The document and all of its versions stay on record and are listed as superseded. It stops counting toward the required documents of every record it supports.</Alert>
              <div>
                <label className="label" htmlFor={id("supersede-reason")}>Why is it superseded?</label>
                <textarea id={id("supersede-reason")} rows={2} className="input" value={v.reason} onChange={(e) => set({ reason: e.target.value })} />
                <p className="hint">Required, at least 10 characters.</p>
              </div>
              <button type="submit" className="btn btn-danger" disabled={pending}>{pending ? "Saving…" : "Supersede document"}</button>
            </>
          )}
        </form>
      )}
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}

/** Links an existing library document to the record on this page. */
export function EvidenceLinkExistingForm({ subject, candidates, roles, canManage }: {
  subject: Subject;
  candidates: { id: string; evidenceNumber: string; title: string; classification: string }[];
  roles: Option[];
  canManage: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [v, setV] = useState({ evidenceId: "", role: roles[0]?.value ?? "", required: false });

  const submit = () =>
    startTransition(async () => {
      setError(null);
      if (!v.evidenceId) return setError("Select a document from the library.");
      const result = await linkEvidenceAction(v.evidenceId, { subjectType: subject.type, subjectId: subject.id, role: v.role, required: canManage && v.required ? "true" : "" });
      if (!result.ok) return setError(describe(result));
      setV({ ...v, evidenceId: "", required: false });
      router.refresh();
    });

  return (
    <form className="grid gap-2 p-3 md:grid-cols-2" aria-label="Link existing evidence" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <div className="md:col-span-2">
        <label className="label" htmlFor="link-evidence">Library document</label>
        <select id="link-evidence" className="input" value={v.evidenceId} onChange={(e) => setV({ ...v, evidenceId: e.target.value })}>
          <option value="">Select a document</option>
          {candidates.map((c) => <option key={c.id} value={c.id}>{`${c.evidenceNumber} · ${c.title} (${c.classification.toLowerCase()})`}</option>)}
        </select>
        <p className="hint">Current documents you can see in the library, classified at or above this record. To use one classified lower, add a version at a higher classification first.</p>
      </div>
      <div>
        <label className="label" htmlFor="link-role">Role on this record</label>
        <select id="link-role" className="input" value={v.role} onChange={(e) => setV({ ...v, role: e.target.value })}>
          {roles.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>
      {canManage && (
        <div className="flex items-center gap-2">
          <input id="link-required" type="checkbox" checked={v.required} onChange={(e) => setV({ ...v, required: e.target.checked })} />
          <label htmlFor="link-required">Required evidence</label>
        </div>
      )}
      {error && <div className="md:col-span-2"><Alert tone="error">{error}</Alert></div>}
      <div className="md:col-span-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Linking…" : "Link document"}</button>
      </div>
    </form>
  );
}

export interface LinkTarget {
  type: EvidenceSubjectType;
  label: string;
  options: Option[];
  roles: Option[];
}

/** From the library: links this document to a record of a chosen type. */
export function EvidenceLinkToRecordForm({ evidenceId, targets }: { evidenceId: string; targets: LinkTarget[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const first = targets[0];
  const [v, setV] = useState({ type: first?.type ?? "", subjectId: "", role: first?.roles[0]?.value ?? "" });
  const target = targets.find((t) => t.type === v.type);
  if (!first) return null;

  const submit = () =>
    startTransition(async () => {
      setError(null);
      if (!v.subjectId) return setError("Select a record.");
      const result = await linkEvidenceAction(evidenceId, { subjectType: v.type, subjectId: v.subjectId, role: v.role });
      if (!result.ok) return setError(describe(result));
      setV({ ...v, subjectId: "" });
      router.refresh();
    });

  return (
    <form className="grid gap-2 p-3 md:grid-cols-3" aria-label="Link to a record" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <div>
        <label className="label" htmlFor="link-type">Kind of record</label>
        <select
          id="link-type"
          className="input"
          value={v.type}
          onChange={(e) => {
            const next = targets.find((t) => t.type === e.target.value);
            setV({ type: e.target.value as EvidenceSubjectType, subjectId: "", role: next?.roles[0]?.value ?? "" });
          }}
        >
          {targets.map((t) => <option key={t.type} value={t.type}>{t.label}</option>)}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="link-record">Record</label>
        <select id="link-record" className="input" value={v.subjectId} onChange={(e) => setV({ ...v, subjectId: e.target.value })}>
          <option value="">Select a record</option>
          {(target?.options ?? []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="link-record-role">Role on the record</label>
        <select id="link-record-role" className="input" value={v.role} onChange={(e) => setV({ ...v, role: e.target.value })}>
          {(target?.roles ?? []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>
      {error && <div className="md:col-span-3"><Alert tone="error">{error}</Alert></div>}
      <div className="md:col-span-3">
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Linking…" : "Link to record"}</button>
      </div>
    </form>
  );
}

/** Edits the catalog fields of a document. */
export function EvidenceCatalogForm({ evidenceId, rowVersion, initial, description, labels, options }: {
  evidenceId: string;
  rowVersion: number;
  initial: CatalogValues;
  description: string;
  labels: string;
  options: CatalogOptions;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [c, setC] = useState<CatalogValues>(initial);
  const [text, setText] = useState({ description, labels });

  const submit = () =>
    startTransition(async () => {
      setError(null);
      setSaved(false);
      const result = await updateEvidenceCatalogAction(evidenceId, { rowVersion, ...c, description: text.description, labels: text.labels });
      if (!result.ok) return setError(describe(result));
      setSaved(true);
      router.refresh();
    });

  return (
    <form className="grid gap-2 p-3 md:grid-cols-2" aria-label="Edit catalog" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <CatalogFields idPrefix="catalog" v={c} set={(p) => setC((prev) => ({ ...prev, ...p }))} options={options} />
      <div className="md:col-span-2">
        <label className="label" htmlFor="catalog-description">Description</label>
        <input id="catalog-description" className="input" value={text.description} onChange={(e) => setText({ ...text, description: e.target.value })} />
      </div>
      <div className="md:col-span-2">
        <label className="label" htmlFor="catalog-labels">Labels (separated by commas)</label>
        <input id="catalog-labels" className="input" value={text.labels} onChange={(e) => setText({ ...text, labels: e.target.value })} />
      </div>
      {error && <div className="md:col-span-2"><Alert tone="error">{error}</Alert></div>}
      {saved && <div className="md:col-span-2"><Alert tone="success">Catalog saved.</Alert></div>}
      <div className="md:col-span-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Save catalog"}</button>
      </div>
    </form>
  );
}

/** Accepts or rejects the latest version. The server refuses a review by the person who uploaded it. */
export function EvidenceReviewForm({ evidenceId, version }: { evidenceId: string; version: number }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [v, setV] = useState({ status: "ACCEPTED", note: "" });

  const submit = () =>
    startTransition(async () => {
      setError(null);
      const result = await reviewEvidenceAction(evidenceId, { version, status: v.status, note: v.note });
      if (!result.ok) return setError(describe(result));
      setV({ status: "ACCEPTED", note: "" });
      router.refresh();
    });

  return (
    <form className="grid gap-2 p-3" aria-label="Review this version" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <fieldset className="flex gap-4">
        <legend className="label">Outcome for version {version}</legend>
        {[{ value: "ACCEPTED", label: "Accept" }, { value: "REJECTED", label: "Reject" }].map((o) => (
          <label key={o.value} className="flex items-center gap-1">
            <input type="radio" name="review-status" value={o.value} checked={v.status === o.value} onChange={() => setV({ ...v, status: o.value })} />
            {o.label}
          </label>
        ))}
      </fieldset>
      <div>
        <label className="label" htmlFor="review-note">Note{v.status === "REJECTED" ? " (required, at least 10 characters)" : " (optional)"}</label>
        <textarea id="review-note" rows={2} className="input" value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} />
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      <div>
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Record review"}</button>
      </div>
    </form>
  );
}
