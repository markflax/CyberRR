"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition, type FormEvent } from "react";
import { controlTestAction, createControlTestAction, deficiencyAction, retireTestPlanAction, saveTestPlanAction, updateControlTestAction, type FormState } from "@/app/(app)/actions";
import { FormFrame, Section, useFields, type Values } from "@/components/InventoryForms";
import { Alert } from "@/components/ui";
import { CONCLUSION_OPTIONS, DEFICIENCY_CLASSIFICATION_OPTIONS, TEST_FREQUENCY_OPTIONS } from "@/lib/controltests";
import { FINDING_SEVERITY_OPTIONS } from "@/lib/findings";
import type { NamedOption } from "@/lib/inventory";

type Result = { ok: true; data: undefined } | { ok: false; message: string; issues: { message: string }[] };
const problem = (r: Result) => (r.ok ? null : [r.message, ...r.issues.map((i) => i.message)].join(" "));

export interface ControlTestFormValues extends Values {
  controlCode: string;
  periodStart: string;
  periodEnd: string;
  procedurePerformed: string;
  populationDescription: string;
  sampleSize: string;
  sampleSelection: string;
  exceptionsFound: string;
  expectedResult: string;
  actualResult: string;
  designConclusion: string;
  operatingConclusion: string;
  evidenceReference: string;
  deficiencySeverity: string;
  deficiencyRootCause: string;
  deficiencyImpact: string;
  proposedClassification: string;
}

/** Record or edit a draft control test. The server validates every field and checks the caller may do it. */
export function ControlTestForm({ test, initial, controls }: { test?: { id: string; testNumber: string; rowVersion: number }; initial: ControlTestFormValues; controls: NamedOption[] }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(test ? updateControlTestAction.bind(null, test.id) : createControlTestAction, null);
  const { text, select } = useFields(initial, state);
  return (
    <FormFrame state={state} rowVersion={test?.rowVersion} pending={pending} submitLabel={test ? "Save draft" : "Record test"} cancelHref={test ? `/controls/tests/${test.testNumber}` : "/controls/tests"} formAction={formAction}>
      <Section title="What was tested">
        {test ? null : <div className="md:col-span-2">{select("controlCode", "Control", controls, { required: true, empty: "Choose…", hint: "You cannot test a control you operate." })}</div>}
        {text("periodStart", "Period tested from", { required: true, type: "date" })}
        {text("periodEnd", "Period tested to", { required: true, type: "date" })}
        <div className="md:col-span-3">{text("procedurePerformed", "Procedure performed", { required: true, rows: 3 })}</div>
        <div className="md:col-span-3">{text("expectedResult", "Expected result", { required: true, rows: 2 })}</div>
      </Section>
      <Section title="Population and sample">
        <div className="md:col-span-3">{text("populationDescription", "Population", { rows: 2, hint: "What the sample was drawn from, for example all user access changes in the quarter." })}</div>
        {text("sampleSize", "Sample size", { inputMode: "numeric" })}
        {text("exceptionsFound", "Exceptions found", { inputMode: "numeric", hint: "Sample items that did not meet the expected result." })}
        <div className="md:col-span-3">{text("sampleSelection", "How the sample was selected", { rows: 2 })}</div>
      </Section>
      <Section title="Result and conclusions">
        <div className="md:col-span-3">{text("actualResult", "Actual result", { rows: 3, hint: "Required before the test is submitted for review." })}</div>
        {select("designConclusion", "Design conclusion", CONCLUSION_OPTIONS, { required: true, hint: "Would the control work if operated as intended?" })}
        {select("operatingConclusion", "Operating conclusion", CONCLUSION_OPTIONS, { required: true, hint: "Did it work throughout the period tested?" })}
        {text("evidenceReference", "Working papers", { hint: "Where the evidence of the test is kept. Required before submission." })}
      </Section>
      <Section title="Deficiency (when a conclusion is not effective)">
        {select("deficiencySeverity", "Severity", FINDING_SEVERITY_OPTIONS, { empty: "Not applicable" })}
        {select("proposedClassification", "Proposed classification", DEFICIENCY_CLASSIFICATION_OPTIONS, { empty: "No proposal", hint: "Finalized only by internal audit or the CISO." })}
        <div className="md:col-span-3">{text("deficiencyRootCause", "Root cause", { rows: 2 })}</div>
        <div className="md:col-span-3">{text("deficiencyImpact", "Impact", { rows: 2 })}</div>
      </Section>
    </FormFrame>
  );
}

