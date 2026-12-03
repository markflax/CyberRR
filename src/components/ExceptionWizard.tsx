"use client";

import clsx from "clsx";
import Link from "next/link";
import { useState, useTransition } from "react";
import { saveExceptionDraftAction, submitExceptionAction } from "@/app/(app)/actions";
import type { ExceptionDraftView } from "@/server/domains/exception/service";
import { Alert, AppetiteBadge, RatingBadge } from "@/components/ui";
import { label, type RatingKey } from "@/lib/format";

interface Level {
  value: number;
  label: string;
  definition: string;
}
interface Band {
  rating: RatingKey;
  minScore: number;
  maxScore: number;
}
interface Option {
  id: string;
  name: string;
}
interface Person {
  id: string;
  name: string;
  title: string | null;
}

export interface ScopeRow {
  kind: string;
  identifier: string;
  description: string;
  excluded: boolean;
  /** Inventory asset id, or blank when the item is recorded by identifier only. */
  assetId: string;
}
export interface ControlRow {
  controlId: string;
  status: string;
  required: boolean;
  originalRequirement: string;
  mitigationRationale: string;
  designEffectiveness: string;
  operatingEffectiveness: string;
  evidenceReference: string;
}
export interface DocumentRow {
  kind: string;
  title: string;
  description: string;
  reference: string;
  classification: string;
}

export interface ExceptionWizardValues {
  title: string;
  description: string;
  categoryId: string;
  subcategoryId: string;
  requestSource: string;
  tags: string;
  classification: string;
  businessPurpose: string;
  constraints: string;
  alternativesConsidered: string;
  alternativesRejectedReason: string;
  impactIfDenied: string;
  estimatedRemediationCost: string;
  dependencies: string;
  fundingRequirements: string;
  fundingStatus: string;

  policyReference: string;
  policyDocumentVersion: string;
  deviatedPolicyVersionId: string;
  requirement: string;
  clauseReference: string;
  expectedState: string;
  actualState: string;
  deviationReason: string;
  proposedDeviation: string;
  obligations: string;
  exceptionOwnerId: string;
  businessOwnerId: string;
  riskOwnerId: string;
  technicalOwnerId: string;
  controlOwnerId: string;
  businessUnitId: string;
  department: string;
  legalEntityId: string;
  country: string;
  regionId: string;
  internetExposed: boolean;
  crownJewel: boolean;
  dataClassifications: string[];
  privacyImpact: boolean;
  soxRelevant: boolean;
  scopeItems: ScopeRow[];

  threatScenario: string;
  vulnerabilities: string;
  consequences: string;
  inherentLikelihood: number | null;
  impactRatings: Record<string, number>;
  inherentRationale: string;
  residualLikelihood: number | null;
  residualImpact: number | null;
  residualRationale: string;
  overrideRationale: string;
  projectedLikelihood: number | null;
  projectedImpact: number | null;
  projectedRationale: string;
  targetLikelihood: number | null;
  targetImpact: number | null;
  targetRationale: string;
  confidence: string;

  controls: ControlRow[];
  monitoringApproach: string;

  exitStrategy: string;
  remediationTargetDate: string;
  requestedEffectiveDate: string;
  requestedExpirationDate: string;

  documents: DocumentRow[];
}

type Key = keyof ExceptionWizardValues;

interface Props {
  exceptionId: string;
  exceptionNumber: string;
  status: string;
  informationRequest: { question: string; by: string | null } | null;
  methodology: string;
  likelihoodLevels: Level[];
  impactLevels: Level[];
  bands: Band[];
  canAssess: boolean;
  categories: (Option & { requirements: { key: string; label: string }[]; maxDurationDays: number | null })[];
  subcategories: (Option & { parentId: string | null })[];
  businessUnits: Option[];
  legalEntities: Option[];
  regions: Option[];
  people: Person[];
  acceptors: Person[];
  controlsLibrary: { id: string; controlCode: string; name: string }[];
  /** Inventory assets the editor may choose for a scope item. */
  assets: { id: string; label: string }[];
  /** Published Policy Library versions the editor may link as the one deviated from. */
  libraryPolicies: Option[];
  policy: { name: string; version: number; maxDurationDays: Record<RatingKey, number> };
  initialValues: ExceptionWizardValues;
  initialServer: ExceptionDraftView;
  /** Set while a renewal is being prepared: the new period starts the day after `extendsFrom`. */
  renewal: { sequence: number; extendsFrom: string; startsOn: string } | null;
  emergency: { maxHours: number } | null;
}

const STEPS = [
  "Identification and justification",
  "Policy deviation, scope and ownership",
  "Risk assessment",
  "Compensating controls",
  "Remediation and exit strategy",
  "Supporting references",
  "Review and submit",
];
const LAST = STEPS.length;

