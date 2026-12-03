"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  addEvidenceVersionAction,
  addExceptionCommentAction,
  createEvidenceAction,
  supersedeEvidenceAction,
  updateEvidenceControlsAction,
} from "@/app/(app)/actions";
import { Alert } from "@/components/ui";

const MAX_FILE_BYTES = 10 * 1024 * 1024;

type Option = { value: string; label: string };
type ContentKind = "FILE" | "NOTE" | "LINK";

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

function ContentFields({ idPrefix, kind, onKind, onFile, body, onBody, url, onUrl, fileAccept }: {
  idPrefix: string;
  kind: ContentKind;
  onKind: (k: ContentKind) => void;
  onFile: (f: File | null) => void;
  body: string;
  onBody: (v: string) => void;
  url: string;
  onUrl: (v: string) => void;
  fileAccept: string;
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
          <input id={`${idPrefix}-file`} type="file" className="input" accept={fileAccept} onChange={(e) => onFile(e.target.files?.[0] ?? null)} />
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

interface AddProps {
  exceptionId: string;
  exceptionNumber: string;
  kinds: Option[];
  classifications: Option[];
  defaultClassification: string;
  canManage: boolean;
}

/** Adds a document: a file, a note or a link. Files go through the upload route; notes and links through a server action. */
export function EvidenceAddForm({ exceptionId, exceptionNumber, kinds, classifications, defaultClassification, canManage }: AddProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [content, setContent] = useState<ContentKind>("FILE");
  const [file, setFile] = useState<File | null>(null);
  const [v, setV] = useState({ kind: kinds[0]?.value ?? "", title: "", description: "", labels: "", classification: defaultClassification, body: "", url: "", required: false, retainUntil: "" });
  const set = (patch: Partial<typeof v>) => setV((prev) => ({ ...prev, ...patch }));

  const submit = () =>
    startTransition(async () => {
      setError(null);
      const fields: Record<string, string> = {
        role: v.kind, title: v.title, description: v.description, labels: v.labels, classification: v.classification,
        required: canManage && v.required ? "true" : "", retainUntil: canManage ? v.retainUntil : "",
      };
      let failure: string | null;
      if (content === "FILE") {
        failure = file ? await upload(`/api/v1/exceptions/${exceptionNumber}/evidence`, fields, file) : "Choose a file to upload.";
      } else {
        const result = await createEvidenceAction(exceptionId, { ...fields, contentKind: content, body: v.body, url: v.url });
        failure = result.ok ? null : describe(result);
      }
      if (failure) {
        setError(failure);
        return;
      }
      setV({ ...v, title: "", description: "", labels: "", body: "", url: "", required: false, retainUntil: "" });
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
        <p className="hint">Never lower than the exception&apos;s own. People without clearance for it do not see the document.</p>
      </div>
      <div className="md:col-span-2 grid gap-2">
        <ContentFields
          idPrefix="evidence" kind={content} onKind={setContent} onFile={setFile}
          body={v.body} onBody={(x) => set({ body: x })} url={v.url} onUrl={(x) => set({ url: x })} fileAccept=".pdf,.png,.jpg,.jpeg,.docx,.xlsx,.pptx,.txt,.csv,.md,.json,.log"
        />
      </div>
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
  exceptionNumber: string;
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
          return finish(await upload(`/api/v1/exceptions/${p.exceptionNumber}/evidence/${p.evidenceId}/versions`, { rowVersion: String(p.rowVersion), changeNote: v.changeNote }, file));
        }
        const result = await addEvidenceVersionAction(p.evidenceId, { rowVersion: p.rowVersion, changeNote: v.changeNote, contentKind: content, body: v.body, url: v.url });
        return finish(result.ok ? null : describe(result));
      }
      if (which === "controls") {
        const input: Record<string, unknown> = { rowVersion: p.rowVersion, reason: v.reason };
        if (v.required !== p.required) input.required = v.required;
        if (v.legalHold !== p.legalHold) input.legalHold = v.legalHold;
        if (v.retainUntil !== p.retainUntil) input.retainUntil = v.retainUntil;
        const result = await updateEvidenceControlsAction(p.evidenceId, input);
        return finish(result.ok ? null : describe(result));
      }
      const result = await supersedeEvidenceAction(p.evidenceId, { rowVersion: p.rowVersion, reason: v.reason });
      finish(result.ok ? null : describe(result));
    });

  const buttons: { key: Exclude<Open, null>; label: string; show: boolean }[] = [
    { key: "version", label: "Add a new version", show: p.canAdd && !p.superseded },
    { key: "controls", label: "Required, hold and retention", show: p.canManage },
    { key: "supersede", label: "Supersede", show: p.canManage && !p.superseded },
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
            body={v.body} onBody={(x) => set({ body: x })} url={v.url} onUrl={(x) => set({ url: x })} fileAccept=".pdf,.png,.jpg,.jpeg,.docx,.xlsx,.pptx,.txt,.csv,.md,.json,.log"
          />
          <div>
            <label className="label" htmlFor={id("change")}>What changed?</label>
            <textarea id={id("change")} rows={2} className="input" value={v.changeNote} onChange={(e) => set({ changeNote: e.target.value })} />
            <p className="hint">Required, at least 10 characters. Earlier versions stay available.</p>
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
              <Alert tone="info">The document and all of its versions stay on record and are listed as superseded. It stops counting toward the required documents.</Alert>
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

/** Adds a comment to the exception. Comments cannot be edited or removed. */
export function ExceptionCommentForm({ exceptionId }: { exceptionId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="space-y-2 p-3"
      aria-label="Add a comment"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          setError(null);
          const result = await addExceptionCommentAction(exceptionId, { body });
          if (!result.ok) return setError(describe(result));
          setBody("");
          router.refresh();
        });
      }}
    >
      <label className="label" htmlFor="exception-comment">Comment</label>
      <textarea id="exception-comment" rows={3} className="input" value={body} onChange={(e) => setBody(e.target.value)} />
      <p className="hint">Comments are part of the record. They cannot be edited or removed; to correct one, add another.</p>
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Posting…" : "Post comment"}</button>
    </form>
  );
}
