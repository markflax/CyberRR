"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { createTemplateAction, decideTemplateStepAction, libraryAction, templateAction, builderAction, type ActionResult } from "@/app/(app)/actions";
import { Alert } from "@/components/ui";
import { ASSESSMENT_TYPE_OPTIONS, QUESTION_TYPE_OPTIONS, SCORING_KIND_FOR } from "@/lib/assessment-templates";
import type { AssessmentType, QuestionType } from "@/generated/prisma/enums";
import type { ChoiceOption, ScoringConfig } from "@/lib/template-logic";

type Issue = { path: string; message: string };
const errorText = (r: { message: string; issues: Issue[] }) => [r.message, ...r.issues.map((i) => i.message)].join(" ");
const issueFor = (issues: Issue[], path: string) => issues.find((i) => i.path === path)?.message;

/** Runs one server action and refreshes the page on success; the server authorizes and validates. */
export function useAction() {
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

export function Labelled({ id, label, hint, error, children }: { id: string; label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      {children}
      <p id={`${id}-msg`} className={error ? "error" : "hint"}>{error ?? hint}</p>
    </div>
  );
}

// ───────────────────────────── Templates ─────────────────────────────

export function TemplateCreateForm() {
  const { pending, error, issues, perform, router } = useAction();
  const [v, setV] = useState<{ name: string; description: string; assessmentType: AssessmentType }>({ name: "", description: "", assessmentType: "ENTERPRISE_CYBERSECURITY" });
  return (
    <form
      className="space-y-3 p-3"
      aria-label="Create a template"
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => createTemplateAction("create", v), (data) => router.push(`/assessments/builder/${data.versionId}`));
      }}
    >
      <Labelled id="tpl-name" label="Name" error={issueFor(issues, "name")}>
        <input id="tpl-name" className="input" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
      </Labelled>
      <Labelled id="tpl-type" label="Assessment type" error={issueFor(issues, "assessmentType")}>
        <select id="tpl-type" className="input" value={v.assessmentType} onChange={(e) => setV({ ...v, assessmentType: e.target.value as AssessmentType })}>
          {ASSESSMENT_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </Labelled>
      <Labelled id="tpl-description" label="Description" error={issueFor(issues, "description")} hint="Optional. What the template assesses and when to use it.">
        <textarea id="tpl-description" rows={2} className="input" value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} />
      </Labelled>
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Creating…" : "Create and open the builder"}</button>
    </form>
  );
}

export function StarterAddButton({ starterKey, name }: { starterKey: string; name: string }) {
  const { pending, error, perform, router } = useAction();
  return (
    <>
      <button type="button" className="btn" disabled={pending} aria-label={`Add ${name}`} onClick={() => perform(() => createTemplateAction("starter", { key: starterKey }), (data) => router.push(`/assessments/builder/${data.versionId}`))}>
        {pending ? "Adding…" : "Add as a draft"}
      </button>
      {error && <Alert tone="error">{error}</Alert>}
    </>
  );
}

export function CloneForm({ versionId, defaultName }: { versionId: string; defaultName: string }) {
  const { pending, error, issues, perform, router } = useAction();
  const [name, setName] = useState(defaultName);
  return (
    <form
      className="flex flex-wrap items-end gap-2 p-3"
      aria-label="Clone this version"
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => createTemplateAction("clone", { versionId, name }), (data) => router.push(`/assessments/builder/${data.versionId}`));
      }}
    >
      <div className="min-w-72 flex-1">
        <Labelled id="tpl-clone-name" label="Name of the new template" error={issueFor(issues, "name")} hint="The clone starts as a version 1 draft and records where it came from.">
          <input id="tpl-clone-name" className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </Labelled>
      </div>
      <button type="submit" className="btn" disabled={pending}>{pending ? "Cloning…" : "Clone"}</button>
      {error && <Alert tone="error">{error}</Alert>}
    </form>
  );
}