const STEP_FIELDS: Record<number, Key[]> = {
  1: [
    "title", "description", "categoryId", "subcategoryId", "requestSource", "tags", "classification", "businessPurpose", "constraints",
    "alternativesConsidered", "alternativesRejectedReason", "impactIfDenied", "estimatedRemediationCost", "dependencies",
    "fundingRequirements", "fundingStatus",
  ],
  2: [
    "policyReference", "policyDocumentVersion", "deviatedPolicyVersionId", "requirement", "clauseReference", "expectedState", "actualState", "deviationReason",
    "proposedDeviation", "obligations", "exceptionOwnerId", "businessOwnerId", "riskOwnerId", "technicalOwnerId", "controlOwnerId",
    "businessUnitId", "department", "legalEntityId", "country", "regionId", "internetExposed", "crownJewel", "dataClassifications",
    "privacyImpact", "soxRelevant", "scopeItems",
  ],
  3: [
    "threatScenario", "vulnerabilities", "consequences", "inherentLikelihood", "impactRatings", "inherentRationale", "residualLikelihood",
    "residualImpact", "residualRationale", "overrideRationale", "projectedLikelihood", "projectedImpact", "projectedRationale",
    "targetLikelihood", "targetImpact", "targetRationale", "confidence",
  ],
  4: ["controls", "monitoringApproach"],
  5: ["exitStrategy", "remediationTargetDate", "requestedEffectiveDate", "requestedExpirationDate"],
  6: ["documents"],
  7: [],
};

const DIMENSIONS = [
  "FINANCIAL", "OPERATIONAL", "CONFIDENTIALITY", "INTEGRITY", "AVAILABILITY", "LEGAL", "REGULATORY", "CUSTOMER", "REPUTATIONAL",
  "STRATEGIC", "HEALTH_AND_SAFETY", "FINANCIAL_REPORTING", "PRIVACY",
];
const EFFECTIVENESS = ["NOT_TESTED", "EFFECTIVE", "PARTIALLY_EFFECTIVE", "INEFFECTIVE", "INSUFFICIENT_EVIDENCE", "NOT_APPLICABLE"];
const SOURCES = ["BUSINESS_REQUEST", "AUDIT_FINDING", "VULNERABILITY_MANAGEMENT", "RISK_ASSESSMENT", "INCIDENT", "PROJECT", "OTHER"];
const CLASSIFICATIONS = ["PUBLIC", "INTERNAL", "CONFIDENTIAL", "RESTRICTED"];
const FUNDING = ["NOT_REQUIRED", "NOT_FUNDED", "REQUESTED", "APPROVED"];
const SCOPE_KINDS = ["ASSET", "APPLICATION", "BUSINESS_SERVICE", "HOSTNAME", "CLOUD_RESOURCE", "IDENTITY", "USER_POPULATION", "VENDOR", "ENVIRONMENT", "LOCATION"];
const DOCUMENT_KINDS = [
  "BUSINESS_JUSTIFICATION", "TECHNICAL_ASSESSMENT", "SECURITY_ASSESSMENT", "RISK_ACCEPTANCE_RATIONALE", "ARCHITECTURE_DECISION",
  "MEETING_NOTES", "MANAGEMENT_DECISION", "LEGAL_COMPLIANCE_ASSESSMENT", "VENDOR_CORRESPONDENCE", "CONTROL_VALIDATION",
  "OPERATIONAL_CONSTRAINTS", "REMEDIATION_PROGRESS", "EXTERNAL_REFERENCE",
];

const blankScope: ScopeRow = { kind: "ASSET", identifier: "", description: "", excluded: false, assetId: "" };
const blankDocument: DocumentRow = { kind: "BUSINESS_JUSTIFICATION", title: "", description: "", reference: "", classification: "CONFIDENTIAL" };

/** Converts the step's form values to the service's patch shape. Blank text clears a field. */
function toPatch(v: ExceptionWizardValues, step: number): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of STEP_FIELDS[step] ?? []) {
    const value = v[key];
    if (key === "tags") out.tags = v.tags.split(",").map((t) => t.trim()).filter(Boolean);
    else if (key === "impactRatings") out.impactRatings = Object.entries(v.impactRatings).map(([dimension, level]) => ({ dimension, level }));
    else if (key === "country") out.country = v.country.trim().toUpperCase();
    else out[key] = value;
  }
  return out;
}