function useTestAction(testId: string) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const send = (action: "submit" | "return" | "cancel" | "review", input: Record<string, unknown>, done?: () => void) =>
    startTransition(async () => {
      setError(null);
      const result = await controlTestAction(testId, action, input);
      setError(problem(result));
      if (result.ok) {
        done?.();
        router.refresh();
      }
    });
  return { pending, error, send };
}

/** Submit a draft test for independent review. */
export function SubmitTestButton({ testId, rowVersion }: { testId: string; rowVersion: number }) {
  const { pending, error, send } = useTestAction(testId);
  return (
    <div className="space-y-2">
      <button type="button" className="btn btn-primary" disabled={pending} onClick={() => send("submit", { rowVersion })}>
        {pending ? "Submitting…" : "Submit for review"}
      </button>
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}

/** Return a submitted test to the tester, or cancel a draft, with a reason. */
export function TestReasonForm({ testId, rowVersion, mode }: { testId: string; rowVersion: number; mode: "return" | "cancel" }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const { pending, error, send } = useTestAction(testId);
  const verb = mode === "return" ? "Return to tester" : "Cancel test";
  if (!open) {
    return (
      <button type="button" className="btn" onClick={() => setOpen(true)}>
        {verb}
      </button>
    );
  }
  return (
    <form
      className="grid gap-2 rounded border border-line bg-surface-2 p-3"
      aria-label={verb}
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        send(mode, { rowVersion, reason }, () => setOpen(false));
      }}
    >
      <div>
        <label className="label" htmlFor={`test-${mode}-reason`}>
          {mode === "return" ? "What the tester needs to change" : "Why the test is cancelled"} <span className="text-critical">*</span>
        </label>
        <textarea id={`test-${mode}-reason`} className="input" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex gap-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? "Saving…" : `Confirm: ${verb.toLowerCase()}`}
        </button>
        <button type="button" className="btn" onClick={() => setOpen(false)}>
          Back
        </button>
      </div>
    </form>
  );
}

/**
 * Conclude a submitted test. For a failing test the reviewer names who remediates the deficiency
 * and by when: concluding creates the deficiency finding and its remediation action.
 */
export function ReviewTestForm({ testId, rowVersion, fails, people, defaultOwnerId }: { testId: string; rowVersion: number; fails: boolean; people: NamedOption[]; defaultOwnerId: string }) {
  const [notes, setNotes] = useState("");
  const [ownerId, setOwnerId] = useState(defaultOwnerId);
  const [dueDate, setDueDate] = useState("");
  const [title, setTitle] = useState("");
  const [retest, setRetest] = useState(true);
  const { pending, error, send } = useTestAction(testId);
  return (
    <form
      className="grid gap-3 p-3"
      aria-label="Conclude the review"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        send("review", fails ? { rowVersion, reviewNotes: notes, remediationOwnerId: ownerId, remediationDueDate: dueDate, remediationTitle: title, retestRequired: retest ? "true" : "false" } : { rowVersion, reviewNotes: notes });
      }}
    >
      <div>
        <label className="label" htmlFor="reviewNotes">
          Review notes <span className="text-critical">*</span>
        </label>
        <textarea id="reviewNotes" className="input" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
        <p className="hint">What you checked and why you agree with the conclusions.</p>
      </div>
      {fails && (
        <fieldset className="grid gap-3 rounded border border-line p-3 md:grid-cols-2">
          <legend className="px-1 font-medium">Deficiency remediation</legend>
          <p className="hint md:col-span-2">Concluding this test records a control deficiency and its remediation action, and flags open exceptions that rely on this control as a required compensating control.</p>
          <div>
            <label className="label" htmlFor="remediationOwnerId">
              Remediation owner <span className="text-critical">*</span>
            </label>
            <select id="remediationOwnerId" className="input" value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
              <option value="">Choose…</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="remediationDueDate">
              Remediation due <span className="text-critical">*</span>
            </label>
            <input id="remediationDueDate" type="date" className="input" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </div>
          <div className="md:col-span-2">
            <label className="label" htmlFor="remediationTitle">
              Remediation action
            </label>
            <input id="remediationTitle" className="input" value={title} placeholder="Leave blank for a default title" onChange={(e) => setTitle(e.target.value)} />
          </div>
          <label className="flex items-center gap-2 md:col-span-2" htmlFor="retestRequired">
            <input id="retestRequired" type="checkbox" checked={retest} onChange={(e) => setRetest(e.target.checked)} />
            <span>Retest required before the deficiency can be closed</span>
          </label>
        </fieldset>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      <div>
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? "Saving…" : fails ? "Conclude: record the deficiency" : "Conclude the review"}
        </button>
      </div>
    </form>
  );
}