export function TemplateEditForm({ templateId, name, description, assessmentType, rowVersion }: { templateId: string; name: string; description: string | null; assessmentType: AssessmentType; rowVersion: number }) {
  const { pending, error, issues, perform } = useAction();
  const [v, setV] = useState({ name, description: description ?? "", assessmentType });
  return (
    <form
      className="space-y-3 p-3"
      aria-label="Edit the template"
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => templateAction(templateId, "update", { ...v, rowVersion }));
      }}
    >
      <Labelled id="tpl-edit-name" label="Name" error={issueFor(issues, "name")}>
        <input id="tpl-edit-name" className="input" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
      </Labelled>
      <Labelled id="tpl-edit-type" label="Assessment type" error={issueFor(issues, "assessmentType")}>
        <select id="tpl-edit-type" className="input" value={v.assessmentType} onChange={(e) => setV({ ...v, assessmentType: e.target.value as AssessmentType })}>
          {ASSESSMENT_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </Labelled>
      <Labelled id="tpl-edit-description" label="Description" error={issueFor(issues, "description")}>
        <textarea id="tpl-edit-description" rows={2} className="input" value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} />
      </Labelled>
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn" disabled={pending}>{pending ? "Saving…" : "Save template details"}</button>
    </form>
  );
}

export function NewVersionButton({ templateId, rowVersion }: { templateId: string; rowVersion: number }) {
  const { pending, error, perform, router } = useAction();
  return (
    <div className="space-y-2">
      <button type="button" className="btn btn-primary" disabled={pending} onClick={() => perform(() => templateAction(templateId, "newVersion", { rowVersion }), (versionId) => versionId && router.push(`/assessments/builder/${versionId}`))}>
        {pending ? "Starting…" : "Start a new version"}
      </button>
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}

export function ArchiveForm({ templateId, rowVersion }: { templateId: string; rowVersion: number }) {
  const { pending, error, issues, perform } = useAction();
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  return (
    <form
      className="space-y-2 p-3"
      aria-label="Archive the template"
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => templateAction(templateId, "archive", { reason, rowVersion }));
      }}
    >
      <Labelled id="tpl-archive" label="Reason for archiving" error={issueFor(issues, "reason")} hint="At least 10 characters. An archived template keeps its versions and can still be cloned, but gets no new version.">
        <input id="tpl-archive" className="input" value={reason} onChange={(e) => setReason(e.target.value)} />
      </Labelled>
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-1" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
        <span>I understand that archiving cannot be undone.</span>
      </label>
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn" disabled={pending || !confirmed}>{pending ? "Archiving…" : "Archive"}</button>
    </form>
  );
}

export function VersionSubmitButton({ versionId, rowVersion, contentSha256, blocked }: { versionId: string; rowVersion: number; contentSha256: string; blocked: boolean }) {
  const { pending, error, perform } = useAction();
  return (
    <div className="space-y-2">
      <button type="button" className="btn btn-primary" disabled={pending || blocked} onClick={() => perform(() => builderAction(versionId, "submit", { rowVersion, contentSha256 }))}>
        {pending ? "Submitting…" : "Submit for publication"}
      </button>
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}

export function VersionWithdrawForm({ versionId, rowVersion }: { versionId: string; rowVersion: number }) {
  const { pending, error, issues, perform } = useAction();
  const [reason, setReason] = useState("");
  return (
    <form
      className="space-y-2"
      aria-label="Withdraw from review"
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => builderAction(versionId, "withdraw", { reason, rowVersion }));
      }}
    >
      <Labelled id="tpl-withdraw" label="Reason for withdrawing" error={issueFor(issues, "reason")} hint="At least 10 characters. Open approval steps are invalidated and the version returns to draft.">
        <input id="tpl-withdraw" className="input" value={reason} onChange={(e) => setReason(e.target.value)} />
      </Labelled>
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn" disabled={pending}>{pending ? "Withdrawing…" : "Withdraw"}</button>
    </form>
  );
}