export function ExceptionWizard(props: Props) {
  const [v, setV] = useState(props.initialValues);
  const [server, setServer] = useState(props.initialServer);
  const [step, setStep] = useState(Math.min(LAST, Math.max(1, props.initialServer.wizardStep)));
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const set = <K extends Key>(key: K, value: ExceptionWizardValues[K]) => {
    setV((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
  };

  const rate = (l: number | null, i: number | null) => {
    if (l == null || i == null) return null;
    const score = l * i;
    return { score, rating: props.bands.find((b) => score >= b.minScore && score <= b.maxScore)?.rating ?? null };
  };
  const ratedImpacts = Object.values(v.impactRatings);
  const inherentImpact = ratedImpacts.length > 0 ? Math.max(...ratedImpacts) : null;
  const inherent = rate(v.inherentLikelihood, inherentImpact);
  const residual = rate(v.residualLikelihood, v.residualImpact);
  const projected = rate(v.projectedLikelihood, v.projectedImpact);
  const target = rate(v.targetLikelihood, v.targetImpact);
  const category = props.categories.find((c) => c.id === v.categoryId);

  async function save(nextStep: number): Promise<boolean> {
    setError(null);
    const patch = { rowVersion: server.rowVersion, wizardStep: nextStep, ...(step === 3 && !props.canAssess ? {} : toPatch(v, step)) };
    const result = await saveExceptionDraftAction(props.exceptionId, patch);
    if (!result.ok) {
      setError(result.message + (result.issues.length ? ` ${result.issues.map((i) => i.message).join(" ")}` : ""));
      return false;
    }
    setServer(result.data);
    setDirty(false);
    setSavedAt(new Date().toLocaleTimeString());
    return true;
  }

  const go = (next: number) =>
    startTransition(async () => {
      if (dirty || next > server.wizardStep) {
        if (!(await save(next))) return;
      }
      setStep(next);
      window.scrollTo({ top: 0 });
    });

  const submit = () =>
    startTransition(async () => {
      if (dirty && !(await save(LAST))) return;
      const result = await submitExceptionAction(props.exceptionId, server.rowVersion);
      if (result && !result.ok) setError(result.message + (result.issues.length ? ` ${result.issues.map((i) => i.message).join(" ")}` : ""));
    });

  const issuesFor = (n: number) => server.issues.filter((i) => i.path === `step${n}`);
  const readOnly = step === 3 && !props.canAssess;

  const textArea = (key: Key, labelText: string, hint?: string, rows = 3) => (
    <div>
      <label className="label" htmlFor={key}>{labelText}</label>
      <textarea id={key} rows={rows} className="input" value={v[key] as string} disabled={readOnly} onChange={(e) => set(key, e.target.value as never)} />
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
  const input = (key: Key, labelText: string, opts: { type?: string; hint?: string; placeholder?: string; readOnly?: boolean } = {}) => (
    <div>
      <label className="label" htmlFor={key}>{labelText}</label>
      <input id={key} type={opts.type ?? "text"} className="input" value={v[key] as string} placeholder={opts.placeholder} readOnly={opts.readOnly} aria-readonly={opts.readOnly} onChange={(e) => set(key, e.target.value as never)} />
      {opts.hint && <p className="hint">{opts.hint}</p>}
    </div>
  );
  const select = (key: Key, labelText: string, options: (Option | Person)[], empty: string | null, hint?: string) => (
    <div>
      <label className="label" htmlFor={key}>{labelText}</label>
      <select id={key} className="input" value={v[key] as string} onChange={(e) => set(key, e.target.value as never)}>
        {empty !== null && <option value="">{empty}</option>}
        {options.map((o) => (
          <option key={o.id} value={o.id}>{o.name}{"title" in o && o.title ? ` — ${o.title}` : ""}</option>
        ))}
      </select>
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
  const enumSelect = (key: Key, labelText: string, values: string[], empty: string | null) => (
    <div>
      <label className="label" htmlFor={key}>{labelText}</label>
      <select id={key} className="input" value={v[key] as string} onChange={(e) => set(key, e.target.value as never)}>
        {empty !== null && <option value="">{empty}</option>}
        {values.map((x) => <option key={x} value={x}>{label(x)}</option>)}
      </select>
    </div>
  );
  const checkbox = (key: Key, labelText: string) => (
    <label className="flex items-center gap-2">
      <input type="checkbox" checked={v[key] as boolean} onChange={(e) => set(key, e.target.checked as never)} />
      {labelText}
    </label>
  );
  const positionPicker = (stage: "residual" | "projected" | "target", legend: string) => (
    <div className="space-y-3">
      <LevelPicker name={`${stage}Likelihood`} legend={`${legend} likelihood`} levels={props.likelihoodLevels} value={v[`${stage}Likelihood`]} disabled={readOnly} onChange={(n) => set(`${stage}Likelihood`, n)} />
      <LevelPicker name={`${stage}Impact`} legend={`${legend} impact`} levels={props.impactLevels} value={v[`${stage}Impact`]} disabled={readOnly} onChange={(n) => set(`${stage}Impact`, n)} />
    </div>
  );

  return (
    <div className="grid gap-3 lg:grid-cols-[16rem_1fr]">
      <nav aria-label="Exception steps" className="panel self-start">
        <div className="panel-title">
          Step {step} of {LAST}
          <div className="mt-1 h-1 rounded bg-surface-2" role="progressbar" aria-valuemin={1} aria-valuemax={LAST} aria-valuenow={step} aria-label="Exception request progress">
            <div className="h-1 rounded bg-accent" style={{ width: `${(step / LAST) * 100}%` }} />
          </div>
        </div>
        <ol>
          {STEPS.map((name, idx) => {
            const n = idx + 1;
            const open = issuesFor(n).length;
            return (
              <li key={name}>
                <button
                  type="button"
                  onClick={() => go(n)}
                  disabled={pending}
                  aria-current={step === n ? "step" : undefined}
                  className={clsx("flex w-full items-start gap-2 border-l-2 px-3 py-1.5 text-left", step === n ? "border-accent bg-surface-2 font-semibold" : "border-transparent hover:bg-surface-2")}
                >
                  <span className="w-4 shrink-0 text-right tabular-nums text-muted">{n}</span>
                  <span className="flex-1">{name}</span>
                  {open > 0 && n <= server.wizardStep && (
                    <span className="rounded bg-moderate-bg px-1 text-[10px] font-semibold text-moderate" title={`${open} item(s) to complete`}>
                      {open}<span className="sr-only"> items to complete</span>
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="space-y-3">
        <div className="panel flex flex-wrap items-center gap-x-6 gap-y-1 px-3 py-2" aria-live="polite">
          <span>Inherent <RatingBadge rating={inherent?.rating} score={inherent?.score} /></span>
          <span>Current residual <RatingBadge rating={residual?.rating} score={residual?.score} /></span>
          <span>Projected <RatingBadge rating={projected?.rating} score={projected?.score} /></span>
          <span>Target <RatingBadge rating={target?.rating} score={target?.score} /></span>
          <span>Appetite <AppetiteBadge status={server.appetite.status} /></span>
          <span className="ml-auto text-xs text-muted">
            {props.methodology} · {dirty ? "Unsaved changes" : savedAt ? `Draft saved ${savedAt}` : "Draft saved"}
          </span>
        </div>

        {props.informationRequest && (
          <Alert tone="warning">
            <p className="font-semibold">Information requested{props.informationRequest.by ? ` by ${props.informationRequest.by}` : ""}</p>
            <p className="whitespace-pre-wrap">{props.informationRequest.question}</p>
            <p className="mt-1">Update the request and resubmit. If you change nothing material, review resumes where it stopped; otherwise a new version is created and approvals start again.</p>
          </Alert>
        )}

        {props.renewal && (
          <Alert tone="info">
            <p className="font-semibold">Renewal {props.renewal.sequence}</p>
            <p>
              You are preparing a renewal. The current authorization still ends on {props.renewal.extendsFrom} and is not extended until the renewal is approved. Update anything that has changed, especially the
              risk assessment, controls and remediation plan, and propose a new expiration date. The renewal period starts on {props.renewal.startsOn}, or on the approval date if that is later.
            </p>
          </Alert>
        )}
        {props.emergency && (
          <Alert tone="warning">
            <p className="font-semibold">Emergency exception</p>
            <p>
              Approved by the CISO alone, for at most {props.emergency.maxHours} hours, and followed by a mandatory retrospective review. It cannot be renewed; a longer need is a new, standard request.
            </p>
          </Alert>
        )}

        {error && <Alert tone="error">{error}</Alert>}

        <section className="panel" aria-labelledby="step-title">
          <h2 id="step-title" className="panel-title">{step}. {STEPS[step - 1]}</h2>
          <div className="space-y-3 p-3">
            {step === 1 && (
              <>
                <Guidance>Say what the exception is and why the business needs it. Approvers read this first: name the business purpose, the constraints that prevent compliance, and the alternatives you considered.</Guidance>
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="md:col-span-2">{input("title", "Title")}</div>
                  <div>
                    <label className="label" htmlFor="categoryId">Category</label>
                    <select id="categoryId" className="input" value={v.categoryId} onChange={(e) => { set("categoryId", e.target.value); set("subcategoryId", ""); }}>
                      {props.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </div>
                  {select("subcategoryId", "Subcategory", props.subcategories.filter((s) => s.parentId === v.categoryId), "None")}
                  {enumSelect("requestSource", "Where the request comes from", SOURCES, null)}
                  <div>
                    {enumSelect("classification", "Confidentiality classification", CLASSIFICATIONS, null)}
                    <p className="hint">Restricted exceptions are visible only to named parties and holders of restricted clearance.</p>
                  </div>
                  <div className="md:col-span-2">{input("tags", "Tags", { hint: "Separate tags with commas.", placeholder: "legacy, payroll" })}</div>
                </div>
                {category && category.requirements.length > 0 && (
                  <Alert tone="info">This category requires {category.requirements.map((r) => r.label).join("; ")}.</Alert>
                )}
                {textArea("description", "Description", "Required. At least 20 characters.", 4)}
                {textArea("businessPurpose", "Business purpose", "Required. At least 20 characters.")}
                {textArea("constraints", "Business or technical constraints that prevent compliance")}
                {textArea("alternativesConsidered", "Alternatives considered", "Required.")}
                {textArea("alternativesRejectedReason", "Why the alternatives were rejected")}
                {textArea("impactIfDenied", "Business impact if the exception is denied", "Required.")}
                <div className="grid gap-3 md:grid-cols-3">
                  {input("estimatedRemediationCost", "Estimated remediation cost", { type: "number", hint: "Optional. In the organization's reporting currency." })}
                  {enumSelect("fundingStatus", "Funding status", FUNDING, "Not stated")}
                </div>
                {textArea("dependencies", "Dependencies")}
                {textArea("fundingRequirements", "Funding requirements")}
              </>
            )}

            {step === 2 && (
              <>
                <Guidance>Identify exactly what is not complied with, what is affected and who is accountable. The accountable risk owner accepts the residual risk on behalf of the business; it is not the CISO by default.</Guidance>
                <div className="grid gap-3 md:grid-cols-2">
                  {input("policyReference", "Policy or standard", { placeholder: "Example: Vulnerability Management Standard" })}
                  {input("policyDocumentVersion", "Policy document version")}
                  {input("clauseReference", "Clause or control reference", { placeholder: "Example: VM-4.2" })}
                  {select("deviatedPolicyVersionId", "Policy Library document", props.libraryPolicies, "Not linked", "Optional. The published version in the Policy Library that this exception deviates from.")}
                </div>
                {textArea("requirement", "Requirement not met", "Required.")}
                <div className="grid gap-3 md:grid-cols-2">
                  {textArea("expectedState", "Expected compliant state", "Required.")}
                  {textArea("actualState", "Actual noncompliant state", "Required.")}
                </div>
                {textArea("deviationReason", "Reason for the deviation", "Required.")}
                {textArea("proposedDeviation", "Proposed deviation", "What will be allowed during the exception period.")}
                {textArea("obligations", "Regulatory, contractual or audit obligations", "Required for SOX-relevant exceptions and some categories.")}

                <h3 className="font-semibold">Ownership</h3>
                <div className="grid gap-3 md:grid-cols-2">
                  {select("exceptionOwnerId", "Exception owner", props.people, "Not named", "Required. Accountable for the exception day to day.")}
                  {select("riskOwnerId", "Accountable risk owner", props.acceptors, "Not named", "Required. Accepts the risk. Only people who hold Business Risk Owner, Risk Approver or CISO are listed.")}
                  {select("businessOwnerId", "Business owner", props.people, "Not named")}
                  {select("technicalOwnerId", "Technical owner", props.people, "Not named")}
                  {select("controlOwnerId", "Control owner", props.people, "Not named")}
                </div>

                <h3 className="font-semibold">Organizational context</h3>
                <div className="grid gap-3 md:grid-cols-3">
                  {select("businessUnitId", "Business unit", props.businessUnits, "Not set")}
                  {input("department", "Department")}
                  {select("legalEntityId", "Legal entity", props.legalEntities, "Not set")}
                  {input("country", "Country", { hint: "Two-letter code, for example US." })}
                  {select("regionId", "Region", props.regions, "Not set")}
                </div>
                <div className="flex flex-wrap gap-x-6 gap-y-2">
                  {checkbox("internetExposed", "Internet-exposed")}
                  {checkbox("crownJewel", "Crown jewel asset or service")}
                  {checkbox("privacyImpact", "Privacy implications")}
                  {checkbox("soxRelevant", "SOX-relevant")}
                </div>
                <fieldset>
                  <legend className="label">Classifications of data involved</legend>
                  <div className="flex flex-wrap gap-x-6 gap-y-2">
                    {CLASSIFICATIONS.map((c) => (
                      <label key={c} className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={v.dataClassifications.includes(c)}
                          onChange={(e) => set("dataClassifications", e.target.checked ? [...v.dataClassifications, c] : v.dataClassifications.filter((x) => x !== c))}
                        />
                        {label(c)}
                      </label>
                    ))}
                  </div>
                </fieldset>

                <h3 className="font-semibold">Scope</h3>
                <p className="text-muted">List the assets, applications, services, identities or other items covered. Mark items explicitly out of scope as excluded. Where the item is in the asset inventory, choose it as well; the identifier is still recorded.</p>
                {v.scopeItems.length > 0 && (
                  <table className="w-full border-collapse">
                    <thead>
                      <tr><th scope="col" className="th">Kind</th><th scope="col" className="th">Identifier</th><th scope="col" className="th">Inventory asset</th><th scope="col" className="th">Description</th><th scope="col" className="th">Excluded</th><th scope="col" className="th"><span className="sr-only">Remove</span></th></tr>
                    </thead>
                    <tbody>
                      {v.scopeItems.map((row, idx) => {
                        const update = (changes: Partial<ScopeRow>) => set("scopeItems", v.scopeItems.map((x, j) => (j === idx ? { ...x, ...changes } : x)));
                        return (
                          <tr key={idx}>
                            <td className="td">
                              <select aria-label={`Scope item ${idx + 1} kind`} className="input" value={row.kind} onChange={(e) => update({ kind: e.target.value })}>
                                {SCOPE_KINDS.map((k) => <option key={k} value={k}>{label(k)}</option>)}
                              </select>
                            </td>
                            <td className="td"><input aria-label={`Scope item ${idx + 1} identifier`} className="input" value={row.identifier} onChange={(e) => update({ identifier: e.target.value })} /></td>
                            <td className="td">
                              <select aria-label={`Scope item ${idx + 1} inventory asset`} className="input" value={row.assetId} onChange={(e) => update({ assetId: e.target.value })}>
                                <option value="">Not linked</option>
                                {row.assetId && !props.assets.some((a) => a.id === row.assetId) && <option value={row.assetId}>An asset you do not have access to</option>}
                                {props.assets.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
                              </select>
                            </td>
                            <td className="td"><input aria-label={`Scope item ${idx + 1} description`} className="input" value={row.description} onChange={(e) => update({ description: e.target.value })} /></td>
                            <td className="td text-center"><input type="checkbox" aria-label={`Scope item ${idx + 1} excluded`} checked={row.excluded} onChange={(e) => update({ excluded: e.target.checked })} /></td>
                            <td className="td"><button type="button" className="btn h-7" onClick={() => set("scopeItems", v.scopeItems.filter((_, j) => j !== idx))}>Remove</button></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
                <button type="button" className="btn" onClick={() => set("scopeItems", [...v.scopeItems, blankScope])}>Add scope item</button>
              </>
            )}

            {step === 3 && (
              <>
                {!props.canAssess && (
                  <Alert tone="info">A risk assessor or the cyber risk team completes the risk assessment. You can read it here; your changes on other steps are saved as usual.</Alert>
                )}
                <Guidance>
                  Assess inherent, current residual, projected and target risk independently, each as likelihood × impact under the organization&apos;s scoring model. Residual is not a percentage of inherent: rate it on the controls that are in place today. Projected is the expected residual once planned compensating controls are in place; target is the position after remediation.
                </Guidance>
                {textArea("threatScenario", "Threat scenario", "Required. At least 20 characters.", 4)}
                <div className="grid gap-3 md:grid-cols-2">
                  {textArea("vulnerabilities", "Vulnerabilities")}
                  {textArea("consequences", "Consequences")}
                </div>

                <h3 className="font-semibold">Inherent risk</h3>
                <LevelPicker name="inherentLikelihood" legend="Inherent likelihood" levels={props.likelihoodLevels} value={v.inherentLikelihood} disabled={readOnly} onChange={(n) => set("inherentLikelihood", n)} />
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse">
                    <thead><tr><th scope="col" className="th">Impact dimension</th><th scope="col" className="th">Rating</th></tr></thead>
                    <tbody>
                      {DIMENSIONS.map((d) => (
                        <tr key={d}>
                          <th scope="row" className="td text-left font-normal"><label htmlFor={`dim-${d}`}>{label(d)}</label></th>
                          <td className="td">
                            <select
                              id={`dim-${d}`}
                              className="input max-w-md"
                              disabled={readOnly}
                              value={v.impactRatings[d] ?? ""}
                              onChange={(e) => {
                                const next = { ...v.impactRatings };
                                if (e.target.value === "") delete next[d];
                                else next[d] = Number(e.target.value);
                                set("impactRatings", next);
                              }}
                            >
                              <option value="">Not applicable</option>
                              {props.impactLevels.map((l) => <option key={l.value} value={l.value}>{l.value} {l.label}: {l.definition}</option>)}
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p aria-live="polite">Overall inherent impact (highest rated dimension): <strong>{inherentImpact ?? "not rated"}</strong></p>
                {textArea("inherentRationale", "Rationale for the inherent assessment", "Required.")}

                <h3 className="font-semibold">Current residual risk</h3>
                {positionPicker("residual", "Current residual")}
                {textArea("residualRationale", "Rationale for the current residual assessment", "Required. Refer to the compensating controls in place today.")}
                {textArea("overrideRationale", "Override rationale", "Only needed if residual is rated below inherent without a control that is in place and assessed effective or partially effective in both design and operation.")}

                <h3 className="font-semibold">Projected residual risk</h3>
                {positionPicker("projected", "Projected")}
                {textArea("projectedRationale", "Basis for the projected estimate", "Required.")}

                <h3 className="font-semibold">Target risk</h3>
                {positionPicker("target", "Target")}
                {textArea("targetRationale", "Basis for the target estimate", "Required.")}
                <div className="max-w-xs">
                  <label className="label" htmlFor="confidence">Confidence in this assessment</label>
                  <select id="confidence" className="input" value={v.confidence} disabled={readOnly} onChange={(e) => set("confidence", e.target.value)}>
                    <option value="">Not stated</option>
                    {["LOW", "MEDIUM", "HIGH"].map((c) => <option key={c} value={c}>{label(c)}</option>)}
                  </select>
                </div>
                <p className="text-muted" aria-live="polite">Appetite after the last save: <AppetiteBadge status={server.appetite.status} /> {server.appetite.explanation}</p>
              </>
            )}

            {step === 4 && (
              <>
                <Guidance>Record the compensating controls that reduce the risk while the exception is in effect. A planned control does not reduce current residual risk and cannot be asserted as effective. Any effectiveness assertion needs an evidence reference.</Guidance>
                {props.controlsLibrary.length === 0 && <Alert tone="warning">The controls library is empty. A risk manager or control owner can add controls under Controls Library.</Alert>}
                {v.controls.map((row, idx) => {
                  const update = (changes: Partial<ControlRow>) => set("controls", v.controls.map((x, j) => (j === idx ? { ...x, ...changes } : x)));
                  const id = (f: string) => `control-${idx}-${f}`;
                  return (
                    <fieldset key={idx} className="rounded border border-line p-3">
                      <legend className="px-1 font-semibold">Compensating control {idx + 1}</legend>
                      <div className="grid gap-3 md:grid-cols-4">
                        <div className="md:col-span-2">
                          <label className="label" htmlFor={id("control")}>Control</label>
                          <select id={id("control")} className="input" value={row.controlId} onChange={(e) => update({ controlId: e.target.value })}>
                            <option value="" disabled>Select a control</option>
                            {props.controlsLibrary.map((c) => <option key={c.id} value={c.id}>{c.controlCode} {c.name}</option>)}
                          </select>
                        </div>
                        <div>
                          <label className="label" htmlFor={id("status")}>Status</label>
                          <select id={id("status")} className="input" value={row.status} onChange={(e) => update({ status: e.target.value })}>
                            <option value="IN_PLACE">In place</option>
                            <option value="PLANNED">Planned</option>
                          </select>
                        </div>
                        <label className="flex items-end gap-2 pb-1.5">
                          <input type="checkbox" checked={row.required} onChange={(e) => update({ required: e.target.checked })} />
                          Required condition of approval
                        </label>
                        <div className="md:col-span-2">
                          <label className="label" htmlFor={id("design")}>Design effectiveness</label>
                          <select id={id("design")} className="input" value={row.designEffectiveness} onChange={(e) => update({ designEffectiveness: e.target.value })}>
                            {EFFECTIVENESS.map((x) => <option key={x} value={x}>{label(x)}</option>)}
                          </select>
                        </div>
                        <div className="md:col-span-2">
                          <label className="label" htmlFor={id("operating")}>Operating effectiveness</label>
                          <select id={id("operating")} className="input" value={row.operatingEffectiveness} onChange={(e) => update({ operatingEffectiveness: e.target.value })}>
                            {EFFECTIVENESS.map((x) => <option key={x} value={x}>{label(x)}</option>)}
                          </select>
                        </div>
                        <div className="md:col-span-4">
                          <label className="label" htmlFor={id("evidence")}>Evidence reference</label>
                          <input id={id("evidence")} className="input" value={row.evidenceReference} onChange={(e) => update({ evidenceReference: e.target.value })} placeholder="Ticket, report or test record" />
                        </div>
                        <div className="md:col-span-2">
                          <label className="label" htmlFor={id("original")}>Original requirement it compensates for</label>
                          <input id={id("original")} className="input" value={row.originalRequirement} onChange={(e) => update({ originalRequirement: e.target.value })} />
                        </div>
                        <div className="md:col-span-2">
                          <label className="label" htmlFor={id("rationale")}>How it mitigates the risk</label>
                          <input id={id("rationale")} className="input" value={row.mitigationRationale} onChange={(e) => update({ mitigationRationale: e.target.value })} />
                        </div>
                      </div>
                      <button type="button" className="btn mt-2 h-7" onClick={() => set("controls", v.controls.filter((_, j) => j !== idx))}>Remove control</button>
                    </fieldset>
                  );
                })}
                {props.controlsLibrary.length > 0 && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() =>
                      set("controls", [
                        ...v.controls,
                        { controlId: "", status: "IN_PLACE", required: true, originalRequirement: "", mitigationRationale: "", designEffectiveness: "NOT_TESTED", operatingEffectiveness: "NOT_TESTED", evidenceReference: "" },
                      ])
                    }
                  >
                    Add compensating control
                  </button>
                )}
                {textArea("monitoringApproach", "Monitoring approach", "Required. How the controls and the exception will be watched while it is in effect.")}
              </>
            )}

            {step === 5 && (
              <>
                <Guidance>Every exception ends. Describe how the deviation will be remediated and request the period you need, no longer than the maximum for the residual rating.</Guidance>
                <Alert tone="info">
                  Maximum duration: {props.emergency ? `${props.emergency.maxHours} hours for an emergency exception: the expiration date can be at most ${server.maxDurationDays ?? 0} days after the effective date` : server.maxDurationDays != null ? `${server.maxDurationDays} days for a ${label(server.scores.residual.rating ?? "")} current residual rating` : "set once the current residual risk is rated"}
                  {category?.maxDurationDays != null && ` (the ${category.name} category limits it to ${category.maxDurationDays} days)`}. {props.policy.name} v{props.policy.version}: Low {props.policy.maxDurationDays.LOW}, Moderate {props.policy.maxDurationDays.MODERATE}, High {props.policy.maxDurationDays.HIGH}, Critical {props.policy.maxDurationDays.CRITICAL} days. These are configurable defaults, not a framework requirement.
                </Alert>
                {textArea("exitStrategy", "Exit strategy", "Required. At least 20 characters.", 4)}
                <div className="grid gap-3 md:grid-cols-3">
                  {input("requestedEffectiveDate", "Requested effective date", props.renewal ? { type: "date", readOnly: true, hint: "Fixed for a renewal: the day after the current expiration date." } : { type: "date", hint: "Not in the past." })}
                  {input("requestedExpirationDate", "Requested expiration date", { type: "date" })}
                  {input("remediationTargetDate", "Remediation target date", { type: "date", hint: "On or before the expiration date." })}
                </div>
              </>
            )}

            {step === 6 && (
              <>
                <Guidance>Record where the supporting documents are held: a document management link, ticket or record number. File upload is not available yet; do not paste confidential content here.</Guidance>
                {category && category.requirements.some((r) => r.key.startsWith("doc:")) && (
                  <Alert tone="info">This category requires {category.requirements.filter((r) => r.key.startsWith("doc:")).map((r) => r.label).join("; ")}.</Alert>
                )}
                {v.documents.map((row, idx) => {
                  const update = (changes: Partial<DocumentRow>) => set("documents", v.documents.map((x, j) => (j === idx ? { ...x, ...changes } : x)));
                  const id = (f: string) => `document-${idx}-${f}`;
                  return (
                    <fieldset key={idx} className="rounded border border-line p-3">
                      <legend className="px-1 font-semibold">Reference {idx + 1}</legend>
                      <div className="grid gap-3 md:grid-cols-3">
                        <div>
                          <label className="label" htmlFor={id("kind")}>Kind</label>
                          <select id={id("kind")} className="input" value={row.kind} onChange={(e) => update({ kind: e.target.value })}>
                            {DOCUMENT_KINDS.map((k) => <option key={k} value={k}>{label(k)}</option>)}
                          </select>
                        </div>
                        <div>
                          <label className="label" htmlFor={id("title")}>Title</label>
                          <input id={id("title")} className="input" value={row.title} onChange={(e) => update({ title: e.target.value })} />
                        </div>
                        <div>
                          <label className="label" htmlFor={id("classification")}>Classification</label>
                          <select id={id("classification")} className="input" value={row.classification} onChange={(e) => update({ classification: e.target.value })}>
                            {CLASSIFICATIONS.map((c) => <option key={c} value={c}>{label(c)}</option>)}
                          </select>
                        </div>
                        <div className="md:col-span-3">
                          <label className="label" htmlFor={id("reference")}>Where it is held</label>
                          <input id={id("reference")} className="input" value={row.reference} onChange={(e) => update({ reference: e.target.value })} placeholder="URL, ticket or record number" />
                        </div>
                        <div className="md:col-span-3">
                          <label className="label" htmlFor={id("description")}>Description</label>
                          <input id={id("description")} className="input" value={row.description} onChange={(e) => update({ description: e.target.value })} />
                        </div>
                      </div>
                      <button type="button" className="btn mt-2 h-7" onClick={() => set("documents", v.documents.filter((_, j) => j !== idx))}>Remove reference</button>
                    </fieldset>
                  );
                })}
                <button type="button" className="btn" onClick={() => set("documents", [...v.documents, blankDocument])}>Add reference</button>
              </>
            )}

            {step === LAST && (
              <>
                {server.issues.length > 0 ? (
                  <Alert tone="warning">
                    <p className="font-semibold">{server.issues.length} item{server.issues.length === 1 ? "" : "s"} to complete before this can be submitted:</p>
                    <ul className="mt-1 list-disc space-y-0.5 pl-5">
                      {server.issues.map((i, idx) => {
                        const n = Number(i.path.replace("step", ""));
                        return (
                          <li key={idx}>
                            <button type="button" className="underline" onClick={() => go(n)}>Step {n}</button>: {i.message}
                          </li>
                        );
                      })}
                    </ul>
                  </Alert>
                ) : (
                  <Alert tone="success">The request is complete and ready to submit.</Alert>
                )}
                <table className="w-full border-collapse">
                  <tbody>
                    {(["inherent", "residual", "projected", "target"] as const).map((stage) => (
                      <tr key={stage}>
                        <th scope="row" className="td w-48 text-left font-medium">{stage === "residual" ? "Current residual" : label(stage)}</th>
                        <td className="td"><RatingBadge rating={server.scores[stage].rating as RatingKey | null} score={server.scores[stage].score} /></td>
                      </tr>
                    ))}
                    <tr>
                      <th scope="row" className="td text-left font-medium">Appetite</th>
                      <td className="td"><AppetiteBadge status={server.appetite.status} /> <span className="text-muted">{server.appetite.explanation}</span></td>
                    </tr>
                    <tr>
                      <th scope="row" className="td text-left font-medium">Requested period</th>
                      <td className="td">{v.requestedEffectiveDate || "—"} to {v.requestedExpirationDate || "—"}</td>
                    </tr>
                  </tbody>
                </table>
                <p className="text-muted">
                  {props.emergency
                    ? "Submitting locks this version of the request and routes it to the CISO for emergency approval. Nobody can approve a request they submitted, requested or assessed. A retrospective review follows approval; rejecting it revokes the exception."
                    : props.renewal
                      ? "Submitting locks this version as the renewal request and routes it for approval like the original, with CISO approval required from the third renewal. Nobody can approve a request they submitted, requested or assessed. The current authorization is unchanged until the renewal is approved."
                      : "Submitting locks this version of the request and routes it for security concurrence and business risk acceptance, plus a further approver for High, Critical or out-of-tolerance risk. Nobody can approve a request they submitted, requested or assessed. The exception authorizes the deviation only once every approval is recorded and the effective date is reached."}
                </p>
              </>
            )}
          </div>
        </section>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn" disabled={pending || step === 1} onClick={() => go(step - 1)}>Back</button>
          {step < LAST && <button type="button" className="btn btn-primary" disabled={pending} onClick={() => go(step + 1)}>{pending ? "Saving…" : "Save and continue"}</button>}
          {step === LAST && (
            <button type="button" className="btn btn-primary" disabled={pending || server.issues.length > 0 || dirty} onClick={submit}>
              {pending ? "Submitting…" : props.renewal ? "Submit renewal" : props.status === "INFORMATION_REQUIRED" ? "Resubmit" : "Submit for approval"}
            </button>
          )}
          <button type="button" className="btn" disabled={pending || !dirty} onClick={() => startTransition(async () => void (await save(step)))}>Save draft</button>
          <Link href={`/exceptions/${props.exceptionNumber}`} className="btn ml-auto">Close</Link>
        </div>
      </div>
    </div>
  );
}

function Guidance({ children }: { children: React.ReactNode }) {
  return <p className="rounded border border-line bg-surface-2 px-3 py-2 text-muted">{children}</p>;
}

function LevelPicker({ name, legend, levels, value, disabled, onChange }: { name: string; legend: string; levels: Level[]; value: number | null; disabled?: boolean; onChange: (n: number) => void }) {
  return (
    <fieldset disabled={disabled}>
      <legend className="label">{legend}</legend>
      <div className="grid gap-1 md:grid-cols-5">
        {levels.map((l) => (
          <label key={l.value} className={clsx("flex cursor-pointer flex-col rounded border px-2 py-1.5", value === l.value ? "border-accent bg-surface-2" : "border-line hover:bg-surface-2")}>
            <span className="flex items-center gap-1.5 font-semibold">
              <input type="radio" name={name} value={l.value} checked={value === l.value} onChange={() => onChange(l.value)} />
              {l.value} {l.label}
            </span>
            <span className="mt-0.5 text-xs text-muted">{l.definition}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