export interface TestPlanFormValues extends Values {
  frequency: string;
  procedure: string;
  population: string;
  samplingMethod: string;
  sampleSize: string;
  testsDesign: boolean;
  testsOperating: boolean;
  firstDueOn: string;
  testerId: string;
}

/** Create or edit the test plan of a control. */
export function TestPlanForm({ target, rowVersion, initial, people, cancelHref }: { target: { controlId: string } | { planId: string }; rowVersion?: number; initial: TestPlanFormValues; people: NamedOption[]; cancelHref: string }) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState<FormState, FormData>(async (prev, formData) => {
    const next = await saveTestPlanAction(target, prev, formData);
    if (!next) router.push(cancelHref);
    return next;
  }, null);
  const f = useFields(initial, state);
  return (
    <FormFrame state={state} rowVersion={rowVersion} pending={pending} submitLabel={"planId" in target ? "Save plan" : "Create plan"} cancelHref={cancelHref} formAction={formAction}>
      <Section title="Test plan">
        {f.select("frequency", "Frequency", TEST_FREQUENCY_OPTIONS, { required: true, empty: "Choose…" })}
        {f.text("firstDueOn", "First test due", { required: true, type: "date", hint: "Later tests fall due one interval after the period of the newest reviewed test under this plan." })}
        {f.select("testerId", "Usual tester", people, { empty: "Not assigned", hint: "Never the control's operator." })}
        <div className="md:col-span-3">{f.text("procedure", "Procedure", { required: true, rows: 3 })}</div>
        <div className="md:col-span-3">{f.text("population", "Population", { rows: 2 })}</div>
        {f.text("samplingMethod", "Sampling method")}
        {f.text("sampleSize", "Sample size", { inputMode: "numeric" })}
        {f.checkbox("testsDesign", "Tests design", "Whether the control would work if operated as intended.")}
        {f.checkbox("testsOperating", "Tests operation", "Whether it worked throughout the period.")}
      </Section>
    </FormFrame>
  );
}

/** Retire a test plan, with a reason. */
export function RetirePlanButton({ planId, rowVersion }: { planId: string; rowVersion: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (!open) {
    return (
      <button type="button" className="btn" onClick={() => setOpen(true)}>
        Retire plan
      </button>
    );
  }
  return (
    <form
      className="grid gap-2 rounded border border-line bg-surface-2 p-3"
      aria-label="Retire plan"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        startTransition(async () => {
          const result = await retireTestPlanAction(planId, { rowVersion, reason });
          setError(problem(result));
          if (result.ok) {
            setOpen(false);
            router.refresh();
          }
        });
      }}
    >
      <label className="label" htmlFor="plan-retire-reason">
        Why the plan is retired <span className="text-critical">*</span>
      </label>
      <textarea id="plan-retire-reason" className="input" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex gap-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>
          Confirm: retire plan
        </button>
        <button type="button" className="btn" onClick={() => setOpen(false)}>
          Back
        </button>
      </div>
    </form>
  );
}

/** Propose (tester) or finalize (internal audit or CISO) the classification of a control deficiency. */
export function DeficiencyClassificationForm({ findingId, rowVersion, mode, current }: { findingId: string; rowVersion: number; mode: "propose" | "finalize"; current: string | null }) {
  const router = useRouter();
  const [classification, setClassification] = useState(current ?? "");
  const [rationale, setRationale] = useState("");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const id = `deficiency-${mode}`;
  return (
    <form
      className="grid gap-2 rounded border border-line bg-surface-2 p-3"
      aria-label={mode === "propose" ? "Propose a classification" : "Finalize the classification"}
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        startTransition(async () => {
          const result = await deficiencyAction(findingId, mode, mode === "propose" ? { rowVersion, classification } : { rowVersion, classification, rationale });
          setError(problem(result));
          if (result.ok) router.refresh();
        });
      }}
    >
      <div>
        <label className="label" htmlFor={`${id}-classification`}>
          {mode === "propose" ? "Proposed classification" : "Final classification"} <span className="text-critical">*</span>
        </label>
        <select id={`${id}-classification`} className="input" value={classification} onChange={(e) => setClassification(e.target.value)}>
          <option value="">Choose…</option>
          {DEFICIENCY_CLASSIFICATION_OPTIONS.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      </div>
      {mode === "finalize" && (
        <div>
          <label className="label" htmlFor={`${id}-rationale`}>
            Rationale <span className="text-critical">*</span>
          </label>
          <textarea id={`${id}-rationale`} className="input" rows={2} value={rationale} onChange={(e) => setRationale(e.target.value)} />
          <p className="hint">A final classification never changes.</p>
        </div>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      <div>
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? "Saving…" : mode === "propose" ? "Propose classification" : "Finalize classification"}
        </button>
      </div>
    </form>
  );
}