export function TemplateStepDecision({ title, step, onBehalfOf = null }: { title: string; step: { id: string; label: string; recordVersionId: string; version: number; sha256: string }; onBehalfOf?: string | null }) {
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
        perform(() => decideTemplateStepAction({ stepId: step.id, recordVersionId: step.recordVersionId, contentSha256: step.sha256, decision, rationale }));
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
          I have reviewed record version {step.version} of this template version (content fingerprint <span className="font-mono text-xs">{step.sha256.slice(0, 12)}</span>), including its questions, conditions and scoring.
        </span>
      </label>
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn btn-primary" disabled={pending || !decision || !confirmed}>{pending ? "Recording…" : "Record decision"}</button>
    </form>
  );
}

// ───────────────────────────── Question library ─────────────────────────────

export interface LibraryValues {
  category: string;
  type: QuestionType;
  prompt: string;
  helpText: string | null;
  options: ChoiceOption[];
  minValue: number | null;
  maxValue: number | null;
  evidenceDescription: string | null;
  scoring: ScoringConfig | null;
}

const optionsText = (options: readonly ChoiceOption[]) => options.map((o) => `${o.value} | ${o.label}`).join("\n");

/** "value | label" lines, or a bare label from which a value is made. */
export function parseOptions(text: string): ChoiceOption[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const [a, ...rest] = line.split("|");
      const label = (rest.length ? rest.join("|") : a ?? "").trim();
      const value = (rest.length ? (a ?? "") : label).trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
      return { value, label };
    });
}

