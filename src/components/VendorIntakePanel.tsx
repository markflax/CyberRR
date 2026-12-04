"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  advanceVendorOnboardingAction,
  approveVendorOnboardingAction,
  completeVendorIntakeAction,
  recordVendorRiskAcceptanceAction,
  saveVendorIntakeResponseAction,
} from "@/app/(app)/actions";
import { Alert } from "@/components/ui";
import { VENDOR_INTAKE_QUESTIONS } from "@/lib/vendor-intake";

type Props = {
  vendorNumber: string;
  lifecycleStatus: string;
  intakeRowVersion: number;
  canManage: boolean;
  canApprove: boolean;
  isRequester: boolean;
  responses: Record<string, unknown>;
  routing: { security: boolean; privacy: boolean; legal: boolean };
  routingExplanation: string[];
};

export function VendorIntakePanel({
  vendorNumber,
  lifecycleStatus,
  intakeRowVersion,
  canManage,
  canApprove,
  isRequester,
  responses,
  routing,
  routingExplanation,
}: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [rowVersion, setRowVersion] = useState(intakeRowVersion);
  const [local, setLocal] = useState(responses);

  const run = (fn: () => Promise<{ ok: boolean; message?: string }>) => {
    setMessage(null);
    start(async () => {
      const result = await fn();
      if (!result.ok) setMessage(result.message ?? "Something went wrong.");
      else {
        setRowVersion((v) => v + 1);
        router.refresh();
      }
    });
  };

  return (
    <div className="stack">
      {message && <Alert tone="error">{message}</Alert>}
      {lifecycleStatus === "REQUESTED" && canManage && (
        <section className="panel stack">
          <h2 className="text-lg font-semibold">Intake questionnaire</h2>
          <p className="hint">Answer every mandatory question, then finalize intake to compute required reviews.</p>
          <ul className="stack gap-4">
            {VENDOR_INTAKE_QUESTIONS.map((q) => (
              <li key={q.questionKey}>
                <label className="label" htmlFor={q.questionKey}>
                  {q.prompt}
                </label>
                {q.questionType === "YES_NO" ? (
                  <select
                    id={q.questionKey}
                    className="input"
                    value={local[q.questionKey] === true ? "yes" : local[q.questionKey] === false ? "no" : ""}
                    onChange={(e) => {
                      const val = e.target.value === "yes" ? true : e.target.value === "no" ? false : null;
                      setLocal((prev) => ({ ...prev, [q.questionKey]: val }));
                      void saveVendorIntakeResponseAction(vendorNumber, q.questionKey, val ?? "");
                    }}
                  >
                    <option value="">Choose…</option>
                    <option value="yes">Yes</option>
                    <option value="no">No</option>
                  </select>
                ) : q.questionType === "SINGLE_CHOICE" && "choices" in q ? (
                  <select
                    id={q.questionKey}
                    className="input"
                    value={String(local[q.questionKey] ?? "")}
                    onChange={(e) => {
                      const val = e.target.value;
                      setLocal((prev) => ({ ...prev, [q.questionKey]: val }));
                      void saveVendorIntakeResponseAction(vendorNumber, q.questionKey, val);
                    }}
                  >
                    <option value="">Choose…</option>
                    {q.choices.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                ) : (
                  <textarea
                    id={q.questionKey}
                    className="input"
                    rows={2}
                    value={String(local[q.questionKey] ?? "")}
                    onChange={(e) => {
                      const val = e.target.value;
                      setLocal((prev) => ({ ...prev, [q.questionKey]: val }));
                      void saveVendorIntakeResponseAction(vendorNumber, q.questionKey, val);
                    }}
                  />
                )}
              </li>
            ))}
          </ul>
          <button type="button" className="button" disabled={pending} onClick={() => run(() => completeVendorIntakeAction(vendorNumber, rowVersion))}>
            Finalize intake answers
          </button>
        </section>
      )}

      {(routingExplanation.length > 0 || lifecycleStatus !== "REQUESTED") && (
        <section className="panel">
          <h2 className="text-lg font-semibold">Routing</h2>
          <ul className="list-disc pl-5 text-sm">
            {routingExplanation.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p className="mt-2 text-sm">
            Security: {routing.security ? "Required" : "Not required"} · Privacy: {routing.privacy ? "Required" : "Not required"} · Legal:{" "}
            {routing.legal ? "Required" : "Not required"}
          </p>
        </section>
      )}

      {canManage && lifecycleStatus !== "REQUESTED" && lifecycleStatus !== "ACTIVE" && lifecycleStatus !== "PENDING_APPROVAL" && (
        <form
          className="panel"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => advanceVendorOnboardingAction(vendorNumber, rowVersion));
          }}
        >
          <button type="submit" className="button" disabled={pending}>
            Complete {lifecycleStatus.replaceAll("_", " ").toLowerCase()} stage
          </button>
        </form>
      )}

      {lifecycleStatus === "PENDING_APPROVAL" && canManage && !isRequester && (
        <section className="panel stack">
          <h2 className="text-lg font-semibold">Risk acceptance</h2>
          <p className="hint">If linked risks remain open, record acceptance before approval.</p>
          <button
            type="button"
            className="button"
            disabled={pending}
            onClick={() =>
              run(() =>
                recordVendorRiskAcceptanceAction(vendorNumber, {
                  rowVersion,
                  rationale: "Business acceptance recorded for linked vendor risks during onboarding demonstration.",
                  validTo: "2099-12-31",
                }),
              )
            }
          >
            Record risk acceptance
          </button>
        </section>
      )}

      {lifecycleStatus === "PENDING_APPROVAL" && canApprove && !isRequester && (
        <form
          className="panel"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => approveVendorOnboardingAction(vendorNumber, rowVersion));
          }}
        >
          <button type="submit" className="button primary" disabled={pending}>
            Approve vendor onboarding
          </button>
        </form>
      )}
    </div>
  );
}