/** Adds a question to the library, or edits one. Scoring for a library item is a default copied with it. */
export function LibraryItemForm({ itemId, values, rowVersion }: { itemId: string | null; values?: LibraryValues; rowVersion?: number }) {
  const { pending, error, issues, perform } = useAction();
  const [v, setV] = useState({
    category: values?.category ?? "",
    type: values?.type ?? ("YES_NO" as QuestionType),
    prompt: values?.prompt ?? "",
    helpText: values?.helpText ?? "",
    options: optionsText(values?.options ?? []),
    minValue: values?.minValue?.toString() ?? "",
    maxValue: values?.maxValue?.toString() ?? "",
    evidenceDescription: values?.evidenceDescription ?? "",
    yesScore: values?.scoring?.kind === "yesNo" ? String(values.scoring.yes) : "",
    noScore: values?.scoring?.kind === "yesNo" ? String(values.scoring.no) : "",
  });
  const prefix = itemId ? `lib-${itemId}` : "lib-new";
  const kind = SCORING_KIND_FOR[v.type];
  return (
    <form
      className="space-y-3 p-3"
      aria-label={itemId ? "Edit the library question" : "Add a library question"}
      onSubmit={(e) => {
        e.preventDefault();
        const scoring = kind === "yesNo" && v.yesScore !== "" && v.noScore !== "" ? { kind: "yesNo", yes: Number(v.yesScore), no: Number(v.noScore) } : itemId && values?.scoring && SCORING_KIND_FOR[v.type] === values.scoring.kind ? values.scoring : null;
        const payload = {
          category: v.category,
          type: v.type,
          prompt: v.prompt,
          helpText: v.helpText,
          options: v.type === "SINGLE_CHOICE" || v.type === "MULTIPLE_CHOICE" ? parseOptions(v.options) : [],
          minValue: v.minValue,
          maxValue: v.maxValue,
          evidenceDescription: v.evidenceDescription,
          scoring,
          ...(itemId ? { rowVersion } : {}),
        };
        perform(() => libraryAction(itemId, itemId ? "update" : "create", payload), () => !itemId && setV({ ...v, prompt: "", helpText: "", options: "" }));
      }}
    >
      <div className="grid gap-3 md:grid-cols-2">
        <Labelled id={`${prefix}-category`} label="Category" error={issueFor(issues, "category")} hint="For example Governance, Access or Recovery.">
          <input id={`${prefix}-category`} className="input" value={v.category} onChange={(e) => setV({ ...v, category: e.target.value })} />
        </Labelled>
        <Labelled id={`${prefix}-type`} label="Question type" error={issueFor(issues, "type")}>
          <select id={`${prefix}-type`} className="input" value={v.type} onChange={(e) => setV({ ...v, type: e.target.value as QuestionType })}>
            {QUESTION_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Labelled>
      </div>
      <Labelled id={`${prefix}-prompt`} label="Question" error={issueFor(issues, "prompt")}>
        <textarea id={`${prefix}-prompt`} rows={2} className="input" value={v.prompt} onChange={(e) => setV({ ...v, prompt: e.target.value })} />
      </Labelled>
      <Labelled id={`${prefix}-help`} label="Guidance for the respondent" error={issueFor(issues, "helpText")} hint="Optional.">
        <input id={`${prefix}-help`} className="input" value={v.helpText} onChange={(e) => setV({ ...v, helpText: e.target.value })} />
      </Labelled>
      {(v.type === "SINGLE_CHOICE" || v.type === "MULTIPLE_CHOICE") && (
        <Labelled id={`${prefix}-options`} label="Options" error={issueFor(issues, "options")} hint="One per line, as value | label, or just the label.">
          <textarea id={`${prefix}-options`} rows={3} className="input font-mono text-xs" value={v.options} onChange={(e) => setV({ ...v, options: e.target.value })} />
        </Labelled>
      )}
      {(v.type === "NUMERIC" || v.type === "PERCENTAGE") && (
        <div className="grid gap-3 md:grid-cols-2">
          <Labelled id={`${prefix}-min`} label="Minimum" error={issueFor(issues, "minValue")} hint="Optional.">
            <input id={`${prefix}-min`} type="number" className="input" value={v.minValue} onChange={(e) => setV({ ...v, minValue: e.target.value })} />
          </Labelled>
          <Labelled id={`${prefix}-max`} label="Maximum" error={issueFor(issues, "maxValue")} hint="Optional.">
            <input id={`${prefix}-max`} type="number" className="input" value={v.maxValue} onChange={(e) => setV({ ...v, maxValue: e.target.value })} />
          </Labelled>
        </div>
      )}
      {v.type === "EVIDENCE_REQUIREMENT" && (
        <Labelled id={`${prefix}-evidence`} label="Evidence expected" error={issueFor(issues, "evidenceDescription")}>
          <input id={`${prefix}-evidence`} className="input" value={v.evidenceDescription} onChange={(e) => setV({ ...v, evidenceDescription: e.target.value })} />
        </Labelled>
      )}
      {kind === "yesNo" && (
        <div className="grid gap-3 md:grid-cols-2">
          <Labelled id={`${prefix}-yes`} label="Default score for Yes" hint="Optional, 0 to 100.">
            <input id={`${prefix}-yes`} type="number" min={0} max={100} className="input" value={v.yesScore} onChange={(e) => setV({ ...v, yesScore: e.target.value })} />
          </Labelled>
          <Labelled id={`${prefix}-no`} label="Default score for No" hint="Optional, 0 to 100.">
            <input id={`${prefix}-no`} type="number" min={0} max={100} className="input" value={v.noScore} onChange={(e) => setV({ ...v, noScore: e.target.value })} />
          </Labelled>
        </div>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : itemId ? "Save library question" : "Add to the library"}</button>
    </form>
  );
}

export function LibraryRetireForm({ itemId, rowVersion }: { itemId: string; rowVersion: number }) {
  const { pending, error, issues, perform } = useAction();
  const [reason, setReason] = useState("");
  return (
    <form
      className="flex flex-wrap items-end gap-2 p-3"
      aria-label="Retire the library question"
      onSubmit={(e) => {
        e.preventDefault();
        perform(() => libraryAction(itemId, "retire", { reason, rowVersion }));
      }}
    >
      <div className="min-w-72 flex-1">
        <Labelled id={`lib-retire-${itemId}`} label="Reason for retiring" error={issueFor(issues, "reason")} hint="At least 10 characters. Templates that already use it keep their copy.">
          <input id={`lib-retire-${itemId}`} className="input" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Labelled>
      </div>
      <button type="submit" className="btn" disabled={pending}>{pending ? "Retiring…" : "Retire"}</button>
      {error && <Alert tone="error">{error}</Alert>}
    </form>
  );
}
